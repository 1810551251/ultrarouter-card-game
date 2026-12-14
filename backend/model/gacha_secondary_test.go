package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestSecondaryCultivationPreservesPrimaryAndFreezesSnapshots(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(s, now, s.ProgressionRules))
	id := "c01"
	own := s.Girls[id]
	own.Awakening, own.Branch, own.Level, own.Star = 3, "focus", 60, 5
	s.Progression.Marks = 600
	s.TeamOn = 1
	s.Squad = []string{id}
	s.Teams = [][]string{{id}, {}, {}, {}}
	branch := "sweep"
	for rank := 0; rank < 3; rank++ {
		in := GachaActionIntent{Action: "secondary_train", GirlID: &id, Choice: &branch, Count: &rank}
		spend := beginGachaCardSpend(s, in)
		require.NoError(t, applySecondaryAction(s, in, &GachaActionResult{}))
		require.NoError(t, spend.record(s, in))
	}
	require.Zero(t, s.Progression.Marks)
	require.Equal(t, 600, own.Investment.Paid["marks"])
	require.Equal(t, 3, own.Awakening)
	require.Equal(t, "focus", own.Branch)
	require.Equal(t, 3, own.Secondary.Rank)
	enabled, slot := true, 1
	require.NoError(t, applySecondaryAction(s, GachaActionIntent{Action: "secondary_select", GirlID: &id, Count: &slot, Enabled: &enabled}, &GachaActionResult{}))
	require.True(t, s.AwakeningPresets[0][id])
	defense := adventureDefense(s)
	require.Equal(t, "allEnemies", gachaAwakeningSkill(gachaGirl(id), own).Target)
	own.Secondary.Branch, own.Branch = "focus", "sweep"
	own.UseSecondary = false
	require.Equal(t, "sweep", defense.Girls[id].Secondary.Branch)
	require.True(t, defense.Girls[id].UseSecondary)
	units, err := gachaSquadUnits(defense.state(), "ally", "a")
	require.NoError(t, err)
	require.Equal(t, "sweep", units[0].Branch)
	before, err := common.Marshal(s)
	require.NoError(t, err)
	rank := 3
	require.Error(t, applySecondaryAction(s, GachaActionIntent{Action: "secondary_train", GirlID: &id, Choice: &branch, Count: &rank}, &GachaActionResult{}))
	after, err := common.Marshal(s)
	require.NoError(t, err)
	require.Equal(t, string(before), string(after))
}

func TestSecondaryGatesRoutesAndPresetSelection(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, branch, rank := "c01", "sweep", 0
	s.Progression = &GachaProgressionState{Marks: 600}
	own := s.Girls[id]
	own.Awakening, own.Branch = 2, "focus"
	in := GachaActionIntent{Action: "secondary_train", GirlID: &id, Choice: &branch, Count: &rank}
	require.ErrorIs(t, applySecondaryAction(s, in, &GachaActionResult{}), ErrGachaAwakening)
	own.Awakening = 3
	require.NoError(t, applySecondaryAction(s, in, &GachaActionResult{}))
	require.Error(t, applySecondaryAction(s, in, &GachaActionResult{}), "stale tier must not spend again")
	rank = 1
	branch = "focus"
	s.Gold = 250 * gachaGoldUnit
	in.Action = "secondary_branch"
	require.NoError(t, applySecondaryAction(s, in, &GachaActionResult{}))
	require.Zero(t, s.Gold)
	require.Equal(t, "sweep", own.Branch)
	require.Equal(t, "focus", own.Secondary.Branch)
	require.Equal(t, 1, own.Secondary.Rank)
	require.Equal(t, 3, own.Awakening)
	copy := *own
	copy.Awakening = 2
	require.False(t, validSecondary(id, &copy), "secondary never grants primary awakening eligibility")
}

func TestTrialDiagnosisIsFreeBeforeFirstClear(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, rank := "c01", 2
	before, err := common.Marshal(s)
	require.NoError(t, err)
	out := &GachaActionResult{}
	require.NoError(t, applyTrialDiagnosis(s, GachaActionIntent{Action: "trial_diagnosis", GirlID: &id, Count: &rank}, out))
	require.NotNil(t, out.TrialDiagnosis)
	require.Nil(t, out.ActivityBattle)
	after, err := common.Marshal(s)
	require.NoError(t, err)
	require.Equal(t, string(before), string(after))
}
