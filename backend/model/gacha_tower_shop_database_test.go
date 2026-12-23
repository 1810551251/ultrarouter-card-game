package model_test

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func runGachaTowerShopMatrix(t *testing.T, now time.Time) {
	t.Run("trial_shop_legacy_state_upgrade_keeps_material_limits", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		view, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		view.Save.Tower.ShopShards = nil // Released JSON has no hero shelf.
		view.Save.Tower.Bought["tower_curio_orange"] = 1
		seedGachaState(t, owner.Id, view.Save)
		upgraded, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		require.Len(t, upgraded.Save.Tower.ShopShards, 4)
		require.Equal(t, 1, upgraded.Save.Tower.Bought["tower_curio_orange"])
		reloaded, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		require.Equal(t, upgraded.Save.Tower.ShopShards, reloaded.Save.Tower.ShopShards)
		require.Equal(t, upgraded.Save.Tower.Bought, reloaded.Save.Tower.Bought)
	})
	t.Run("trial_shop_persistence_replay_rollover_and_atomicity", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		view, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		require.Len(t, view.Save.Tower.ShopShards, 4)
		again, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		require.Equal(t, view.Save.Tower.ShopShards, again.Save.Tower.ShopShards)
		var offer model.GachaShopItem
		for _, o := range view.Rules.Offers {
			if strings.HasPrefix(o.Resource, "shard:") {
				offer = o
				break
			}
		}
		require.NotEmpty(t, offer.ID)
		s := view.Save
		s.Mats["trial_coin"] = offer.Price * offer.Limit
		seedGachaState(t, owner.Id, s)
		count, round := 2, fmt.Sprint(s.Tower.Round)
		intent := model.GachaActionIntent{Action: "tower_shop", RequestID: uuid.NewString(), ItemID: &offer.ID, Count: &count, Choice: &round}
		out, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, offer.Price*(offer.Limit-count), out.Save.Mats["trial_coin"])
		id := strings.TrimPrefix(offer.Resource, "shard:")
		require.Equal(t, offer.Amount*count, out.Save.Girls[id].Shards)
		retry, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		// Compare the API receipt. Runtime-only feature maps and omitted empty
		// inventories are intentionally not persisted in receipt JSON.
		firstJSON, err := common.Marshal(out)
		require.NoError(t, err)
		retryJSON, err := common.Marshal(retry)
		require.NoError(t, err)
		require.JSONEq(t, string(firstJSON), string(retryJSON))
		count = offer.Limit - count + 1
		intent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(owner.Id, intent, now)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		count--
		intent.RequestID = uuid.NewString()
		out, err = model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		count = 1
		intent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(owner.Id, intent, now)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		fresh := gachaState(t, owner.Id, now)
		require.Zero(t, fresh.Mats["trial_coin"])
		require.Equal(t, offer.Amount*offer.Limit, fresh.Girls[id].Shards)
		// A failed receipt must roll back both the shard credit and coin debit.
		fresh.Tower.Bought[offer.ID] = 0
		fresh.Mats["trial_coin"] = offer.Price
		seedGachaState(t, owner.Id, fresh)
		callback := "trial_shop_receipt_failure"
		require.NoError(t, model.DB.Callback().Create().Before("gorm:create").Register(callback, func(tx *gorm.DB) {
			if tx.Statement.Table == "gacha_actions" {
				tx.AddError(fmt.Errorf("injected receipt failure"))
			}
		}))
		_, err = model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, model.DB.Callback().Create().Remove(callback))
		require.Error(t, err)
		after := gachaState(t, owner.Id, now)
		require.Equal(t, fresh.Mats["trial_coin"], after.Mats["trial_coin"])
		require.Equal(t, fresh.Girls[id].Shards, after.Girls[id].Shards)
		require.Zero(t, after.Tower.Bought[offer.ID])
		next := now.AddDate(0, 0, 7)
		_, err = model.ApplyGachaAction(owner.Id, intent, next)
		require.ErrorIs(t, err, model.ErrGachaIntent)
		newView, err := model.GetGachaTower(owner.Id, next)
		require.NoError(t, err)
		require.NotEqual(t, view.Save.Tower.ShopWeek, newView.Save.Tower.ShopWeek)
		require.Len(t, newView.Save.Tower.ShopShards, 4)
		require.Empty(t, newView.Save.Tower.Bought)
	})
	t.Run("trial_shop_concurrent_purchases_cannot_exceed_limit", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		view, err := model.GetGachaTower(owner.Id, now)
		require.NoError(t, err)
		var offer model.GachaShopItem
		for _, item := range view.Rules.Offers {
			if strings.HasPrefix(item.Resource, "shard:") {
				offer = item
				break
			}
		}
		require.NotEmpty(t, offer.ID)
		view.Save.Mats["trial_coin"] = offer.Price * 8
		seedGachaState(t, owner.Id, view.Save)
		count, round := 1, fmt.Sprint(view.Save.Tower.Round)
		results := make(chan error, 8)
		start := make(chan struct{})
		var group sync.WaitGroup
		for i := 0; i < 8; i++ {
			group.Add(1)
			go func() {
				defer group.Done()
				<-start
				_, err := model.ApplyGachaAction(owner.Id, model.GachaActionIntent{Action: "tower_shop", RequestID: uuid.NewString(), ItemID: &offer.ID, Choice: &round, Count: &count}, now)
				results <- err
			}()
		}
		close(start)
		group.Wait()
		close(results)
		success := 0
		for err := range results {
			if err == nil {
				success++
			} else {
				require.ErrorIs(t, err, model.ErrGachaShopLimit)
			}
		}
		require.Equal(t, offer.Limit, success)
		after := gachaState(t, owner.Id, now)
		require.Equal(t, offer.Price*(8-offer.Limit), after.Mats["trial_coin"])
		require.Equal(t, offer.Limit, after.Tower.Bought[offer.ID])
		require.Equal(t, offer.Limit*offer.Amount, after.Girls[strings.TrimPrefix(offer.Resource, "shard:")].Shards)
	})
}
