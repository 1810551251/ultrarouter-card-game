package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestDualWingsRejectsPreviousWeekEvenWhenRevisionMatches(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	s.Cleared["s6"] = true
	d := s.Progression.DualWings
	d.Revision = 7
	ids := []string{"c01", "c02", "c03", "c04", "c05", "c06"}
	choice, next := "bronze:"+d.Candidates[0]+":single", "c07"
	previous := gachaWeekKey(now.AddDate(0, 0, -7))
	prepare, replace := previous+":3", previous+":c04"
	revision := d.Revision
	before, err := common.Marshal(s)
	require.NoError(t, err)
	for _, in := range []GachaActionIntent{
		{Action: "dual_prepare", Count: &revision, ItemID: &prepare, Choice: &choice, Squad: &ids},
		{Action: "dual_replace", Count: &revision, ItemID: &replace, GirlID: &next},
		{Action: "dual_fight", Count: &revision, ItemID: &previous},
	} {
		t.Run(in.Action, func(t *testing.T) {
			out := &GachaActionResult{}
			require.ErrorIs(t, applyDualWings(s, in, out, now), ErrGachaConfigVersion)
			after, err := common.Marshal(s)
			require.NoError(t, err)
			require.Equal(t, string(before), string(after))
			require.Empty(t, out.Drops)
			require.Nil(t, out.ActivityBattle)
		})
	}
}

func TestDualWingsRejectsUndatedAndMalformedPendingIntents(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	d := s.Progression.DualWings
	ids := []string{"c01", "c02", "c03", "c04", "c05", "c06"}
	choice, next, revision := "bronze:"+d.Candidates[0]+":single", "c07", d.Revision
	for _, item := range []string{"3", "c04", d.Week + ":", d.Week + ":3:extra", "2026-W99:3"} {
		t.Run(item, func(t *testing.T) {
			for _, in := range []GachaActionIntent{
				{Action: "dual_prepare", Count: &revision, ItemID: &item, Choice: &choice, Squad: &ids},
				{Action: "dual_replace", Count: &revision, ItemID: &item, GirlID: &next},
			} {
				require.ErrorIs(t, applyDualWings(s, in, &GachaActionResult{}, now), ErrGachaIntent)
			}
		})
	}
}

func TestDualWingsLocksCompleteTeamsAndRejectsStaleIntents(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	s.Cleared["s6"] = true
	ids := []string{"c01", "c02", "c03", "c04", "c05", "c06"}
	for _, id := range ids {
		s.Girls[id] = &GachaOwnedGirl{Star: 3, Level: 40, Gems: newGachaGemSlots()}
	}
	d := s.Progression.DualWings
	revision, split, choice := d.Revision, d.Week+":3", "bronze:"+d.Candidates[0]+":single"
	in := GachaActionIntent{Action: "dual_prepare", Count: &revision, ItemID: &split, Choice: &choice, Squad: &ids}
	require.NoError(t, applyDualWings(s, in, &GachaActionResult{}, now))
	s.Girls["c01"].Level = 55
	require.Equal(t, 40, d.Teams[0].Girls["c01"].Level)
	require.ErrorIs(t, applyDualWings(s, in, &GachaActionResult{}, now), ErrGachaConfigVersion)
	d.Phase = 1
	old, next := d.Week+":c04", "c07"
	s.Girls[next] = &GachaOwnedGirl{Star: 3, Level: 41, Gems: newGachaGemSlots()}
	revision = d.Revision
	in = GachaActionIntent{Action: "dual_replace", Count: &revision, ItemID: &old, GirlID: &next}
	require.NoError(t, applyDualWings(s, in, &GachaActionResult{}, now))
	require.Equal(t, []string{"c07", "c05", "c06"}, d.Teams[1].Squad)
	require.True(t, d.SwapUsed)
	revision = d.Revision
	require.ErrorIs(t, applyDualWings(s, in, &GachaActionResult{}, now), ErrGachaProgressionLimit)
	d.ReadyAt = now.Add(time.Second).UnixMilli()
	require.Error(t, applyDualWings(s, in, &GachaActionResult{}, now))
}

func TestDualWingsReplacementKeepsOnlyOriginalMembersOnFrozenTalents(test *testing.T) {
	for _, path := range []string{"power", "nova"} {
		test.Run(path, func(test *testing.T) {
			state, now := dispatchTestState(test)
			state.ProgressionRules = DefaultGachaProgressionConfig()
			require.NoError(test, normalizeGachaProgression(state, now, state.ProgressionRules))
			wings := state.Progression.DualWings
			first := battleTestState([]string{"c07", "c02", "c03"}, 40, 3)
			second := battleTestState([]string{"c04", "c05", "c06"}, 40, 3)
			second.Girls["c05"].Talent = "power"
			second.previousTalent = true
			wings.Teams = []GachaAdventureDefense{adventureDefense(first), adventureDefense(second)}
			wings.Phase, wings.Rules, wings.Mechanic = 1, &gachaDualTiers[0], wings.Candidates[0]
			outgoing, incoming, revision := wings.Week+":c04", "c01", wings.Revision
			card := roleNodeTestState(incoming).Girls[incoming]
			card.Talent = path
			if path == "nova" {
				card.TalentNodes = make([]int, 30)
				card.TalentNodes[0] = 5
			}
			state.Girls[incoming] = card
			intent := GachaActionIntent{Action: "dual_replace", Count: &revision, ItemID: &outgoing, GirlID: &incoming}
			require.NoError(test, applyDualWings(state, intent, &GachaActionResult{}, now))
			raw, err := common.Marshal(wings.Teams[1])
			require.NoError(test, err)
			var saved GachaAdventureDefense
			require.NoError(test, common.Unmarshal(raw, &saved))
			frozen := saved.state()
			units, err := gachaSquadUnits(frozen, "ally", "a")
			require.NoError(test, err)
			modern := *frozen
			modern.previousTalent = false
			current, err := gachaSquadUnits(&modern, "ally", "a")
			require.NoError(test, err)
			require.Equal(test, current[0].skillBoost, units[0].skillBoost)
			require.InDelta(test, current[1].skillBoost+.05*frozen.starFactors("c05", frozen.Girls["c05"]).B, units[1].skillBoost, 1e-9)
			if path == "nova" {
				require.Equal(test, gachaRoleBonus{"atk": 800}, frozen.roleAwakeningBonus(0))
			} else {
				require.Empty(test, frozen.roleAwakeningBonus(0))
			}
		})
	}
}

func TestDualWingsRewardCeilingsAndOldSettlement(t *testing.T) {
	d := &GachaDualWings{Rounds: 2, CleanWins: 2, Intel: 3, Double: true}
	gold, dust := dualWingsReward(d, gachaDualTiers[2])
	require.Equal(t, 2530, gold)
	require.Equal(t, 38, dust)
	require.Equal(t, 100, d.Score)
	require.Equal(t, "S", d.Grade)
	d = &GachaDualWings{Rounds: 28, CleanWins: 1, Intel: 0}
	gold, dust = dualWingsReward(d, gachaDualTiers[1])
	require.Equal(t, 1500, gold)
	require.Equal(t, 20, dust)
	require.Equal(t, "B", d.Grade)
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	s.Progression.Dual.Cleared = true
	require.NoError(t, syncDualWings(s, now))
	require.Equal(t, 20, s.Progression.DualWings.DustPaid)
	require.NoError(t, syncDualWings(s, now.AddDate(0, 0, 7)))
	require.Zero(t, s.Progression.DualWings.DustPaid)
}

func TestDualWingsGoalsUseActualPoisonAndDeathOrder(t *testing.T) {
	r := &GachaBattleReport{Rounds: 4, AliveN: 0, TotalN: 1, Allies: []GachaBattleUnit{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a0"}, MaxHP: 100}}, Events: []GachaBattleEvent{
		{Kind: "action", Wave: 0, Round: 1, Units: []GachaBattleSnapshot{{UID: "a0", Alive: false, PoisonLayers: 4}}},
		{Kind: "action", Wave: 0, Round: 2, Src: "a0", Skill: true, Units: []GachaBattleSnapshot{{UID: "a0", Alive: false}}},
	}}
	goals, will := dualFirstGoals(r, "venom", 10)
	require.Equal(t, []string{"速攻"}, goals)
	require.Zero(t, will)
	r.Events[0].Src, r.Events[0].Skill = "a0", true
	_, will = dualFirstGoals(r, "venom", 10)
	require.Equal(t, 1, will)
	r.Events = append(r.Events, GachaBattleEvent{Wave: 0, Round: 4, Units: []GachaBattleSnapshot{{UID: "e0", Alive: false}}})
	goals, _ = dualFirstGoals(r, "silence", 10)
	require.Contains(t, goals, "破机制")
	goals, _ = dualFirstGoals(r, "regrowth", 10)
	require.NotContains(t, goals, "破机制")
}

func TestDualWingsMechanicsStackAndSourcesDoNotReturn(t *testing.T) {
	b := &gachaCombat{mechanic: "regrowth", dual: &gachaDualCombat{Strength: .5, Extra: "venom"}, waves: [][]*gachaCombatUnit{{{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{Alive: true}}}}}}
	require.Equal(t, .5, b.dualMechanicStrength("regrowth"))
	require.Equal(t, .35, b.dualMechanicStrength("venom"))
	require.Zero(t, b.dualMechanicStrength("barrier"))
	require.True(t, b.dualSourceAlive())
	b.waves[0][0].Alive = false
	require.False(t, b.dualSourceAlive())
	b.dual = nil
	require.Equal(t, 1.0, b.dualMechanicStrength("regrowth"))
	require.True(t, b.dualSourceAlive())
}
