package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestAwakeningPreviewPreservesEntireStateAndCurrentScaling(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	id := "c01"
	s.Progression.TrialWins[id] = 1
	s.Squad = []string{"c01", "c08"}
	branch := GachaAwakeningBranches(id)[0].ID
	rank, trial := 3, "1"
	in := GachaActionIntent{Action: "awakening_preview", GirlID: &id, Choice: &branch, Count: &rank, ItemID: &trial}
	before, err := common.Marshal(s)
	require.NoError(t, err)
	out := &GachaActionResult{}
	require.NoError(t, applyAwakeningPreview(s, in, out))
	after, err := common.Marshal(s)
	require.NoError(t, err)
	require.Equal(t, string(before), string(after), "preview must not grant, spend, register activity or persist the temporary branch")
	require.NotNil(t, out.ActivityBattle)
	require.Empty(t, out.Drops)
	require.Equal(t, 3, out.ActivityBattle.Preview.Rank)
	require.Equal(t, s.Girls[id].Level, out.ActivityBattle.Report.Allies[0].Level)
	require.Equal(t, gachaAwakeningSkill(gachaGirl(id), s.Girls[id]), out.ActivityBattle.Preview.Before)
	trial = "2"
	require.ErrorIs(t, applyAwakeningPreview(s, in, &GachaActionResult{}), ErrGachaAwakening)
	trial = "1"
	branch = "invalid"
	require.Error(t, applyAwakeningPreview(s, in, &GachaActionResult{}))
}
