package model

import (
	"fmt"
	"maps"
	"slices"
	"time"
)

type GachaExclusiveOrder struct {
	Revision int                 `json:"revision"`
	GirlID   string              `json:"girl_id"`
	Element  string              `json:"element"`
	Role     string              `json:"role"`
	Rule     GachaDispatchClause `json:"rule"`
}

type GachaExclusiveOrderRules struct {
	Level           int `json:"level"`
	RerollGold      int `json:"reroll_gold"`
	FreeLevel       int `json:"free_level"`
	MaterialPercent int `json:"material_percent"`
	Letters         int `json:"letters"`
	Shards          int `json:"shards"`
}

func contractOrderCandidates(s *GachaGameState) []string {
	ids := []string{}
	for id, own := range s.Girls {
		girl := gachaGirl(id)
		if gachaCardOwned(own) && girl != nil && gachaCardHasSource(girl, "growth") {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	return ids
}

func newContractOrder(s *GachaGameState, userID, revision int, old string) *GachaExclusiveOrder {
	ids := contractOrderCandidates(s)
	if len(ids) > 1 {
		ids = slices.DeleteFunc(ids, func(id string) bool { return id == old })
	}
	if len(ids) == 0 {
		return nil
	}
	rng := dispatchRNG(dispatchSeed("exclusive-order", s.Daily.Date, fmt.Sprint(userID), fmt.Sprint(revision)))
	girl := gachaGirl(ids[rng.IntN(len(ids))])
	base := "choir"
	if girl.Role == "tank" || girl.Role == "heal" || girl.Role == "healer" {
		base = "courier"
	} else if girl.Role == "support" || girl.Role == "control" {
		base = "breach"
	}
	rule := *dispatchClause(base)
	rule.Reward = maps.Clone(rule.Reward)
	for id, n := range rule.Reward {
		if id != "gem_ticket" && id != "chip_ticket" {
			rule.Reward[id] = (n*gachaDispatch.ContractsV2.Orders.MaterialPercent + 99) / 100
		}
	}
	rule.Name = girl.Name + "的专属委托"
	rule.Rule += " 委托人领队，队伍须包含委托人的元素；基础材料×1.5，整券不增加。完成可收集该角色信函。"
	return &GachaExclusiveOrder{Revision: revision, GirlID: girl.ID, Element: girl.Elem, Role: girl.Role, Rule: rule}
}

func validContractOrder(order *GachaExclusiveOrder) bool {
	if order == nil {
		return true
	}
	if order.Revision < 1 || order.Revision > 2 || gachaGirl(order.GirlID) == nil || dispatchClause(order.Rule.ID) == nil || order.Element == "" || order.Role == "" || order.Rule.Target < 1 || order.Rule.Target > 10 || len(order.Rule.Reward) == 0 {
		return false
	}
	for id, n := range order.Rule.Reward {
		if _, ok := gachaItems.Items[id]; !ok || n < 1 || n > gachaMaxResource {
			return false
		}
	}
	return true
}

func syncContractOrders(s *GachaGameState, userID int) error {
	book, day, rules := s.Dispatch, s.Daily.Dispatch, gachaDispatch.ContractsV2.Orders
	if book.FreeOrderWeek != "" && !validGachaWeek(book.FreeOrderWeek) {
		return ErrGachaRunState
	}
	for id, n := range book.Letters {
		if gachaGirl(id) == nil || n < 1 || n > rules.Letters {
			return ErrGachaRunState
		}
	}
	for id, claimed := range book.LetterClaimed {
		if !claimed || book.Letters[id] != rules.Letters {
			return ErrGachaRunState
		}
	}
	if !validContractOrder(day.Order) {
		return ErrGachaRunState
	}
	if day.Order == nil && contractCreditLevel(book.Credit) >= rules.Level {
		day.Order = newContractOrder(s, userID, 1, "")
	}
	return nil
}

func contractOrderFree(s *GachaGameState, now time.Time) bool {
	return contractCreditLevel(s.Dispatch.Credit) >= gachaDispatch.ContractsV2.Orders.FreeLevel && s.Dispatch.FreeOrderWeek != gachaWeekKey(now)
}

func applyContractOrder(s *GachaGameState, userID int, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	book, day, rules := s.Dispatch, s.Daily.Dispatch, gachaDispatch.ContractsV2.Orders
	if book == nil || day == nil || *in.ItemID != s.Daily.Date {
		return ErrGachaCultivationLocked
	}
	if in.Action == "contract_letter_claim" {
		id := *in.Choice
		if book.Letters[id] != rules.Letters || book.LetterClaimed[id] || !gachaCardOwned(s.Girls[id]) {
			return ErrGachaCultivationLocked
		}
		if err := grantGachaSourceShards(s, gachaGirl(id), "growth", rules.Shards); err != nil {
			return err
		}
		if book.LetterClaimed == nil {
			book.LetterClaimed = map[string]bool{}
		}
		book.LetterClaimed[id] = true
		out.Drops = append(out.Drops, fmt.Sprintf("%s的三封信函已收齐：本卡碎片 +%d（每位角色仅一次）", gachaGirl(id).Name, rules.Shards))
		return nil
	}
	order := day.Order
	if contractCreditLevel(book.Credit) < rules.Level || order == nil || order.Revision != *in.Count {
		return ErrGachaCultivationLocked
	}
	switch in.Action {
	case "contract_order_reroll":
		if day.Contract != nil || order.Revision != 1 || len(contractOrderCandidates(s)) < 2 {
			return ErrGachaCultivationLocked
		}
		free := contractOrderFree(s, now)
		if free != (*in.Choice == "free") {
			return ErrGachaIntent
		}
		if !free && s.Gold < rules.RerollGold {
			return ErrGachaFunds
		}
		next := newContractOrder(s, userID, 2, order.GirlID)
		if next == nil {
			return ErrGachaRunState
		}
		if free {
			book.FreeOrderWeek = gachaWeekKey(now)
		} else {
			s.Gold -= rules.RerollGold
		}
		day.Order = next
		out.Drops = append(out.Drops, "今日专属委托已重抽（每日一次）")
	case "contract_exclusive_sign":
		base, _, err := contractTerms(*in.Choice)
		if err != nil || base != order.Rule.ID {
			return ErrGachaIntent
		}
		in.Action, in.GirlID = "contract_sign", &order.GirlID
		if day.Contract != nil {
			if day.Contract.Order != nil {
				return ErrGachaCultivationLocked
			}
			// Same one-use, no-progress resign rule as the three base orders.
			expected := 1
			in.Action, in.Count = "contract_resign", &expected
		}
		if err := signGachaContract(s, in, out, now); err != nil {
			return err
		}
		frozen := *order
		frozen.Rule.Reward = maps.Clone(order.Rule.Reward)
		day.Contract.Order = &frozen
		day.Contract.Rule = &frozen.Rule
		out.Drops = []string{"已立约 · " + frozen.Rule.Name + "；今日仍只签这一份"}
	default:
		return ErrGachaIntent
	}
	return nil
}

func validateContractOrderIntent(in GachaActionIntent) error {
	if in.ItemID == nil || in.Choice == nil || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*in.ItemID); err != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "contract_letter_claim":
		if in.Count == nil && gachaGirl(*in.Choice) != nil {
			return nil
		}
	case "contract_order_reroll":
		if in.Count != nil && *in.Count == 1 && slices.Contains([]string{"free", "gold"}, *in.Choice) {
			return nil
		}
	case "contract_exclusive_sign":
		if in.Count != nil && *in.Count >= 1 && *in.Count <= 2 {
			_, _, err := contractTerms(*in.Choice)
			return err
		}
	}
	return ErrGachaIntent
}
