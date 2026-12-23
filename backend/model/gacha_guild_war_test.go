package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestGuildWarMondayBoundaryAndSeeds(t *testing.T) {
	start := time.Date(2026, 12, 7, 20, 0, 0, 0, gameZone)
	require.Equal(t, start, guildWarNextStart(start.Add(-time.Millisecond)))
	require.Equal(t, start.AddDate(0, 0, 7), guildWarNextStart(start))
	require.Equal(t, start, guildWarNextStart(start.Add(-6*24*time.Hour)))
	require.Equal(t, []int{1, 8, 4, 5, 2, 7, 3, 6}, guildWarSeedPositions(8))
	for size := 1; size <= 1024; size *= 2 {
		seen := map[int]bool{}
		for _, seed := range guildWarSeedPositions(size) {
			require.GreaterOrEqual(t, seed, 1)
			require.LessOrEqual(t, seed, size)
			require.False(t, seen[seed])
			seen[seed] = true
		}
		require.Len(t, seen, size)
	}
}

func TestGuildWarCardStatsUseActualStoredEvents(t *testing.T) {
	report := &GachaBattleReport{
		Allies: []GachaBattleUnit{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a"}, GirlID: "c01", Name: "left"}},
		Waves:  [][]GachaBattleUnit{{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "e"}, GirlID: "c01", Name: "right"}}},
		Events: []GachaBattleEvent{
			{Kind: "action", Src: "a", Skill: true, Targets: []GachaBattleTarget{{UID: "e", Damage: 40, Absorbed: 10, SelfHeal: 7, Reflected: 3}}},
			{Kind: "action", Src: "e", Skill: true, Targets: []GachaBattleTarget{{UID: "e", Heal: 12, Shield: 9}}},
			{Kind: "ailment", Src: "a", Targets: []GachaBattleTarget{{UID: "a", Damage: 5}}},
			{Kind: "aura", Src: "a", Targets: []GachaBattleTarget{{UID: "a", Damage: 99, Cost: true}, {UID: "a", Rescued: true, HPSet: 30}}},
			{Kind: "action", Src: "a", Skill: true, Skipped: true},
		},
	}
	stats := guildWarCombatStats(report)
	require.Equal(t, int64(50), stats.Cards[0][0].Damage)
	require.Equal(t, int64(7), stats.Cards[0][0].Healing)
	require.Equal(t, int64(8), stats.Cards[0][0].Taken)
	require.Equal(t, 1, stats.Cards[0][0].Casts)
	require.Equal(t, int64(3), stats.Cards[1][0].Damage)
	require.Equal(t, int64(12), stats.Cards[1][0].Healing)
	require.Equal(t, int64(9), stats.Cards[1][0].Shielding)
	require.Equal(t, int64(40), stats.Cards[1][0].Taken)
	require.Equal(t, int64(10), stats.Cards[1][0].Absorbed)
	require.Equal(t, [2]int64{0, 5}, stats.Unattributed)
	member := guildWarMember{CombatVersion: 1, Team: GachaAdventureDefense{Squad: []string{"c01"}}}
	guildWarAccumulateStats(&member, stats.Cards[0])
	guildWarAccumulateStats(&member, stats.Cards[0])
	require.Equal(t, int64(100), member.Combat["c01"].Damage)
	raw, err := common.Marshal(guildWarCheckpoint{Left: []guildWarMember{member}})
	require.NoError(t, err)
	views, err := guildWarMatchStats(GachaDocument(raw))
	require.NoError(t, err)
	require.True(t, views[0].Roster[0].CombatComplete)
	require.Equal(t, int64(14), views[0].Roster[0].Combat[0].Healing)
}

func TestGuildWarReportStatsPreserveTimeoutHealthAndExcludeSelfCosts(t *testing.T) {
	c := guildWarCheckpoint{MaxHP: [2]int64{300, 100}, Damage: [2]int64{65, 50}, Left: []guildWarMember{
		{ID: 1, Name: "alive", Team: GachaAdventureDefense{Squad: []string{"c01"}}, Health: map[string]GachaAdventureHealth{"c01": {HP: 50, MaxHP: 100}}},
		{ID: 2, Name: "timeout", Out: "超时淘汰", Team: GachaAdventureDefense{Squad: []string{"c02"}}, Health: map[string]GachaAdventureHealth{"c02": {HP: 10, MaxHP: 100}}},
		{ID: 3, Name: "dead", Out: "阵亡", Team: GachaAdventureDefense{Squad: []string{"c03"}}, Health: map[string]GachaAdventureHealth{"c03": {HP: 0, MaxHP: 100}}},
	}}
	raw, err := common.Marshal(c)
	require.NoError(t, err)
	stats, err := guildWarMatchStats(GachaDocument(raw))
	require.NoError(t, err)
	require.Equal(t, 1, stats[0].Active)
	require.Equal(t, 1, stats[0].Fallen)
	require.Equal(t, 1, stats[0].Eliminated)
	require.Equal(t, int64(60), stats[0].HP)
	require.True(t, stats[0].HealthComplete)
	require.Equal(t, 10, stats[0].Roster[1].Health[0].HP)
	r := &GachaBattleReport{Allies: []GachaBattleUnit{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a"}}}, Waves: [][]GachaBattleUnit{{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "e"}}}}, Events: []GachaBattleEvent{{Targets: []GachaBattleTarget{{UID: "a", Damage: 50}, {UID: "a", Damage: 90, Cost: true}, {UID: "e", Damage: 60, Absorbed: 5}}}}}
	require.Equal(t, [2]int64{65, 50}, guildWarEffectiveDamage(r))
}

func TestGuildWarIslandRationalAccrualAndExpiry(t *testing.T) {
	start := time.Date(2026, 12, 7, 20, 0, 0, 0, gameZone)
	i := GachaGuildWarIsland{StartAt: start.UnixMilli(), EndAt: start.Add(168 * time.Hour).UnixMilli(), Numerator: 19, Denominator: 7, Hourly: GachaDocument(`{"gold":1000,"gem_xp_1":2}`), Claimed: GachaDocument(`{}`)}
	claimed := map[string]int{}
	for elapsed := time.Second; elapsed <= 168*time.Hour; elapsed += 7919 * time.Second {
		_, _, available, err := guildWarIslandAmounts(&i, start.Add(elapsed))
		require.NoError(t, err)
		for id, n := range available {
			claimed[id] += n
		}
		raw, err := common.Marshal(claimed)
		require.NoError(t, err)
		i.Claimed = GachaDocument(raw)
	}
	_, _, available, err := guildWarIslandAmounts(&i, start.Add(300*time.Hour))
	require.NoError(t, err)
	require.Equal(t, 456000, claimed["gold"]+available["gold"])
	require.Equal(t, 912, claimed["gem_xp_1"]+available["gem_xp_1"])
	i.Claimed = GachaDocument(`{}`)
	_, _, before, err := guildWarIslandAmounts(&i, start.Add(-time.Second))
	require.NoError(t, err)
	require.Zero(t, before["gold"])
	i.Denominator = 0
	_, _, _, err = guildWarIslandAmounts(&i, start)
	require.Error(t, err)
}

func TestGuildWarDailyProductionPreservesFractionsAndAllThreeStones(t *testing.T) {
	start := time.Date(2026, 12, 7, 20, 0, 0, 0, gameZone)
	raw, err := common.Marshal(guildWarProduction{PeriodSeconds: 86400, RankScale: 3, Amounts: map[string]int{"gold": 20000, "gem_xp_1": 20, "chip_xp_1": 20, "curio_xp_1": 20, "gear_material_box": 20}})
	require.NoError(t, err)
	for _, factor := range []int64{1, 2, 3} {
		i := GachaGuildWarIsland{StartAt: start.UnixMilli(), EndAt: start.Add(168 * time.Hour).UnixMilli(), Numerator: factor, Denominator: 1, Hourly: GachaDocument(raw), Claimed: GachaDocument(`{}`)}
		_, _, daily, err := guildWarIslandAmounts(&i, start.Add(24*time.Hour))
		require.NoError(t, err)
		require.Equal(t, int(20000*factor/3), daily["gold"])
		for _, id := range []string{"gem_xp_1", "chip_xp_1", "curio_xp_1", "gear_material_box"} {
			require.Equal(t, int(20*factor/3), daily[id])
		}
		claimed := map[string]int{}
		for hour := 1; hour <= 168; hour++ {
			_, _, available, err := guildWarIslandAmounts(&i, start.Add(time.Duration(hour)*time.Hour))
			require.NoError(t, err)
			for id, count := range available {
				claimed[id] += count
			}
			stock, err := common.Marshal(claimed)
			require.NoError(t, err)
			i.Claimed = GachaDocument(stock)
		}
		require.Equal(t, int(140000*factor/3), claimed["gold"])
		for _, id := range []string{"gem_xp_1", "chip_xp_1", "curio_xp_1", "gear_material_box"} {
			require.Equal(t, int(140*factor/3), claimed[id])
		}
		_, _, expired, err := guildWarIslandAmounts(&i, start.Add(200*time.Hour))
		require.NoError(t, err)
		for _, count := range expired {
			require.Zero(t, count)
		}
	}
}

func TestGuildWarRegistrationPowerUsesOwnersSavedTeam(t *testing.T) {
	s, _ := dispatchTestState(t)
	s.Squad = []string{"c01", "c08"}
	team := adventureDefense(s)
	want, err := GachaSquadPower(team.state())
	require.NoError(t, err)
	require.Positive(t, want)
	raw, err := common.Marshal(team)
	require.NoError(t, err)
	e := GachaGuildWarEntry{UserID: 7, Status: "open", Team: GachaDocument(raw)}
	s.Squad = []string{"c08"}
	me, err := publicGuildWarEntry(e, 7)
	require.NoError(t, err)
	require.Equal(t, want, me.Power)
	peer, err := publicGuildWarEntry(e, 8)
	require.NoError(t, err)
	require.Zero(t, peer.Power)
	e.Status = "cancelled"
	cancelled, err := publicGuildWarEntry(e, 7)
	require.NoError(t, err)
	require.Zero(t, cancelled.Power)
}

func TestGuildWarCarriesDeathAndHealthButResetsOpeningRage(t *testing.T) {
	s, _ := dispatchTestState(t)
	s.Squad = []string{"c01", "c08"}
	team := adventureDefense(s)
	units, err := gachaSquadUnits(team.state(), "ally", "a")
	require.NoError(t, err)
	health := recordAdventureHealth(units, nil)
	first := health["c01"]
	first.HP = 0
	first.Rage = 99
	health["c01"] = first
	second := health["c08"]
	second.HP = max(1, second.MaxHP/3)
	second.Rage = 99
	health["c08"] = second
	carry, err := guildWarCarry(&team, health)
	require.NoError(t, err)
	for _, u := range units {
		require.Equal(t, u.Rage, carry[u.GirlID].Rage)
	}
	require.Zero(t, carry["c01"].HP)
	require.Equal(t, second.HP, carry["c08"].HP)
	require.Equal(t, 99, health["c08"].Rage)
	other := adventureDefense(s)
	bout, _, _, err := fightGachaCompetition(&team, &other, carry, nil, dispatchRNG(729))
	require.NoError(t, err)
	require.Zero(t, bout.Report.Allies[0].HP)
	require.False(t, bout.Report.Allies[0].Alive)
	require.Equal(t, second.HP, bout.Report.Allies[1].HP)
	fresh, err := gachaSquadUnits(team.state(), "ally", "a")
	require.NoError(t, err)
	require.Equal(t, fresh[0].MaxHP, fresh[0].HP)
	require.Equal(t, "超时淘汰", guildWarOutcome(health, true))
	require.Equal(t, "阵亡", guildWarOutcome(map[string]GachaAdventureHealth{"c01": {HP: 0}}, false))
}

func TestGuildWarRankedDailyIsland(t *testing.T) {
	start := time.Now()
	daily := []map[string]int{
		{"gold": 30000, "gem_xp_3": 24, "chip_xp_3": 24, "curio_xp_3": 24, "gear_material_box": 24, "effort_advanced": 12, "potential_xp_2": 16},
		{"gold": 24000, "gem_xp_2": 20, "chip_xp_2": 20, "curio_xp_2": 20, "gear_material_box": 20, "effort_advanced": 10, "potential_xp_1": 14},
		{"gold": 19000, "gem_xp_1": 16, "chip_xp_1": 16, "curio_xp_1": 16, "gear_material_box": 16, "effort_advanced": 8, "potential_xp_1": 12},
		{"gold": 16000, "gem_xp_1": 14, "chip_xp_1": 14, "curio_xp_1": 14, "gear_material_box": 14, "effort_stone": 10, "potential_xp_1": 10},
		{"gold": 12000, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10, "gear_material_box": 10, "effort_stone": 7, "potential_xp_1": 7},
		{"gold": 8000, "gem_xp_1": 7, "chip_xp_1": 7, "curio_xp_1": 7, "gear_material_box": 7, "effort_stone": 5, "potential_xp_1": 5},
	}
	for idx, row := range daily {
		raw, num, den, err := guildWarRankedProduction().island(idx+1, len(daily))
		require.NoError(t, err)
		island := GachaGuildWarIsland{StartAt: start.UnixMilli(), EndAt: start.Add(168 * time.Hour).UnixMilli(), Numerator: num, Denominator: den, Hourly: raw, Claimed: GachaDocument("{}")}
		_, _, amounts, err := guildWarIslandAmounts(&island, start.Add(24*time.Hour))
		require.NoError(t, err)
		require.Equal(t, row, amounts)
		if idx < 4 {
			require.Equal(t, row, guildWarRewardPreview()[idx])
		}
	}
}
