package model

import (
	"maps"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestArtifactExperienceThreeTiersAndFodderScaling(t *testing.T) {
	for prefix, stones := range map[string]map[string]int{"gem": gachaGems.Stones, "chip": gachaChips.Stones, "curio": gachaCurios.Stones} {
		require.Len(t, stones, 4)
		for tier, xp := range []int{20, 100, 400} {
			key := prefix + "_xp_" + strconv.Itoa(tier+1)
			require.Equal(t, xp, stones[key])
			require.NotEmpty(t, gachaItems.Items[key].Name)
		}
		require.Equal(t, 1, stones[prefix+"_xp_bank"])
	}
	gem := gemTestItem(t, "ruby", "white")
	chip, err := newGachaChip("edge", "white", 1)
	require.NoError(t, err)
	legacy, ok := parseGachaArtifactKey("edge_1~white")
	require.True(t, ok)
	for _, item := range []gachaArtifactKey{gem, chip, legacy} {
		require.EqualValues(t, 10, gachaArtifactFodderXP(item))
		item.Level, item.XP = 2, 19 // 40 invested at level one + 19 current XP.
		require.EqualValues(t, 59, gachaArtifactInvestedXP(item))
		require.EqualValues(t, 14, gachaArtifactFodderXP(item))
	}
	curio := curioTestItem(t, "01", "white")
	require.EqualValues(t, 10, curio.fodderXP())
	curio.Level, curio.XP = 2, 19
	require.EqualValues(t, 14, curio.fodderXP())
}

func TestArtifactExperienceStoneMigrationIsExactAndIdempotent(t *testing.T) {
	for _, mats := range []map[string]int{
		{},
		{"gem_xp_1": 9, "gem_xp_2": 3, "gem_xp_3": 4, "gem_xp_bank": 17, "gem_xp_4": 1, "gem_xp_5": 2, "gem_xp_6": 3,
			"chip_xp_4": 1, "chip_xp_5": 1, "chip_xp_6": 1, "chip_xp_7": 1, "curio_xp_3": 7},
	} {
		s := &GachaGameState{Mats: maps.Clone(mats)}
		require.NoError(t, migrateGachaExperienceStones(s))
		if len(mats) > 0 {
			require.Equal(t, map[string]int{"gem_xp_1": 9, "gem_xp_2": 5, "gem_xp_3": 176, "gem_xp_bank": 17,
				"chip_xp_2": 2, "chip_xp_3": 312, "curio_xp_3": 7}, s.Mats)
		}
		once := maps.Clone(s.Mats)
		require.NoError(t, migrateGachaExperienceStones(s))
		require.Equal(t, once, s.Mats)
	}
	for _, mats := range []map[string]int{
		{"gem_xp_4": 1, "chip_xp_7": -1},
		{"gem_xp_4": 1, "chip_xp_7": 1, "chip_xp_3": gachaMaxResource},
	} {
		s := &GachaGameState{Mats: maps.Clone(mats)}
		require.Error(t, migrateGachaExperienceStones(s))
		require.Equal(t, mats, s.Mats, "failed conversion must not spend any retired stones")
	}
}

func TestArtifactExperienceFeedConsumesExactSources(t *testing.T) {
	for _, kind := range []string{"gem", "chip", "curio"} {
		t.Run(kind, func(t *testing.T) {
			s := newGachaState(time.Unix(1, 0))
			id, slot := "c01", 1
			s.Girls[id].Star, s.Girls[id].Sockets = 6, 1
			stone, bank := kind+"_xp_1", kind+"_xp_bank"
			s.Mats[stone], s.Mats[bank] = 2, 3
			materials := map[string]int{stone: 1, bank: 3}
			in := GachaActionIntent{GirlID: &id, Count: &slot, Materials: materials}
			out := &GachaActionResult{}
			if kind == "curio" {
				i := curioTestItem(t, "01", "white")
				copy := curioTestItem(t, "06", "white")
				key := i.id()
				s.Girls[id].Curio = key
				s.CurioInventory = map[string]int{copy.id(): 2}
				materials[copy.id()] = 1
				in.Action, in.ItemID, in.Count = "curio_feed", &key, nil
				require.NoError(t, applyGachaCurioAction(s, in, out))
				next, ok := parseGachaCurio(s.Girls[id].Curio)
				require.True(t, ok)
				require.EqualValues(t, 33, next.investedXP())
				require.Equal(t, 1, s.CurioInventory[copy.id()])
			} else {
				i := gemTestItem(t, "ruby", "white")
				copy := gemTestItem(t, "jade", "white")
				stock := s.GemInventory
				in.Action = "gem2_feed"
				if kind == "chip" {
					var err error
					i, err = newGachaChip("edge", "white", 1)
					require.NoError(t, err)
					copy, err = newGachaChip("tempo", "white", 2)
					require.NoError(t, err)
					stock, in.Action = s.ChipInventory, "chip4_feed"
				}
				key := i.id()
				in.ItemID = &key
				stock[copy.id()], materials[copy.id()] = 2, 1
				require.NoError(t, feedGachaArtifact(s, &i, in, out))
				require.EqualValues(t, 33, gachaArtifactInvestedXP(i))
				require.Equal(t, 1, stock[copy.id()])
			}
			require.Equal(t, 1, s.Mats[stone])
			require.Zero(t, s.Mats[bank])
		})
	}
}

func TestArtifactExperienceExchangeUsesOnlyThreeTiers(t *testing.T) {
	for _, kind := range []string{"gem", "chip"} {
		s := newGachaState(time.Unix(1, 0))
		basic := kind + "_xp_1"
		s.Mats[basic] = 25
		action, apply := "gem2_exchange", applyGachaGemAction
		if kind == "chip" {
			action, apply = "chip4_exchange", applyGachaChipAction
		}
		n := 1
		for _, tier := range []string{"2", "3"} {
			key := kind + "_xp_" + tier
			require.NoError(t, apply(s, GachaActionIntent{Action: action, Choice: &key, Count: &n}, &GachaActionResult{}))
			require.Equal(t, 1, s.Mats[key])
		}
		require.Zero(t, s.Mats[basic])
		for _, tier := range []string{"4", "5", "6", "7", "bank"} {
			key := kind + "_xp_" + tier
			before := gemTestJSON(t, s)
			require.ErrorIs(t, apply(s, GachaActionIntent{Action: action, Choice: &key, Count: &n}, &GachaActionResult{}), ErrGachaIntent)
			require.Equal(t, before, gemTestJSON(t, s))
		}
	}
}
