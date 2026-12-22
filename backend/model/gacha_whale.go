package model

import (
	"fmt"
	"slices"
	"time"
)

const (
	whalePorts           = 8
	whaleMerchantVersion = 8
	whaleTradeVersion    = 9
	whaleTradeScale      = 10
	whaleDailyTickets    = 10
	whaleKeepDays        = 3
	whaleCapacity        = 8
)

func whaleUnlocked(s *GachaGameState) bool {
	return captainCanUse(s, "whale") && s.Cleared["res_caravan"]
}

// The player row is the lock for the ticket queue, voyage, journal and credits.
// Only published quotes are serialized. Daily weather is drawn on commit.
type GachaWhaleMarket struct {
	Day     string        `json:"day"`
	Taught  bool          `json:"taught"`
	Lamps   int           `json:"lamps"`
	Tickets []WhaleTicket `json:"tickets"`
	Active  *WhaleRun     `json:"active,omitempty"`
	Last    *WhaleRun     `json:"last,omitempty"`
	Best    int           `json:"best"`
	Costs   []whaleEntry  `json:"costs,omitempty"`
	Due     []whaleEntry  `json:"due,omitempty"`
}

type WhaleTicket struct {
	ID      string     `json:"id"`
	Day     string     `json:"day"`
	Version int        `json:"version"`
	Level   int        `json:"level"`
	Rate    int        `json:"rate"`
	Cap     int        `json:"cap"`
	Bonus   int        `json:"bonus,omitempty"`
	Until   int64      `json:"until"`
	Board   WhaleBoard `json:"board"`
}

type WhaleBoard struct {
	Scale   int                   `json:"scale,omitempty"`
	Weights [][3]int              `json:"weights,omitempty"`
	Relay   int                   `json:"relay,omitempty"`
	Shops   [][3]int              `json:"shops"`
	Market  []WhalePort           `json:"market,omitempty"`
	Order   [2]int                `json:"order"`
	Routes  map[string]WhaleRoute `json:"routes"`
	Charter int                   `json:"charter"`
}

type WhaleRoute struct {
	Freight int    `json:"freight,omitempty"`
	Buy     [3]int `json:"buy"`
	Sell    [3]int `json:"sell"`
	Hot     int    `json:"hot"`
	Chance  int    `json:"chance"`
	Up      int    `json:"up"`
	Down    int    `json:"down"`
}

type WhaleRun struct {
	WhaleTicket
	Hold    []WhaleCrate `json:"hold,omitempty"`
	Landing bool         `json:"landing,omitempty"`
	Mode    string       `json:"mode"`
	Legs    []WhaleLeg   `json:"legs"`
	Total   int          `json:"total"`
	Share   int          `json:"share"`
	Earned  int          `json:"earned"`
	Paid    int          `json:"paid"`
}

type WhaleOrder struct {
	To      int   `json:"to"`
	Cargo   []int `json:"cargo"`
	Light   int   `json:"light"`
	Lock    bool  `json:"lock"`
	Mission bool  `json:"mission"`
}
type WhaleLeg struct {
	WhaleOrder
	Trade  *WhaleTrade `json:"trade,omitempty"`
	Deal   *WhaleDeal  `json:"deal,omitempty"`
	Sun    bool        `json:"sun"`
	Profit int         `json:"profit"`
}

// Match the supplied v5 teaching board, including unsigned 32-bit overflow.
func whalePicker(x uint32) func(int) int {
	return func(n int) int {
		x += 0x6D2B79F5
		a := (x ^ (x >> 15)) * (1 | x)
		a ^= a + (a^(a>>7))*(61|a)
		return int((uint64(a^(a>>14)) * uint64(n)) >> 32)
	}
}
func whaleRouteKey(from, to int) string { return fmt.Sprintf("%d-%d", from, to) }
func whaleBoard(seed uint32) WhaleBoard {
	pick := whalePicker(seed)
	b := WhaleBoard{Shops: make([][3]int, 4), Routes: make(map[string]WhaleRoute, 12), Charter: int(seed % 3)}
	var buy [4][3]int
	for i := range buy {
		buy[i] = [3]int{18 + pick(11), 24 + pick(13), 28 + pick(15)}
		buy[i][2] = min(buy[i][2], 72-buy[i][1])
	}
	for i := range b.Shops {
		for k := range b.Shops[i] {
			b.Shops[i][k] = 4 + pick(34)
		}
	}
	special := pick(3)
	b.Order = [2]int{(special + 1) % 3, (special + 2) % 3}
	slices.Sort(b.Order[:])
	for from := range buy {
		for to := range buy {
			if from == to {
				continue
			}
			r := WhaleRoute{Buy: buy[from]}
			for k := range r.Sell {
				r.Sell[k] = r.Buy[k] + 4 + pick(24)
			}
			r.Hot = pick(3)
			r.Chance = 40 + 15*pick(3)
			r.Up = 16 + pick(13)
			r.Down = 12 + pick(9)
			b.Routes[whaleRouteKey(from, to)] = r
		}
	}
	return b
}

// Each night one family offers a small extra premium for lighting two ports.
// Zero keeps previously issued boards and the guide on the original rules.
func whaleNight(seed uint32) WhaleBoard {
	b := whaleBoard(seed)
	b.Relay = 1 + int(seed%3)
	return b
}

func whaleScale(s *GachaGameState) int {
	var ranks []int
	for _, own := range s.Girls {
		if !gachaCardOwned(own) {
			continue
		}
		rank := 0
		if own.Training != nil {
			for k, v := range own.Training.Skills {
				if gachaSkillLine(k) {
					rank = max(rank, v)
				}
			}
		}
		ranks = append(ranks, min(rank, 149))
	}
	if len(ranks) == 0 {
		return 0
	}
	slices.Sort(ranks)
	slices.Reverse(ranks)
	n := min(6, len(ranks))
	return min(gachaCaptainLevel(s), (ranks[(n-1)/2]+ranks[n/2])/2)
}
func whaleShare(p int) int {
	if p < 100 {
		return 50 + max(0, p)/10
	}
	return min(100, 60+(p-100)*40/125)
}
func whaleTicket(s *GachaGameState, day time.Time, index int) WhaleTicket {
	date := gachaDay(day)
	seed := uint32(day.Unix()/86400)*uint32(whaleDailyTickets) + uint32(index)
	return WhaleTicket{
		ID:      fmt.Sprintf("%s#%d", date, index+1),
		Day:     date,
		Version: whaleTradeVersion,
		Until:   day.AddDate(0, 0, whaleKeepDays).UnixMilli(),
		Board:   whaleMerchantExchange(seed),
	}
}
func syncWhale(s *GachaGameState, now time.Time) error {
	if !whaleUnlocked(s) {
		return nil
	}
	if s.Whale == nil {
		s.Whale = &GachaWhaleMarket{}
	}
	w := s.Whale
	if w.Active != nil && w.Active.Until <= now.UnixMilli() {
		w.closeHold(s)
		w.Active = nil
	}
	w.Tickets = slices.DeleteFunc(w.Tickets, func(t WhaleTicket) bool { return t.Until <= now.UnixMilli() })
	// Never reprice an active voyage or its receipt. New tickets have no batch rate.
	for i := range w.Tickets {
		t := &w.Tickets[i]
		if t.Version < whaleTradeVersion {
			day, err := gachaCalendarDay(t.Day)
			if err != nil {
				return err
			}
			t.Board = whaleMerchantExchange(uint32(day.Unix()/86400) * uint32(whaleDailyTickets))
			t.Cap, t.Bonus, t.Rate, t.Level = 0, 0, 0, 0
			t.Version = whaleTradeVersion
		}
	}
	today := gachaDay(now)
	if w.Day < today {
		day, err := gachaCalendarDay(today)
		if err != nil {
			return err
		}
		// At most three dates can still be valid.
		for i := whaleKeepDays - 1; i >= 0; i-- {
			d := day.AddDate(0, 0, -i)
			if (w.Day != "" || i == 0) && gachaDay(d) > w.Day {
				for index := 0; index < whaleDailyTickets; index++ {
					w.Tickets = append(w.Tickets, whaleTicket(s, d, index))
				}
			}
		}
		w.Day = today
	}
	w.match(s, now)
	return nil
}

func validateWhale(in GachaActionIntent) error {
	if in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Config != nil || in.ItemID == nil || len(*in.ItemID) > 40 || *in.ItemID == "" {
		return ErrGachaIntent
	}
	if in.Action == "whale_start" && in.Count == nil && in.WhaleOrder == nil && in.Choice != nil && slices.Contains([]string{"guide", "daily", "free"}, *in.Choice) {
		return nil
	}
	if in.Count == nil || *in.Count < 0 || *in.Count > 3 || in.Choice != nil {
		return ErrGachaIntent
	}
	a := in.WhaleOrder
	if in.Action == "whale_abandon" && a == nil {
		return nil
	}
	if in.Action == "whale_sell" && a != nil && a.saleValid() && *in.Count > 0 {
		return nil
	}
	if in.Action == "whale_sail" && a != nil && a.valid() && *in.Count < 3 {
		return nil
	}
	return ErrGachaIntent
}
func (a WhaleOrder) valid() bool {
	if len(a.Cargo) > whaleCapacity || a.To < 0 || a.To >= whalePorts || a.Light < -1 || a.Light > 2 {
		return false
	}
	for _, k := range a.Cargo {
		if k < 0 || k > 2 {
			return false
		}
	}
	return a.Light == -1 || a.To != 0 && slices.Contains(a.Cargo, a.Light)
}
func applyWhale(s *GachaGameState, in GachaActionIntent, now time.Time) error {
	if !whaleUnlocked(s) {
		return ErrGachaLocked
	}
	if err := syncWhale(s, now); err != nil {
		return err
	}
	w := s.Whale
	if in.Action == "whale_start" {
		if w.Active != nil {
			return ErrGachaIntent
		}
		mode := *in.Choice
		var ticket WhaleTicket
		if mode == "daily" {
			if len(w.Tickets) == 0 || w.Tickets[0].ID != *in.ItemID {
				return ErrGachaIntent
			}
			ticket = w.Tickets[0]
			w.Tickets = w.Tickets[1:]
		} else {
			if *in.ItemID != w.Day {
				return ErrGachaIntent
			}
			seed := 6
			if mode == "free" {
				var err error
				seed, err = gachaRandom(1 << 30)
				if err != nil {
					return err
				}
			}
			ticket = WhaleTicket{ID: in.RequestID, Day: w.Day, Version: 6, Board: whaleBoard(uint32(seed)), Level: whaleScale(s)}
			if mode == "free" {
				ticket.Version = whaleTradeVersion
				ticket.Board = whaleMerchantExchange(uint32(seed))
			}
		}
		ticket.Until = now.Add(24 * time.Hour).UnixMilli()
		w.Taught = true
		w.Active = &WhaleRun{WhaleTicket: ticket, Mode: mode, Legs: []WhaleLeg{}}
		return nil
	}
	run := w.Active
	if run == nil || run.ID != *in.ItemID || len(run.Legs) != *in.Count {
		return ErrGachaIntent
	}
	if in.Action == "whale_abandon" {
		w.closeHold(s)
		w.Active = nil
		return nil
	}
	if run.Version >= whaleMerchantVersion {
		if in.Action == "whale_sell" {
			return w.sell(s, *in.WhaleOrder)
		}
		return run.ship(s, *in.WhaleOrder)
	}
	if in.Action != "whale_sail" {
		return ErrGachaIntent
	}
	if err := run.sail(*in.WhaleOrder); err != nil {
		return err
	}
	a := in.WhaleOrder
	if a.Light >= 0 {
		w.Lamps |= 1 << ((a.To-1)*3 + a.Light)
	}
	if len(run.Legs) == 3 {
		run.Share = whaleShare(run.Total)
		run.Earned = (run.Cap-run.Bonus)*run.Share/100 + run.Bonus
		w.Best = max(w.Best, run.Total)
		w.Last = run
		w.Active = nil
		if run.Earned > 0 {
			due := newWhaleEntry(now, run.ID, run.Earned)
			due.Bonus = run.Bonus
			w.Due = append(w.Due, due)
		}
	}
	return nil
}
func (run *WhaleRun) sail(a WhaleOrder) error {
	leg := len(run.Legs)
	from, light := 0, -1
	if leg > 0 {
		prev := run.Legs[leg-1]
		from, light = prev.To, prev.Light
	}
	if !a.valid() || len(a.Cargo) != 2 || leg >= 3 || (leg == 2) != (a.To == 0) || a.To == from {
		return ErrGachaIntent
	}
	r, ok := run.Board.Routes[whaleRouteKey(from, a.To)]
	x, y := a.Cargo[0], a.Cargo[1]
	if !ok || a.To >= len(run.Board.Shops) {
		return ErrGachaIntent
	}
	var deal *WhaleDeal
	cash, discount := 72, 14
	if len(run.Board.Market) != 0 {
		if len(run.Board.Market) != whalePorts {
			return ErrGachaIntent
		}
		stock := run.Board.Market[from].Stock
		if stock[x] < 1 || stock[y] < 1 || (x == y && stock[x] < 2) {
			return ErrGachaIntent
		}
		cash = whaleCash(run.Total, stock, r.Buy)
		discount = whaleDiscount(run.Board.Market[a.To].Demand[x])
		deal = &WhaleDeal{Route: r, Stock: stock, Cash: cash, Discount: discount}
	}
	if r.Buy[x]+r.Buy[y] > cash {
		return ErrGachaIntent
	}
	hits := 0
	for _, k := range a.Cargo {
		if k == r.Hot {
			hits++
		}
	}
	if a.Lock && (hits == 0 || slices.ContainsFunc(run.Legs, func(l WhaleLeg) bool { return l.Lock })) {
		return ErrGachaIntent
	}
	net := r.Sell[x] + r.Sell[y] - r.Buy[x] - r.Buy[y]
	if x == y {
		net -= discount
	}
	if a.Light >= 0 {
		net -= 21
	}
	if light >= 0 && slices.Contains(a.Cargo, light) {
		net += run.Board.Shops[from][light]
		if a.Light == light {
			net += 5
			if run.Board.Relay == light+1 {
				net += 8
			}
		}
	}
	if a.To == 0 && [2]int{min(x, y), max(x, y)} == run.Board.Order {
		net += 15
	}
	if a.Mission {
		kind := (run.Board.Charter + leg*5 + from*2 + a.To) % 3
		if [3]bool{x != y, hits > 0 && a.Lock, x == y}[kind] {
			net += 10 + 2*kind
		} else {
			net -= 6 + 2*kind
		}
	}
	sun := a.Lock
	if !sun {
		if run.Mode == "guide" {
			sun = whalePicker(6^uint32(123457*((leg+1)*100+from*10+a.To)))(100) < r.Chance
		} else {
			roll, err := gachaRandom(100)
			if err != nil {
				return err
			}
			sun = roll < r.Chance
		}
	}
	if sun {
		net += hits * r.Up
	} else {
		net -= hits * r.Down
	}
	if deal != nil {
		run.Board.advance(from, a, sun, leg)
	}
	run.Legs = append(run.Legs, WhaleLeg{WhaleOrder: a, Deal: deal, Sun: sun, Profit: net})
	run.Total += net
	return nil
}
