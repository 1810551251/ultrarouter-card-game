package model

import (
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaMarketPersonalWindowAndRefresh(t *testing.T) {
	day := time.Date(2026, 11, 28, 0, 0, 0, 0, gameZone)
	for _, hour := range []int{9, 14, 21} {
		boundary := day.Add(time.Duration(hour) * time.Hour)
		oldSlot, oldNext := gachaMarketWindow(boundary.Add(-time.Millisecond))
		newSlot, newNext := gachaMarketWindow(boundary)
		require.Equal(t, boundary.UnixMilli(), oldNext)
		require.Equal(t, oldNext, newSlot)
		assert.Less(t, oldSlot, newSlot)
		assert.Greater(t, newNext, newSlot)
	}
	beforeMidnight, _ := gachaMarketWindow(day.Add(-time.Millisecond))
	afterMidnight, _ := gachaMarketWindow(day)
	assert.Equal(t, beforeMidnight, afterMidnight)
	state := battleTestState([]string{"c01"}, 40, 3)
	state.Token = 1000
	state.StaminaMax = 120
	state.Daily.Date = gachaDay(day)
	state.Daily.ShopBought = map[string]int{"stamina": 20}
	require.NoError(t, syncGachaMarket(state, day))
	assert.Equal(t, 6, state.Market.Bought["stamina_supply"])
	assert.Empty(t, state.Daily.ShopBought)
	state.Mats["arena_coin"] = 240
	for _, id := range []string{"arena_pack_120", "arena_lens"} {
		require.NoError(t, buyGachaShopItem(state, id, day))
	}
	require.ErrorIs(t, buyGachaShopItem(state, "arena_pack_120", day), ErrGachaShopLimit)
	assert.Equal(t, 25, state.Mats["arena_coin"])
	assert.Equal(t, 1, state.CarryInventory["keepsake_lens"])
	id, slot := "arena", strconv.FormatInt(state.Market.Slot, 10)
	refresh := GachaActionIntent{Action: "shop_refresh", ItemID: &id, Choice: &slot}
	require.NoError(t, validateGachaMarketIntent(refresh))
	require.NoError(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, day))
	assert.Equal(t, 820, state.Token)
	assert.Equal(t, 6, state.Market.Bought["stamina_supply"])
	require.ErrorIs(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, day), ErrGachaShopLimit)
	assert.Equal(t, 820, state.Token)
	require.NoError(t, syncGachaMarket(state, day.Add(9*time.Hour)))
	assert.Empty(t, state.Market.Bought)
	require.ErrorIs(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, day.Add(9*time.Hour)), ErrGachaShopLimit)
	pack := "stamina_pack_120"
	state.Stamina = 120
	use := GachaActionIntent{Action: "use_stamina_pack", ItemID: &pack}
	require.NoError(t, applyGachaMarketIntent(state, use, &GachaActionResult{}, day))
	assert.Equal(t, 240, state.Stamina)
	assert.Zero(t, state.Mats[pack])
	require.ErrorIs(t, applyGachaMarketIntent(state, use, &GachaActionResult{}, day), ErrGachaFunds)
}

func TestGachaMarketPayoutsAndSingleCarryInstance(t *testing.T) {
	for index, id := range gachaVoyage.Resources {
		point := gachaVoyage.Stages[id]
		require.Contains(t, point.Prize, GachaVoyagePrize{"dungeon_coin", gachaMarket.DungeonCoins[index]})
		require.Equal(t, point.Prize, point.SweepPrize)
		if id == "res_mine" {
			assert.Contains(t, point.SweepPrize, GachaVoyagePrize{"iv_solvent", 1})
		}
	}
	for index, rank := range []int{1, 3, 10, 50, 100, 101} {
		tier := gachaLadderTier(rank)
		assert.Equal(t, []int{300, 240, 180, 120, 80, 50}[index], tier.Token)
		assert.Equal(t, []int{100, 85, 70, 55, 40, 30}[index], tier.ArenaCoin)
		assert.Equal(t, []int{5, 4, 3, 2, 1, 1}[index], tier.Tickets)
	}
	state := battleTestState([]string{"c01", "c04"}, 40, 3)
	id, owner, other, stone := "keepsake_lens", "c01", "c04", "carry_stone_blue"
	require.NoError(t, grantGachaCarry(state, id, 2))
	state.Mats[stone] = 1
	operate := func(action string, hero, item *string) error {
		intent := GachaActionIntent{Action: action, GirlID: hero, ItemID: item}
		if err := validateGachaCarryIntent(intent); err != nil {
			return err
		}
		return applyGachaCarryAction(state, intent, &GachaActionResult{})
	}
	require.NoError(t, operate("carry_equip", &owner, &id))
	require.NoError(t, operate("carry_enhance", &owner, &stone))
	assert.Equal(t, 3, gachaCarryLevel(state.Girls[owner].CarryXP))
	require.ErrorIs(t, operate("carry_enhance", &owner, &stone), ErrGachaFunds)
	require.NoError(t, operate("carry_equip", &other, &id))
	assert.Zero(t, state.Girls[other].CarryXP)
	require.NoError(t, operate("carry_remove", &owner, nil))
	require.NoError(t, operate("carry_remove", &other, nil))
	require.NoError(t, operate("carry_equip", &other, &id))
	assert.Equal(t, 90, state.Girls[other].CarryXP)
	require.NoError(t, operate("carry_equip", &owner, &id))
	assert.Zero(t, state.Girls[owner].CarryXP)
	maximum := gachaCarry.LevelXP[len(gachaCarry.LevelXP)-1]
	state.Girls[other].CarryXP, state.Mats[stone] = maximum-1, 2
	require.NoError(t, operate("carry_enhance", &other, &stone))
	assert.Equal(t, maximum, state.Girls[other].CarryXP)
	require.ErrorIs(t, operate("carry_enhance", &other, &stone), ErrGachaCultivationLocked)
	assert.Equal(t, 1, state.Mats[stone])
	assert.True(t, validGachaCarryState(state))
}

func TestGachaMarketPacksAndRefusedOrdersPreserveBalances(t *testing.T) {
	now := time.Date(2026, 11, 28, 14, 0, 0, 0, gameZone)
	state := battleTestState([]string{"c01"}, 40, 3)
	state.StaminaMax = 120
	require.NoError(t, syncGachaMarket(state, now))
	for id, amount := range gachaMarket.Packs {
		state.Mats[id], state.Stamina = 1, gachaMaxResource-amount+1
		use := GachaActionIntent{Action: "use_stamina_pack", ItemID: &id}
		require.NoError(t, validateGachaMarketIntent(use))
		require.ErrorIs(t, applyGachaMarketIntent(state, use, &GachaActionResult{}, now), ErrGachaCapacity)
		assert.Equal(t, 1, state.Mats[id])
		assert.Equal(t, gachaMaxResource-amount+1, state.Stamina)
		state.Stamina--
		require.NoError(t, applyGachaMarketIntent(state, use, &GachaActionResult{}, now))
		assert.Equal(t, gachaMaxResource, state.Stamina)
		assert.Zero(t, state.Mats[id])
	}
	state.Token = 100
	stamina, unknown, quantity := "stamina_supply", "shard:c01", 12
	for _, intent := range []GachaActionIntent{
		{Action: "shop", ItemID: &unknown}, {Action: "shop", ItemID: &stamina, Count: &quantity},
		{Action: "shop", ItemID: &stamina, Materials: map[string]int{"gold": 1}},
	} {
		assert.ErrorIs(t, validateGachaMarketIntent(intent), ErrGachaIntent)
	}
	require.ErrorIs(t, buyGachaShopItem(state, stamina, now), ErrGachaCapacity)
	assert.Equal(t, 100, state.Token)
	assert.Empty(t, state.Market.Bought)
	state.Mats["arena_coin"] = 20
	require.ErrorIs(t, buyGachaShopItem(state, "arena_pack_120", now), ErrGachaFunds)
	assert.Equal(t, 20, state.Mats["arena_coin"])
	assert.Zero(t, state.Mats["stamina_pack_120"])
	assert.Empty(t, state.Market.Bought)
}

func TestGachaMarketRecurringStaminaAndTokenBounds(t *testing.T) {
	offer := gachaShopItem("stamina_supply")
	require.NotNil(t, offer)
	require.Greater(t, offer.Price, offer.Amount)
	for _, stage := range gachaCatalog.Stages {
		payout := gachaBattleTokenRange(&stage)
		require.LessOrEqual(t, payout[0], payout[1], stage.ID)
		require.LessOrEqual(t, 2*payout[1], stage.Cost, stage.ID)
	}
	for floor := 1; floor <= gachaExpeditionFloors; floor++ {
		snapshot := GachaRunSnapshot{Mode: "expedition", Week: "2026-W48", Floor: floor, Route: "fortune", MultiUsed: true, RulesVersion: gachaUncappedTokenVersion}
		stage, err := specialGachaStageFromSnapshot(snapshot, "expedition")
		require.NoError(t, err)
		state := GachaGameState{Daily: GachaGameDaily{TokenGained: 1000}}
		tokens, err := awardGachaBattleTokens(&state, stage, &snapshot)
		require.NoError(t, err)
		require.Positive(t, tokens)
		require.LessOrEqual(t, tokens, stage.Cost)
		require.Equal(t, 1000+tokens, state.Daily.TokenGained)
	}
}
