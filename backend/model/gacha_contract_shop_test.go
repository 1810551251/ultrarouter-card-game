package model

import (
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestContractShopWeeklyCapOwnershipAndCapacity(t *testing.T) {
	s, now := dispatchTestState(t)
	s.Progression = &GachaProgressionState{Marks: 1000}
	id, choice := "c01", "shard"
	in := GachaActionIntent{Action: "contract_shop", Choice: &choice, GirlID: &id}
	count := 7
	in.Count = &count
	require.NoError(t, applyContractShop(s, in, &GachaActionResult{}, now))
	require.ErrorIs(t, applyContractShop(s, in, &GachaActionResult{}, now), ErrGachaProgressionLimit)
	count = 3
	require.NoError(t, applyContractShop(s, in, &GachaActionResult{}, now))
	in.Count = nil
	require.Equal(t, 800, s.Progression.Marks)
	require.ErrorIs(t, applyContractShop(s, in, &GachaActionResult{}, now), ErrGachaProgressionLimit)
	require.NoError(t, normalizeContractShop(s, now.Add(7*24*time.Hour)))
	s.Girls[id].Shards = gachaMaxResource
	require.ErrorIs(t, applyContractShop(s, in, &GachaActionResult{}, now.Add(7*24*time.Hour)), ErrGachaCapacity)
	require.Equal(t, 800, s.Progression.Marks)
	require.Zero(t, s.Progression.MarkShop.Shards)
	choice = "title"
	in.GirlID = nil
	require.NoError(t, applyContractShop(s, in, &GachaActionResult{}, now))
	require.True(t, s.Progression.MarkShop.Active["title"])
	require.ErrorIs(t, applyContractShop(s, in, &GachaActionResult{}, now), ErrGachaProgressionLimit)
	require.Equal(t, 650, s.Progression.Marks)
}

func TestContractFlagsRetainIssuedEntitlements(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ContractFeatures = map[string]bool{"contracts": false, "secondary": false, "shop": false, "seven": false}
	for _, action := range []string{"contract_sign", "secondary_train", "contract_shop"} {
		require.False(t, allowContractAction(s, GachaActionIntent{Action: action}))
	}
	for _, action := range []string{"dispatch_contract_claim", "secondary_select", "contract_style", "seven_claim"} {
		require.True(t, allowContractAction(s, GachaActionIntent{Action: action}))
	}
	p := &GachaProgressionState{Weeks: []GachaProgressionWeek{{Week: gachaWeekKey(now), Seven: &GachaSevenLodges{Version: 2, Activities: []string{"training"}}}, {Week: gachaWeekKey(now.Add(7 * 24 * time.Hour))}}}
	require.NoError(t, normalizeSevenLodges(p, false))
	require.False(t, p.Weeks[0].Seven.Disabled)
	require.True(t, p.Weeks[1].Seven.Disabled)
	recordSevenLodges(p, "wish", now)
	require.Contains(t, p.Weeks[0].Seven.Activities, "wish")
	recordSevenLodges(p, "wish", now.Add(7*24*time.Hour))
	require.Empty(t, p.Weeks[1].Seven.Activities)
}
