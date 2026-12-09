package model

import (
	"github.com/stretchr/testify/require"
	"testing"
)

func TestReviewRaritySourcesAndDungeonRewards(t *testing.T) {
	for _, id := range []string{"xs062", "xs063", "xs088", "xs089", "xs097"} {
		require.Equal(t, "B", gachaGirl(id).Rarity)
	}
	for _, rarity := range []string{"B", "A", "R", "S", "SR", "SSR"} {
		require.Positive(t, gachaCatalog.Rarity[rarity].ShardToUnlock)
		require.NotEmpty(t, gachaCatalog.MatByRarity[rarity])
		require.Positive(t, gachaCatalog.MatStarCost[rarity])
		require.Positive(t, gachaCultivation.Shards.PerOre[rarity])
		require.Positive(t, gachaCardExchange.StoneYield[rarity])
	}
	for _, g := range gachaCatalog.Girls {
		if g.Rarity == "SR" || g.Rarity == "SSR" {
			require.False(t, gachaCardHasSource(&g, "summon") && gachaCardCanDropFromVoyage(&g), g.ID)
		}
	}
	for _, g := range gachaCatalog.Girls {
		if !gachaCardCanDropFromVoyage(&g) {
			continue
		}
		found := false
		for _, point := range gachaVoyage.Stages {
			for _, candidate := range gachaVoyageCardShardCandidates(point) {
				found = found || candidate.ID == g.ID
			}
		}
		require.True(t, found, "farmable card has a fixed stage: %s", g.ID)
	}
}

func TestReviewCurioHigherQualityImprovesEachExistingLine(t *testing.T) {
	for _, rank := range []int{1, 15, 30, 45, 60} {
		for _, level := range []int{1, 50, 100, 150} {
			previous := gachaGemBonus{}
			for _, quality := range []string{"purple", "gold", "orange", "red", "stellar", "galaxy", "apocalypse"} {
				item := curioTestItem(t, "06", quality)
				item.Level = level
				item.Rank = rank
				_, bonus := curioBonuses(item)
				for _, key := range gachaCurios.Templates["06"].Directed {
					if value := previous[key]; value > 0 {
						require.Greater(t, bonus[key], value, "%s %s level=%d rank=%d", quality, key, level, rank)
					}
				}
				previous = bonus
			}
		}
	}
}
