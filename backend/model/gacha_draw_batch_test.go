package model

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestArtifactBatchChoosesWholeTicketStackOrWholeTokenCost(t *testing.T) {
	for _, ticket := range []string{"gem_ticket", "chip_ticket", "curio_ticket"} {
		for _, count := range []int{1, 10, 100} {
			for _, held := range []int{0, count - 1, count, count + 1} {
				t.Run(fmt.Sprintf("%s/%d/%d", ticket, count, held), func(t *testing.T) {
					s, _ := dispatchTestState(t)
					s.Mats[ticket], s.Token = held, 100*count
					before := gemTestJSON(t, s)
					payment, err := gachaArtifactBatchPayment(s, ticket, count, 100)
					require.NoError(t, err)
					if held >= count {
						require.Equal(t, GachaArtifactPayment{Resource: ticket, Amount: count}, payment)
						s.Token = 0
						_, err = gachaArtifactBatchPayment(s, ticket, count, 100)
						require.NoError(t, err, "a full ticket stack needs no tokens")
						s.Token = 100 * count
					} else {
						require.Equal(t, GachaArtifactPayment{Resource: "token", Amount: 100 * count}, payment)
						s.Token--
						_, err = gachaArtifactBatchPayment(s, ticket, count, 100)
						require.ErrorIs(t, err, ErrGachaFunds, "a partial ticket stack cannot subsidize the batch")
						s.Token++
					}
					require.Equal(t, before, gemTestJSON(t, s), "quoting never mutates balances or free draws")
				})
			}
		}
	}
}

func TestArtifactPaidBatchKeepsFreeSingleAvailable(t *testing.T) {
	for _, action := range []string{"draw_gems", "draw_chips", "chip4_draw"} {
		t.Run(action, func(t *testing.T) {
			s, _ := dispatchTestState(t)
			ticket := "chip_ticket"
			if action == "draw_gems" {
				ticket = "gem_ticket"
			}
			s.Daily.ArtifactFree = map[string]bool{}
			s.Mats[ticket], s.Token = 9, 10*gachaCultivation.Artifacts.DrawToken
			count, choice := 10, "auto"
			in := GachaActionIntent{Action: action, Count: &count, Choice: &choice}
			draw := drawGachaArtifacts
			if action == "chip4_draw" {
				choice, in.ItemID, draw = "all:auto", &s.Daily.Date, drawGachaChipV4
			}
			paid := &GachaActionResult{}
			require.NoError(t, draw(s, in, paid))
			require.Equal(t, &GachaArtifactPayment{Resource: "token", Amount: 10 * gachaCultivation.Artifacts.DrawToken}, paid.ArtifactPayment)
			require.Zero(t, s.Token)
			require.Equal(t, 9, s.Mats[ticket])
			require.Empty(t, s.Daily.ArtifactFree)
			count, choice, in.ItemID = 1, "free", &s.Daily.Date
			if action == "chip4_draw" {
				choice = "all:free"
			}
			free := &GachaActionResult{}
			require.NoError(t, draw(s, in, free))
			require.Equal(t, &GachaArtifactPayment{Resource: "free"}, free.ArtifactPayment)
			require.True(t, s.Daily.ArtifactFree[ticket])
			require.Equal(t, 9, s.Mats[ticket])
			before := gemTestJSON(t, s)
			require.ErrorIs(t, draw(s, in, &GachaActionResult{}), ErrGachaArtifactFree)
			require.Equal(t, before, gemTestJSON(t, s), "an already used free intent never becomes paid")
		})
	}
}

func TestRandomArtifactPoolsIncludeEveryEligibleCategory(t *testing.T) {
	for _, quality := range gachaArtifactGrades.Qualities {
		all := gachaChipDrawFamilies("all", quality.ID)
		want := 0
		for _, band := range []string{"offense", "guard", "rhythm"} {
			bandFamilies := gachaChipDrawFamilies(band, quality.ID)
			want += len(bandFamilies)
			for _, id := range bandFamilies {
				require.Contains(t, all, id)
			}
		}
		require.Len(t, all, want)
	}
	for _, quality := range gachaCurios.Qualities {
		pool := gachaCurioDrawTemplates(quality.ID)
		if curioQuality(historicalQuality(quality.ID)) <= 8 {
			require.Len(t, pool, 20, "normal and annex curios share one draw pool")
		} else {
			require.Len(t, pool, 10, "annex curios do not support the final quality")
		}
	}
	require.Empty(t, gachaCurioDrawTemplates("unknown"))
}

func TestCurioBatchUsesTokensAndReportsEveryGrantedItem(t *testing.T) {
	for _, held := range []int{9, 10, 11} {
		t.Run(fmt.Sprint(held), func(t *testing.T) {
			s, _ := dispatchTestState(t)
			s.Mats["curio_ticket"], s.Token = held, gachaCurios.TokenCost*10
			beforeGold, beforeFree := s.Gold, gemTestJSON(t, s.Daily.ArtifactFree)
			count, board, method := 10, "all", "auto"
			in := GachaActionIntent{Action: "curio_draw", Count: &count, Choice: &board, ItemID: &method}
			out := &GachaActionResult{}
			require.NoError(t, applyGachaCurioAction(s, in, out))
			if held >= 10 {
				require.Equal(t, &GachaArtifactPayment{Resource: "curio_ticket", Amount: 10}, out.ArtifactPayment)
				require.Equal(t, held-10, s.Mats["curio_ticket"])
				require.Equal(t, gachaCurios.TokenCost*10, s.Token)
			} else {
				require.Equal(t, &GachaArtifactPayment{Resource: "token", Amount: gachaCurios.TokenCost * 10}, out.ArtifactPayment)
				require.Equal(t, held, s.Mats["curio_ticket"])
				require.Zero(t, s.Token)
			}
			require.Equal(t, beforeGold, s.Gold)
			require.Equal(t, beforeFree, gemTestJSON(t, s.Daily.ArtifactFree))
			total := 0
			for _, loot := range out.ArtifactLoot {
				total += loot.Quantity
				if curio, valid := parseGachaCurio(loot.ItemID); valid {
					require.Contains(t, gachaCurioDrawTemplates(curio.Quality), curio.Template)
				} else {
					require.Contains(t, gachaCurios.DrawStones, loot.ItemID)
				}
			}
			require.Equal(t, count, total, "experience stones also need icon-ready structured receipts")
		})
	}
}
