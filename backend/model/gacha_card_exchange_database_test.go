package model_test

import (
	"maps"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Runs under each dialect of TestGachaAuthorityDatabaseMatrix.
func runGachaCardExchangeMatrix(t *testing.T, now time.Time) {
	t.Run("card_gold_ten_without_permits_preserves_pity_and_replays_once", func(t *testing.T) {
		at := time.Date(2026, 12, 16, 6, 0, 0, 0, time.UTC)
		user := gachaVeteran(t, at)
		s := gachaState(t, user.Id, at)
		s.Gold, s.Progression.Permits, s.Pity, s.TotalPull = 9999, 0, 89, 89
		seedGachaState(t, user.Id, s)
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "gacha", Count: ptrTo(10), Choice: ptrTo("gold")}
		_, err := model.ApplyGachaAction(user.Id, in, at)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		s.Gold = 10000
		seedGachaState(t, user.Id, s)
		out, err := model.ApplyGachaAction(user.Id, in, at)
		require.NoError(t, err)
		require.Len(t, out.Results, 10)
		require.Equal(t, 89, out.Save.Pity)
		require.Equal(t, 89, out.Save.TotalPull)
		require.Zero(t, out.Save.Progression.Permits)
		require.Equal(t, 5000, out.Save.Gold)
		require.Equal(t, 5000, out.GoldRebate)
		for i, pull := range out.Results {
			require.Positive(t, out.Save.Girls[pull.GirlID].Star)
			require.Contains(t, []string{"B", "A", "R", "S"}, out.Save.History[i].Rarity)
		}
		replay, err := model.ApplyGachaAction(user.Id, in, at)
		require.NoError(t, err)
		require.Equal(t, out.Results, replay.Results)
		require.Equal(t, out.Revision, replay.Revision)
		require.Equal(t, 5000, gachaState(t, user.Id, at).Gold)
	})
	stock := func(s *model.GachaGameState, id string) model.GachaActionIntent {
		offer, quote := "card_offer_"+id, strconv.FormatInt(s.Market.CardSlot, 10)
		if !slices.Contains(s.Market.Cards, offer) {
			s.Market.Cards[len(s.Market.Cards)-1] = offer
		}
		return model.GachaActionIntent{Action: "shop", ItemID: &offer, Choice: &quote}
	}
	t.Run("card_shelf_upgrade_and_paid_refresh_persist_only_the_quoted_stock", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		s.Market.Cards, s.Market.CardSlot = nil, 0
		s.Market.Bought = map[string]int{"card_offer_c11": 1, "arena_pack_30": 1}
		s.Mats["card_stone_sr"], s.Token = 123, 100
		seedGachaState(t, user.Id, s)
		first, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Len(t, first.Save.Market.Cards, 14)
		again, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, first.Save.Market, again.Save.Market)
		require.Equal(t, first.Market.Offers, again.Market.Offers)
		require.Equal(t, 123, again.Save.Mats["card_stone_sr"])
		shop, quote := "card", strconv.FormatInt(first.Save.Market.CardSlot, 10)
		refresh := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "shop_refresh", ItemID: &shop, Choice: &quote}
		paid, err := model.ApplyGachaAction(user.Id, refresh, now)
		require.NoError(t, err)
		require.Equal(t, 100-first.Market.CardRefreshPrice, paid.Save.Token)
		require.Equal(t, map[string]int{"arena_pack_30": 1}, paid.Save.Market.Bought)
		replay, err := model.ApplyGachaAction(user.Id, refresh, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, paid, replay)
		refresh.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, refresh, now)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		stored := gachaState(t, user.Id, now)
		require.Equal(t, paid.Save.Market, stored.Market)
		require.Equal(t, paid.Save.Token, stored.Token)
	})
	t.Run("card_stones_keep_quality_and_lose_value_when_exchanged_for_fragments", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Girls["c11"] = &model.GachaOwnedGirl{Star: 2, Level: 1, Copies: 5}
		state.Girls["c14"] = &model.GachaOwnedGirl{Star: 2, Level: 1}
		state.Mats["card_stone_r"], state.Mats["card_stone_s"] = 100, 100
		state.Market.Bought["card_trade_r"], state.Market.Bought["card_trade_s"] = 3, 8
		purchase := stock(state, "c14")
		seedGachaState(t, user.Id, state)
		profile, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err, "retired purchases must not lock an existing save")
		for _, id := range []string{"card_trade_r", "card_trade_s"} {
			require.NotContains(t, profile.Save.Market.Bought, id)
			_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "shop", ItemID: &id, RequestID: uuid.NewString()}, now)
			require.ErrorIs(t, err, model.ErrGachaIntent)
		}
		act := func(intent model.GachaActionIntent) *model.GachaActionResult {
			intent.RequestID = uuid.NewString()
			out, err := model.ApplyGachaAction(user.Id, intent, now)
			require.NoError(t, err)
			replay, err := model.ApplyGachaAction(user.Id, intent, now)
			require.NoError(t, err)
			requireGachaWireEqual(t, out, replay, "retries cannot mint stones or fragments")
			return out
		}
		id, mode := "c11", "copy"
		var dismantled *model.GachaActionResult
		for range 5 {
			dismantled = act(model.GachaActionIntent{Action: "card_dismantle", GirlID: &id, Choice: &mode})
		}
		require.Equal(t, 60, dismantled.Save.Mats["card_stone_sr"])
		require.Zero(t, dismantled.Save.Girls[id].Copies)
		bought := act(purchase)
		require.Equal(t, 50, bought.Save.Mats["card_stone_sr"])
		require.Equal(t, 100, bought.Save.Mats["card_stone_r"])
		require.Equal(t, 100, bought.Save.Mats["card_stone_s"])
		require.Equal(t, 5, bought.Save.Girls["c14"].Shards)
		require.Less(t, bought.Save.Girls["c14"].Shards, 5*15, "five recycled SR copies yield 75 fragments directly")
		require.Equal(t, 2, bought.Save.Girls["c14"].Star)
		require.Zero(t, bought.Save.Girls["c14"].Copies)
	})
	t.Run("card_colored_breakthrough_spending_and_rebirth_are_atomic", func(t *testing.T) {
		probe := gachaVeteran(t, now)
		profile, err := model.GetGachaProfile(probe.Id, now)
		require.NoError(t, err)
		require.Len(t, profile.Training.BreakMaterials, 5)
		for _, tier := range profile.Training.BreakMaterials {
			grade, step := 0, 0
			for g, rule := range profile.Training.Grades {
				for p, level := range rule.PlusLevels {
					if level == tier.Level {
						grade, step = g, p
					}
				}
			}
			t.Run(tier.Color, func(t *testing.T) {
				user := gachaVeteran(t, now)
				state := gachaState(t, user.Id, now)
				id := "c01"
				state.Captain.Level = 150
				state.Girls[id].Level = tier.Level
				state.Girls[id].Training = &model.GachaCardTraining{Grade: grade, Plus: step}
				state.Gold, state.Mats["training_ink"], state.Mats["break_seal"] = 1_000_000*testGoldUnit, 1_000_000, 1_000_000
				keys := slices.Sorted(maps.Keys(tier.Materials))
				require.Len(t, keys, 4)
				for material, amount := range tier.Materials {
					state.Mats[material] = amount + 4
				}
				missing := keys[0]
				state.Mats[missing] = tier.Materials[missing] - 1
				seedGachaState(t, user.Id, state)
				var before, after model.GachaPlayer
				require.NoError(t, model.DB.First(&before, "user_id = ?", user.Id).Error)
				intent := model.GachaActionIntent{Action: "card_breakthrough", GirlID: &id, RequestID: uuid.NewString()}
				_, err := model.ApplyGachaAction(user.Id, intent, now)
				require.ErrorIs(t, err, model.ErrGachaFunds)
				require.NoError(t, model.DB.First(&after, "user_id = ?", user.Id).Error)
				require.Equal(t, before.State, after.State, "one missing colored material rolls back every price and rank change")
				require.Equal(t, before.Revision, after.Revision)
				var receipts int64
				require.NoError(t, model.DB.Model(&model.GachaAction{}).Where("user_id = ? AND request_id = ?", user.Id, intent.RequestID).Count(&receipts).Error)
				require.Zero(t, receipts)

				state.Mats[missing] = tier.Materials[missing] + 4
				seedGachaState(t, user.Id, state)
				spent, err := model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err)
				require.Equal(t, step+1, spent.Save.Girls[id].Training.Plus)
				for material, amount := range tier.Materials {
					require.Equal(t, 4, spent.Save.Mats[material], material)
					require.Equal(t, amount, spent.Save.Girls[id].Investment.Paid[material], material)
				}
				replay, err := model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err)
				requireGachaWireEqual(t, spent, replay, "breakthrough replay cannot spend colored materials twice")

				rebirth := model.GachaActionIntent{Action: "card_rebirth", GirlID: &id, RequestID: uuid.NewString()}
				refunded, err := model.ApplyGachaAction(user.Id, rebirth, now)
				require.NoError(t, err)
				require.Equal(t, state.Gold, refunded.Save.Gold)
				require.Equal(t, state.Mats["training_ink"], refunded.Save.Mats["training_ink"])
				require.Equal(t, state.Mats["break_seal"], refunded.Save.Mats["break_seal"])
				for material, amount := range tier.Materials {
					require.Equal(t, amount+4, refunded.Save.Mats[material], material)
				}
				require.Empty(t, refunded.Save.Girls[id].Investment.Paid)
				replay, err = model.ApplyGachaAction(user.Id, rebirth, now)
				require.NoError(t, err)
				requireGachaWireEqual(t, refunded, replay, "rebirth replay cannot mint another set of colored materials")
				rebirth.RequestID = uuid.NewString()
				_, err = model.ApplyGachaAction(user.Id, rebirth, now)
				require.ErrorIs(t, err, model.ErrGachaCultivationLocked)
			})
		}
	})
	t.Run("card_dismantle_preserves_inactive_and_trial_formations", func(t *testing.T) {
		for _, location := range []string{"inactive_preset", "trial", "reserve"} {
			t.Run(location, func(t *testing.T) {
				user := gachaVeteran(t, now)
				state := gachaState(t, user.Id, now)
				id, mode := "xs030", "owned"
				state.Girls[id] = &model.GachaOwnedGirl{Star: 2, Level: 1}
				switch location {
				case "inactive_preset":
					state.Teams[3] = []string{id}
				case "trial":
					state.Progression.TrialSquad = []string{id}
				case "reserve":
					state.Progression.ReserveSquad = []string{id}
				}
				seedGachaState(t, user.Id, state)
				var before, after model.GachaPlayer
				require.NoError(t, model.DB.First(&before, "user_id = ?", user.Id).Error)
				intent := model.GachaActionIntent{Action: "card_dismantle", RequestID: uuid.NewString(), GirlID: &id, Choice: &mode}
				_, err := model.ApplyGachaAction(user.Id, intent, now)
				require.ErrorIs(t, err, model.ErrGachaTeam)
				require.NoError(t, model.DB.First(&after, "user_id = ?", user.Id).Error)
				require.Equal(t, before.State, after.State, "rejecting the sale preserves every preset and resource")
				require.Equal(t, before.Revision, after.Revision)

				state.Teams[3] = []string{}
				state.Progression.TrialSquad, state.Progression.ReserveSquad = []string{}, []string{}
				seedGachaState(t, user.Id, state)
				out, err := model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err, "a failed dismantle does not consume the request receipt")
				require.Zero(t, out.Save.Girls[id].Star)
				require.Equal(t, 12, out.Save.Mats["card_stone_sr"])
				replay, err := model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err)
				requireGachaWireEqual(t, out, replay)
			})
		}
	})
	t.Run("card_exchange_selection_refund_and_replay", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.TotalPull = 500
		purchase := stock(state, "xs083")
		state.Mats["card_stone_sr"] = 60
		state.Mats["card_stone_r"] = 12
		state.Mats["card_stone_s"] = 12
		state.Mats["field_notes"] = 20
		state.Captain.Level = 20
		seedGachaState(t, user.Id, state)
		act := func(i model.GachaActionIntent) *model.GachaActionResult {
			i.RequestID = uuid.NewString()
			out, e := model.ApplyGachaAction(user.Id, i, now)
			require.NoError(t, e)
			replay, e := model.ApplyGachaAction(user.Id, i, now)
			require.NoError(t, e)
			require.Equal(t, out.Revision, replay.Revision)
			return out
		}
		fail := func(i model.GachaActionIntent) {
			i.RequestID = uuid.NewString()
			_, e := model.ApplyGachaAction(user.Id, i, now)
			require.Error(t, e)
		}
		for n := 1; n <= 20; n++ {
			act(model.GachaActionIntent{Action: "summon_chest", Count: &n})
		}
		fifth := 21
		fail(model.GachaActionIntent{Action: "summon_chest", Count: &fifth})
		forbidden, chosen := "xs039", "xs030"
		fail(model.GachaActionIntent{Action: "summon_choice", GirlID: &forbidden})
		out := act(model.GachaActionIntent{Action: "summon_choice", GirlID: &chosen})
		require.True(t, out.Results[0].IsNew)
		require.Zero(t, out.Save.Mats["summon_sr_choice"])
		fail(model.GachaActionIntent{Action: "summon_choice", GirlID: &chosen})
		before := out.Save.Mats["field_notes"]
		feed := act(model.GachaActionIntent{Action: "card_feed", GirlID: &chosen, Materials: map[string]int{"field_notes": 2}})
		require.Equal(t, 2, feed.Save.Girls[chosen].Investment.Paid["field_notes"])
		reborn := act(model.GachaActionIntent{Action: "card_rebirth", GirlID: &chosen})
		require.Equal(t, before, reborn.Save.Mats["field_notes"])
		require.Equal(t, 1, reborn.Save.Girls[chosen].Level)
		fail(model.GachaActionIntent{Action: "card_rebirth", GirlID: &chosen})
		mode := "owned"
		gone := act(model.GachaActionIntent{Action: "card_dismantle", GirlID: &chosen, Choice: &mode})
		require.Zero(t, gone.Save.Girls[chosen].Star)
		require.Equal(t, 72, gone.Save.Mats["card_stone_sr"])
		fail(model.GachaActionIntent{Action: "card_dismantle", GirlID: &chosen, Choice: &mode})
		for _, id := range []string{"card_trade_r", "card_trade_s"} {
			fail(model.GachaActionIntent{Action: "shop", ItemID: &id})
		}
		bought := act(purchase)
		require.Zero(t, bought.Save.Girls["xs083"].Star)
		require.Equal(t, 5, bought.Save.Girls["xs083"].Shards)
		require.Equal(t, 62, bought.Save.Mats["card_stone_sr"])
		require.Equal(t, 12, bought.Save.Mats["card_stone_r"])
		require.Equal(t, 12, bought.Save.Mats["card_stone_s"])
		fail(purchase)
		onTeam := bought.Save.Squad[0]
		fail(model.GachaActionIntent{Action: "card_dismantle", GirlID: &onTeam, Choice: &mode})
	})
	t.Run("card_rebirth_reprices_old_gold_once", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id := state.Squad[0]
		state.Gold, state.GoldUnitVersion = 5_000_000_000, 0
		state.CardInvestmentEdition = 2
		state.Girls[id].Investment = &model.GachaCardInvestment{Paid: map[string]int{"gold": 5_000_000, "field_notes": 2}}
		seedGachaState(t, user.Id, state)
		for range 2 {
			preview := gachaState(t, user.Id, now)
			require.Equal(t, 3, preview.CardInvestmentEdition)
			require.Equal(t, 2, preview.GoldUnitVersion)
			require.Equal(t, 500_000, preview.Gold)
			require.Equal(t, map[string]int{"gold": 500, "field_notes": 2}, preview.Girls[id].Investment.Paid)
		}
		intent := model.GachaActionIntent{Action: "card_rebirth", RequestID: uuid.NewString(), GirlID: &id}
		result, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		replay, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, result, replay, "retry must not refund twice")
		after := gachaState(t, user.Id, now)
		require.Equal(t, 500_500, after.Gold)
		require.Equal(t, state.Mats["field_notes"]+2, after.Mats["field_notes"])
		require.Empty(t, after.Girls[id].Investment.Paid)
	})
	t.Run("card_rebirth_preserves_historical_star_prices", func(t *testing.T) {
		for _, oldCost := range []int{240, 80} {
			t.Run(strconv.Itoa(oldCost), func(t *testing.T) {
				user := gachaVeteran(t, now)
				state := gachaState(t, user.Id, now)
				id := "xs039"
				card := &model.GachaOwnedGirl{Level: 60, Star: 6, Awakening: 2, Branch: model.GachaAwakeningBranches(id)[0].ID, Shards: 228}
				state.Girls[id], state.Mats["mat_ssr"] = card, 150
				if oldCost == 240 {
					state.CardInvestmentEdition = 0 // No ledger yet. Reconstruct from the historical schedule.
				} else {
					card.Investment = &model.GachaCardInvestment{Paid: map[string]int{"shard:" + id: oldCost}}
				}
				seedGachaState(t, user.Id, state)
				require.Equal(t, oldCost, gachaState(t, user.Id, now).Girls[id].Investment.Paid["shard:"+id])
				up, err := model.ApplyGachaAction(user.Id, cultivationIntent("star", id), now)
				require.NoError(t, err)
				require.Zero(t, up.Save.Girls[id].Shards)
				require.Equal(t, oldCost+228, up.Save.Girls[id].Investment.Paid["shard:"+id])
				intent := cultivationIntent("card_rebirth", id)
				out, err := model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err)
				require.Equal(t, 5, out.Save.Girls[id].Star)
				require.Equal(t, oldCost+228, out.Save.Girls[id].Shards)
				require.Empty(t, out.Save.Girls[id].Investment.Paid)
				_, err = model.ApplyGachaAction(user.Id, intent, now)
				require.NoError(t, err)
				require.Equal(t, oldCost+228, gachaState(t, user.Id, now).Girls[id].Shards)
			})
		}
	})
	t.Run("card_rebirth_legacy_conversion_once", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		id := s.Squad[0]
		s.CardInvestmentEdition = 0
		s.Girls[id].Investment = nil
		s.Girls[id].WeaponLevel = 1
		seedGachaState(t, user.Id, s)
		personal := gachaState(t, user.Id, now)
		amount := personal.Girls[id].Investment.Paid["forge_ore"]
		require.Positive(t, amount)
		result, e := model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "card_rebirth", RequestID: uuid.NewString(), GirlID: &id}, now)
		require.NoError(t, e)
		require.Equal(t, s.Mats["forge_ore"]+amount, result.Save.Mats["forge_ore"])
		again := gachaState(t, user.Id, now)
		require.Empty(t, again.Girls[id].Investment.Paid)
	})
	t.Run("card_exchange_concurrent_choice_has_one_winner_and_bound_replay", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Mats["summon_sr_choice"] = 1
		seedGachaState(t, user.Id, state)
		ids := []string{"xs030", "xs083"}
		requests := []string{uuid.NewString(), uuid.NewString()}
		results, errs := make([]*model.GachaActionResult, 2), make([]error, 2)
		var wg sync.WaitGroup
		for index := range 2 {
			wg.Go(func() {
				results[index], errs[index] = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "summon_choice", RequestID: requests[index], GirlID: &ids[index]}, now)
			})
		}
		wg.Wait()
		winner := 0
		if errs[0] != nil {
			winner = 1
		}
		require.NoError(t, errs[winner])
		require.ErrorIs(t, errs[1-winner], model.ErrGachaFunds)
		state = gachaState(t, user.Id, now)
		require.Zero(t, state.Mats["summon_sr_choice"])
		require.Positive(t, state.Girls[ids[winner]].Star)
		require.Nil(t, state.Girls[ids[1-winner]])
		replay, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "summon_choice", RequestID: requests[winner], GirlID: &ids[winner]}, now)
		require.NoError(t, err)
		require.Equal(t, results[winner].Revision, replay.Revision)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "summon_choice", RequestID: requests[winner], GirlID: &ids[1-winner]}, now)
		require.ErrorIs(t, err, model.ErrGachaReplay)
	})
	t.Run("card_dismantle_full_stones_rolls_back_refund_and_can_retry", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id, mode := "xs030", "owned"
		state.Girls[id] = &model.GachaOwnedGirl{Star: 2, Level: 2, Investment: &model.GachaCardInvestment{Paid: map[string]int{"field_notes": 1}}}
		state.Mats["field_notes"], state.Mats["card_stone_sr"] = 4, 1_000_000_000
		seedGachaState(t, user.Id, state)
		var before, after model.GachaPlayer
		require.NoError(t, model.DB.First(&before, "user_id = ?", user.Id).Error)
		intent := model.GachaActionIntent{Action: "card_dismantle", RequestID: uuid.NewString(), GirlID: &id, Choice: &mode}
		_, err := model.ApplyGachaAction(user.Id, intent, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		require.NoError(t, model.DB.First(&after, "user_id = ?", user.Id).Error)
		require.Equal(t, before.State, after.State)
		require.Equal(t, before.Revision, after.Revision)
		var recorded int64
		require.NoError(t, model.DB.Model(&model.GachaAction{}).Where("user_id = ? AND request_id = ?", user.Id, intent.RequestID).Count(&recorded).Error)
		require.Zero(t, recorded)
		state.Mats["card_stone_sr"] = 0
		seedGachaState(t, user.Id, state)
		out, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.Zero(t, out.Save.Girls[id].Star)
		require.Equal(t, 5, out.Save.Mats["field_notes"])
		require.Equal(t, 12, out.Save.Mats["card_stone_sr"])
	})
	t.Run("card_rebirth_denies_unsettled_battle_and_keeps_resources", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id := state.Squad[0]
		state.Girls[id].Level = 2
		state.Girls[id].Investment = &model.GachaCardInvestment{Paid: map[string]int{"field_notes": 1}}
		seedGachaState(t, user.Id, state)
		run, err := model.StartGachaRun(user.Id, "s1", uuid.NewString(), now)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "card_rebirth", RequestID: uuid.NewString(), GirlID: &id}, now)
		require.ErrorIs(t, err, model.ErrGachaRunState)
		state = gachaState(t, user.Id, now)
		require.Equal(t, 2, state.Girls[id].Level)
		require.Equal(t, 1, state.Girls[id].Investment.Paid["field_notes"])
		_, err = model.FinishGachaRun(user.Id, run.ID, true, now)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "card_rebirth", RequestID: uuid.NewString(), GirlID: &id}, now)
		require.NoError(t, err)
	})
	t.Run("card_s_rarity_star_refund_and_independent_stone", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id, mode := "xs031", "owned"
		state.Girls[id] = &model.GachaOwnedGirl{Level: 1, Star: 3, Shards: 200}
		state.Mats["mat_r"] = 1000
		seedGachaState(t, user.Id, state)
		out, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "star", RequestID: uuid.NewString(), GirlID: &id}, now)
		require.NoError(t, err)
		require.Equal(t, 4, out.Save.Girls[id].Star)
		require.Less(t, out.Save.Mats["mat_r"], 1000)
		out, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "card_rebirth", RequestID: uuid.NewString(), GirlID: &id}, now)
		require.NoError(t, err)
		require.Equal(t, 1000, out.Save.Mats["mat_r"])
		require.Equal(t, 200, out.Save.Girls[id].Shards)
		require.Equal(t, 3, out.Save.Girls[id].Star)
		out, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "card_dismantle", RequestID: uuid.NewString(), GirlID: &id, Choice: &mode}, now)
		require.NoError(t, err)
		require.Equal(t, 10, out.Save.Mats["card_stone_s"])
		require.Zero(t, out.Save.Mats["card_stone_r"])
		require.Equal(t, 200, out.Save.Girls[id].Shards)
	})
}
