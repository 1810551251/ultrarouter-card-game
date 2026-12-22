package model_test

import (
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Invoked by the existing SQLite/MySQL/PostgreSQL authority matrix. This test
// must not be reported as executed when a compatible disposable host is absent.
func runGachaReformMatrix(t *testing.T, now time.Time) {
	t.Run("reform_equipment_refund_capacity_is_atomic", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id, slot := "c01", "head"
		state.Girls[id].Star = 2
		state.Girls[id].Equipment = map[string]model.GachaEquipmentPiece{slot: {Level: 2}}
		state.Mats["stellar_core"] = 2
		seedGachaState(t, user.Id, state)
		out, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "gear_star", GirlID: &id, ItemID: &slot}, now)
		require.NoError(t, err)
		require.Equal(t, 1, out.Save.Girls[id].Investment.Paid["stellar_core"])
		state = out.Save
		state.Mats["stellar_core"] = 1_000_000_000
		seedGachaState(t, user.Id, state)
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "card_rebirth", GirlID: &id}
		_, err = model.ApplyGachaAction(user.Id, in, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		state = gachaState(t, user.Id, now)
		require.Equal(t, 1, state.Girls[id].Equipment[slot].Star)
		require.Equal(t, 1, state.Girls[id].Investment.Paid["stellar_core"])
		state.Mats["stellar_core"] = 1
		seedGachaState(t, user.Id, state)
		out, err = model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		require.Equal(t, 2, out.Save.Mats["stellar_core"])
		replay, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
		in.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, in, now)
		require.Error(t, err)
	})
	t.Run("reform_artifact_concurrent_rank_and_rebirth_conserve_items", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id, key, slot := "c01", "g2:ruby:red:blaze:1:1:0::0", 1
		state.Girls[id].Sockets = 1
		state.Girls[id].Gems[0] = key
		state.GemInventory[key] = 2
		state.Mats["gem_xp_1"] = 10
		seedGachaState(t, user.Id, state)
		feed := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "gem2_feed", GirlID: &id, ItemID: &key, Count: &slot, Materials: map[string]int{"gem_xp_1": 1}}
		out, err := model.ApplyGachaAction(user.Id, feed, now)
		require.NoError(t, err)
		replay, err := model.ApplyGachaAction(user.Id, feed, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
		rankKey := out.Save.Girls[id].Gems[0]
		require.Equal(t, "g2:ruby:red:blaze:1:1:20::0", rankKey)
		results := make(chan *model.GachaActionResult, 2)
		var wg sync.WaitGroup
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				result, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "gem2_rank", GirlID: &id, ItemID: &rankKey, Count: &slot, Materials: map[string]int{key: 1}}, now)
				if err == nil {
					results <- result
				}
			}()
		}
		wg.Wait()
		close(results)
		require.Len(t, results, 1)
		out = <-results
		trained := out.Save.Girls[id].Gems[0]
		require.Equal(t, "g2:ruby:red:blaze:1:2:20::0", trained)
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "card_rebirth", GirlID: &id}
		out, err = model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		require.Equal(t, 1, out.Save.GemInventory[trained])
		require.Equal(t, 1, out.Save.GemInventory[key])
		require.Equal(t, 9, out.Save.Mats["gem_xp_1"])
		replay, err = model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
	})
	t.Run("reform_concurrent_gold_draw_and_replay", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Gold = 100_000 * testGoldUnit
		seedGachaState(t, user.Id, state)
		day, count := state.Daily.Date, 1
		results := make(chan *model.GachaActionResult, 8)
		intents := make(chan model.GachaActionIntent, 8)
		var group sync.WaitGroup
		for i := 0; i < 8; i++ {
			group.Add(1)
			go func() {
				defer group.Done()
				in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "gold_draw", Choice: &day, Count: &count}
				out, err := model.ApplyGachaAction(user.Id, in, now)
				if err == nil {
					results <- out
					intents <- in
				}
			}()
		}
		group.Wait()
		close(results)
		close(intents)
		require.Len(t, results, 1, "concurrent distinct UUIDs cannot bypass the daily ordinal")
		out := <-results
		in := <-intents
		replay, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
		profile, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 1, profile.Save.Daily.GoldDraws)
		require.Equal(t, out.Save.Gold, profile.Save.Gold)
	})
	t.Run("reform_legacy_refunds_and_repeated_profile_reads", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.ReformEdition = 0
		state.CardInvestmentEdition = 0
		for _, own := range state.Girls {
			own.Investment = nil
		}
		own := state.Girls["c01"]
		own.Level = 60
		own.Star = 5
		own.Equipment = map[string]model.GachaEquipmentPiece{"head": {Level: 10, Star: 3}}
		state.Captain.Level = 60
		own.IVValues = []int{1, 2, 3, 4, 5, 6}
		seedGachaState(t, user.Id, state)
		first, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		second, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, first.Save.Girls["c01"].Investment, second.Save.Girls["c01"].Investment)
		require.Equal(t, []int{1, 2, 3, 5, 6, 4}, second.Save.Girls["c01"].IVValues)
		require.Zero(t, second.Save.Girls["c01"].Investment.Paid["stellar_core"])
		id := "c01"
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "card_rebirth", GirlID: &id}
		out, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		replayed, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replayed)
		require.Equal(t, 12, out.Save.Mats["gear_rivet"])
		require.Zero(t, out.Save.Mats["stellar_core"])
		in.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, in, now)
		require.Error(t, err)
	})
}
