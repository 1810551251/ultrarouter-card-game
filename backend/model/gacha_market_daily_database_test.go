package model_test

import (
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// This matrix runs inside each real SQLite/MySQL/PostgreSQL host fixture.
func runGachaTokenShopDailyMatrix(t *testing.T, clock time.Time) {
	zone := time.FixedZone("Beijing", 8*3600)
	local := clock.In(zone)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, zone)
	now := day.Add(8*time.Hour + 59*time.Minute + 59*time.Second)
	command := func(action, item string, quote int64) model.GachaActionIntent {
		intent := model.GachaActionIntent{RequestID: uuid.NewString(), Action: action, ItemID: &item}
		if quote != 0 {
			choice := strconv.FormatInt(quote, 10)
			intent.Choice = &choice
		}
		return intent
	}
	t.Run("legacy_zero_nineteen_twenty_upgrade_and_midnight", func(t *testing.T) {
		for _, used := range []int{0, 19, 20} {
			t.Run(strconv.Itoa(used), func(t *testing.T) {
				user := gachaUser(t)
				state := gachaState(t, user.Id, now)
				state.Market = model.GachaMarketStock{}
				state.Daily.ShopBought = map[string]int{"gold": used}
				state.Token = 1000
				seedGachaState(t, user.Id, state)
				profile, err := model.GetGachaProfile(user.Id, now)
				require.NoError(t, err)
				require.Equal(t, used, profile.Save.Daily.ShopBought["gold"])
				purchase := command("shop", "gold", profile.Save.Market.TokenSlot)
				result, err := model.ApplyGachaAction(user.Id, purchase, now)
				if used == 20 {
					require.ErrorIs(t, err, model.ErrGachaShopLimit)
				} else {
					require.NoError(t, err)
					require.Equal(t, used+1, result.Save.Daily.ShopBought["gold"])
				}
				next, err := model.GetGachaProfile(user.Id, day.Add(24*time.Hour))
				require.NoError(t, err)
				require.Empty(t, next.Save.Daily.ShopBought)
			})
		}
	})

	t.Run("legacy_daily_counts_and_stamina_alias_survive_all_other_shop_restocks", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Market = model.GachaMarketStock{}
		state.Daily.ShopBought = map[string]int{"gold": 10, "mat_r": 3, "stamina": 3, "stamina_supply": 2}
		state.Stamina, state.Token = 90, 1000
		state.Mats["arena_coin"], state.Mats["dungeon_coin"], state.Mats["expedition_coin"] = 1000, 1000, 1000
		seedGachaState(t, user.Id, state)
		profile, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 20, profile.Market.TokenDailyLimit)
		require.Equal(t, []string{"arena", "dungeon", "expedition", "guild"}, profile.Market.RestockShops)
		require.Equal(t, day.UnixMilli(), profile.Save.Market.TokenSlot)
		require.Equal(t, day.Add(24*time.Hour).UnixMilli(), profile.Save.Market.TokenNext)
		require.Equal(t, map[string]int{"gold": 10, "mat_r": 3, "stamina_supply": 5}, profile.Save.Daily.ShopBought)
		legacy := command("shop", "stamina", 0)
		nineteenth, err := model.ApplyGachaAction(user.Id, legacy, now)
		require.NoError(t, err, "main's original stamina SKU remains accepted")
		require.Equal(t, 120, nineteenth.Save.Stamina)
		require.Equal(t, 980, nineteenth.Save.Token)
		require.Equal(t, 6, nineteenth.Save.Daily.ShopBought["stamina_supply"])
		purchase := command("shop", "gold", profile.Save.Market.TokenSlot)
		twentieth, err := model.ApplyGachaAction(user.Id, purchase, now)
		require.NoError(t, err)
		require.Equal(t, nineteenth.Save.Gold+150, twentieth.Save.Gold)
		require.Equal(t, nineteenth.Save.Token-30, twentieth.Save.Token)
		purchases := twentieth.Save.Daily.ShopBought
		for _, quote := range []int64{0, profile.Save.Market.Slot, profile.Save.Market.TokenSlot} {
			_, err = model.ApplyGachaAction(user.Id, command("shop_refresh", "token", quote), now)
			require.ErrorIs(t, err, model.ErrGachaIntent)
		}
		for _, spec := range []struct{ shop, item string }{{"arena", "arena_lens"}, {"dungeon", "dungeon_wash"}, {"expedition", "expedition_log"}} {
			bought, err := model.ApplyGachaAction(user.Id, command("shop", spec.item, profile.Save.Market.Slot), now)
			require.NoError(t, err)
			require.Equal(t, purchases, bought.Save.Daily.ShopBought)
			refresh := command("shop_refresh", spec.shop, bought.Save.Market.Slot)
			refilled, err := model.ApplyGachaAction(user.Id, refresh, now)
			require.NoError(t, err)
			require.Equal(t, purchases, refilled.Save.Daily.ShopBought)
			require.Equal(t, bought.Save.Token-45, refilled.Save.Token)
			replay, err := model.ApplyGachaAction(user.Id, refresh, now)
			require.NoError(t, err)
			require.Equal(t, refilled, replay)
			_, err = model.ApplyGachaAction(user.Id, command("shop", "mat_r", profile.Save.Market.TokenSlot), now)
			require.ErrorIs(t, err, model.ErrGachaShopLimit)
		}
		for _, hour := range []int{9, 14, 21} {
			boundary := day.Add(time.Duration(hour) * time.Hour)
			profile, err = model.GetGachaProfile(user.Id, boundary)
			require.NoError(t, err)
			require.Equal(t, purchases, profile.Save.Daily.ShopBought, "other shops' free restocks cannot erase daily usage")
			require.Equal(t, day.UnixMilli(), profile.Save.Market.TokenSlot)
			_, err = model.ApplyGachaAction(user.Id, command("shop", "mat_r", profile.Save.Market.TokenSlot), boundary)
			require.ErrorIs(t, err, model.ErrGachaShopLimit)
		}
		tomorrow := day.Add(24 * time.Hour)
		replay, err := model.ApplyGachaAction(user.Id, purchase, tomorrow)
		require.NoError(t, err)
		require.Equal(t, twentieth, replay)
		profile, err = model.GetGachaProfile(user.Id, tomorrow)
		require.NoError(t, err)
		require.Empty(t, profile.Save.Daily.ShopBought)
		renewed, err := model.ApplyGachaAction(user.Id, command("shop", "gold", profile.Save.Market.TokenSlot), tomorrow)
		require.NoError(t, err)
		require.Equal(t, map[string]int{"gold": 1}, renewed.Save.Daily.ShopBought)
	})
	t.Run("token_quote_survives_special_currency_stock_window", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Token = 100
		seedGachaState(t, user.Id, state)
		quote := state.Market.TokenSlot
		first, err := model.ApplyGachaAction(user.Id, command("shop", "gold", quote), now)
		require.NoError(t, err)
		second, err := model.ApplyGachaAction(user.Id, command("shop", "gold", quote), day.Add(9*time.Hour))
		require.NoError(t, err)
		require.Equal(t, map[string]int{"gold": 2}, second.Save.Daily.ShopBought)
		require.Equal(t, first.Save.Token-30, second.Save.Token)
	})
	t.Run("special_currency_purchase_quote_still_expires_at_its_restock", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Mats["arena_coin"] = 1000
		state.Daily.ShopBought = map[string]int{"gold": 19}
		seedGachaState(t, user.Id, state)
		purchase := command("shop", "arena_lens", state.Market.Slot)
		first, err := model.ApplyGachaAction(user.Id, purchase, now)
		require.NoError(t, err)
		next := time.UnixMilli(first.Save.Market.Next)
		replay, err := model.ApplyGachaAction(user.Id, purchase, next)
		require.NoError(t, err)
		require.Equal(t, first, replay)
		purchase.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, purchase, next)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		persisted := gachaState(t, user.Id, next)
		require.Equal(t, first.Save.Mats["arena_coin"], persisted.Mats["arena_coin"])
		require.Equal(t, state.Daily.ShopBought, persisted.Daily.ShopBought)
		renewed, err := model.ApplyGachaAction(user.Id, command("shop", "arena_lens", persisted.Market.Slot), next)
		require.NoError(t, err)
		require.Equal(t, persisted.Mats["arena_coin"]-95, renewed.Save.Mats["arena_coin"])
		require.Equal(t, state.Daily.ShopBought, renewed.Save.Daily.ShopBought)
	})
	t.Run("failed_shop_payment_capacity_or_receipt_does_not_consume_daily_purchase", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Daily.ShopBought = map[string]int{"mat_r": 19}
		state.Token, state.Gold = 100, 1_000_000_000
		seedGachaState(t, user.Id, state)
		purchase := command("shop", "gold", state.Market.TokenSlot)
		_, err := model.ApplyGachaAction(user.Id, purchase, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		persisted := gachaState(t, user.Id, now)
		require.Equal(t, state.Daily.ShopBought, persisted.Daily.ShopBought)
		require.Equal(t, state.Token, persisted.Token)
		persisted.Token, persisted.Gold = 20, 600
		seedGachaState(t, user.Id, persisted)
		_, err = model.ApplyGachaAction(user.Id, purchase, now)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		persisted = gachaState(t, user.Id, now)
		require.Equal(t, state.Daily.ShopBought, persisted.Daily.ShopBought)
		require.Equal(t, 20, persisted.Token)
		persisted.Token = 100
		seedGachaState(t, user.Id, persisted)
		injected := errors.New("isolated token shop receipt failure")
		callback := "gacha_test_token_shop_receipt"
		require.NoError(t, model.DB.Callback().Create().Before("gorm:create").Register(callback, func(tx *gorm.DB) {
			if tx.Statement.Table == "gacha_actions" {
				tx.AddError(injected)
			}
		}))
		_, err = model.ApplyGachaAction(user.Id, purchase, now)
		require.NoError(t, model.DB.Callback().Create().Remove(callback))
		require.ErrorIs(t, err, injected)
		persisted = gachaState(t, user.Id, now)
		require.Equal(t, state.Daily.ShopBought, persisted.Daily.ShopBought)
		require.Equal(t, 100, persisted.Token)
		require.Equal(t, 600, persisted.Gold)
		accepted, err := model.ApplyGachaAction(user.Id, purchase, now)
		require.NoError(t, err)
		require.Equal(t, map[string]int{"mat_r": 19, "gold": 1}, accepted.Save.Daily.ShopBought)
		require.Equal(t, 70, accepted.Save.Token)
		require.Equal(t, 750, accepted.Save.Gold)
	})
	t.Run("unmerged_draft_visible_token_stock_is_preserved_once", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Market.TokenSlot, state.Market.TokenNext = 0, 0
		state.Market.Bought = map[string]int{"gold": 2, "stamina_supply": 1, "arena_lens": 1}
		state.Daily.ShopBought = map[string]int{"mat_r": 3, "gold": 2}
		seedGachaState(t, user.Id, state)
		expected := map[string]int{"mat_r": 3, "gold": 2, "stamina_supply": 1}
		for _, point := range []time.Time{now, now, day.Add(9 * time.Hour), day.Add(14 * time.Hour)} {
			persisted := gachaState(t, user.Id, point)
			require.Equal(t, expected, persisted.Daily.ShopBought)
			require.NotContains(t, persisted.Market.Bought, "gold")
			require.NotContains(t, persisted.Market.Bought, "stamina_supply")
		}
	})
	t.Run("unmerged_draft_previous_saved_day_does_not_consume_today", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, day.Add(-time.Hour))
		state.Market.TokenSlot, state.Market.TokenNext = 0, 0
		state.Market.Bought = map[string]int{"gold": 2, "stamina_supply": 1, "arena_lens": 1}
		state.Daily.ShopBought = map[string]int{"mat_r": 19}
		state.Token = 100
		seedGachaState(t, user.Id, state)
		persisted := gachaState(t, user.Id, now)
		require.Empty(t, persisted.Daily.ShopBought, "migration reads the saved date before daily regeneration")
		require.Equal(t, map[string]int{"arena_lens": 1}, persisted.Market.Bought, "the special-currency overnight window is unchanged")
		bought, err := model.ApplyGachaAction(user.Id, command("shop", "gold", persisted.Market.TokenSlot), now)
		require.NoError(t, err)
		require.Equal(t, map[string]int{"gold": 1}, bought.Save.Daily.ShopBought)
	})
}
