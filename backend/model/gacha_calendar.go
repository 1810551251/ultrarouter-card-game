package model

import (
	"errors"
	"fmt"
	"time"
)

var ErrGachaCheckin = errors.New("daily check-in unavailable")

const (
	gachaCheckinGold            = 1000 * gachaGoldUnit
	gachaCheckinRewardRollRange = 10_000
	gachaCheckinCritRollRange   = 100
	gachaCheckinCritChance      = 10
	gachaCheckinChestRollRange  = 100
)

const gachaCheckinCritMessage = "签到暴击！随机补给翻倍"

var gachaCheckinChests = [...]string{"gem_choice_chest_stellar", "chip_choice_chest_origin", "curio_choice_chest_apocalypse"}

type gachaCheckinReward struct {
	ID     string
	Weight int
	Amount int
}

var gachaCheckinRewards = [...]gachaCheckinReward{
	{ID: "chip_xp_1", Weight: 1308, Amount: 5},
	{ID: "gem_xp_1", Weight: 1307, Amount: 5},
	{ID: "curio_xp_1", Weight: 1307, Amount: 5},
	{ID: "training_ink", Weight: 1307, Amount: 5},
	{ID: "forge_ore", Weight: 1307, Amount: 5},
	{ID: "training_manual", Weight: 1307, Amount: 5},
	{ID: "gear_rivet", Weight: 1307, Amount: 5},
	{ID: "limited_ticket", Weight: 50, Amount: 1},
	{ID: "permits", Weight: 200, Amount: 1},
	{ID: "gem_ticket", Weight: 200, Amount: 1},
	{ID: "chip_ticket", Weight: 200, Amount: 1},
	{ID: "curio_ticket", Weight: 200, Amount: 1},
}

func gachaCheckinRewardAt(roll int) (gachaCheckinReward, bool) {
	if roll < 0 || roll >= gachaCheckinRewardRollRange {
		return gachaCheckinReward{}, false
	}
	for _, reward := range gachaCheckinRewards {
		if roll < reward.Weight {
			return reward, true
		}
		roll -= reward.Weight
	}
	return gachaCheckinReward{}, false
}

func validateGachaCheckin(in GachaActionIntent) error {
	if in.ItemID == nil || in.Count != nil || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Materials != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*in.ItemID); err != nil {
		return ErrGachaIntent
	}
	return nil
}

func claimGachaCheckin(s *GachaGameState, day string, out *GachaActionResult, now time.Time) error {
	if _, claimed := s.Checkins[day]; claimed || day != s.Daily.Date || day != gachaDay(now) {
		return ErrGachaCheckin
	}
	rewardRoll, err := gachaRandom(gachaCheckinRewardRollRange)
	if err != nil {
		return err
	}
	critRoll, err := gachaRandom(gachaCheckinCritRollRange)
	if err != nil {
		return err
	}
	chestRoll := 0
	if HasStarPass(s) {
		chestRoll, err = gachaRandom(gachaCheckinChestRollRange)
		if err != nil {
			return err
		}
	}
	return claimGachaCheckinWithRolls(s, day, out, now, rewardRoll, critRoll, chestRoll)
}

func claimGachaCheckinWithRolls(s *GachaGameState, day string, out *GachaActionResult, now time.Time, rewardRoll, critRoll, chestRoll int) error {
	if _, claimed := s.Checkins[day]; claimed || day != s.Daily.Date || day != gachaDay(now) {
		return ErrGachaCheckin
	}
	if critRoll < 0 || critRoll >= gachaCheckinCritRollRange || chestRoll < 0 || chestRoll >= gachaCheckinChestRollRange {
		return ErrGachaIntent
	}
	reward, ok := gachaCheckinRewardAt(rewardRoll)
	if !ok {
		return ErrGachaIntent
	}
	rewards := map[string]int{"gold": gachaCheckinGold, reward.ID: reward.Amount}
	if HasStarPass(s) {
		rewards[reward.ID]++
		if chestRoll < len(gachaCheckinChests) {
			rewards[gachaCheckinChests[chestRoll]] = 1
		}
	}
	crit := critRoll < gachaCheckinCritChance
	if crit {
		rewards[reward.ID] *= 2
	}
	if err := grantGachaDirectResources(s, rewards, out, now); err != nil {
		return err
	}
	if s.Checkins == nil {
		s.Checkins = make(map[string]map[string]int)
	}
	s.Checkins[day] = rewards
	if crit {
		out.Drops = append([]string{gachaCheckinCritMessage}, out.Drops...)
	}
	return nil
}

// Return only the newly earned share, carrying odd coins across purchases.
func applyGachaGoldRebate(s *GachaGameState, spent int, out *GachaActionResult) error {
	if spent <= 0 {
		return nil
	}
	day, err := gachaCalendarDay(s.Daily.Date)
	if err != nil {
		return err
	}
	if day.Weekday() != time.Wednesday {
		return nil
	}
	if s.Daily.GoldSpent < 0 || s.Daily.GoldSpent > 2*gachaMaxGold-spent {
		return ErrGachaCapacity
	}
	amount := (s.Daily.GoldSpent+spent)/2 - s.Daily.GoldSpent/2
	if s.Gold > gachaMaxGold-amount {
		return ErrGachaCapacity
	}
	s.Daily.GoldSpent += spent
	s.Gold += amount
	if amount > 0 {
		out.GoldRebate = amount
		out.Drops = append(out.Drops, fmt.Sprintf("消耗有礼 · 金币 +%d", amount))
	}
	return nil
}
