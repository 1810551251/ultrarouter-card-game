package model

import (
	"maps"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGachaOneTimeGiftRewardsAndDurableConsumption(t *testing.T) {
	const id = "voyage-2026"
	launch := time.Date(2026, 11, 27, 0, 0, 0, 0, gameZone)
	state := newGachaState(launch)
	expected := maps.Clone(state.Mats)
	expected["training_ink"] += 2
	expected["gear_rivet"] += 5
	gold := state.Gold
	intent := mailTestIntent("redeem_code", "  voyagegift  ")
	require.NoError(t, validateGachaMailIntent(intent))
	require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, launch.Add(-time.Second)), ErrGachaRedeemCode)
	require.False(t, state.Mailbox.Redeemed[id])

	require.NoError(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, launch))
	require.Equal(t, expected, state.Mats)
	require.Equal(t, gold+100, state.Gold)
	require.True(t, state.Mailbox.Redeemed[id])
	require.Empty(t, state.Mailbox.DailyRedeemed)

	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
	for _, when := range []time.Time{launch, launch.AddDate(0, 0, 1), launch.AddDate(1, 0, 0)} {
		require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, when), ErrGachaRedeemCode)
		require.Equal(t, expected, state.Mats)
		require.Equal(t, gold+100, state.Gold)
	}
	other := newGachaState(launch)
	require.NoError(t, applyGachaMail(other, 2, intent, &GachaActionResult{}, launch))
	require.True(t, other.Mailbox.Redeemed[id], "each account has its own eligibility")
}

func TestGachaOneTimeGiftCapacityFailureKeepsRewardsAndEligibility(t *testing.T) {
	now := time.Date(2026, 11, 27, 0, 0, 0, 0, gameZone)
	for resource, amount := range map[string]int{"gear_rivet": 5, "training_ink": 2} {
		t.Run(resource, func(t *testing.T) {
			state := newGachaState(now)
			state.Mats[resource] = gachaMaxResource - amount + 1
			before := maps.Clone(state.Mats)
			gold := state.Gold
			receipt := &GachaActionResult{}
			intent := mailTestIntent("redeem_code", "VOYAGEGIFT")
			require.ErrorIs(t, applyGachaMail(state, 1, intent, receipt, now), ErrGachaCapacity)
			require.Equal(t, before, state.Mats)
			require.Equal(t, gold, state.Gold)
			require.False(t, state.Mailbox.Redeemed["voyage-2026"])
			require.Empty(t, receipt.Drops)
			state.Mats[resource]--
			require.NoError(t, applyGachaMail(state, 1, intent, receipt, now))
			require.Equal(t, gachaMaxResource, state.Mats[resource])
			require.True(t, state.Mailbox.Redeemed["voyage-2026"])
		})
	}
}
