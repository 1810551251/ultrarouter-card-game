package model

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestStarShardCostsFollowTargetStar(t *testing.T) {
	// Targets 2 through 12. A higher starting star skips the earlier prices.
	prices := map[string][]int{
		"B":   {23, 30, 39, 51, 66, 86, 111, 145, 188, 245, 318},
		"A":   {31, 40, 52, 68, 88, 114, 149, 193, 251, 326, 424},
		"R":   {38, 50, 65, 85, 110, 143, 186, 241, 314, 408, 530},
		"S":   {46, 60, 78, 101, 132, 171, 223, 290, 376, 489, 636},
		"SR":  {54, 70, 91, 118, 154, 200, 260, 338, 439, 571, 742},
		"SSR": {62, 80, 104, 135, 176, 228, 297, 386, 502, 653, 848},
	}
	for i := range gachaCatalog.Girls {
		girl := &gachaCatalog.Girls[i]
		base := gachaInitialStars(girl)
		require.Zero(t, gachaStarShardCost(girl, base), girl.ID)
		for star := base + 1; star <= gachaCatalog.Growth.StarMax; star++ {
			require.Equal(t, prices[girl.Rarity][star-2], gachaStarShardCost(girl, star), "%s -> %d", girl.ID, star)
		}
		require.Zero(t, gachaStarShardCost(girl, gachaCatalog.Growth.StarMax+1))
	}
	require.Equal(t, 20, legacyGachaStarShardCost(gachaGirl("c01"), 2))
	require.Equal(t, 40, legacyGachaStarShardCost(gachaGirl("c05"), 3))
	require.Equal(t, 240, legacyGachaStarShardCost(gachaGirl("xs039"), 6))
}

func TestStarGrowthUnlocksDifferentCardStats(t *testing.T) {
	state := battleTestState([]string{"c01", "c07", "c13", "c14", "xs039"}, 80, 5)
	for _, example := range []struct {
		id   string
		star int
		want GachaStats
	}{
		{"c01", 1, GachaStats{}}, {"c01", 2, GachaStats{SpAtk: 5}},
		{"c07", 4, GachaStats{HP: 6}}, {"c13", 3, GachaStats{Atk: 6}}, {"c14", 3, GachaStats{EHR: 5}},
		{"xs039", 7, GachaStats{SpAtk: 6, Spd: 3}},
	} {
		own := state.Girls[example.id]
		own.Star = example.star
		factors := state.starFactors(example.id, own)
		require.Equal(t, example.want, factors.Bonuses)
		require.Zero(t, factors.Effective)
		require.Equal(t, 1.0, factors.B)
	}
}

func TestStarGrowthV3TablesAndMilestones(t *testing.T) {
	for _, row := range []struct {
		star                  int
		omega, phi, effective float64
		tier                  int
	}{
		{5, .24, 1.192, 0, 0}, {6, .6, 1.72, 2.2, 1}, {9, 1.32, 2.56, 9.4, 2}, {12, 2.28, 4, 18.4, 3},
	} {
		f := historicalStarGrowth("SSR", row.star, 5, true)
		require.InDelta(t, row.omega, f.Omega, 1e-9)
		require.InDelta(t, row.phi, f.Radiance, 1e-9)
		require.InDelta(t, row.effective, f.Effective, 1e-9)
		require.Equal(t, row.tier, f.Tier)
	}
	f := historicalStarGrowth("SSR", 12, 5, true)
	require.InDelta(t, 2.824, f.B, 1e-9)
	require.InDelta(t, 4.42, f.Effort, 1e-9)
	require.InDelta(t, .43, f.Cost, 1e-9)
	require.InDelta(t, 1.45, f.Speed, 1e-9)
	require.InDelta(t, 14.8, historicalStarGrowth("B", 12, 1, true).Effective, 1e-9)
	require.Equal(t, historicalStarGrowth("B", 12, 1, true), historicalStarGrowth("R", 12, 1, true))
	require.Equal(t, 4, gachaStarBreakCost(8, f))
	require.Equal(t, 22, gachaStarEffortGain(5, f))
	sr := historicalStarGrowth("SR", 3, 3, true)
	require.Equal(t, 115, gachaStarEffortGain(100, sr))
	require.Equal(t, 116, gachaStarEffortGain(101, sr))
}

func TestStarGrowthIVCapsAndSetExceptions(t *testing.T) {
	f := historicalStarGrowth("SSR", 12, 5, true)
	own := &GachaOwnedGirl{Star: 12, Level: 150, IVValues: []int{60, 60, 60, 60, 60, 60}, Equipment: map[string]GachaEquipmentPiece{}}
	for _, slot := range gachaEquipment.Slots {
		own.Equipment[slot.ID] = GachaEquipmentPiece{Level: 1, Star: 5}
	}
	got := gachaStarPercentBonuses("c01", own, nil, f)
	gear := GachaStats{}
	addGachaEquipmentBonusesFor(&gear, "c01", own, true, true)
	want := 105 + float64(gear.Atk)
	for _, slot := range gachaEquipment.Slots {
		if slot.Stat == "atk" || slot.Stat == "signature" {
			want += float64(slot.PerStar*5) * (f.A - 1)
		}
	}
	require.InDelta(t, want, got["atk"], 1e-9, "set increment must retain its catalog value")
	values := gachaGemBonus{"atk": 10, "negative": -4, "token_cost": 5, "extra_action": 1, "cast_reset40": 1, "burn_layers": 2, "burn_duration": 3, "leech": 4}
	bonus := gachaStarBonus(values, f.B)
	require.InDelta(t, 10*f.B, bonus["atk"], 1e-9)
	for _, key := range []string{"negative", "token_cost", "extra_action", "cast_reset40", "burn_layers", "burn_duration"} {
		require.Equal(t, values[key], bonus[key], key)
	}
	curioCap(bonus, f)
	require.LessOrEqual(t, bonus["leech"], 39.0)
}

func TestStarGrowthLifeStealCapAppliesWithoutGemEffects(t *testing.T) {
	f := historicalStarGrowth("SSR", 12, 5, true)
	u := &gachaCombatUnit{starFactors: f, lifeSteal: .15 * f.B}
	require.InDelta(t, .39, (&gachaCombat{}).gemLifeSteal(u, false), 1e-9)
}

func TestStarGrowthPrimaryMultipliersAndFrozenV15(t *testing.T) {
	s := roleNodeTestState("c01")
	g, o := gachaGirl("c01"), s.Girls["c01"]
	o.Star = gachaInitialStars(g)
	o.IVValues = []int{31, 17, 0, 0, 0, 31}
	hp, atk, def := s.primaryGrowth(g, o, 100, 100, 100)
	require.InDelta(t, 112.4, hp, 1e-8)
	require.InDelta(t, 106.8, atk, 1e-8)
	require.Equal(t, 100.0, def)
	o.Star = 12
	hp, atk, def = s.primaryGrowth(g, o, 100, 100, 100)
	require.InDelta(t, 112.4*1.12, hp, 1e-8)
	require.InDelta(t, 106.8*1.12, atk, 1e-8)
	require.InDelta(t, 112.0, def, 1e-8)
	o.Talent = "nova"
	o.TalentNodes = make([]int, 15)
	for points := 0; points <= 35; points++ {
		if points > 0 {
			i := points - 1
			o.TalentNodes[i/7*3+i%7/3]++
		}
		require.InDelta(t, 1+.004*float64(points)+.012*float64(points/7), s.awakeningGrowth(o, s.roleAwakeningBonus(0)), 1e-8)
	}
	raw, err := common.Marshal(gachaFrozenRoster{s, 15})
	require.NoError(t, err)
	old, err := thawGachaRoster(GachaDocument(raw))
	require.NoError(t, err)
	before, err := gachaSquadUnits(old, "ally", "a")
	require.NoError(t, err)
	after, err := gachaSquadUnits(s, "ally", "a")
	require.NoError(t, err)
	require.Greater(t, after[0].Atk, before[0].Atk)
	require.Equal(t, after[0].Spd, before[0].Spd)
	raw, err = freezeGachaRoster(old)
	require.NoError(t, err)
	twice, err := thawGachaRoster(GachaDocument(raw))
	require.NoError(t, err)
	locked := adventureDefense(twice)
	require.Equal(t, 15, locked.PowerVersion)
	restored, err := gachaSquadUnits(locked.state(), "ally", "a")
	require.NoError(t, err)
	require.Equal(t, before[0].Atk, restored[0].Atk)
}

func TestStarGrowthPipelineBothChannelsAndHistoricalSnapshots(t *testing.T) {
	s := battleTestState([]string{"c01"}, 1, 12)
	o := s.Girls["c01"]
	o.Awakening = 3
	o.Training, o.Equipment, o.IVValues = nil, nil, nil
	u, err := gachaSquadUnits(s, "ally", "a")
	require.NoError(t, err)
	g := gachaGirl("c01")
	f := s.starFactors("c01", o)
	_, atk, _, _ := gachaBaseGrowth(g.Base, 0, f.Effective)
	// Bound equipment retains its level-zero base. Collection flats are last.
	gear := gachaEquipmentFlat("c01", o)
	_, baseCollection, _, _ := s.collection().stats("c01", o, 0, 0, 0, 0, f)
	want := math.Round((atk+float64(gear.Atk))*1.12 + baseCollection)
	require.Equal(t, int(want), u[0].Atk)
	require.Greater(t, u[0].SpAtk, 0)
	beforeSpecial := u[0].SpAtk
	o.IVValues = []int{0, 31, 0, 0, 0, 0}
	iv, err := gachaSquadUnits(s, "ally", "a")
	require.NoError(t, err)
	require.Greater(t, iv[0].Atk, u[0].Atk)
	require.Equal(t, beforeSpecial, iv[0].SpAtk, "physical IV cannot affect special attack")
	o.IVValues = []int{0, 0, 0, 31, 0, 0}
	iv, err = gachaSquadUnits(s, "ally", "a")
	require.NoError(t, err)
	require.Equal(t, u[0].Atk, iv[0].Atk)
	require.Greater(t, iv[0].SpAtk, beforeSpecial)
	row, err := u[0].runtimeRow()
	require.NoError(t, err)
	require.Equal(t, f.B, row["starGrowth"].(map[string]float64)["b"])
	raw, err := common.Marshal(gachaFrozenRoster{s, 10})
	require.NoError(t, err)
	old, err := thawGachaRoster(GachaDocument(raw))
	require.NoError(t, err)
	require.False(t, old.starGrowthEnabled())
	frozen := adventureDefense(s)
	require.True(t, frozen.state().starGrowthEnabled())
	frozen.StarGrowth = false
	require.False(t, frozen.state().starGrowthEnabled())
}

func TestStarGrowthResourceActionsAndEnemyParity(t *testing.T) {
	s := battleTestState([]string{"c01"}, 30, 12)
	s.Gold = 100000 * gachaGoldUnit
	s.Mats["training_ink"], s.Mats["break_seal"] = 10000, 1000
	o := s.Girls["c01"]
	f := s.starFactors("c01", o)
	before := s.Gold
	require.NoError(t, applyGachaTrainingAction(s, trainingTestIntent("card_breakthrough", ""), &GachaActionResult{}))
	require.Equal(t, gachaStarBreakCost(gachaTraining.BreakCost.GoldBase, f), before-s.Gold)
	for id := range gachaMigration.Monsters {
		old, _ := migrationEnemy(id, 0, 150, "")
		next, _ := migrationEnemy(id, 0, 150, "", true)
		require.Positive(t, next.MaxHP)
		require.Less(t, next.Atk, old.Atk)
		require.Less(t, next.SpAtk, old.SpAtk)
		break
	}
	// Book amplification happens before cap allocation; one last book is charged.
	s = newGachaState(time.Unix(1, 0))
	o = s.Girls["c01"]
	o.Star = 12
	s.Captain = &GachaCaptain{Level: 150}
	material := gachaTraining.Experience.Materials[0]
	s.Mats[material.ID] = 1
	id := "c01"
	out := &GachaActionResult{}
	require.NoError(t, applyGachaFeed(s, GachaActionIntent{GirlID: &id, Materials: map[string]int{material.ID: 1}}, out))
	require.Equal(t, int(float64(material.XP)*s.starFactors(id, o).Experience+1e-9), out.Feed.Experience)
	require.Equal(t, 1, out.Feed.Spent[material.ID])
}
