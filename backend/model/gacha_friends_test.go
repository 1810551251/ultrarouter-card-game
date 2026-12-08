package model

import (
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestBorrowCapsGearAndKeepsOwnersSeparate(t *testing.T) {
	_, u, v := chipCombatFixture()
	u.MaxHP, u.Atk, u.SpAtk, u.Def, u.SpDef, u.Spd, u.CR = 999999, 999999, 999999, 999999, 999999, 999, 100
	v.MaxHP, v.Atk, v.SpAtk, v.Def, v.SpDef, v.Spd, v.CR = 1000, 100, 120, 20, 24, 80, 10
	capBorrowStats(u, []*gachaCombatUnit{v}, 55, 50)
	require.Equal(t, 1100, u.MaxHP)
	require.Equal(t, 110, u.Atk)
	require.Equal(t, 132, u.SpAtk)
	require.Equal(t, 22, u.Def)
	require.Equal(t, 88, u.Spd)
	require.Equal(t, 11, u.CR)
	snap := &GachaRunSnapshot{Squad: []string{"c01", "c02"}, Borrowed: &GachaBorrowReceipt{GirlID: "c01"}}
	require.Equal(t, []string{"c02"}, ownedRunSquad(snap))
	require.Equal(t, []string{"c01", "c02"}, snap.Squad)
}
func TestBorrowExcludesGuestFromAddOnsExceptLowStarLeader(t *testing.T) {
	snap := &GachaRunSnapshot{Squad: []string{"c12", "c01"}, ContractMembers: []GachaContractMember{{ID: "c12", Role: "heal", Element: "water", Star: 4, Borrowed: true}, {ID: "c01", Role: "adps", Element: "fire", Star: 6}}, Borrowed: &GachaBorrowReceipt{GirlID: "c12"}}
	report := &GachaBattleReport{}
	require.True(t, contractTermPassed("a1", gachaStage("s1"), snap, report))
	require.True(t, contractTermPassed("a2", gachaStage("s1"), snap, report))
	require.True(t, contractTermPassed("a4", gachaStage("s1"), snap, report))
	require.True(t, contractTermPassed("a9", gachaStage("s1"), snap, report))
	snap.ContractMembers[0].Star = 5
	require.False(t, contractTermPassed("a9", gachaStage("s1"), snap, report))
}
func TestBorrowRegisteredCurioAndDayExpiry(t *testing.T) {
	i := curioTestItem(t, "01", "galaxy")
	own := &GachaOwnedGirl{Curio: i.id()}
	require.False(t, curioAllowsBorrow(own))
	i.Quality = "purple"
	own.Curio = i.id()
	require.True(t, curioAllowsBorrow(own))
	s, now := dispatchTestState(t)
	s.Friends = &GachaFriendState{Borrower: &GachaBorrowSelection{FriendID: 2, GirlID: "c01", Day: gachaDay(now)}}
	require.NoError(t, normalizeGachaFriends(s, now))
	require.NotNil(t, s.Friends.Borrower)
	require.NoError(t, normalizeGachaFriends(s, now.Add(24*time.Hour)))
	require.Nil(t, s.Friends.Borrower)
}
func TestDualFriendRankHasDeterministicTiesAndRequiresCompetition(t *testing.T) {
	self := GachaDualScore{UserID: 2, Rounds: 10, Score: 90}
	require.False(t, dualFriendWinner(self, []GachaDualScore{self}))
	require.False(t, dualFriendWinner(self, []GachaDualScore{self, {UserID: 1, Rounds: 10, Score: 90}}))
	require.True(t, dualFriendWinner(self, []GachaDualScore{self, {UserID: 3, Rounds: 8, Score: 80}}))
}

func TestBorrowLeaseSurvivesMidnightUntilContractDeadline(t *testing.T) {
	s, _ := dispatchTestState(t)
	day, err := gachaCalendarDay("2026-12-06")
	require.NoError(t, err)
	s.Daily.Date = "2026-12-07"
	s.Dispatch.PreviousDate = "2026-12-06"
	signed := &GachaSignedClause{ID: "courier", Leader: "c01", Revision: 1, Rule: &GachaDispatchClause{Target: 3}}
	s.Dispatch.PreviousContract = signed
	lease := &GachaBorrowReceipt{Day: "2026-12-06", ContractDay: "2026-12-06", GirlID: "c01", Revision: 1}
	s.Friends = &GachaFriendState{Lease: lease}
	require.NoError(t, normalizeGachaFriends(s, day.Add(27*time.Hour)))
	require.Same(t, lease, s.Friends.Lease)
	require.NoError(t, normalizeGachaFriends(s, day.Add(28*time.Hour)))
	require.Nil(t, s.Friends.Lease)
	s.Friends.Lease = lease
	signed.Progress = 3
	require.NoError(t, normalizeGachaFriends(s, day.Add(27*time.Hour)))
	require.Nil(t, s.Friends.Lease, "completed contracts cannot lend their guest to later battles")
}

func TestPendingBorrowDoesNotInterceptOtherModesOrContracts(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Friends = &GachaFriendState{Borrower: &GachaBorrowSelection{FriendID: 2, GirlID: "c12", Day: gachaDay(now)}}
	s.Daily.Dispatch.Contract = &GachaSignedClause{ID: "courier", Leader: "c12", Revision: 1, Rule: &GachaDispatchClause{Target: 3}}
	for _, mode := range []string{"expedition", "weekly_boss", "tower"} {
		snap := &GachaRunSnapshot{Mode: mode, Squad: []string{"c01"}}
		unit, err := issueGachaBorrow(nil, 1, s, gachaStage("s1"), snap, now)
		require.NoError(t, err)
		require.Nil(t, unit)
		require.Equal(t, []string{"c01"}, snap.Squad)
	}
	s.Daily.Dispatch.Contract.Leader = "c01"
	unit, err := issueGachaBorrow(nil, 1, s, gachaStage("s1"), &GachaRunSnapshot{Squad: []string{"c01"}}, now)
	require.NoError(t, err)
	require.Nil(t, unit)
	require.NotNil(t, s.Friends.Borrower)
}
