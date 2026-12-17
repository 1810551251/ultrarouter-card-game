package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGuildDailyActivitiesRequirePlayAndPreserveClaimsAcrossGuilds(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	xp, coins := owner.XP, state.GuildProgress.Coins
	id := "sortie"
	claim := GachaActionIntent{Action: "guild_activity_claim", ItemID: &id}
	receipt := &GachaActionResult{}
	require.ErrorIs(t, applyGuildActivity(state, owner, claim, receipt, now), ErrGachaGuildLimit)
	for i := 0; i < 4; i++ {
		require.NoError(t, recordGuildPersonalActivity(state, id, now))
	}
	assert.Equal(t, 3, state.GuildProgress.Activity.Progress[id])
	require.NoError(t, applyGuildActivity(state, owner, claim, receipt, now))
	assert.Equal(t, xp+60, owner.XP)
	assert.Equal(t, coins+45, state.GuildProgress.Coins)
	assert.Equal(t, 1, owner.Missions.Progress["active"])
	require.ErrorIs(t, applyGuildActivity(state, owner, claim, receipt, now), ErrGachaGuildLimit)
	state.Guild.Code = "00000002"
	other := *owner
	other.Code = state.Guild.Code
	require.ErrorIs(t, applyGuildActivity(state, &other, claim, receipt, now), ErrGachaGuildLimit)
	require.NoError(t, syncGuildActivity(state, now.AddDate(0, 0, 1)))
	assert.Empty(t, state.GuildProgress.Activity.Progress)
	assert.Empty(t, state.GuildProgress.Activity.Claimed)
	assert.Equal(t, coins+45, state.GuildProgress.Coins)
}

func TestGuildWeeklyMissionXPAwardsOnceAndMaterialClaimsAreAtomic(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	before := owner.XP
	for i := 0; i < 21; i++ {
		require.NoError(t, recordGuildSharedActivity(state, owner, "supply", 1, now))
	}
	assert.Equal(t, before+800, owner.XP)
	assert.Equal(t, 20, owner.Missions.Progress["supply"])
	id := "supply"
	intent := GachaActionIntent{Action: "guild_mission_claim", ItemID: &id}
	state.Mats["training_ink"] = gachaMaxResource
	coins := state.GuildProgress.Coins
	require.ErrorIs(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now), ErrGachaCapacity)
	assert.Zero(t, state.GuildProgress.Activity.MissionClaims)
	assert.Equal(t, coins, state.GuildProgress.Coins)
	state.Mats["training_ink"] -= 20
	require.NoError(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now))
	assert.Equal(t, gachaMaxResource, state.Mats["training_ink"])
	assert.Equal(t, coins+150, state.GuildProgress.Coins)
	assert.Equal(t, before+800, owner.XP, "personal claims never repeat shared XP")
	require.ErrorIs(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now), ErrGachaGuildLimit)
	state.Guild.Code = "00000002"
	other := *owner
	other.Code = state.Guild.Code
	require.NoError(t, recordGuildSharedActivity(state, &other, "checkin", 1, now))
	require.ErrorIs(t, applyGuildActivity(state, &other, intent, &GachaActionResult{}, now), ErrGachaGuildLimit)
	require.NoError(t, syncGuildActivity(state, now.AddDate(0, 0, 7)))
	assert.Zero(t, state.GuildProgress.Activity.MissionClaims)
	assert.Empty(t, state.GuildProgress.Activity.Contributions)
	assert.Equal(t, coins+150, state.GuildProgress.Coins)
}

func TestGuildActivityDoesNotCountOutsideMembershipAndRejectsForgedIntents(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	state.Guild = nil
	require.NoError(t, recordGuildPersonalActivity(state, "sortie", now))
	assert.Nil(t, state.GuildProgress.Activity)
	state.Guild = &GachaGuildState{Code: owner.Code, LeaderID: owner.LeaderID}
	require.NoError(t, recordGuildTrainingAction(state, "squad", now))
	assert.Nil(t, state.GuildProgress.Activity)
	require.NoError(t, recordGuildTrainingAction(state, "gear_upgrade", now))
	assert.Equal(t, 1, state.GuildProgress.Activity.Progress["training"])
	count := 9
	require.ErrorIs(t, validateGuildActivityIntent(GachaActionIntent{Action: "guild_checkin", Count: &count}), ErrGachaIntent)
	id := "unknown"
	require.ErrorIs(t, validateGuildActivityIntent(GachaActionIntent{Action: "guild_activity_claim", ItemID: &id}), ErrGachaIntent)
	state.GuildProgress.Activity.Progress["sortie"] = 4
	require.ErrorIs(t, syncGuildActivity(state, now), ErrGachaRunState)
}

func TestGuildCheckinIsImmediateDoesNotAdvanceActiveMissionAndKeepsOldMail(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	require.NoError(t, sendGachaMail(state, "old-gift", "旧礼包", "", map[string]int{"gold": 5}, 0, now))
	state.GuildProgress.Coins = gachaMaxResource
	intent := GachaActionIntent{Action: "guild_checkin"}
	require.ErrorIs(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now), ErrGachaCapacity)
	assert.False(t, state.GuildProgress.Activity.Claimed["checkin"])
	state.GuildProgress.Coins -= 20
	require.NoError(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now))
	assert.Equal(t, gachaMaxResource, state.GuildProgress.Coins)
	assert.Equal(t, 1, state.GuildProgress.Activity.Contributions[owner.Code])
	assert.Zero(t, owner.Missions.Progress["active"])
	require.Len(t, state.Mailbox.Messages, 1)
	assert.False(t, state.Mailbox.Messages[0].Claimed)
	require.ErrorIs(t, applyGuildActivity(state, owner, intent, &GachaActionResult{}, now), ErrGachaGuildLimit)
}

func TestGuildWarSignupContributesOncePerEditionAcrossResetsAndGuilds(t *testing.T) {
	sunday := time.Date(2026, 11, 29, 23, 50, 0, 0, gameZone)
	state, owner := guildTestState(sunday)
	receipt := &GachaActionResult{}
	require.NoError(t, recordGuildWarSignup(state, receipt, sunday))
	require.NoError(t, recordGuildWarSignup(state, receipt, sunday))
	require.Len(t, receipt.Drops, 1)
	view := guildActivityView(state, owner, sunday)
	require.Equal(t, 2, view.Contribution)
	require.True(t, view.War.Rewarded)
	require.Equal(t, "2026-11-30", view.War.Edition)
	monday := sunday.Add(time.Hour)
	state.Guild.Code = "00000003"
	require.NoError(t, recordGuildWarSignup(state, receipt, monday))
	require.Len(t, receipt.Drops, 1)
	require.Empty(t, state.GuildProgress.Activity.Contributions)
	next := guildWarNextStart(monday)
	require.NoError(t, recordGuildWarSignup(state, receipt, next))
	require.Len(t, receipt.Drops, 2)
	require.Equal(t, 2, state.GuildProgress.Activity.Contributions[state.Guild.Code])
	require.Equal(t, "2026-12-07", state.GuildProgress.Activity.WarReward)
}

func TestGuildTreeTiersAndDailyEligibility(t *testing.T) {
	now := time.Date(2026, 11, 29, 23, 59, 0, 0, gameZone)
	state, owner := guildTestState(now)
	owner.XP = guildLevelXP[1]
	id, count := "dew", 2
	require.NoError(t, validateGachaGuildIntent(GachaActionIntent{Action: "guild_water", ItemID: &id}))
	require.ErrorIs(t, validateGachaGuildIntent(GachaActionIntent{Action: "guild_water", ItemID: &id, Count: &count}), ErrGachaIntent)
	id = "forged"
	require.ErrorIs(t, validateGachaGuildIntent(GachaActionIntent{Action: "guild_water", ItemID: &id}), ErrGachaIntent)
	require.False(t, guildTreeView(state, owner).Unlocked)
	require.ErrorIs(t, applyGuildWater(state, owner, "dew", &GachaActionResult{}, now), ErrGachaGuildLimit)
	owner.XP = guildLevelXP[2]
	state.Gold = 199
	require.ErrorIs(t, applyGuildWater(state, owner, "dew", &GachaActionResult{}, now), ErrGachaFunds)
	require.Equal(t, 199, state.Gold)
	require.False(t, state.Daily.GuildWatered)
	require.Zero(t, fleetScore(owner))
	for i, rule := range guildWaterTiers {
		state, owner = guildTestState(now)
		owner.XP = guildLevelXP[2]
		state.Gold = rule.Gold
		view := guildTreeView(state, owner)
		require.True(t, view.Unlocked)
		require.True(t, view.Tiers[i].Eligible)
		require.Equal(t, 100*(i+1), view.Tiers[i].BonusBP)
		owner.XP = guildLevelXP[9]
		require.NoError(t, applyGuildWater(state, owner, rule.ID, &GachaActionResult{}, now))
		require.Equal(t, rule.BonusBP+140, state.Daily.GuildTreeBP)
		require.Zero(t, state.Gold)
		require.Equal(t, 2*(i+1), fleetScore(owner))
		require.Equal(t, i+1, guildActivityView(state, owner, now).Contribution)
		require.ErrorIs(t, applyGuildWater(state, owner, "rain", &GachaActionResult{}, now), ErrGachaGuildLimit)
		next := now.Add(time.Minute)
		regenGachaState(state, next)
		resetGuildBoss(owner, next)
		require.Zero(t, fleetScore(owner))
		require.Zero(t, state.Daily.GuildTreeBP)
		require.False(t, state.Daily.GuildWatered)
	}
}

func TestGuildTreeStatsApplyToBothChannelsAndFreezeWithSquad(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	before, err := gachaSquadUnits(state, "ally", "a")
	require.NoError(t, err)
	power, err := GachaSquadPower(state)
	require.NoError(t, err)
	require.NoError(t, applyGuildWater(state, owner, "rain", &GachaActionResult{}, now))
	boosted, err := GachaSquadPower(state)
	require.NoError(t, err)
	require.Greater(t, boosted, power)
	raw, err := common.Marshal(adventureDefense(state))
	require.NoError(t, err)
	var defense GachaAdventureDefense
	require.NoError(t, common.Unmarshal(raw, &defense))
	require.Equal(t, state.Daily.GuildTreeBP, defense.GuildTreeBP)
	after, err := gachaSquadUnits(defense.state(), "ally", "a")
	require.NoError(t, err)
	for i, card := range after {
		base := before[i]
		require.Greater(t, card.MaxHP, base.MaxHP)
		require.Greater(t, card.Atk, base.Atk)
		require.Greater(t, card.SpAtk, base.SpAtk)
		require.Greater(t, card.Def, base.Def)
		require.Greater(t, card.SpDef, base.SpDef)
		require.Equal(t, base.Spd, card.Spd)
	}
	require.NoError(t, applyGuildKick(owner, 1, 2, state))
	require.True(t, state.Daily.GuildWatered)
	require.Zero(t, state.Daily.GuildTreeBP)
	afterKick, err := GachaSquadPower(state)
	require.NoError(t, err)
	require.Equal(t, power, afterKick)
	frozen, err := GachaSquadPower(defense.state())
	require.NoError(t, err)
	require.Equal(t, boosted, frozen)
}

func TestGuildTreeLadderDefenseExpiresForOfflineAndDepartedPlayers(t *testing.T) {
	now := time.Date(2026, 11, 27, 23, 59, 0, 0, gameZone)
	state, owner := guildTestState(now)
	base, err := GachaSquadPower(state)
	require.NoError(t, err)
	require.NoError(t, applyGuildWater(state, owner, "rain", &GachaActionResult{}, now))
	entry := GachaLadderEntry{ID: 2}
	require.NoError(t, gachaLadderDefense(&entry, state))
	require.Greater(t, entry.Power, base)
	member := gachaGuildMembership{Code: owner.Code, LeaderID: owner.LeaderID, TreeBP: state.Daily.GuildTreeBP}
	active, err := ladderDefenseAt(&entry, member, now)
	require.NoError(t, err)
	require.Equal(t, state.Daily.GuildTreeBP, active.Daily.GuildTreeBP)
	for _, scenario := range []struct {
		time   time.Time
		member gachaGuildMembership
	}{
		{now.Add(time.Minute), member},
		{now, gachaGuildMembership{}},
		{now, gachaGuildMembership{Code: owner.Code}},
	} {
		view := entry
		defense, err := ladderDefenseAt(&view, scenario.member, scenario.time)
		require.NoError(t, err)
		require.Zero(t, defense.Daily.GuildTreeBP)
		require.Equal(t, base, view.Power)
		require.Equal(t, entry.Defense, view.Defense)
	}
}
