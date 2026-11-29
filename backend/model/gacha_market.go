package model

import (
	_ "embed"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type GachaShopItem struct {
	ID       string `json:"id"`
	Shop     string `json:"shop"`
	Resource string `json:"resource"`
	Amount   int    `json:"amount"`
	Price    int    `json:"price"`
	Limit    int    `json:"limit"`
}

type GachaMarketRules struct {
	RefreshPrice       int                     `json:"refresh_price"`
	DungeonCoins       []int                   `json:"dungeon_coins"`
	ExpeditionBase     int                     `json:"expedition_base"`
	ExpeditionPerFloor int                     `json:"expedition_per_floor"`
	ChallengeWin       int                     `json:"challenge_win"`
	ChallengeLoss      int                     `json:"challenge_loss"`
	LadderRewards      []GachaLadderRewardTier `json:"ladder_rewards"`
	Packs              map[string]int          `json:"packs"`
	Offers             []GachaShopItem         `json:"offers"`
}

type GachaMarketStock struct {
	Slot   int64          `json:"slot"`
	Next   int64          `json:"next"`
	Bought map[string]int `json:"bought"`
}

//go:embed gacha_market.json
var gachaMarketJSON []byte

var gachaMarket = func() GachaMarketRules {
	var rules GachaMarketRules
	if err := common.Unmarshal(gachaMarketJSON, &rules); err != nil {
		panic(err)
	}
	validAmount := func(amount int) bool { return amount > 0 && amount <= gachaMaxResource }
	if !validAmount(rules.RefreshPrice) || len(rules.DungeonCoins) != 6 || !validAmount(rules.ExpeditionBase) || !validAmount(rules.ExpeditionPerFloor) || !validAmount(rules.ChallengeLoss) || !validAmount(rules.ChallengeWin) || rules.ChallengeWin < rules.ChallengeLoss {
		panic("invalid market economy")
	}
	for _, amount := range rules.DungeonCoins {
		if !validAmount(amount) {
			panic("invalid dungeon currency reward")
		}
	}
	for id, amount := range rules.Packs {
		if !validAmount(amount) || id != "stamina_pack_"+strconv.Itoa(amount) {
			panic("invalid stamina pack")
		}
	}
	seen := map[string]bool{}
	for _, offer := range rules.Offers {
		currency := gachaShopCurrency(offer.Shop)
		if offer.ID == "" || seen[offer.ID] || currency == "" || offer.Resource == "" || strings.Contains(offer.Resource, ":") || offer.Resource == currency || !validAmount(offer.Price) || !validAmount(offer.Amount) || !validAmount(offer.Limit) {
			panic("invalid market offer")
		}
		seen[offer.ID] = true
	}
	return rules
}()

func gachaShopCurrency(shop string) string {
	switch shop {
	case "token":
		return "token"
	case "arena", "dungeon", "expedition":
		return shop + "_coin"
	}
	return ""
}

func gachaShopItem(id string) *GachaShopItem {
	for index := range gachaMarket.Offers {
		if gachaMarket.Offers[index].ID == id {
			return &gachaMarket.Offers[index]
		}
	}
	return nil
}

func gachaMarketWindow(now time.Time) (int64, int64) {
	local := now.In(gameZone)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, gameZone)
	start, end := -3, 9
	switch {
	case local.Hour() >= 21:
		start, end = 21, 33
	case local.Hour() >= 14:
		start, end = 14, 21
	case local.Hour() >= 9:
		start, end = 9, 14
	}
	return day.Add(time.Duration(start) * time.Hour).UnixMilli(), day.Add(time.Duration(end) * time.Hour).UnixMilli()
}

func syncGachaMarket(state *GachaGameState, now time.Time) error {
	slot, next := gachaMarketWindow(now)
	stock := &state.Market
	if stock.Slot < 0 || stock.Slot > slot {
		return ErrGachaRunState
	}
	for id, used := range stock.Bought {
		offer := gachaShopItem(id)
		if offer == nil || used < 0 || used > offer.Limit {
			return ErrGachaRunState
		}
	}
	if stock.Slot != slot || stock.Bought == nil {
		bought := map[string]int{}
		if stock.Slot == 0 && state.Daily.Date == gachaDay(now) {
			for id, used := range state.Daily.ShopBought {
				if id == "stamina" {
					id = "stamina_supply"
				}
				item := gachaShopItem(id)
				if item == nil || item.Shop != "token" || used < 0 || used > 20 {
					return ErrGachaRunState
				}
				bought[id] = min(used, item.Limit)
			}
		}
		stock.Bought = bought
	}
	state.Daily.ShopBought = nil
	stock.Slot, stock.Next = slot, next
	return nil
}

func restoreMarketStamina(state *GachaGameState, amount, ceiling int, now time.Time) error {
	if amount < 1 || state.Stamina < 0 || state.Stamina > ceiling-amount {
		return ErrGachaCapacity
	}
	state.Stamina += amount
	if state.Stamina >= state.StaminaMax {
		state.StaminaTs = now.UnixMilli()
	}
	return nil
}

func buyGachaShopItem(state *GachaGameState, id string, now time.Time) error {
	item := gachaShopItem(id)
	if item == nil {
		return ErrGachaIntent
	}
	if state.Market.Bought[id] >= item.Limit {
		return ErrGachaShopLimit
	}
	currency := gachaShopCurrency(item.Shop)
	balance, known := gachaMailResource(state, currency)
	if !known || balance < item.Price {
		return ErrGachaFunds
	}
	if item.Resource == "stamina" {
		if err := restoreMarketStamina(state, item.Amount, state.StaminaMax, now); err != nil {
			return err
		}
	} else if _, carry := gachaCarry.Items[item.Resource]; carry {
		if err := grantGachaCarry(state, item.Resource, item.Amount); err != nil {
			return err
		}
	} else {
		current, ok := gachaMailResource(state, item.Resource)
		if !ok || current < 0 || current > gachaMaxResource-item.Amount {
			return ErrGachaCapacity
		}
		setGachaMailResource(state, item.Resource, current+item.Amount)
	}
	setGachaMailResource(state, currency, balance-item.Price)
	if state.Market.Bought == nil {
		state.Market.Bought = map[string]int{}
	}
	state.Market.Bought[id]++
	return nil
}

func validateGachaMarketIntent(intent GachaActionIntent) error {
	if intent.ItemID == nil || intent.GirlID != nil || intent.Count != nil || intent.Enabled != nil || intent.Config != nil || intent.Materials != nil || intent.Squad != nil || intent.OpponentID != nil || intent.QueueID != nil || intent.RoomID != nil || intent.StakeE != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "use_stamina_pack":
		if intent.Choice == nil && gachaMarket.Packs[*intent.ItemID] > 0 {
			return nil
		}
		return ErrGachaIntent
	case "shop":
		if gachaShopItem(*intent.ItemID) == nil {
			return ErrGachaIntent
		}
		if intent.Choice == nil {
			return nil
		}
	case "shop_refresh":
		if gachaShopCurrency(*intent.ItemID) == "" {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	if intent.Choice != nil {
		slot, err := strconv.ParseInt(*intent.Choice, 10, 64)
		if err == nil && slot > 0 && strconv.FormatInt(slot, 10) == *intent.Choice {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaMarketIntent(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	id := *intent.ItemID
	if intent.Choice != nil && *intent.Choice != strconv.FormatInt(state.Market.Slot, 10) {
		return ErrGachaShopLimit
	}
	switch intent.Action {
	case "shop":
		return buyGachaShopItem(state, id, now)
	case "use_stamina_pack":
		amount := gachaMarket.Packs[id]
		if amount == 0 || state.Mats[id] < 1 {
			return ErrGachaFunds
		}
		if err := restoreMarketStamina(state, amount, gachaMaxResource, now); err != nil {
			return err
		}
		state.Mats[id]--
		result.Drops = append(result.Drops, fmt.Sprintf("体力 +%d", amount))
	case "shop_refresh":
		if state.Token < gachaMarket.RefreshPrice {
			return ErrGachaFunds
		}
		used := false
		for key, count := range state.Market.Bought {
			if offer := gachaShopItem(key); offer != nil && offer.Shop == id && count > 0 {
				delete(state.Market.Bought, key)
				used = true
			}
		}
		if !used {
			return ErrGachaShopLimit
		}
		state.Token -= gachaMarket.RefreshPrice
		result.Drops = append(result.Drops, fmt.Sprintf("本店个人库存已补满 · 代币 −%d", gachaMarket.RefreshPrice))
	default:
		return ErrGachaIntent
	}
	return nil
}
