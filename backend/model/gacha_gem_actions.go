package model

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"
)

func validateGachaGemIntent(in GachaActionIntent) error {
	if in.Squad != nil || in.Config != nil || in.Enabled != nil || in.RoomID != nil || in.QueueID != nil || in.OpponentID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "gem2_resonate":
		if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Choice == nil || *in.Choice != "auto" && gemQualityIndex(*in.Choice) < 3 || in.ItemID != nil || in.Count != nil || in.Materials != nil {
			return ErrGachaIntent
		}
		return nil
	case "gem2_exchange":
		if in.GirlID != nil || in.ItemID != nil || in.Materials != nil || in.Count == nil || *in.Count < 1 || *in.Count > 1000 || in.Choice == nil || !slices.Contains([]string{"gem_shard", "gem_stellar_core", "gem_xp_2", "gem_xp_3"}, *in.Choice) {
			return ErrGachaIntent
		}
		return nil
	case "gem2_smelt":
		if in.GirlID != nil || in.Count != nil || in.Choice == nil || !gachaGems.Families[*in.Choice].Core || in.ItemID == nil || gachaGems.SmeltShards[*in.ItemID] == 0 || len(in.Materials) == 0 || len(in.Materials) > 3 {
			return ErrGachaIntent
		}
		return nil
	case "gem2_salvage":
		if in.GirlID != nil || in.Choice != nil || in.Materials != nil || in.Count == nil || *in.Count < 1 || *in.Count > 10000 {
			return ErrGachaIntent
		}
	case "gem2_feed", "gem2_rank", "gem2_tune", "gem2_reforge", "gem2_ascend":
		if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Count == nil || *in.Count < 1 || *in.Count > 9 {
			return ErrGachaIntent
		}
		if in.Action == "gem2_feed" {
			if in.Choice != nil || len(in.Materials) < 1 || len(in.Materials) > 100 {
				return ErrGachaIntent
			}
			for key, n := range in.Materials {
				_, gem := parseGachaGemKey(key)
				if gachaGems.Stones[key] <= 0 && !gem || n < 1 || n > 10000 {
					return ErrGachaIntent
				}
			}
		} else if in.Action == "gem2_ascend" {
			if in.Choice != nil || len(in.Materials) < 1 || len(in.Materials) > 2 {
				return ErrGachaIntent
			}
		} else if in.Action == "gem2_rank" {
			if in.Choice != nil || len(in.Materials) < 1 || len(in.Materials) > gachaGems.RankCopies[len(gachaGems.RankCopies)-1] {
				return ErrGachaIntent
			}
		} else if in.Materials != nil || in.Action == "gem2_rank" && in.Choice != nil || in.Action == "gem2_tune" && in.Choice == nil {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	if in.ItemID == nil {
		return ErrGachaIntent
	}
	item, ok := parseGachaGemKey(*in.ItemID)
	if !ok || item.Gem == nil {
		return ErrGachaIntent
	}
	if in.Action == "gem2_rank" {
		if item.Rank >= 60 {
			return ErrGachaCultivationLocked
		}
		total := 0
		for key, n := range in.Materials {
			copy, valid := parseGachaGemKey(key)
			if !valid || copy.Family != item.Family || copy.Quality != item.Quality || copy.Gem.Tendency != item.Gem.Tendency || n < 1 || n > gemRankCost(item) {
				return ErrGachaIntent
			}
			total += n
		}
		if total != gemRankCost(item) {
			return ErrGachaIntent
		}
	}
	if in.Action == "gem2_tune" && (!slices.Contains(gachaGems.Families[item.Family].Tendencies, *in.Choice) || *in.Choice == item.Gem.Tendency) {
		return ErrGachaIntent
	}
	if in.Action == "gem2_reforge" && (len(item.Gem.Rolls) == 0 || in.Choice != nil && !slices.Contains(item.Gem.Rolls, *in.Choice)) {
		return ErrGachaIntent
	}
	return nil
}

// All callers run under the existing player transaction and action receipt.
// Preflight costs/capacity on a copy, then replace state only after full success.
func applyGachaGemAction(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaGemIntent(in); err != nil {
		return err
	}
	next := *s
	next.Mats = maps.Clone(s.Mats)
	next.GemInventory = maps.Clone(s.GemInventory)
	next.Girls = maps.Clone(s.Girls)
	if in.GirlID != nil {
		own := s.Girls[*in.GirlID]
		if !gachaCardOwned(own) {
			return ErrGachaIntent
		}
		copyOwn := *own
		copyOwn.Gems = slices.Clone(own.Gems)
		next.Girls[*in.GirlID] = &copyOwn
	}
	if err := mutateGachaGem(&next, in, out); err != nil {
		return err
	}
	*s = next
	return nil
}
func gemSpend(s *GachaGameState, cost map[string]int) error {
	for key, n := range cost {
		if n < 0 || n > gachaMaxResource || s.Mats[key] < n {
			return ErrGachaFunds
		}
	}
	for key, n := range cost {
		s.Mats[key] -= n
	}
	return nil
}
func gemGrant(s *GachaGameState, gain map[string]int) error {
	for key, n := range gain {
		if n < 0 || s.Mats[key] > gachaMaxResource-n {
			return ErrGachaCapacity
		}
	}
	for key, n := range gain {
		s.Mats[key] += n
	}
	return nil
}
func gemConsumeCopies(s *GachaGameState, materials map[string]int, quality, family string, count int, trained bool) error {
	total := 0
	for key, n := range materials {
		item, ok := parseGachaGemKey(key)
		if !ok || item.Quality != quality || family != "" && item.Family != family || !trained && (item.Level != 1 || item.Rank != 1 || item.XP != 0) || n < 1 || n > count {
			return ErrGachaIntent
		}
		if s.GemInventory[key] < n {
			return ErrGachaFunds
		}
		total += n
	}
	if total != count {
		return ErrGachaIntent
	}
	for key, n := range materials {
		s.GemInventory[key] -= n
	}
	return nil
}
func mutateGachaGem(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	switch in.Action {
	case "gem2_resonate":
		own := s.Girls[*in.GirlID]
		choice := *in.Choice
		if retiredQuality(choice) {
			return ErrGachaIntent
		}
		if choice == "auto" {
			own.GemResonance = ""
			return nil
		}
		n := 0
		for _, key := range own.Gems {
			item, ok := parseGachaGemKey(key)
			if ok && !retiredQuality(item.Quality) && !gachaGems.Families[item.Family].BasicOnly && gemQualityIndex(item.Quality) >= gemQualityIndex(choice) {
				n++
			}
		}
		if n < 3 {
			return ErrGachaCultivationLocked
		}
		own.GemResonance = choice
		return nil
	case "gem2_exchange":
		key, n := *in.Choice, *in.Count
		cost := map[string]int{}
		switch key {
		case "gem_shard":
			cost["gem_dust"] = 2 * n
		case "gem_stellar_core":
			cost["gem_dust"] = 4096 * n
		default:
			cost["gem_xp_1"] = gachaGems.Stones[key] / gachaGems.Stones["gem_xp_1"] * n
		}
		if err := gemSpend(s, cost); err != nil {
			return err
		}
		return gemGrant(s, map[string]int{key: n})
	case "gem2_smelt":
		quality, family := *in.ItemID, *in.Choice
		if err := gemConsumeCopies(s, in.Materials, quality, "", 3, false); err != nil {
			return err
		}
		if err := gemSpend(s, map[string]int{"gem_shard": gachaGems.SmeltShards[quality]}); err != nil {
			return err
		}
		item, err := newGachaGem(family, quality)
		if err != nil {
			return err
		}
		if s.GemInventory[item.id()] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		s.GemInventory[item.id()]++
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: item.id(), Quantity: 1})
		out.Drops = append(out.Drops, item.name())
		return nil
	}
	item, _ := parseGachaGemKey(*in.ItemID)
	q := gachaGems.Qualities[gemQualityIndex(item.Quality)]
	if q.FlatOnly && !slices.Contains([]string{"gem2_feed", "gem2_rank", "gem2_salvage"}, in.Action) {
		return ErrGachaCultivationLocked
	}
	if gachaGems.Families[item.Family].BasicOnly && (in.Action == "gem2_tune" || in.Action == "gem2_reforge") {
		return ErrGachaCultivationLocked
	}
	if in.Action == "gem2_salvage" {
		n := *in.Count
		if s.GemInventory[*in.ItemID] < n {
			return ErrGachaFunds
		}
		xp := int64(item.XP)
		for l := 1; l < item.Level; l++ {
			step := item
			step.Level = l
			xp += int64(gemXPNeed(step))
		}
		refund := xp * 7 / 10 * int64(n)
		// Exact XP is banked, including sub-stone remainder, with a resource bound.
		if refund > int64(gachaMaxResource) {
			return ErrGachaCapacity
		}
		if err := gemGrant(s, map[string]int{"gem_dust": q.Dust * n, "gem_xp_bank": int(refund)}); err != nil {
			return err
		}
		s.GemInventory[*in.ItemID] -= n
		out.Drops = append(out.Drops, fmt.Sprintf("分解星屑 ×%d；返还经验 %d", q.Dust*n, refund))
		return nil
	}
	own := s.Girls[*in.GirlID]
	index := *in.Count - 1
	if index >= own.Sockets || index >= len(own.Gems) || own.Gems[index] != *in.ItemID {
		return ErrGachaCultivationLocked
	}
	switch in.Action {
	case "gem2_feed":
		if err := feedGachaArtifact(s, &item, in, out); err != nil {
			return err
		}
	case "gem2_rank":
		if item.Rank >= 60 {
			return ErrGachaCultivationLocked
		}
		if err := gemConsumeCopies(s, in.Materials, item.Quality, item.Family, gemRankCost(item), true); err != nil {
			return err
		}
		label := "同系列、同品质、同倾向宝石"
		if q.FlatOnly {
			label = "同系列、同品质宝石"
		}
		out.Drops = append(out.Drops, fmt.Sprintf("%s −%d", label, gemRankCost(item)))
		item.Rank++
	case "gem2_tune":
		if err := gemSpend(s, map[string]int{"gem_dust": q.Dust * 4}); err != nil {
			return err
		}
		item.Gem.Tendency = *in.Choice
	case "gem2_reforge":
		cost, keep := q.Dust*2, -1
		if in.Choice != nil {
			keep = slices.Index(item.Gem.Rolls, *in.Choice)
			cost *= 2
		}
		if err := gemSpend(s, map[string]int{"gem_dust": cost}); err != nil {
			return err
		}
		if err := rollGemSubs(&item, keep, gachaRandom); err != nil {
			return err
		}
	case "gem2_ascend":
		if item.Quality != "red" || item.Level != 150 || item.Rank < 30 {
			return ErrGachaCultivationLocked
		}
		if err := gemConsumeCopies(s, in.Materials, "red", item.Family, 2, false); err != nil {
			return err
		}
		if err := gemSpend(s, map[string]int{"gem_shard": 500, "gem_stellar_core": 1}); err != nil {
			return err
		}
		item.Quality = "radiant"
		// Preserve rolled slots 3/4; only roll the newly introduced fifth slot.
		old := slices.Clone(item.Gem.Rolls)
		if err := rollGemSubs(&item, -1, gachaRandom); err != nil {
			return err
		}
		copy(item.Gem.Rolls, old)
	}
	if _, ok := parseGachaGemKey(item.id()); !ok {
		return ErrGachaRunState
	}
	own.Gems[index] = item.id()
	out.Drops = append(out.Drops, item.name())
	return nil
}

// Tuning retains random rolls even if one becomes a directed preference. In
// that case the directed position takes the first unused ordinary pool entry.
func gemDirected(item gachaArtifactKey) []string {
	used := map[string]bool{}
	for _, s := range item.Gem.Rolls {
		used[s] = true
	}
	pool := slices.Sorted(maps.Keys(gachaGems.Subs))
	out := []string{}
	for _, preferred := range gachaGems.Tendencies[item.Gem.Tendency].Directed {
		key := preferred
		if used[key] {
			for _, k := range pool {
				if !used[k] && !slices.Contains(gachaGems.SpecialSubs, k) {
					key = k
					break
				}
			}
		}
		used[key] = true
		out = append(out, key)
	}
	return out
}

func gemBonusRound(value float64) int     { return int(math.Round(value)) }
func isGachaGemAction(action string) bool { return strings.HasPrefix(action, "gem2_") }
