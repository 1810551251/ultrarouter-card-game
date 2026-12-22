package model

import (
	"slices"
)

// One market per ticket. Buyers in different ports compete for the same
// three families, but each port produces its own three local specialties.
type WhalePort struct {
	Stock  [3]int `json:"stock"`
	Demand [3]int `json:"demand"`
	Event  int    `json:"event"`
	Change [3]int `json:"change"`
}

// Quotes move after a sale. Keep the actual order book used for settlement
// so reloading a receipt never replays against today's inventory or prices.
type WhaleDeal struct {
	Route    WhaleRoute `json:"route"`
	Stock    [3]int     `json:"stock"`
	Discount int        `json:"discount"`
	Cash     int        `json:"cash"`
}

var whaleBase = [whalePorts][3]int{
	{22, 29, 38}, {39, 32, 21}, {34, 43, 25}, {26, 39, 22},
	{42, 24, 30}, {38, 45, 23}, {23, 35, 31}, {46, 39, 25},
}

func (b *WhaleBoard) priceScale() int {
	if b != nil && b.Scale > 1 {
		return b.Scale
	}
	return 1
}

func whaleExchange(seed uint32) WhaleBoard {
	return whaleExchangeScaled(seed, 1)
}

func whaleMerchantExchange(seed uint32) WhaleBoard {
	return whaleExchangeScaled(seed, whaleTradeScale)
}

func whaleExchangeScaled(seed uint32, scale int) WhaleBoard {
	sc := max(1, scale)
	pick := whalePicker(seed)
	b := WhaleBoard{Weights: whaleWeights[:], Shops: make([][3]int, whalePorts), Market: make([]WhalePort, whalePorts),
		Routes: make(map[string]WhaleRoute, whalePorts*(whalePorts-1)), Charter: pick(3), Relay: 1 + pick(3)}
	if sc > 1 {
		b.Scale = sc
	}
	special := pick(3)
	b.Order = [2]int{(special + 1) % 3, (special + 2) % 3}
	if b.Order[0] > b.Order[1] {
		b.Order[0], b.Order[1] = b.Order[1], b.Order[0]
	}
	for i := range b.Market {
		p := &b.Market[i]
		for k := range p.Stock {
			b.Shops[i][k] = 4 + pick(34)
			p.Stock[k] = pick(9)
			p.Demand[k] = pick(3) - 1
		}
		p.event(pick(6))
		p.resupply(i)
		if i == 0 {
			// The home pier always has a staple lot within the opening purse.
			p.Stock[0] = max(2, p.Stock[0])
		}
		for to := range b.Market {
			if i == to {
				continue
			}
			b.Routes[whaleRouteKey(i, to)] = WhaleRoute{Freight: whaleDistance(i, to) * sc, Hot: pick(3), Chance: 40 + 15*pick(3), Up: (16 + pick(13)) * sc, Down: (12 + pick(9)) * sc}
		}
	}
	b.reprice(false)
	return b
}

// Events 0..2 consume local goods, 3..5 bring extra supply. The event
// family and sign are published so players can explain a change in price.
func (p *WhalePort) event(e int) {
	p.Event = e
	k, d := e%3, 1
	if e >= 3 {
		d = -1
	}
	p.Stock[k] = min(8, max(0, p.Stock[k]-2*d))
	p.Demand[k] = min(2, max(-2, p.Demand[k]+d))
}

// A small packet boat tops up thin markets. Always leave two different
// goods on offer and at least one double lot without replacing every outage.
func (p *WhalePort) resupply(i int) {
	count, peak := 0, 0
	for _, n := range p.Stock {
		if n > 0 {
			count++
		}
		peak = max(peak, n)
	}
	for j := 0; j < 3 && count < 2; j++ {
		k := (i + j) % 3
		if p.Stock[k] == 0 {
			p.Stock[k] = 1
			count++
		}
	}
	if peak < 2 {
		for j := 0; j < 3; j++ {
			k := (i + j) % 3
			if p.Stock[k] > 0 {
				p.Stock[k]++
				break
			}
		}
	}
}

func whaleDiscount(demand int) int { return 14 - 4*demand }

// A loss carries into the next leg. A temporary credit line covers only
// the cheapest valid pair. It never increases the score or account gold.
func whaleCash(total int, stock, buy [3]int) int {
	cheapest := 0
	for x, n := range stock {
		if n == 0 {
			continue
		}
		for y, m := range stock {
			if m > 0 && (x != y || n >= 2) && (cheapest == 0 || buy[x]+buy[y] < cheapest) {
				cheapest = buy[x] + buy[y]
			}
		}
	}
	return max(72+total, cheapest)
}

func (b *WhaleBoard) reprice(moved bool) {
	sc := b.priceScale()
	for from, p := range b.Market {
		for to, dest := range b.Market {
			if from == to {
				continue
			}
			key := whaleRouteKey(from, to)
			r := b.Routes[key]
			for k, base := range whaleBase[from] {
				// The importer's bid is independent of the merchant's cost.
				// A saturated destination can bid below the exporter’s ask.
				ask := max(6, base+2*(4-p.Stock[k])+3*p.Demand[k]) * sc
				taste := ((from+1)*(k+2)+to*3+k)%9 - 4
				bid := (base + 8 + taste + dest.Demand[k]*6 + (4-dest.Stock[k])*2) * sc
				if moved {
					b.Market[from].Change[k] = ask - r.Buy[k]
				}
				r.Buy[k] = ask
				r.Sell[k] = max(r.Down+sc, bid)
			}
			for i := 0; i < 3 && p.Stock[r.Hot] == 0; i++ {
				r.Hot = (r.Hot + 1) % 3
			}
			b.Routes[key] = r
		}
	}
}

func (b *WhaleBoard) advance(from int, a WhaleOrder, sun bool, leg int) {
	for _, k := range a.Cargo {
		b.Market[from].Stock[k]--
		dest := &b.Market[a.To]
		dest.Stock[k] = min(4, dest.Stock[k]+1)
		dest.Demand[k] = max(-2, dest.Demand[k]-1)
	}
	b.tick(from, sun, leg)
}

func (b *WhaleBoard) tick(from int, sun bool, leg int) {
	for i := range b.Market {
		if i == from { // Keep purchases deducted at the departure port.
			continue
		}
		p := &b.Market[i]
		// Clear skies bring resupply, fog disrupts deliveries. Local events
		// rotate as well, so the entire market never moves in lockstep.
		next := (p.Event + 1 + (i+leg+b.Charter)%2) % 3
		if sun != ((i+leg+b.Charter)%3 == 0) {
			next += 3
		}
		p.event(next)
		p.resupply(i + leg)
	}
	b.reprice(true)
}

// Crates keep their original identity and cost even when the player holds
// them through an intermediate port. All price inputs come from the board.
type WhaleCrate struct {
	Port int `json:"port"`
	Kind int `json:"kind"`
	Cost int `json:"cost"`
}

type WhaleTrade struct {
	Manifest []WhaleCrate `json:"manifest"`
	Bids     []int        `json:"bids"`
	Sold     []int        `json:"sold"`
	Purchase int          `json:"purchase"`
	Freight  int          `json:"freight"`
	Sales    int          `json:"sales"`
	Basis    int          `json:"basis"`
	Demand   [3]int       `json:"demand"`
	Route    WhaleRoute   `json:"route"`
}

// Shipping lanes are measured in watches. Each heavy crate takes two slots.
var whaleCoordinates = [whalePorts][2]int{{1, 5}, {3, 1}, {6, 1}, {5, 3}, {4, 5}, {1, 1}, {2, 3}, {7, 5}}
var whaleWeights = [whalePorts][3]int{{2, 1, 1}, {1, 2, 2}, {2, 1, 1}, {2, 1, 1}, {1, 2, 1}, {2, 2, 1}, {2, 1, 1}, {1, 1, 2}}

func whaleDistance(from, to int) int {
	p, q := whaleCoordinates[from], whaleCoordinates[to]
	dx, dy := p[0]-q[0], p[1]-q[1]
	return 1 + (max(dx, -dx)+max(dy, -dy))/3
}

func (a WhaleOrder) saleValid() bool {
	if a.To < 0 || a.To >= whalePorts || a.Light < -1 || a.Light > 2 || a.Mission || a.Lock || len(a.Cargo) > whaleCapacity {
		return false
	}
	// The sale list is a strictly increasing set of manifest indices.
	for i, n := range a.Cargo {
		if n < 0 || n >= whaleCapacity || i > 0 && n <= a.Cargo[i-1] {
			return false
		}
	}
	return true
}

func (run *WhaleRun) ship(s *GachaGameState, a WhaleOrder) error {
	leg, from, lit := len(run.Legs), 0, -1
	if leg > 0 {
		from, lit = run.Legs[leg-1].To, run.Legs[leg-1].Light
	}
	if run.Landing || !a.valid() || a.Mission || a.Light != -1 || len(run.Board.Market) != whalePorts || leg >= 3 || (leg == 2) != (a.To == 0) || a.To == from || len(a.Cargo)+len(run.Hold) > whaleCapacity {
		return ErrGachaIntent
	}
	r, ok := run.Board.Routes[whaleRouteKey(from, a.To)]
	if !ok {
		return ErrGachaIntent
	}
	stock := run.Board.Market[from].Stock
	trade := &WhaleTrade{Manifest: append([]WhaleCrate{}, run.Hold...), Bids: []int{}, Sold: []int{}, Demand: run.Board.Market[a.To].Demand, Route: r}
	for _, k := range a.Cargo {
		if stock[k] <= 0 {
			return ErrGachaIntent
		}
		stock[k]--
		trade.Manifest = append(trade.Manifest, WhaleCrate{Port: from, Kind: k, Cost: r.Buy[k]})
		trade.Purchase += r.Buy[k]
	}
	if len(trade.Manifest) == 0 {
		return ErrGachaIntent
	}
	weight, hits := 0, 0
	for _, box := range trade.Manifest {
		weight += whaleWeights[box.Port][box.Kind]
		if box.Kind == r.Hot {
			hits++
		}
	}
	if weight > whaleCapacity || a.Lock && (hits == 0 || slices.ContainsFunc(run.Legs, func(l WhaleLeg) bool { return l.Lock })) {
		return ErrGachaIntent
	}
	sc := run.Board.priceScale()
	trade.Freight = weight * r.Freight
	out := trade.Purchase + trade.Freight
	cash := 240*sc + run.Paid
	if run.Mode == "daily" {
		cash = s.Gold
	}
	if cash < out {
		return ErrGachaFunds
	}
	sun := a.Lock
	if !sun {
		roll, err := gachaRandom(100)
		if err != nil {
			return err
		}
		sun = roll < r.Chance
	}
	for _, box := range trade.Manifest {
		bid := run.Board.Routes[whaleRouteKey(box.Port, a.To)].Sell[box.Kind]
		if box.Port == a.To { // Returning an unsold home specialty to its source.
			bid = run.Board.Routes[whaleRouteKey(a.To, from)].Buy[box.Kind] - 4*sc
		}
		if box.Kind == r.Hot {
			if sun {
				bid += r.Up
			} else {
				bid -= r.Down
			}
		}
		if box.Port == from && box.Kind == lit {
			bid += 4 * sc
		}
		if a.To == 0 && slices.Contains(run.Board.Order[:], box.Kind) {
			bid += 3 * sc
		}
		trade.Bids = append(trade.Bids, max(sc, bid))
	}
	run.Board.Market[from].Stock = stock
	run.Hold = slices.Clone(trade.Manifest)
	run.Legs = append(run.Legs, WhaleLeg{WhaleOrder: a, Trade: trade, Sun: sun})
	run.Landing = true
	run.Paid -= out
	if run.Mode == "daily" {
		s.Gold -= out
	}
	return nil
}

// A buyer's marginal bid falls as its orders fill. Sales of related goods
// share that demand even if they originated in different ports.
func (w *GachaWhaleMarket) sell(s *GachaGameState, a WhaleOrder) error {
	run := w.Active
	if !run.Landing || !a.saleValid() || len(run.Legs) == 0 {
		return ErrGachaIntent
	}
	leg := &run.Legs[len(run.Legs)-1]
	t := leg.Trade
	if a.To != leg.To || t == nil || (a.To == 0 && (len(a.Cargo) != len(run.Hold) || a.Light != -1)) || len(a.Cargo) > 0 && a.Cargo[len(a.Cargo)-1] >= len(run.Hold) {
		return ErrGachaIntent
	}
	sc := run.Board.priceScale()
	var filled [3]int
	keep := []WhaleCrate{}
	sales, basis := 0, 0
	for i, box := range run.Hold {
		if !slices.Contains(a.Cargo, i) {
			keep = append(keep, box)
			continue
		}
		k := box.Kind
		sales += max(sc, t.Bids[i]-filled[k]*(4-t.Demand[k])*sc)
		basis += box.Cost
		filled[k]++
	}
	if a.Light >= 0 && filled[a.Light] == 0 {
		return ErrGachaIntent
	}
	if run.Mode == "daily" && s.Gold > gachaMaxGold-sales {
		return ErrGachaCapacity
	}
	if run.Mode == "daily" {
		s.Gold += sales
	}
	run.Paid += sales
	t.Sales, t.Basis, t.Sold = sales, basis, slices.Clone(a.Cargo)
	leg.Light = a.Light
	if a.Light >= 0 {
		w.Lamps |= 1 << ((a.To-1)*3 + a.Light)
	}
	leg.Profit = sales - basis - t.Freight
	run.Total += leg.Profit
	run.Hold = keep
	run.Landing = false
	dst := &run.Board.Market[a.To]
	for k, n := range filled {
		dst.Stock[k] = min(8, dst.Stock[k]+n)
		dst.Demand[k] = max(-2, dst.Demand[k]-n)
	}
	from := 0
	if len(run.Legs) > 1 {
		from = run.Legs[len(run.Legs)-2].To
	}
	run.Board.tick(from, leg.Sun, len(run.Legs)-1)
	if a.To == 0 {
		run.Earned = run.Total
		w.Best = max(w.Best, run.Total)
		w.Last, w.Active = run, nil
	}
	return nil
}

// If a voyage lapses, settle open bids and liquidate any remaining stock
// at cost less a handling fee. Never refund freight or mint a voyage prize.
func (w *GachaWhaleMarket) closeHold(s *GachaGameState) {
	run := w.Active
	if run.Version < whaleMerchantVersion || run.Mode != "daily" {
		return
	}
	if run.Landing {
		a := WhaleOrder{To: run.Legs[len(run.Legs)-1].To, Light: -1, Cargo: []int{}}
		for i := range run.Hold {
			a.Cargo = append(a.Cargo, i)
		}
		if w.sell(s, a) == nil {
			return
		}
	}
	for _, box := range run.Hold {
		s.Gold = min(gachaMaxGold, s.Gold+box.Cost*8/10)
	}
}
