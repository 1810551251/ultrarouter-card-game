package model_test

import (
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func runGachaGuildGrowthRepairMatrix(t *testing.T, now time.Time) {
	runGachaGuildRaidV4Matrix(t, now)
	for _, version := range []int{0, 2} {
		for _, members := range []int{15, 18} {
			t.Run(fmt.Sprintf("guild_growth_repair_v%d_members_%d", version, members), func(t *testing.T) {
				leader := gachaUser(t)
				name := "成长修复测试"
				created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &name, RequestID: uuid.NewString()}, now)
				require.NoError(t, err)
				require.Equal(t, 1, created.Guild.Level)
				require.Equal(t, 4, created.Save.Guild.GrowthVersion)
				state := created.Save
				state.Guild.GrowthVersion, state.Guild.XP = version, 260000
				if version == 0 {
					state.Guild.XP = 3000
				}
				oldXP := state.Guild.XP
				for id := 1; id < members; id++ {
					state.Guild.Members = append(state.Guild.Members, model.GachaGuildMember{UserID: leader.Id + 1_000_000 + id, Name: fmt.Sprint(id)})
				}
				seedGachaState(t, leader.Id, state)
				profiles, failures := make([]*model.GachaProfile, 2), make([]error, 2)
				var wg sync.WaitGroup
				for i := range 2 {
					wg.Go(func() { profiles[i], failures[i] = model.GetGachaProfile(leader.Id, now) })
				}
				wg.Wait()
				expectedXP, expectedLevel := 27100, 2
				if members == 18 {
					expectedXP, expectedLevel = 82700, 3
				}
				for i, profile := range profiles {
					require.NoError(t, failures[i])
					require.Equal(t, expectedLevel, profile.Guild.Level)
					require.Equal(t, expectedXP, profile.Save.Guild.XP)
					require.Equal(t, members, len(profile.Guild.Members))
					require.Equal(t, &model.GachaGuildGrowthRepair{Version: 4, PreviousVersion: version, PreviousXP: oldXP, Members: members, XP: expectedXP, Reason: "legacy_max_level_capacity"}, profile.Save.Guild.GrowthRepair)
				}
				var persisted model.GachaPlayer
				require.NoError(t, model.DB.First(&persisted, "user_id = ?", leader.Id).Error)
				var saved model.GachaGameState
				require.NoError(t, common.Unmarshal([]byte(persisted.State), &saved))
				require.Equal(t, 4, saved.Guild.GrowthVersion)
				repair := *saved.Guild.GrowthRepair
				intent := model.GachaActionIntent{Action: "guild_checkin", RequestID: uuid.NewString()}
				out, err := model.ApplyGachaAction(leader.Id, intent, now)
				require.NoError(t, err)
				require.Greater(t, out.Save.Guild.XP, expectedXP)
				replay, err := model.ApplyGachaAction(leader.Id, intent, now)
				require.NoError(t, err)
				require.Equal(t, out.Save.Guild.XP, replay.Save.Guild.XP)
				out.Save.Guild.Members = out.Save.Guild.Members[:1]
				seedGachaState(t, leader.Id, out.Save)
				after := gachaState(t, leader.Id, now.AddDate(0, 0, 7))
				require.Equal(t, out.Save.Guild.XP, after.Guild.XP)
				require.Equal(t, repair, *after.Guild.GrowthRepair)
			})
		}
	}
	for _, fixture := range []struct {
		name        string
		version     int
		xp          int
		expectedXP  int
		level       int
		legacyAudit bool
	}{
		{"v0_halfway", 0, 175, 54900, 2, false},
		{"v2_halfway", 2, 10000, 133600, 3, false},
		{"v3_halfway", 3, 10000, 133600, 3, false},
		{"v3_repaired_halfway", 3, 10000, 133600, 3, true},
		{"v3_repaired_maximum", 3, 260000, 2580300, 10, true},
		{"v3_earned_maximum", 3, 260000, 2580300, 10, false},
	} {
		t.Run("guild_growth_v4_"+fixture.name, func(t *testing.T) {
			leader := gachaUser(t)
			name := "两百日成长迁移"
			created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: &name, RequestID: uuid.NewString()}, now)
			require.NoError(t, err)
			state := created.Save
			state.Guild.GrowthVersion, state.Guild.XP = fixture.version, fixture.xp
			if fixture.legacyAudit {
				state.Guild.GrowthRepair = &model.GachaGuildGrowthRepair{PreviousVersion: 2, PreviousXP: 260000,
					Members: 18, XP: 6000, Reason: "legacy_max_level_capacity"}
			}
			var audit *model.GachaGuildGrowthRepair
			if state.Guild.GrowthRepair != nil {
				copy := *state.Guild.GrowthRepair
				audit = &copy
			}
			state.GuildProgress.Coins = 789
			seedGachaState(t, leader.Id, state)
			profiles, failures := make([]*model.GachaProfile, 2), make([]error, 2)
			var wg sync.WaitGroup
			for index := range 2 {
				wg.Go(func() { profiles[index], failures[index] = model.GetGachaProfile(leader.Id, now) })
			}
			wg.Wait()
			for index, profile := range profiles {
				require.NoError(t, failures[index])
				require.Equal(t, fixture.level, profile.Guild.Level)
				require.Equal(t, fixture.expectedXP, profile.Save.Guild.XP)
				require.Equal(t, 4, profile.Save.Guild.GrowthVersion)
				require.Equal(t, 789, profile.Save.GuildProgress.Coins)
				require.Equal(t, audit, profile.Save.Guild.GrowthRepair)
			}
			var persisted model.GachaPlayer
			require.NoError(t, model.DB.First(&persisted, "user_id = ?", leader.Id).Error)
			var saved model.GachaGameState
			require.NoError(t, common.Unmarshal([]byte(persisted.State), &saved))
			require.Equal(t, fixture.expectedXP, saved.Guild.XP)
			require.Equal(t, audit, saved.Guild.GrowthRepair)
			request := model.GachaActionIntent{Action: "guild_checkin", RequestID: uuid.NewString()}
			action, err := model.ApplyGachaAction(leader.Id, request, now)
			require.NoError(t, err)
			require.Equal(t, min(2580300, fixture.expectedXP+20), action.Save.Guild.XP)
			replay, err := model.ApplyGachaAction(leader.Id, request, now)
			require.NoError(t, err)
			require.Equal(t, action.Save.Guild.XP, replay.Save.Guild.XP)
			require.Equal(t, audit, replay.Save.Guild.GrowthRepair)
		})
	}
}
