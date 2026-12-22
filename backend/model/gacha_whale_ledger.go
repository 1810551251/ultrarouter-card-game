package model

import (
	"slices"
	"time"
)

// Host compatibility. A voyage now trades directly against the captain's gold.
// No batch, allocation, training multiplier or completion award is required.
type GachaWhaleBudget struct {
	Start               string
	Spent, Issued, Held int64
}

// Deprecated: syncWhale issues tickets when the player is loaded.
func IssueGachaWhaleTickets(_ GachaWhaleBudget, _ []int, _ time.Time) error { return nil }

// Outstanding legacy credits keep their original seven-day expiry.
type whaleEntry struct {
	Bonus  int    `json:"bonus,omitempty"`
	ID     string `json:"id"`
	Amount int    `json:"amount"`
	Left   int    `json:"left"`
	Until  int64  `json:"until"`
}

func newWhaleEntry(now time.Time, id string, amount int) whaleEntry {
	local := now.In(gameZone)
	return whaleEntry{ID: id, Amount: amount, Left: amount, Until: time.Date(local.Year(), local.Month(), local.Day()+7, 0, 0, 0, 0, gameZone).UnixMilli()}
}
func whaleRefundable(s *GachaGameState, i GachaActionIntent) int {
	if s.Whale != nil && i.GirlID != nil {
		if g := s.Girls[*i.GirlID]; g != nil && g.Investment != nil {
			return g.Investment.Paid["gold"]
		}
	}
	return 0
}
func whaleTraining(s *GachaGameState, i GachaActionIntent, net, before int, now time.Time) {
	if s.Whale == nil || i.GirlID == nil || (len(s.Whale.Due) == 0 && (s.Whale.Active == nil || s.Whale.Active.Version >= whaleMerchantVersion)) {
		return
	}
	switch i.Action {
	case "skill_point", "skill_auto", "card_breakthrough", "effort_train", "effort_train_max":
		// Rebate and card investment have already been recorded. Currently these
		// upgrades are fully resettable, so they cannot mint spend credit.
		net -= max(0, whaleRefundable(s, i)-before)
		if net > 0 {
			s.Whale.Costs = append(s.Whale.Costs, newWhaleEntry(now, i.RequestID, net))
		}
	}
}
func (w *GachaWhaleMarket) match(s *GachaGameState, now time.Time) {
	expired := func(e whaleEntry) bool { return e.Left <= 0 || e.Until <= now.UnixMilli() }
	w.Due = slices.DeleteFunc(w.Due, expired)
	w.Costs = slices.DeleteFunc(w.Costs, expired)
	if len(w.Due) == 0 || s.Gold < 0 || s.Gold >= gachaMaxGold {
		return
	}
	var available int
	for _, c := range w.Costs {
		available += c.Left
	}
	for i := range w.Due {
		d := &w.Due[i]
		if s.Gold >= gachaMaxGold {
			break
		}
		bonus := min(d.Bonus, gachaMaxGold-s.Gold)
		d.Bonus -= bonus
		n := min(d.Left-bonus, available/4, gachaMaxGold-s.Gold-bonus)
		d.Left -= n + bonus
		available -= n * 4
		s.Gold += n + bonus
		if w.Last != nil && w.Last.ID == d.ID {
			w.Last.Paid += n + bonus
		}
		for amount := n * 4; amount > 0; {
			c := &w.Costs[0]
			use := min(c.Left, amount)
			c.Left -= use
			amount -= use
			if c.Left == 0 {
				w.Costs = w.Costs[1:]
			}
		}
	}
	w.Due = slices.DeleteFunc(w.Due, expired)
}
