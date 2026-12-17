package model

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestCalendarCheckinDayAndMonth(t *testing.T) {
	now := time.Date(2028, 2, 28, 15, 59, 59, 0, time.UTC)
	s := newGachaState(now)
	require.NoError(t, normalizeGachaProgression(s, now, DefaultGachaProgressionConfig()))
	day := s.Daily.Date
	in := GachaActionIntent{RequestID: uuid.NewString(), Action: "checkin_claim", ItemID: &day}
	require.NoError(t, ValidateGachaAction(in))
	count := 1
	in.Count = &count
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
	in.Count, in.ItemID = nil, nil
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
	for _, reward := range gachaCheckinRewards {
		_, ok := gachaMailResource(s, reward.ID)
		require.True(t, ok)
		setGachaMailResource(s, reward.ID, gachaMaxResource)
	}
	before := s.Gold
	out := &GachaActionResult{}
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCapacity)
	require.Equal(t, before, s.Gold)
	require.Empty(t, s.Checkins)
	for _, reward := range gachaCheckinRewards {
		setGachaMailResource(s, reward.ID, 0)
	}
	rewardRoll := 0
	reward, ok := gachaCheckinRewardAt(rewardRoll)
	require.True(t, ok)
	require.NoError(t, claimGachaCheckinWithRolls(s, day, out, now, rewardRoll, gachaCheckinCritChance, 0))
	require.Len(t, s.Checkins[day], 2)
	require.Equal(t, before+1000*gachaGoldUnit, s.Gold)
	require.Equal(t, reward.Amount, s.Checkins[day][reward.ID])
	require.Len(t, out.Drops, 2)
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCheckin)
	now = now.Add(time.Second)
	regenGachaState(s, now)
	require.Equal(t, "2028-02-29", s.Daily.Date)
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCheckin)
	require.NoError(t, claimGachaCheckin(s, s.Daily.Date, out, now))
	require.Len(t, s.Checkins, 2)
	regenGachaState(s, now.AddDate(0, 0, 1))
	require.Empty(t, s.Checkins)
}

func TestCheckinRewardRatesAndCriticalDouble(t *testing.T) {
	totalWeight := 0
	weights := make(map[string]int, len(gachaCheckinRewards))
	for _, reward := range gachaCheckinRewards {
		totalWeight += reward.Weight
		weights[reward.ID] = reward.Weight
		_, ok := gachaMailResource(newGachaState(time.Now()), reward.ID)
		require.True(t, ok, reward.ID)
	}
	require.Equal(t, gachaCheckinRewardRollRange, totalWeight)
	require.Equal(t, map[string]int{
		"chip_xp_1": 1308, "gem_xp_1": 1307, "curio_xp_1": 1307, "training_ink": 1307,
		"forge_ore": 1307, "training_manual": 1307, "gear_rivet": 1307,
		"limited_ticket": 50, "permits": 200, "gem_ticket": 200, "chip_ticket": 200, "curio_ticket": 200,
	}, weights)
	require.Less(t, weights["limited_ticket"]*100, totalWeight, "limited ticket must stay under 1%%")
	for _, id := range []string{"permits", "gem_ticket", "chip_ticket", "curio_ticket"} {
		require.Less(t, weights[id]*100, 3*totalWeight, id+" must stay under 3%")
	}
	roll := 0
	for _, expected := range gachaCheckinRewards {
		first, ok := gachaCheckinRewardAt(roll)
		require.True(t, ok)
		require.Equal(t, expected.ID, first.ID)
		last, ok := gachaCheckinRewardAt(roll + expected.Weight - 1)
		require.True(t, ok)
		require.Equal(t, expected.ID, last.ID)
		roll += expected.Weight
	}
	_, ok := gachaCheckinRewardAt(-1)
	require.False(t, ok)
	_, ok = gachaCheckinRewardAt(gachaCheckinRewardRollRange)
	require.False(t, ok)

	findRoll := func(id string) int {
		roll := 0
		for _, reward := range gachaCheckinRewards {
			if reward.ID == id {
				return roll
			}
			roll += reward.Weight
		}
		t.Fatalf("missing check-in reward %q", id)
		return 0
	}
	tests := []struct {
		name       string
		rewardID   string
		starPass   bool
		critRoll   int
		wantAmount int
	}{
		{name: "common", rewardID: "chip_xp_1", critRoll: 10, wantAmount: 5},
		{name: "star pass common", rewardID: "gem_xp_1", starPass: true, critRoll: 10, wantAmount: 6},
		{name: "star pass adds one voucher", rewardID: "limited_ticket", starPass: true, critRoll: 10, wantAmount: 2},
		{name: "critical doubles pass voucher", rewardID: "curio_ticket", starPass: true, critRoll: gachaCheckinCritChance - 1, wantAmount: 4},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			now := time.Date(2028, 2, 28, 15, 59, 59, 0, time.UTC)
			state := newGachaState(now)
			require.NoError(t, normalizeGachaProgression(state, now, DefaultGachaProgressionConfig()))
			require.NoError(t, syncGachaMailbox(state))
			day := state.Daily.Date
			if test.starPass {
				state.Mailbox.Redeemed[gachaStarPassMarker] = true
			}
			beforeGold := state.Gold
			out := &GachaActionResult{}
			require.NoError(t, claimGachaCheckinWithRolls(state, day, out, now, findRoll(test.rewardID), test.critRoll, 99))
			require.Equal(t, beforeGold+1000*gachaGoldUnit, state.Gold)
			require.Equal(t, test.wantAmount, state.Checkins[day][test.rewardID])
			require.Len(t, state.Checkins[day], 2)
			if test.critRoll < gachaCheckinCritChance {
				require.Equal(t, gachaCheckinCritMessage, out.Drops[0])
			} else {
				require.NotContains(t, out.Drops, gachaCheckinCritMessage)
			}
		})
	}
}

func TestCheckinChestRolls(t *testing.T) {
	now := time.Date(2028, 2, 28, 12, 0, 0, 0, gameZone)
	for _, owned := range []bool{false, true} {
		counts := map[string]int{}
		for roll := range gachaCheckinChestRollRange {
			s := newGachaState(now)
			s.Mailbox = &GachaMailbox{Redeemed: map[string]bool{gachaStarPassMarker: owned}}
			day, gold := s.Daily.Date, s.Gold
			out := &GachaActionResult{}
			require.NoError(t, claimGachaCheckinWithRolls(s, day, out, now, 0, 0, roll))
			require.Equal(t, gold+1000*gachaGoldUnit, s.Gold)
			require.Equal(t, 1000*gachaGoldUnit, s.Checkins[day]["gold"])
			for id, n := range s.Checkins[day] {
				if id == "gold" || id == "chip_xp_1" {
					continue
				}
				require.Equal(t, 1, n)
				require.Equal(t, n, s.Mats[id])
				counts[id]++
			}
		}
		if owned {
			require.Equal(t, map[string]int{"gem_choice_chest_stellar": 1, "chip_choice_chest_origin": 1, "curio_choice_chest_apocalypse": 1}, counts)
		} else {
			require.Empty(t, counts)
		}
	}
}

func TestCheckinChestCapacity(t *testing.T) {
	now := time.Now()
	s := newGachaState(now)
	s.Mailbox = &GachaMailbox{Redeemed: map[string]bool{gachaStarPassMarker: true}}
	s.Mats[gachaCheckinChests[0]] = gachaMaxResource
	gold, amount := s.Gold, s.Mats["chip_xp_1"]
	out := &GachaActionResult{}
	require.ErrorIs(t, claimGachaCheckinWithRolls(s, s.Daily.Date, out, now, 0, 0, 0), ErrGachaCapacity)
	require.Empty(t, s.Checkins)
	require.Empty(t, out.Drops)
	require.Equal(t, gold, s.Gold)
	require.Equal(t, amount, s.Mats["chip_xp_1"])
}

func TestCalendarGoldRebateBoundariesAndRefund(t *testing.T) {
	start := time.Date(2026, 12, 15, 16, 0, 0, 0, time.UTC)
	s := newGachaState(start.Add(-time.Second))
	out := &GachaActionResult{}
	require.NoError(t, applyGachaGoldRebate(s, 50, out))
	require.Zero(t, s.Daily.GoldSpent)
	regenGachaState(s, start)
	before := s.Gold
	for _, n := range []int{45, 1} {
		s.Gold -= n
		require.NoError(t, applyGachaGoldRebate(s, n, out))
	}
	require.Equal(t, 46, s.Daily.GoldSpent)
	require.Equal(t, before-23, s.Gold)
	id := "c01"
	in := GachaActionIntent{Action: "skill_point", GirlID: &id}
	spend := beginGachaCardSpend(s, in)
	s.Gold -= 100
	require.NoError(t, applyGachaGoldRebate(s, 100, out))
	require.NoError(t, spend.record(s, in))
	require.Equal(t, 50, s.Girls[id].Investment.Paid["gold"])
	regenGachaState(s, start.Add(24*time.Hour))
	require.NoError(t, applyGachaGoldRebate(s, 200, &GachaActionResult{}))
	require.Zero(t, s.Daily.GoldSpent)
	require.Equal(t, before-73, s.Gold)
}

func TestCalendarLotteryCountsCostOnce(t *testing.T) {
	s := newGachaState(time.Date(2026, 12, 16, 0, 0, 0, 0, gameZone))
	n := 1
	in := GachaActionIntent{Action: "gold_draw", Choice: &s.Daily.Date, Count: &n}
	s.Gold = gachaMaxGold - 96_000
	require.ErrorIs(t, applyGachaGoldDraw(s, in, &GachaActionResult{}), ErrGachaCapacity)
	require.Zero(t, s.Daily.GoldSpent)
	s.Gold = 5000
	out := &GachaActionResult{}
	require.NoError(t, applyGachaGoldDraw(s, in, out))
	require.Equal(t, 5000, s.Daily.GoldSpent)
	require.Equal(t, 2500, out.GoldDraw.Rebate)
	require.Equal(t, s.Gold, out.GoldDraw.Prize+2500)
	require.Equal(t, s.Gold-5000, out.GoldDraw.Net)
	require.Equal(t, *out.GoldDraw, s.GoldDrawHistory[0])
}
