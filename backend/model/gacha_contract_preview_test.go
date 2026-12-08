package model

import (
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestContractPreviewPreservesStateAndDoesNotBindResign(t *testing.T) {
	s, now := dispatchTestState(t)
	signTermsTest(t, s, now, "c01", "courier+a4")
	s.ModeSquads = map[string][]string{"voyage": {"c01"}}
	stage, day, revision, sweep := "s1", s.Daily.Date, 1, false
	s.Stamina = 0
	before, err := common.Marshal(s)
	require.NoError(t, err)
	in := GachaActionIntent{Action: "contract_preview", ItemID: &stage, Choice: &day, Count: &revision, Enabled: &sweep}
	out := &GachaActionResult{}
	require.NoError(t, applyContractPreview(s, in, out, now))
	after, err := common.Marshal(s)
	require.NoError(t, err)
	require.Equal(t, string(before), string(after), "simulation must not spend, reward, start a contract, or persist combat mutations")
	require.Empty(t, out.Drops)
	require.Equal(t, 12, out.ContractPreview.Samples)
	require.Equal(t, "mode_squads.voyage", out.ContractPreview.SquadSource)
	require.Equal(t, []string{"c01"}, out.ContractPreview.Squad)
	require.Contains(t, out.ContractPreview.Terms, "a4")
	require.False(t, s.Daily.Dispatch.Contract.Started)
	sweep = true
	out = &GachaActionResult{}
	require.NoError(t, applyContractPreview(s, in, out, now))
	require.Zero(t, out.ContractPreview.Samples)
	require.Equal(t, "SWEEP_STARS", out.ContractPreview.Issues[0].Code)
	revision = 2
	require.ErrorIs(t, applyContractPreview(s, in, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	revision = 1
	require.ErrorIs(t, applyContractPreview(s, in, &GachaActionResult{}, now.Add(34*time.Hour)), ErrGachaCultivationLocked)
}

func TestContractIssuesKeepBaseIndependentOfAddons(t *testing.T) {
	s, now := dispatchTestState(t)
	signed := signTermsTest(t, s, now, "c01", "courier+a10")
	stage := gachaStage("s1")
	snap := GachaRunSnapshot{Squad: []string{"c01"}, ContractSweep: true}
	issueGachaDispatch(s, stage, &snap)
	report := &GachaBattleReport{Win: true, TotalN: 1, AliveN: 1, Rounds: 1}
	require.Empty(t, dispatchBattleIssues(signed, stage, &snap, report, true))
	finish := &GachaFinishResult{Win: true}
	settleGachaDispatch(s, stage, &snap, report, finish, now)
	require.Equal(t, 1, signed.Progress)
	require.Zero(t, signed.Terms[0].Passed)
	require.Contains(t, finish.Drops[0], "CLAUSE_UNMET")
	report.AliveN = 0
	issues := dispatchBattleIssues(signed, stage, &snap, report, true)
	require.Equal(t, "MEMBER_FALLEN", issues[0].Code)
	snap.Squad = []string{"c08", "c01", "c12"}
	issues = dispatchEntryIssues(signed, stage, &snap)
	require.True(t, slices.ContainsFunc(issues, func(v GachaContractIssue) bool { return v.Code == "LEADER_NOT_FIRST" }))
	require.True(t, slices.ContainsFunc(issues, func(v GachaContractIssue) bool { return v.Code == "OVER_SIZE" }))
	signed.ID = "breach"
	require.True(t, slices.ContainsFunc(dispatchEntryIssues(signed, stage, &snap), func(v GachaContractIssue) bool { return v.Code == "STAGE_TYPE_MISMATCH" }))
}

func TestContractPreviewIntervalsAndUntrustedFields(t *testing.T) {
	for _, n := range []int{0, 6, 12} {
		v := contractEstimate(n, 12)
		require.Less(t, v.Low, v.High)
		require.GreaterOrEqual(t, v.Low, 0.0)
		require.LessOrEqual(t, v.High, 1.0)
		require.LessOrEqual(t, v.Low, float64(n)/12+1e-12)
		require.GreaterOrEqual(t, v.High, float64(n)/12-1e-12)
	}
	require.InDelta(t, 0.2538, contractEstimate(6, 12).Low, 0.001)
	require.InDelta(t, 0.7462, contractEstimate(6, 12).High, 0.001)
	stage, day, revision, sweep := "s1", "2026-12-05", 1, false
	in := GachaActionIntent{ItemID: &stage, Choice: &day, Count: &revision, Enabled: &sweep}
	require.NoError(t, validateContractPreview(in))
	ids := []string{"c01"}
	in.Squad = &ids
	require.ErrorIs(t, validateContractPreview(in), ErrGachaIntent)
	in.Squad = nil
	revision = 100
	require.ErrorIs(t, validateContractPreview(in), ErrGachaIntent)
}

func TestContractDiagnosisNamesMissingFunctionsAndEarliestBranches(t *testing.T) {
	s, _ := dispatchTestState(t)
	// A guard can gain cleanse at rank two; the recommendation must not tell
	// the player to max every branch or pretend an untrained skill is active.
	var tank string
	for _, girl := range gachaCatalog.Girls {
		if girl.Role == "tank" && girl.Skills.Skill.Cleanse == 0 && girl.Skills.Normal.Cleanse == 0 {
			tank = girl.ID
			break
		}
	}
	require.NotEmpty(t, tank)
	s.Girls[tank] = &GachaOwnedGirl{Star: 3, Level: 40}
	d := diagnoseContractSquad(s, []string{tank}, GachaStage{EnemyCount: 3, Waves: 2, Mechanic: "venom"})
	require.True(t, slices.ContainsFunc(d.Needs, func(n GachaContractNeed) bool { return n.ID == "cleanse" && !n.Covered }))
	require.True(t, slices.ContainsFunc(d.Suggestions, func(v GachaContractSuggestion) bool {
		return v.Branch == "guard" && v.Rank == 2 && slices.Contains(v.Needs, "净化")
	}))
	require.Zero(t, s.Girls[tank].Awakening)
	s.Girls[tank].Awakening, s.Girls[tank].Branch = 2, "guard"
	d = diagnoseContractSquad(s, []string{tank}, GachaStage{EnemyCount: 3, Waves: 2, Mechanic: "venom"})
	require.True(t, slices.ContainsFunc(d.Needs, func(n GachaContractNeed) bool { return n.ID == "cleanse" && n.Covered }))
	require.False(t, slices.ContainsFunc(d.Suggestions, func(v GachaContractSuggestion) bool { return slices.Contains(v.Needs, "净化") }))
}
