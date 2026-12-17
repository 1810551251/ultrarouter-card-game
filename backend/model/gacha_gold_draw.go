package model

import (
	_ "embed"
	"fmt"

	"github.com/QuantumNous/new-api/common"
)

type GachaGoldPrize struct {
	Gold   int `json:"gold"`
	Weight int `json:"weight"`
}

type GachaGoldDrawRules struct {
	Version    string           `json:"version"`
	Cost       int              `json:"cost"`
	DailyLimit int              `json:"daily_limit"`
	Timezone   string           `json:"timezone"`
	Prizes     []GachaGoldPrize `json:"prizes"`
}

type GachaGoldDrawReceipt struct {
	RequestID string `json:"request_id"`
	Version   string `json:"version"`
	Day       string `json:"day"`
	Ordinal   int    `json:"ordinal"`
	Cost      int    `json:"cost"`
	Rebate    int    `json:"rebate,omitempty"`
	Prize     int    `json:"prize"`
	Net       int    `json:"net"`
	Balance   int    `json:"balance"`
}

//go:embed catalogs/gacha_gold_draw.json
var gachaGoldDrawJSON []byte

var gachaGoldDrawRules = func() GachaGoldDrawRules {
	var rules GachaGoldDrawRules
	if err := common.Unmarshal(gachaGoldDrawJSON, &rules); err != nil {
		panic(err)
	}
	if err := validateGachaGoldDrawRules(rules); err != nil {
		panic(err)
	}
	rules.Cost *= gachaGoldUnit
	for index := range rules.Prizes {
		rules.Prizes[index].Gold *= gachaGoldUnit
	}
	return rules
}()

func validateGachaGoldDrawRules(r GachaGoldDrawRules) error {
	if r.Version == "" || r.Cost != 5000 || r.DailyLimit != 3 || r.Timezone != "Asia/Shanghai" || len(r.Prizes) < 2 {
		return ErrGachaIntent
	}
	total, previousGold, previousWeight := 0, 0, 101
	for _, prize := range r.Prizes {
		if prize.Gold < 1000 || prize.Gold > 100000 || prize.Gold <= previousGold || prize.Weight < 2 || prize.Weight >= previousWeight {
			return ErrGachaIntent
		}
		total += prize.Weight
		previousGold, previousWeight = prize.Gold, prize.Weight
	}
	if total != 100 || r.Prizes[0].Gold != 1000 || previousGold != 100000 {
		return ErrGachaIntent
	}
	return nil
}

// Kept as a view of the same configuration for existing host-side integrations.
var gachaGoldDrawPrizes = gachaGoldDrawRules.Prizes

func validateGachaGoldDraw(in GachaActionIntent) error {
	if in.Choice == nil || in.Count == nil || *in.Count < 1 || *in.Count > gachaGoldDrawRules.DailyLimit || in.GirlID != nil || in.Materials != nil || in.Config != nil || in.Squad != nil || in.Enabled != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	if in.ItemID != nil && (len(*in.ItemID) < 1 || len(*in.ItemID) > 64) {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*in.Choice); err != nil {
		return ErrGachaIntent
	}
	return nil
}

func gachaGoldDrawPrize(roll int) (int, error) {
	if roll < 0 || roll >= 100 {
		return 0, ErrGachaIntent
	}
	for _, prize := range gachaGoldDrawRules.Prizes {
		if roll < prize.Weight {
			return prize.Gold, nil
		}
		roll -= prize.Weight
	}
	return 0, ErrGachaRunState
}

func applyGachaGoldDraw(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaGoldDraw(in); err != nil {
		return err
	}
	rules := gachaGoldDrawRules
	// This check runs after receipt replay, so an accepted old-version request
	// can still recover its original result after the configuration changes.
	if in.ItemID != nil && *in.ItemID != rules.Version {
		return ErrGachaConcurrent
	}
	if *in.Choice != s.Daily.Date || *in.Count != s.Daily.GoldDraws+1 || s.Daily.GoldDraws >= rules.DailyLimit {
		return ErrGachaProgressionLimit
	}
	if s.Gold < rules.Cost {
		return ErrGachaFunds
	}
	// Reserve room for every possible result before charging or drawing.
	next := *s
	next.Gold -= rules.Cost
	if err := applyGachaGoldRebate(&next, rules.Cost, out); err != nil {
		return err
	}
	if next.Gold > gachaMaxGold-rules.Prizes[len(rules.Prizes)-1].Gold {
		return ErrGachaCapacity
	}
	roll, err := gachaRandom(100)
	if err != nil {
		return err
	}
	prize, err := gachaGoldDrawPrize(roll)
	if err != nil {
		return err
	}
	s.Gold = next.Gold + prize
	s.Daily.GoldSpent = next.Daily.GoldSpent
	s.Daily.GoldDraws++
	receipt := GachaGoldDrawReceipt{RequestID: in.RequestID, Version: rules.Version, Day: s.Daily.Date, Ordinal: s.Daily.GoldDraws, Cost: rules.Cost, Rebate: out.GoldRebate, Prize: prize, Net: prize - rules.Cost + out.GoldRebate, Balance: s.Gold}
	s.GoldDrawHistory = append([]GachaGoldDrawReceipt{receipt}, s.GoldDrawHistory...)
	if len(s.GoldDrawHistory) > 30 {
		s.GoldDrawHistory = s.GoldDrawHistory[:30]
	}
	out.GoldDraw = &receipt
	out.Drops = append(out.Drops, fmt.Sprintf("获得%d金币 · 本次净变化%+d · 今日%d/%d", prize, receipt.Net, s.Daily.GoldDraws, rules.DailyLimit))
	return nil
}
