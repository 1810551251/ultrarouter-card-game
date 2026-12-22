package model

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestOnlineRewardMilestonesAndResources(t *testing.T) {
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	player := &GachaPlayer{LastSeenAt: now.UnixMilli(), OnlineMillis: 120 * 60_000}
	view, elapsed := onlineProgress(player, now)
	require.Equal(t, 120, view.Minutes)
	require.Equal(t, int64(120*60_000), elapsed)
	require.Equal(t, []int{10, 30, 60, 120}, []int{onlineTiers[0].Minutes, onlineTiers[1].Minutes, onlineTiers[2].Minutes, onlineTiers[3].Minutes})

	for _, invalid := range []int{5, 15, 45, 90} {
		day, count := now.Format(time.DateOnly), invalid
		intent := GachaActionIntent{Action: "online_claim", ItemID: &day, Count: &count}
		require.ErrorIs(t, validateOnlineClaim(intent), ErrGachaIntent)
	}

	var gold, crystal, seals int
	for _, tier := range onlineTiers {
		day, count := now.Format(time.DateOnly), tier.Minutes
		intent := GachaActionIntent{Action: "online_claim", ItemID: &day, Count: &count}
		require.NoError(t, validateOnlineClaim(intent))
		require.NoError(t, claimOnlineReward(player, state, intent, &GachaActionResult{}, now))
		gold += tier.Resources["gold"]
		crystal += tier.Resources["mat_r"]
		seals += tier.Resources["break_seal"]
		require.ErrorIs(t, claimOnlineReward(player, state, intent, &GachaActionResult{}, now), ErrGachaOnlineClaim)
	}
	require.Equal(t, gold, state.Gold-newGachaState(now).Gold)
	require.Equal(t, crystal, state.Mats["mat_r"])
	require.Equal(t, seals, state.Mats["break_seal"])
}
