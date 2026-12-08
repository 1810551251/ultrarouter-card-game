package model

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func signTermsTest(t *testing.T, state *GachaGameState, now time.Time, leader, choice string) *GachaSignedClause {
	t.Helper()
	in := dispatchTestIntent("contract_sign", state.Daily.Date, choice, 0)
	in.GirlID = &leader
	require.NoError(t, applyGachaDispatch(state, in, &GachaActionResult{}, now))
	return state.Daily.Dispatch.Contract
}

func TestContractMidnightSigningUsesCreditAndFreezesWeek(t *testing.T) {
	s, _ := dispatchTestState(t)
	day, err := gachaCalendarDay("2026-12-07")
	require.NoError(t, err)
	now := day.Add(time.Hour)
	s.Daily.Date = gachaDay(now)
	s.Dispatch.Credit = 99
	require.Equal(t, "2026-12-06", contractSigningDay(s, now))
	in := dispatchTestIntent("contract_sign", "2026-12-06", "courier", 0)
	leader := "c01"
	in.GirlID = &leader
	require.NoError(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	require.Nil(t, s.Daily.Dispatch.Contract)
	require.Equal(t, "2026-W49", s.Dispatch.PreviousContract.Week)
	snap := GachaRunSnapshot{Squad: []string{leader}}
	issueGachaDispatch(s, gachaStage("s1"), &snap)
	require.Equal(t, "2026-12-06", snap.ContractDay)
	require.Error(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	s.Dispatch.Credit = 100
	require.Equal(t, "2026-12-07", contractSigningDay(s, now))
	require.Error(t, applyGachaDispatch(s, in, &GachaActionResult{}, now), "stale yesterday intent must not sign today")
	in.ItemID = &s.Daily.Date
	require.NoError(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	require.Equal(t, "2026-W50", s.Daily.Dispatch.Contract.Week)
	s.Dispatch.Credit = 0
	require.Equal(t, "2026-12-07", contractSigningDay(s, day.Add(4*time.Hour)))
}

func TestContractTermsRespectSlotsCompatibilityAndCanonicalSelection(t *testing.T) {
	s, now := dispatchTestState(t)
	for _, choice := range []string{"courier+a1+a1", "courier+a9+a1", "courier+a2+a4", "choir+a2", "courier+a7+a8", "courier+a100"} {
		_, _, err := contractTerms(choice)
		require.Error(t, err, choice)
	}
	in := dispatchTestIntent("contract_sign", s.Daily.Date, "courier+a1+a4", 0)
	leader := "c01"
	in.GirlID = &leader
	require.ErrorIs(t, applyGachaDispatch(s, in, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	require.Nil(t, s.Daily.Dispatch.Contract)
	s.Dispatch.Credit = 250
	require.NoError(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	require.Len(t, s.Daily.Dispatch.Contract.Terms, 2)
}

func TestContractResignStopsAfterAnyIssuedRunAndRejectsStaleRevision(t *testing.T) {
	s, now := dispatchTestState(t)
	old := signTermsTest(t, s, now, "c01", "courier+a4")
	in := dispatchTestIntent("contract_resign", s.Daily.Date, "choir", 1)
	leader := "c01"
	in.GirlID = &leader
	require.NoError(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	require.Empty(t, s.Daily.Dispatch.Contract.Terms)
	require.Equal(t, 2, s.Daily.Dispatch.Contract.Revision)
	require.Error(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
	snap := GachaRunSnapshot{Squad: []string{leader}, ContractID: old.ID, ContractDay: s.Daily.Date, ContractRuleVersion: 3, ContractRevision: 1}
	settleGachaDispatch(s, gachaStage("s1"), &snap, &GachaBattleReport{TotalN: 1, AliveN: 1}, &GachaFinishResult{Win: true}, now)
	require.Zero(t, s.Daily.Dispatch.Contract.Progress)
	s, now = dispatchTestState(t)
	signTermsTest(t, s, now, "c01", "courier")
	snap = GachaRunSnapshot{Squad: []string{leader}}
	issueGachaDispatch(s, gachaStage("s1"), &snap)
	in.ItemID = &s.Daily.Date
	require.True(t, s.Daily.Dispatch.Contract.Started)
	require.Error(t, applyGachaDispatch(s, in, &GachaActionResult{}, now))
}

func TestContractTermsFreezeLeaderAndKeepBaseRewardsOnFailure(t *testing.T) {
	s, now := dispatchTestState(t)
	signed := signTermsTest(t, s, now, "c01", "courier+a9")
	stage := gachaStage("s1")
	snap := GachaRunSnapshot{Squad: []string{"c01"}}
	issueGachaDispatch(s, stage, &snap)
	s.Girls["c01"].Star = 12 // Post-issue training cannot invalidate the signed encounter.
	for range 2 {
		settleGachaDispatch(s, stage, &snap, &GachaBattleReport{TotalN: 1, AliveN: 1}, &GachaFinishResult{Win: true}, now)
	}
	require.Equal(t, 1, contractAP(signed))
	require.Equal(t, 13, s.Dispatch.Credit)
	claim := dispatchTestIntent("dispatch_contract_claim", s.Daily.Date, "", 0)
	require.NoError(t, applyGachaDispatch(s, claim, &GachaActionResult{}, now))
	require.Equal(t, 3, s.Mats["field_notes"])
	require.Equal(t, 5, s.Mats["gear_plate"])
	require.Error(t, applyGachaDispatch(s, claim, &GachaActionResult{}, now))
	require.Equal(t, 13, s.Dispatch.Credit)

	s, now = dispatchTestState(t)
	signed = signTermsTest(t, s, now, "c01", "courier+a10")
	snap = GachaRunSnapshot{Squad: []string{"c01"}, ContractSweep: true}
	issueGachaDispatch(s, stage, &snap)
	for range 2 {
		settleGachaDispatch(s, stage, &snap, &GachaBattleReport{TotalN: 1, AliveN: 1}, &GachaFinishResult{Win: true}, now)
	}
	require.Zero(t, contractAP(signed))
	require.NoError(t, claimContractReward(s, signed, &GachaActionResult{}))
	require.Equal(t, 4, s.Mats["gear_plate"])
	require.Equal(t, 10, s.Dispatch.Credit)
}

func TestContractAffinityAndLegacySnapshotsRemainDistinct(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Girls["c12"] = &GachaOwnedGirl{Level: 1, Star: 1}
	signed := signTermsTest(t, s, now, "c12", "courier")
	require.True(t, signed.Affinity)
	snap := GachaRunSnapshot{Squad: []string{"c12", "c01", "c08"}}
	require.Empty(t, dispatchEntryBlock(signed, gachaStage("s1"), &snap))
	legacy := &GachaSignedClause{ID: "courier", Leader: "c12", RuleVersion: 2}
	snapshotDispatchRule(legacy)
	require.NotEmpty(t, dispatchEntryBlock(legacy, gachaStage("s1"), &snap))
	require.True(t, validateContractState(s.Dispatch, legacy))
	require.False(t, contractTermPassed("a1", gachaStage("s1"), &GachaRunSnapshot{Squad: []string{"c12"}, ContractMembers: []GachaContractMember{{ID: "c12", Role: "heal"}}}, &GachaBattleReport{}))
}

func TestContractFragmentsCapacityWeeklyCapTripleAndCreditFloor(t *testing.T) {
	s, now := dispatchTestState(t)
	signed := signTermsTest(t, s, now, "c01", "breach+a9")
	signed.Progress = 1
	signed.Terms[0].Passed = 1
	w := contractWeek(s.Dispatch, signed.Week)
	w.Fragments = 9
	s.Mats["chip_ticket_fragment"] = gachaMaxResource
	require.ErrorIs(t, claimContractReward(s, signed, &GachaActionResult{}), ErrGachaCapacity)
	require.False(t, signed.Claimed)
	require.Equal(t, 9, w.Fragments)
	require.Zero(t, s.Mats["chip_ticket"])
	s.Mats["chip_ticket_fragment"] = 4
	require.NoError(t, claimContractReward(s, signed, &GachaActionResult{}))
	require.Equal(t, 10, w.Fragments)
	require.Equal(t, 5, s.Mats["chip_ticket_fragment"])
	require.Equal(t, 1, s.Mats["chip_ticket"])
	require.NoError(t, exchangeContractFragments(s, "chip_ticket", &GachaActionResult{}))
	require.Equal(t, 2, s.Mats["chip_ticket"])
	require.Zero(t, s.Mats["chip_ticket_fragment"])
	require.ErrorIs(t, exchangeContractFragments(s, "chip_ticket", &GachaActionResult{}), ErrGachaFunds)
	w.Kinds = []string{"courier", "breach", "choir"}
	require.NoError(t, claimContractTriple(s, w.Week, "gem_ticket", &GachaActionResult{}))
	require.Equal(t, 5, s.Mats["gem_ticket_fragment"])
	require.Error(t, claimContractTriple(s, w.Week, "chip_ticket", &GachaActionResult{}))
	require.True(t, s.Dispatch.TripleTitle)
	signed.Progress = 0
	signed.CreditSettled = false
	s.Dispatch.Credit = 102
	expireContractCredit(s.Dispatch, signed)
	require.Equal(t, 100, s.Dispatch.Credit)
	expireContractCredit(s.Dispatch, signed)
	require.Equal(t, 100, s.Dispatch.Credit)
	require.True(t, validContractWeeks(s.Dispatch))
}

func TestContractSweepStopsOnlyAtCompletionAndManualExtraDoesNotPass(t *testing.T) {
	for _, stop := range []bool{false, true} {
		s, now := dispatchTestState(t)
		s.Girls["c01"].Level = 150
		s.Girls["c01"].Star = 12
		s.Girls["c01"].Awakening = gachaCultivation.AdvancedAwakening[12-gachaFirstAdvancedStar]
		s.ModeSquads = map[string][]string{"voyage": {"c01"}}
		signed := signTermsTest(t, s, now, "c01", "courier+a10")
		signed.Progress = 1
		count, _, err := verifyGachaDispatchSweep(s, gachaVoyage.Stages["s1"], 3, stop, now)
		require.NoError(t, err)
		require.Equal(t, 2, signed.Progress)
		require.Zero(t, contractAP(signed))
		want := 3
		if stop {
			want = 1
		}
		require.Equal(t, want, count)
	}
}
