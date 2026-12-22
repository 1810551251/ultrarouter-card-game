package model

import (
	"encoding/json"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestWhaleUnlockBoundary(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, gameZone)
	day, mode := gachaDay(now), "guide"
	start := GachaActionIntent{Action: "whale_start", RequestID: "whale-unlock-test", ItemID: &day, Choice: &mode}
	s := &GachaGameState{Captain: &GachaCaptain{Level: 89}, Cleared: map[string]bool{"res_caravan": true}}

	require.NoError(t, syncWhale(s, now))
	require.Nil(t, s.Whale)
	require.ErrorIs(t, applyWhale(s, start, now), ErrGachaLocked)

	s.Captain.Level = 90
	s.Cleared["res_caravan"] = false
	require.ErrorIs(t, applyWhale(s, start, now), ErrGachaLocked)

	s.Cleared["res_caravan"] = true
	require.NoError(t, applyWhale(s, start, now))
	require.NotNil(t, s.Whale.Active)
}

func TestWhaleLiveMarket(t *testing.T) {
	var loss, gain, empty, scarce, up, down bool
	for seed := uint32(1); seed <= 150; seed++ {
		run := WhaleRun{WhaleTicket: WhaleTicket{Board: whaleExchange(seed)}, Mode: "guide"}
		require.Len(t, run.Board.Routes, 56)
		from := 0
		for leg, to := range []int{7, 5, 0} {
			p := run.Board.Market[from]
			r := run.Board.Routes[whaleRouteKey(from, to)]
			cash := whaleCash(run.Total, p.Stock, r.Buy)
			if leg == 0 {
				require.Equal(t, 72, cash)
			}
			var cargo []int
			for k, n := range p.Stock {
				empty = empty || n == 0
				scarce = scarce || n == 1
				if n < 2 {
					require.Error(t, run.sail(WhaleOrder{To: to, Cargo: []int{k, k}, Light: -1}))
					require.Equal(t, p, run.Board.Market[from])
					require.Len(t, run.Legs, leg)
				}
				if n == 0 {
					continue
				}
				loss = loss || r.Sell[k] < r.Buy[k]
				gain = gain || r.Sell[k] > r.Buy[k]
				for j, m := range p.Stock {
					if m > 0 && (j != k || n >= 2) && r.Buy[k]+r.Buy[j] <= cash {
						cargo = []int{k, j}
					}
				}
			}
			require.NotNil(t, cargo)
			require.NoError(t, run.sail(WhaleOrder{To: to, Cargo: cargo, Light: -1}))
			for _, k := range cargo {
				p.Stock[k]--
			}
			require.Equal(t, p.Stock, run.Board.Market[from].Stock)
			require.Equal(t, r, run.Legs[leg].Deal.Route)
			for _, v := range run.Board.Market[to].Change {
				up = up || v > 0
				down = down || v < 0
			}
			from = to
		}
		raw, err := json.Marshal(run)
		require.NoError(t, err)
		var loaded WhaleRun
		require.NoError(t, json.Unmarshal(raw, &loaded))
		require.Equal(t, run, loaded)
	}
	require.True(t, loss && gain && empty && scarce && up && down)
}

func TestWhaleSupplyAndCash(t *testing.T) {
	b := whaleExchange(42)
	b.Market[0].Stock = [3]int{2, 1, 0}
	b.Market[7].Stock = [3]int{1, 1, 2}
	b.Market[7].Demand = [3]int{2, 0, 0}
	b.reprice(false)
	before := b.Routes["0-7"]
	run := WhaleRun{WhaleTicket: WhaleTicket{Board: b}, Mode: "guide"}
	require.Error(t, run.sail(WhaleOrder{To: 7, Cargo: []int{0, 2}, Light: -1}))
	require.Error(t, run.sail(WhaleOrder{To: 8, Cargo: []int{0, 1}, Light: -1}))
	require.NoError(t, run.sail(WhaleOrder{To: 7, Cargo: []int{0, 0}, Light: -1}))
	require.Equal(t, 6, run.Legs[0].Deal.Discount)
	require.Less(t, run.Board.Routes["0-7"].Sell[0], before.Sell[0])
	require.Greater(t, run.Board.Routes["0-7"].Buy[0], before.Buy[0])
	require.Equal(t, 43, whaleCash(-100, [3]int{1, 0, 2}, [3]int{18, 10, 25}))
	require.Equal(t, 105, whaleCash(33, [3]int{1, 0, 2}, [3]int{18, 10, 25}))
}

func TestWhaleOldTicket(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, gameZone)
	old := WhaleTicket{ID: "reserved", Version: 6, Day: gachaDay(now), Board: whaleNight(6), Cap: 700, Bonus: 500, Until: now.Add(time.Hour).UnixMilli()}
	w := &GachaWhaleMarket{Day: old.Day, Tickets: []WhaleTicket{old}, Active: &WhaleRun{WhaleTicket: old}}
	s := &GachaGameState{Cleared: map[string]bool{"res_caravan": true}, Captain: &GachaCaptain{Level: 100}, Whale: w}
	require.NoError(t, syncWhale(s, now))
	require.Equal(t, old, w.Active.WhaleTicket)
	require.Len(t, w.Tickets[0].Board.Market, 8)
	require.Equal(t, whaleTradeVersion, w.Tickets[0].Version)
	require.Equal(t, whaleTradeScale, w.Tickets[0].Board.Scale)
	require.Zero(t, w.Tickets[0].Cap)
	require.Equal(t, old.Until, w.Tickets[0].Until)
	require.Error(t, w.Active.sail(WhaleOrder{To: 7, Cargo: []int{0, 1}, Light: -1}))
}

func TestWhaleMerchant(t *testing.T) {
	// Same route and weather, different cargo quantities. No batch funding.
	for quantity := 1; quantity <= 8; quantity++ {
		b := whaleExchange(17)
		b.Market[0].Stock[1] = 8
		b.Market[7].Demand[1] = 1
		r := b.Routes["0-7"]
		r.Hot = 1
		r.Buy[1] = 25
		r.Sell[1] = 35
		r.Up = 16
		b.Routes["0-7"] = r
		run := &WhaleRun{WhaleTicket: WhaleTicket{Version: 8, Board: b}, Mode: "daily"}
		w := GachaWhaleMarket{Active: run}
		s := &GachaGameState{Gold: 3000}
		order := WhaleOrder{To: 7, Light: -1, Lock: true}
		sale := WhaleOrder{To: 7, Light: 1}
		for i := 0; i < quantity; i++ {
			order.Cargo = append(order.Cargo, 1)
			sale.Cargo = append(sale.Cargo, i)
		}
		require.NoError(t, run.ship(s, order))
		require.Equal(t, 3000-quantity*(25+r.Freight), s.Gold)
		require.Error(t, run.ship(s, order))
		require.Error(t, w.sell(s, WhaleOrder{To: 7, Cargo: []int{0, 0}, Light: -1}))
		require.NoError(t, w.sell(s, sale))
		require.Error(t, w.sell(s, sale))
		expected := quantity*(51-25-r.Freight) - 3*quantity*(quantity-1)/2
		require.Equal(t, expected, run.Total)
		require.Equal(t, 3000+expected, s.Gold)
		require.Equal(t, 8-quantity, run.Board.Market[0].Stock[1])
	}
}

func TestWhaleMerchantTenfold(t *testing.T) {
	base := whaleExchange(17)
	scaled := whaleMerchantExchange(17)
	require.Equal(t, whaleTradeScale, scaled.Scale)
	for key, route := range base.Routes {
		got := scaled.Routes[key]
		require.Equal(t, route.Freight*whaleTradeScale, got.Freight)
		require.Equal(t, route.Up*whaleTradeScale, got.Up)
		require.Equal(t, route.Down*whaleTradeScale, got.Down)
		for kind := range route.Buy {
			require.Equal(t, route.Buy[kind]*whaleTradeScale, got.Buy[kind])
			require.Equal(t, route.Sell[kind]*whaleTradeScale, got.Sell[kind])
		}
	}
	for quantity := 1; quantity <= 8; quantity++ {
		b1 := whaleExchange(17)
		b10 := whaleMerchantExchange(17)
		b1.Market[0].Stock[1], b10.Market[0].Stock[1] = 8, 8
		b1.Market[7].Demand[1], b10.Market[7].Demand[1] = 1, 1
		r1, r10 := b1.Routes["0-7"], b10.Routes["0-7"]
		r1.Hot, r10.Hot = 1, 1
		r1.Buy[1], r10.Buy[1] = 25, 250
		r1.Sell[1], r10.Sell[1] = 35, 350
		r1.Up, r10.Up = 16, 160
		b1.Routes["0-7"], b10.Routes["0-7"] = r1, r10
		run1 := &WhaleRun{WhaleTicket: WhaleTicket{Version: whaleMerchantVersion, Board: b1}, Mode: "daily"}
		run10 := &WhaleRun{WhaleTicket: WhaleTicket{Version: whaleTradeVersion, Board: b10}, Mode: "daily"}
		w1, w10 := GachaWhaleMarket{Active: run1}, GachaWhaleMarket{Active: run10}
		s1, s10 := &GachaGameState{Gold: 3000}, &GachaGameState{Gold: 30000}
		order := WhaleOrder{To: 7, Light: -1, Lock: true}
		sale := WhaleOrder{To: 7, Light: 1}
		for i := 0; i < quantity; i++ {
			order.Cargo = append(order.Cargo, 1)
			sale.Cargo = append(sale.Cargo, i)
		}
		require.NoError(t, run1.ship(s1, order))
		require.NoError(t, run10.ship(s10, order))
		require.Equal(t, (3000-s1.Gold)*whaleTradeScale, 30000-s10.Gold)
		require.NoError(t, w1.sell(s1, sale))
		require.NoError(t, w10.sell(s10, sale))
		require.Equal(t, run1.Total*whaleTradeScale, run10.Total)
		require.Equal(t, 30000+run10.Total, s10.Gold)
	}
	// Free trial scales starting capital to 2400 so buying power matches 10x prices.
	freeBoard := whaleMerchantExchange(21)
	freeBoard.Market[0].Stock = [3]int{8, 8, 8}
	freeRun := &WhaleRun{WhaleTicket: WhaleTicket{Version: whaleTradeVersion, Board: freeBoard}, Mode: "free"}
	require.NoError(t, freeRun.ship(&GachaGameState{Gold: 0}, WhaleOrder{To: 7, Light: -1, Cargo: []int{0, 0}}))
	require.Less(t, freeRun.Paid, 0)
}

func TestWhaleMerchantLimits(t *testing.T) {
	b := whaleExchange(21)
	b.Market[0].Stock = [3]int{8, 1, 0}
	run := &WhaleRun{WhaleTicket: WhaleTicket{Version: 8, Board: b}, Mode: "daily"}
	w := GachaWhaleMarket{Active: run}
	s := &GachaGameState{}
	order := WhaleOrder{To: 7, Light: -1, Cargo: []int{0, 0}}
	require.ErrorIs(t, run.ship(s, order), ErrGachaFunds)
	s.Gold = 1000
	for _, cargo := range [][]int{{0, 0, 0, 0, 0}, {1, 1}, {2}, {9}} {
		require.Error(t, run.ship(s, WhaleOrder{To: 7, Light: -1, Cargo: cargo}))
	}
	require.Equal(t, 1000, s.Gold)
	require.NoError(t, run.ship(s, order))
	balance := s.Gold
	require.NoError(t, w.sell(s, WhaleOrder{To: 7, Light: -1, Cargo: []int{1}}))
	require.Len(t, run.Hold, 1)
	require.Equal(t, run.Hold[0].Cost, run.Total-run.Paid)
	require.Equal(t, balance+run.Legs[0].Trade.Bids[1], s.Gold)
	require.NoError(t, run.ship(s, WhaleOrder{To: 5, Light: -1}))
	w.closeHold(s)
	require.Empty(t, run.Hold)
	require.Equal(t, 1000+run.Total, s.Gold)
}

func TestWhaleLegacyCredits(t *testing.T) {
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, gameZone)
	d := newWhaleEntry(now, "sail", 3871)
	d.Bonus = 500
	w := GachaWhaleMarket{Due: []whaleEntry{d}, Last: &WhaleRun{WhaleTicket: WhaleTicket{ID: "sail"}}}
	s := &GachaGameState{Gold: gachaMaxGold - 100}
	w.match(s, now)
	require.Equal(t, 100, w.Last.Paid)
	require.Equal(t, 400, w.Due[0].Bonus)
	s.Gold = 0
	w.match(s, now)
	w.match(s, now)
	require.Equal(t, 400, s.Gold)
	require.Equal(t, 500, w.Last.Paid)
	w.Costs = []whaleEntry{newWhaleEntry(now, "train", 13484)}
	w.match(s, now)
	require.Equal(t, 3871, w.Last.Paid)
	require.Empty(t, w.Due)
	run := WhaleRun{WhaleTicket: WhaleTicket{Board: whaleNight(6)}, Mode: "guide"}
	for _, a := range []WhaleOrder{{1, []int{0, 2}, 0, false, false}, {3, []int{0, 1}, 0, true, false}, {0, []int{0, 1}, -1, false, false}} {
		require.NoError(t, run.sail(a))
	}
	require.Equal(t, 208, run.Total)
}

func TestWhaleTeaching(t *testing.T) {
	for _, first := range []int{0, -1} {
		r := WhaleRun{WhaleTicket: WhaleTicket{Board: whaleBoard(6)}, Mode: "guide"}
		for _, a := range []WhaleOrder{{1, []int{0, 2}, first, false, false}, {3, []int{0, 1}, 0, true, false}, {0, []int{0, 1}, -1, false, false}} {
			require.NoError(t, r.sail(a))
		}
		if first == 0 {
			require.Equal(t, []int{50, 67, 83}, []int{r.Legs[0].Profit, r.Legs[1].Profit, r.Legs[2].Profit})
			require.Equal(t, 1531, 1665*whaleShare(r.Total)/100)
		} else {
			require.Equal(t, 186, r.Total)
			require.Equal(t, 1448, 1665*whaleShare(r.Total)/100)
		}
	}
	for _, p := range []int{-50, 0, 99, 100, 224, 225, 250} {
		require.Equal(t, map[int]int{-50: 50, 0: 50, 99: 59, 100: 60, 224: 99, 225: 100, 250: 100}[p], whaleShare(p))
	}
}
func TestWhaleRules(t *testing.T) {
	r := WhaleRun{WhaleTicket: WhaleTicket{Board: whaleBoard(6)}, Mode: "guide"}
	for _, a := range []WhaleOrder{{1, []int{2, 2}, -1, false, false}, {0, []int{0, 1}, -1, false, false}, {1, []int{0, 1}, 2, false, false}, {1, []int{0, 1}, 0, true, false}, {1, []int{3, 1}, -1, false, false}} {
		require.Error(t, r.sail(a))
	}
	require.NoError(t, r.sail(WhaleOrder{1, []int{0, 2}, 0, true, true}))
	require.Equal(t, 62, r.Total)
	require.Error(t, r.sail(WhaleOrder{3, []int{0, 1}, 0, true, true}))
	require.NoError(t, r.sail(WhaleOrder{3, []int{0, 0}, 0, false, true}))
	require.Error(t, r.sail(WhaleOrder{0, []int{0, 1}, 0, false, false}))
	require.NoError(t, r.sail(WhaleOrder{0, []int{0, 1}, -1, false, false}))
	require.Equal(t, 83, r.Legs[2].Profit)
}
func TestWhaleExpiryAndLedger(t *testing.T) {
	now := time.Date(2026, 12, 1, 23, 59, 0, 0, gameZone)
	s := &GachaGameState{Cleared: map[string]bool{"res_caravan": true}, Captain: &GachaCaptain{Level: 100}, Girls: map[string]*GachaOwnedGirl{"a": {Level: 55, Star: 3, Training: &GachaCardTraining{Skills: map[string]int{"rage": 45}}}, "b": {Level: 50, Star: 3, Training: &GachaCardTraining{Skills: map[string]int{"rage": 36}}}}}
	require.NoError(t, syncWhale(s, now))
	w := s.Whale
	require.Len(t, w.Tickets, whaleDailyTickets)
	require.Equal(t, whaleTradeVersion, w.Tickets[0].Version)
	require.Equal(t, whaleTradeScale, w.Tickets[0].Board.Scale)
	require.Equal(t, "2026-12-01#1", w.Tickets[0].ID)
	require.Equal(t, "2026-12-01#10", w.Tickets[whaleDailyTickets-1].ID)
	require.NoError(t, syncWhale(s, now.AddDate(0, 0, 5)))
	require.Len(t, w.Tickets, whaleDailyTickets*whaleKeepDays)
	require.Equal(t, "2026-12-04", w.Tickets[0].Day)
	require.Equal(t, "2026-12-05", w.Tickets[whaleDailyTickets].Day)
	require.Equal(t, "2026-12-06", w.Tickets[whaleDailyTickets*whaleKeepDays-1].Day)
	now = now.AddDate(0, 0, 5)
	id, choice := w.Tickets[0].ID, "daily"
	require.NoError(t, applyWhale(s, GachaActionIntent{Action: "whale_start", ItemID: &id, Choice: &choice}, now))
	require.Len(t, w.Tickets, whaleDailyTickets*whaleKeepDays-1)
	require.NoError(t, syncWhale(s, now.Add(time.Minute)))
	require.NotNil(t, w.Active)
	require.NoError(t, syncWhale(s, now.Add(24*time.Hour)))
	require.Nil(t, w.Active)
	w.Due = []whaleEntry{newWhaleEntry(now, "a", 3), newWhaleEntry(now, "b", 2)}
	w.Costs = []whaleEntry{newWhaleEntry(now, "x", 7), newWhaleEntry(now, "y", 10)}
	s.Gold = gachaMaxGold - 1
	w.match(s, now)
	require.Equal(t, 3, w.Costs[0].Left)
	s.Gold = 0
	w.match(s, now)
	require.Equal(t, 3, s.Gold)
	require.Equal(t, 1, w.Due[0].Left)
	require.Equal(t, 1, w.Costs[0].Left)
	w.match(s, now.AddDate(0, 0, 6).Add(time.Minute))
	require.Empty(t, w.Costs)
	require.Empty(t, w.Due)
}
