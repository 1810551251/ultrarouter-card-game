package model_test

import (
	"fmt"
	"maps"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func raidV4Stage(t *testing.T, view *model.GachaGuildView, stage int) model.GachaGuildRaidView {
	t.Helper()
	require.NotNil(t, view)
	index := slices.IndexFunc(view.RaidStages, func(row model.GachaGuildRaidView) bool { return row.Stage == stage })
	require.GreaterOrEqual(t, index, 0)
	return view.RaidStages[index]
}

func runGachaGuildRaidV4Matrix(t *testing.T, now time.Time) {
	t.Run("guild_raid_v4_concurrent_migration_keeps_old_claims_and_unlocks_new_stages", func(t *testing.T) {
		leader, member := gachaVeteran(t, now), gachaVeteran(t, now)
		name := "十阶迁移公会"
		created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &name, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		code := created.Guild.Code
		_, err = model.ApplyGachaAction(member.Id, model.GachaActionIntent{Action: "guild_join", ItemID: &code, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		state := gachaState(t, leader.Id, now)
		state.Guild.RaidVersion, state.Guild.RaidHP = 3, nil
		state.Guild.RaidCleared, state.Guild.BossHP, state.Guild.BossMaxHP = 15, 180000001, 360000000
		state.Guild.TotalDamage, state.Guild.MyDamage = 123400, 123
		state.Guild.RaidDamage = map[int]map[int]model.GachaGuildRaidContribution{
			5: {member.Id: {Name: "历史贡献者", Damage: 123, Attempts: 2}},
		}
		state.Guild.GrowthVersion, state.Guild.XP = 2, 260000
		for index := 2; index < 15; index++ {
			state.Guild.Members = append(state.Guild.Members, model.GachaGuildMember{UserID: leader.Id + 2000000 + index, Name: fmt.Sprint(index)})
		}
		state.GuildProgress.Claims, state.GuildProgress.Coins = 1, 777
		state.GuildProgress.Participation[code] = 31
		seedGachaState(t, leader.Id, state)
		memberState := gachaState(t, member.Id, now)
		memberState.GuildProgress.Participation[code] = 2
		seedGachaState(t, member.Id, memberState)

		profiles, failures := make([]*model.GachaProfile, 2), make([]error, 2)
		var wg sync.WaitGroup
		for index := range 2 {
			wg.Go(func() { profiles[index], failures[index] = model.GetGachaProfile(leader.Id, now) })
		}
		wg.Wait()
		for index, profile := range profiles {
			require.NoError(t, failures[index])
			require.NotNil(t, profile.Guild)
			require.Equal(t, 4, profile.Save.Guild.RaidVersion)
			require.Equal(t, 10, profile.Guild.Level, "15 members must not lose their earned maximum level")
			require.Equal(t, 15, profile.Save.Guild.RaidCleared)
			require.Equal(t, 180000001, profile.Save.Guild.RaidHP[5], "the old boss retains exact remaining HP")
			require.Equal(t, 123400, profile.Save.Guild.TotalDamage)
			require.Equal(t, 123, profile.Save.Guild.MyDamage)
			require.Equal(t, 1, profile.Save.GuildProgress.Claims)
			require.Equal(t, 777, profile.Save.GuildProgress.Coins)
			require.Equal(t, 31, profile.Save.GuildProgress.Participation[code])
			require.Equal(t, 123, profile.Save.Guild.RaidDamage[5][member.Id].Damage)
			require.Len(t, profile.Guild.RaidStages, 10)
			for stage := 6; stage <= 10; stage++ {
				row := raidV4Stage(t, profile.Guild, stage)
				require.Equal(t, row.MaxHP, row.HP)
				require.False(t, row.Cleared)
				require.False(t, row.CanClaim)
				require.False(t, row.Participated)
				require.Empty(t, row.DamageRanking)
			}
		}
		var persisted model.GachaPlayer
		require.NoError(t, model.DB.First(&persisted, "user_id = ?", leader.Id).Error)
		var saved model.GachaGameState
		require.NoError(t, common.Unmarshal([]byte(persisted.State), &saved))
		require.Equal(t, 4, saved.Guild.RaidVersion)
		require.Len(t, saved.Guild.RaidHP, 10)

		memberProfile, err := model.GetGachaProfile(member.Id, now)
		require.NoError(t, err)
		oldReward := raidV4Stage(t, memberProfile.Guild, 2)
		require.True(t, oldReward.Unlocked)
		require.True(t, oldReward.CanClaim, "a previously earned reward survives migration")
		claimIntent := model.GachaActionIntent{Action: "guild_claim", Count: ptrTo(2), RequestID: uuid.NewString()}
		claim, err := model.ApplyGachaAction(member.Id, claimIntent, now)
		require.NoError(t, err)
		require.Equal(t, oldReward.Coins, claim.Save.GuildProgress.Coins-memberProfile.Save.GuildProgress.Coins)
		replay, err := model.ApplyGachaAction(member.Id, claimIntent, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, claim, replay)
		claimIntent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(member.Id, claimIntent, now)
		require.ErrorIs(t, err, model.ErrGachaGuildLimit)

		beforeHP := maps.Clone(saved.Guild.RaidHP)
		attackIntent := model.GachaActionIntent{Action: "guild_attack", Count: ptrTo(6), RequestID: uuid.NewString()}
		attack, err := model.ApplyGachaAction(member.Id, attackIntent, now)
		require.NoError(t, err)
		require.Equal(t, 6, attack.GuildBattle.Stage)
		require.Equal(t, 1, attack.Save.GuildProgress.Attempts)
		require.Positive(t, attack.GuildBattle.Damage)
		require.Equal(t, (1<<1)|(1<<5), attack.Save.GuildProgress.Participation[code])
		attackReplay, err := model.ApplyGachaAction(member.Id, attackIntent, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, attack, attackReplay)
		ownerAfter := gachaState(t, leader.Id, now)
		for stage, hp := range beforeHP {
			if stage == 6 {
				require.Equal(t, hp-attack.GuildBattle.Damage, ownerAfter.Guild.RaidHP[stage])
			} else {
				require.Equal(t, hp, ownerAfter.Guild.RaidHP[stage])
			}
		}
		require.Equal(t, 1, ownerAfter.Guild.RaidDamage[6][member.Id].Attempts)
		require.Equal(t, attack.GuildBattle.Damage, ownerAfter.Guild.RaidDamage[6][member.Id].Damage)

		// Independently exercise a level-2-to-3 unlock; the migrated guild is already level 10.
		ownerAfter.Guild.XP = 5990
		seedGachaState(t, leader.Id, ownerAfter)
		upgraded, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_checkin", RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		require.Equal(t, 3, upgraded.Guild.Level)
		require.Equal(t, ownerAfter.Guild.RaidHP, upgraded.Save.Guild.RaidHP, "unlocking another raid cannot reset damage")

		other := gachaVeteran(t, now)
		otherName := "换会权益测试"
		otherCreated, err := model.ApplyGachaAction(other.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &otherName, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		otherState := otherCreated.Save
		otherState.Guild.RaidCleared, otherState.Guild.RaidHP[2] = 2, 0
		seedGachaState(t, other.Id, otherState)
		_, err = model.ApplyGachaAction(member.Id, model.GachaActionIntent{Action: "guild_leave", RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		otherCode := otherCreated.Guild.Code
		joined, err := model.ApplyGachaAction(member.Id, model.GachaActionIntent{Action: "guild_join", ItemID: &otherCode, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		joined.Save.GuildProgress.Participation[otherCode] = 2
		seedGachaState(t, member.Id, joined.Save)
		_, err = model.ApplyGachaAction(member.Id, model.GachaActionIntent{Action: "guild_claim", Count: ptrTo(2), RequestID: uuid.NewString()}, now)
		require.ErrorIs(t, err, model.ErrGachaGuildLimit, "switching guilds cannot restore a stage's weekly claim")
		afterSwitch := gachaState(t, member.Id, now)
		require.Equal(t, 1, afterSwitch.GuildProgress.Attempts)
		require.Equal(t, 2, afterSwitch.GuildProgress.Claims)

		next, err := model.GetGachaProfile(leader.Id, now.AddDate(0, 0, 7))
		require.NoError(t, err)
		require.Equal(t, 3, next.Guild.Level)
		require.Zero(t, next.Guild.TotalDamage)
		require.Zero(t, next.Save.GuildProgress.Claims)
		require.Empty(t, next.Save.GuildProgress.Participation)
		for _, stage := range next.Guild.RaidStages {
			require.Equal(t, stage.MaxHP, stage.HP)
			require.False(t, stage.Cleared)
			require.Empty(t, stage.DamageRanking)
		}
		// Reading projects the new week without rewriting another member's
		// guild owner. The next locked guild action persists that same reset.
		nextAction, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_checkin", RequestID: uuid.NewString()}, now.AddDate(0, 0, 7))
		require.NoError(t, err)
		require.Zero(t, nextAction.Save.Guild.RaidCleared)
		require.Zero(t, nextAction.Save.Guild.TotalDamage)
		require.Empty(t, nextAction.Save.Guild.RaidDamage)
		for _, stage := range nextAction.Guild.RaidStages {
			require.Equal(t, stage.MaxHP, nextAction.Save.Guild.RaidHP[stage.Stage])
		}
	})

	t.Run("guild_raid_v4_selected_attack_capacity_failure_commits_nothing", func(t *testing.T) {
		leader := gachaVeteran(t, now)
		name := "容量事务测试"
		created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &name, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		state := created.Save
		state.Guild.XP = 1800
		state.Mats["training_ink"] = 1000000000
		seedGachaState(t, leader.Id, state)
		var before model.GachaPlayer
		require.NoError(t, model.DB.First(&before, "user_id = ?", leader.Id).Error)
		_, err = model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_attack", Count: ptrTo(6), RequestID: uuid.NewString()}, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		var after model.GachaPlayer
		require.NoError(t, model.DB.First(&after, "user_id = ?", leader.Id).Error)
		require.Equal(t, before.State, after.State)
		require.Equal(t, before.Revision, after.Revision)
	})

	t.Run("guild_raid_v4_cleared_stage_rejects_fresh_request_without_spending", func(t *testing.T) {
		leader := gachaVeteran(t, now)
		name := "已通关保护测试"
		created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &name, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		state := created.Save
		state.Guild.XP = 1800
		state.Guild.RaidCleared, state.Guild.RaidHP[6] = 1<<5, 0
		seedGachaState(t, leader.Id, state)
		var before model.GachaPlayer
		require.NoError(t, model.DB.First(&before, "user_id = ?", leader.Id).Error)
		for range 2 {
			_, err = model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_attack", Count: ptrTo(6), RequestID: uuid.NewString()}, now)
			require.ErrorIs(t, err, model.ErrGachaGuildLimit)
		}
		var after model.GachaPlayer
		require.NoError(t, model.DB.First(&after, "user_id = ?", leader.Id).Error)
		require.Equal(t, before.State, after.State, "stamina, attempts, rewards and every shared HP must remain unchanged")
		require.Equal(t, before.Revision, after.Revision)
	})
}
