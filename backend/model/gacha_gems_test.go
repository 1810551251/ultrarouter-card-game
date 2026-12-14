package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func gemTestItem(t *testing.T, family, quality string) gachaArtifactKey {
	t.Helper()
	f := gachaGems.Families[family]
	i := gachaArtifactKey{Base: family, Family: family, Quality: quality, Level: 1, Rank: 1, Gem: &gachaGemIdentity{Tendency: f.Tendencies[0]}}
	require.NoError(t, rollGemSubs(&i, -1, func(n int) (int, error) { return 0, nil }))
	return i
}
func gemTestJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := common.Marshal(v)
	require.NoError(t, err)
	return string(b)
}
func TestGemRankRequiresMatchingCopiesAndNeverSpendsDust(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, slot := "c01", 1
	item := gemTestItem(t, "ruby", "red")
	item.Rank = 3
	key := item.id()
	s.Girls[id].Sockets = 1
	s.Girls[id].Gems[0] = key
	s.Mats["gem_dust"] = 0
	a := gemTestItem(t, "ruby", "red")
	a.Gem.Rolls = []string{"guard", "heal"}
	b := gemTestItem(t, "ruby", "red")
	b.Gem.Rolls = []string{"leech", "rage"}
	a.Level, a.Rank, a.XP = 20, 12, 15
	b.Level, b.Rank = 150, 60
	s.GemInventory[a.id()], s.GemInventory[b.id()] = 1, 1
	in := GachaActionIntent{Action: "gem2_rank", GirlID: &id, Count: &slot, ItemID: &key, Materials: map[string]int{a.id(): 1, b.id(): 1}}
	require.NoError(t, applyGachaGemAction(s, in, &GachaActionResult{}))
	next, ok := parseGachaGemKey(s.Girls[id].Gems[0])
	require.True(t, ok)
	require.Equal(t, 4, next.Rank)
	require.Equal(t, item.Gem, next.Gem)
	require.Zero(t, s.Mats["gem_dust"])
	require.Zero(t, s.GemInventory[a.id()])
	require.Zero(t, s.GemInventory[b.id()])
}
func TestGemRankRejectsInvalidOrMissingCopiesAtomically(t *testing.T) {
	for _, scenario := range []string{"dust_only", "wrong_family", "wrong_quality", "wrong_tendency", "short", "overpay", "worn_only", "stale_slot", "max_rank"} {
		t.Run(scenario, func(t *testing.T) {
			s, _ := dispatchTestState(t)
			id, slot := "c01", 1
			item := gemTestItem(t, "ruby", "red")
			item.Rank = 3
			copy := gemTestItem(t, "ruby", "red")
			count := 2
			switch scenario {
			case "wrong_family":
				copy = gemTestItem(t, "jade", "red")
			case "wrong_quality":
				copy = gemTestItem(t, "ruby", "gold")
			case "wrong_tendency":
				copy.Gem.Tendency = "keen"
			case "overpay":
				count = 3
			case "max_rank":
				item.Rank = 60
			}
			key := item.id()
			s.Girls[id].Sockets = 2
			s.Girls[id].Gems[0] = key
			s.Mats["gem_dust"] = gachaMaxResource
			s.GemInventory[copy.id()] = count
			in := GachaActionIntent{Action: "gem2_rank", GirlID: &id, Count: &slot, ItemID: &key, Materials: map[string]int{copy.id(): count}}
			switch scenario {
			case "dust_only":
				in.Materials = nil
			case "short":
				s.GemInventory[copy.id()] = 1
			case "worn_only":
				s.GemInventory[copy.id()] = 0
				s.Girls[id].Gems[1] = copy.id()
			case "stale_slot":
				s.Girls[id].Gems[0] = copy.id()
			}
			before := gemTestJSON(t, s)
			require.Error(t, applyGachaGemAction(s, in, &GachaActionResult{}))
			require.Equal(t, before, gemTestJSON(t, s))
		})
	}
}
func TestGemGrowthAndMigrationPreserveInventoryAndFrozenKeys(t *testing.T) {
	for quality, want := range map[string]int{"white": 247, "red": 4495, "stellar": 7338} {
		item := gemTestItem(t, "ruby", quality)
		item.Level = 150
		flat, _ := gemItemBonus(item)
		require.Equal(t, float64(want), flat["atk"])
		parsed, ok := parseGachaGemKey(item.id())
		require.True(t, ok)
		require.Equal(t, item.id(), parsed.id())
	}
	s, now := dispatchTestState(t)
	s.GemInventory["ruby~red!120.12"] = 7
	s.Girls["c01"].Gems[0] = "ruby~red!120.12"
	old := s.Girls["c01"].Gems[0]
	require.NoError(t, migrateGachaGems(s, now))
	key := s.Girls["c01"].Gems[0]
	require.NotEqual(t, old, key)
	require.Equal(t, 7, s.GemInventory[key])
	item, ok := parseGachaGemKey(key)
	require.True(t, ok)
	require.Equal(t, 120, item.Level)
	require.Equal(t, 12, item.Rank)
	require.Positive(t, item.Gem.Legacy)
	require.Equal(t, 100, s.Mats["gem_dust"])
	require.True(t, s.GemProtectionActive)
	before := gemTestJSON(t, s)
	require.NoError(t, migrateGachaGems(s, now))
	require.Equal(t, before, gemTestJSON(t, s))
	require.NoError(t, migrateGachaGems(s, now.Add(7*24*time.Hour)))
	require.False(t, s.GemProtectionActive)
	require.Equal(t, 100, s.Mats["gem_dust"])
}
func TestGemRankQuantityIsIndependentOfQualityAndCore(t *testing.T) {
	for _, q := range gachaGems.Qualities {
		item := gemTestItem(t, "ruby", q.ID)
		for r := 1; r < 60; r++ {
			item.Rank = r
			require.Equal(t, gachaArtifactGrades.RankRivets[r-1], gemRankCost(item))
		}
	}
	item := gemTestItem(t, "amber", "red")
	item.Rank = 30
	require.Equal(t, gachaArtifactGrades.RankRivets[29], gemRankCost(item))
}

func TestGemAndChipBurnsRespectImmunityAndKeepTheirOwnStackLimits(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	applyGachaGemCombat(attacker, gachaGemBonus{"burn": 30})
	applyChipCombat(attacker, gachaGemBonus{"burn": 20, "burn_layers": 4})
	applyChipCombat(defender, gachaGemBonus{"debuff_immune": 100})
	combat.damageOptions(attacker, defender, .1, 0, false, 0, true, true)
	require.Empty(t, defender.gem.Burns)
	defender.chip.Bonus["debuff_immune"] = 0
	for range 5 {
		combat.damageOptions(attacker, defender, .1, 0, false, 0, true, true)
	}
	gemLayers, chipLayers := 0, 0
	for _, burn := range defender.gem.Burns {
		require.Equal(t, attacker.UID, burn.Source)
		require.Equal(t, attacker.Side, burn.SourceSide)
		if burn.TickEnd {
			chipLayers++
			require.Equal(t, 20, burn.Damage)
		} else {
			gemLayers++
			require.Equal(t, 30, burn.Damage)
		}
	}
	require.Equal(t, 2, gemLayers)
	require.Equal(t, 4, chipLayers)
	for range 6 {
		combat.chipCleanse(defender)
	}
	require.Empty(t, defender.gem.Burns)
}

func TestGemBurnTicksThreeTimesAndCreditsItsOriginalSource(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	applyGachaGemCombat(attacker, gachaGemBonus{"burn": 30})
	combat.gemAfterHit(attacker, defender, &GachaBattleTarget{Damage: 10}, true, false)
	attacker.Alive, attacker.HP = false, 0
	for round := 2; round <= 5; round++ {
		combat.rounds = round
		combat.gemRoundStart()
	}
	require.Equal(t, 910, defender.HP)
	require.Empty(t, defender.gem.Burns)
	require.Len(t, combat.report.Events, 3)
	for index, event := range combat.report.Events {
		require.Equal(t, attacker.UID, event.Src)
		require.Equal(t, index+2, event.Round)
		require.Equal(t, 30, event.Targets[0].Damage)
	}
}

func TestGemBurnReportsLethalRescueWithActualHealthDamage(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	applyGachaGemCombat(attacker, gachaGemBonus{"burn": 30})
	applyChipCombat(defender, gachaGemBonus{"immortal": 25})
	defender.HP = 10
	combat.gemAfterHit(attacker, defender, &GachaBattleTarget{Damage: 1}, true, false)
	combat.rounds = 2
	combat.gemRoundStart()
	require.True(t, defender.Alive)
	require.Equal(t, 1, defender.HP)
	require.Len(t, combat.report.Events, 2)
	event := combat.report.Events[1]
	require.Equal(t, "星阵灼烧", event.SkillName)
	require.Equal(t, attacker.UID, event.Src)
	require.Equal(t, 10, event.Targets[0].Damage)
	require.True(t, event.Targets[0].Rescued)
	require.Equal(t, 1, event.Targets[0].HPSet)
}
