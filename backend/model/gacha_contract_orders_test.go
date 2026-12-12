package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestExclusiveOrdersPersistFreezeAndDoNotAddDailyContracts(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Dispatch.Credit = 450
	require.NoError(t, syncGachaDispatch(s, 17, now))
	order := s.Daily.Dispatch.Order
	require.NotNil(t, order)
	require.Contains(t, contractOrderCandidates(s), order.GirlID)
	old, err := common.Marshal(order)
	require.NoError(t, err)
	require.NoError(t, syncGachaDispatch(s, 17, now))
	current, err := common.Marshal(s.Daily.Dispatch.Order)
	require.NoError(t, err)
	require.Equal(t, string(old), string(current))
	in := dispatchTestIntent("contract_exclusive_sign", s.Daily.Date, order.Rule.ID, order.Revision)
	require.NoError(t, validateContractOrderIntent(in))
	require.NoError(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	signed := s.Daily.Dispatch.Contract
	require.Equal(t, order.GirlID, signed.Leader)
	require.True(t, validContractOrder(signed.Order))
	for id, n := range dispatchClause(signed.ID).Reward {
		want := (n*150 + 99) / 100
		if id == "gem_ticket" || id == "chip_ticket" {
			want = n
		}
		require.Equal(t, want, signed.Rule.Reward[id])
		order.Rule.Reward[id] = 99
		require.Equal(t, want, signed.Rule.Reward[id], "signed rewards cannot follow order mutations")
	}
	require.ErrorIs(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	base := dispatchTestIntent("contract_sign", s.Daily.Date, "courier", 0)
	base.GirlID = &signed.Leader
	require.ErrorIs(t, applyGachaDispatch(s, base, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	signed.Progress = signed.Rule.Target
	out := &GachaActionResult{}
	require.NoError(t, claimContractReward(s, signed, out))
	require.Equal(t, 1, s.Dispatch.Letters[signed.Leader])
	claim := dispatchTestIntent("dispatch_contract_claim", s.Daily.Date, "", 0)
	require.Error(t, applyGachaDispatch(s, claim, &GachaActionResult{}, now))
	require.Equal(t, 1, s.Dispatch.Letters[signed.Leader])
}

func TestExclusiveRerollChecksFundsRevisionAndWeeklyFreeChoice(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Dispatch.Credit = 450
	require.NoError(t, syncGachaDispatch(s, 17, now))
	require.Greater(t, len(contractOrderCandidates(s)), 1)
	old := s.Daily.Dispatch.Order.GirlID
	s.Gold = 599 * gachaGoldUnit
	in := dispatchTestIntent("contract_order_reroll", s.Daily.Date, "gold", 1)
	require.ErrorIs(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now), ErrGachaFunds)
	require.Equal(t, old, s.Daily.Dispatch.Order.GirlID)
	s.Gold = 600 * gachaGoldUnit
	require.NoError(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	require.Zero(t, s.Gold)
	require.NotEqual(t, old, s.Daily.Dispatch.Order.GirlID)
	require.Equal(t, 2, s.Daily.Dispatch.Order.Revision)
	require.Error(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	s.Daily.Dispatch.Order = newContractOrder(s, 17, 1, "")
	s.Dispatch.Credit = 700
	require.ErrorIs(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now), ErrGachaIntent, "a stale paid choice cannot consume a weekly free reroll")
	*in.Choice = "free"
	require.NoError(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	require.Equal(t, gachaWeekKey(now), s.Dispatch.FreeOrderWeek)
	require.False(t, contractOrderFree(s, now))
	require.True(t, contractOrderFree(s, now.AddDate(0, 0, 7)))
}

func TestExclusiveLettersAwardLegalShardsOnceAndRollBackCapacity(t *testing.T) {
	s, now := dispatchTestState(t)
	id := contractOrderCandidates(s)[0]
	s.Dispatch.Letters = map[string]int{id: 3}
	s.Girls[id].Shards = gachaMaxResource
	in := dispatchTestIntent("contract_letter_claim", s.Daily.Date, id, 0)
	require.ErrorIs(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now), ErrGachaCapacity)
	require.False(t, s.Dispatch.LetterClaimed[id])
	s.Girls[id].Shards = 0
	require.NoError(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	require.Equal(t, 3, s.Girls[id].Shards)
	require.True(t, s.Dispatch.LetterClaimed[id])
	require.Error(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	require.NoError(t, syncGachaDispatch(s, 17, now))
}

func TestExclusiveOrderSharesOneResignBudgetWithBaseOrders(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Dispatch.Credit = 450
	require.NoError(t, syncGachaDispatch(s, 17, now))
	signTermsTest(t, s, now, "c01", "courier+a4")
	order := s.Daily.Dispatch.Order
	in := dispatchTestIntent("contract_exclusive_sign", s.Daily.Date, order.Rule.ID, order.Revision)
	require.NoError(t, applyContractOrder(s, 17, in, &GachaActionResult{}, now))
	require.Equal(t, 2, s.Daily.Dispatch.Contract.Revision)
	require.Empty(t, s.Daily.Dispatch.Contract.Terms)
	require.NotNil(t, s.Daily.Dispatch.Contract.Order)
	change := dispatchTestIntent("contract_resign", s.Daily.Date, "courier", 1)
	leader := "c01"
	change.GirlID = &leader
	require.Error(t, applyGachaDispatch(s, change, &GachaActionResult{}, now))
}
