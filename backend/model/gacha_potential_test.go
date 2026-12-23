package model

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGachaPotentialLevelAndBattleStats(t *testing.T) {
	state := battleTestState([]string{"c01"}, 60, 5)
	card := state.Girls["c01"]
	card.Potential = 2
	require.Equal(t, 200, gachaPotentialBPS(card))
	baseline, err := gachaSquadUnits(state, "ally", "old")
	require.NoError(t, err)
	card.PotentialXP = []int{50, 1800}
	require.Equal(t, 700, gachaPotentialBPS(card))
	lv, xp, need := gachaPotentialLevel(50)
	require.Equal(t, []int{2, 10, 80}, []int{lv, xp, need})
	doc, err := freezeGachaRoster(state)
	require.NoError(t, err)
	frozen, err := thawGachaRoster(GachaDocument(doc))
	require.NoError(t, err)
	require.Equal(t, card.PotentialXP, frozen.Girls["c01"].PotentialXP)
	built, err := gachaSquadUnits(frozen, "enemy", "new")
	require.NoError(t, err)
	require.Greater(t, built[0].MaxHP, baseline[0].MaxHP)
	require.Greater(t, built[0].Atk, baseline[0].Atk)
	require.Greater(t, built[0].Def, baseline[0].Def)
	require.Equal(t, built[0].Spd, baseline[0].Spd)
	for _, bad := range [][]int{{-1}, {1801}, {0, 0, 1}} {
		card.PotentialXP = bad
		require.False(t, validGachaCultivationState(card))
	}
}
