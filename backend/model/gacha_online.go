package model

import (
	"errors"
	"slices"
	"time"

	"gorm.io/gorm"
)

type GachaOnlineTier struct {
	Minutes   int            `json:"minutes"`
	Resources map[string]int `json:"resources"`
}

type GachaOnlineView struct {
	Day     string            `json:"day"`
	Minutes int               `json:"minutes"`
	Tiers   []GachaOnlineTier `json:"tiers"`
}

var ErrGachaOnlineClaim = errors.New("online reward unavailable")

var onlineTiers = []GachaOnlineTier{
	{10, map[string]int{"gold": 50 * gachaGoldUnit, "mat_r": 1}},
	{30, map[string]int{"break_seal": 2, "mat_r": 2}},
	{60, map[string]int{"gold": 100 * gachaGoldUnit, "mat_r": 3}},
	{120, map[string]int{"break_seal": 4, "mat_r": 5}},
}

func onlineProgress(player *GachaPlayer, now time.Time) (GachaOnlineView, int64) {
	last := time.UnixMilli(player.LastSeenAt)
	if now.Before(last) {
		now = last
	}
	day, elapsed := gachaDay(now), player.OnlineMillis
	if player.LastSeenAt == 0 || gachaDay(last) != day {
		elapsed = 0
	}
	if delta := now.Sub(last); player.LastSeenAt > 0 && delta > 0 && delta <= 90*time.Second {
		year, month, date := now.In(gameZone).Date()
		midnight := time.Date(year, month, date, 0, 0, 0, 0, gameZone)
		elapsed += min(delta, now.Sub(midnight)).Milliseconds()
	}
	return GachaOnlineView{day, int(elapsed / 60000), onlineTiers}, elapsed
}

func touchGachaPresence(tx *gorm.DB, player *GachaPlayer, now time.Time) (GachaOnlineView, error) {
	view, elapsed := onlineProgress(player, now)
	if now.UnixMilli() <= player.LastSeenAt {
		return view, nil
	}
	update := tx.Model(&GachaPlayer{}).Where("user_id = ? AND last_seen_at = ?", player.UserID, player.LastSeenAt).UpdateColumns(map[string]any{"last_seen_at": now.UnixMilli(), "online_millis": elapsed})
	if update.Error != nil {
		return view, update.Error
	}
	if update.RowsAffected != 1 {
		return view, ErrGachaConcurrent
	}
	player.LastSeenAt, player.OnlineMillis = now.UnixMilli(), elapsed
	return view, nil
}

func GachaOnlinePresence(userID int, now time.Time) (GachaOnlineView, error) {
	var view GachaOnlineView
	if userID <= 0 {
		return view, ErrGachaIntent
	}
	err := gachaTransaction(func(tx *gorm.DB) error {
		var player GachaPlayer
		if err := lockForUpdate(tx).Select("user_id", "last_seen_at", "online_millis").Where("user_id = ?", userID).First(&player).Error; err != nil {
			return err
		}
		var err error
		view, err = touchGachaPresence(tx, &player, now)
		return err
	})
	return view, err
}

func validateOnlineClaim(in GachaActionIntent) error {
	if in.ItemID == nil || in.Count == nil || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Materials != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := time.Parse(time.DateOnly, *in.ItemID); err != nil {
		return ErrGachaIntent
	}
	for _, tier := range onlineTiers {
		if tier.Minutes == *in.Count {
			return nil
		}
	}
	return ErrGachaIntent
}

func claimOnlineReward(player *GachaPlayer, state *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if *in.ItemID != gachaDay(now) || state.Daily.Date != *in.ItemID || gachaDay(time.UnixMilli(player.LastSeenAt)) != *in.ItemID || player.OnlineMillis < int64(*in.Count)*60000 || slices.Contains(state.Daily.OnlineClaimed, *in.Count) {
		return ErrGachaOnlineClaim
	}
	for _, tier := range onlineTiers {
		if tier.Minutes != *in.Count {
			continue
		}
		if err := grantGachaDirectResources(state, tier.Resources, out, now); err != nil {
			return err
		}
		state.Daily.OnlineClaimed = append(state.Daily.OnlineClaimed, tier.Minutes)
		return nil
	}
	return ErrGachaIntent
}
