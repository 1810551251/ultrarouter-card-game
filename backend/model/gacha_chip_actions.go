package model

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"
)

func isGachaChipAction(a string) bool { return strings.HasPrefix(a, "chip4_") }
func validateGachaChipIntent(in GachaActionIntent) error {
	if in.Config != nil || in.Enabled != nil || in.RoomID != nil || in.QueueID != nil || in.OpponentID != nil || in.StakeE != nil || in.Squad != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "chip4_protocol", "chip4_resonate":
		if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Choice == nil || in.ItemID != nil || in.Count != nil || in.Materials != nil {
			return ErrGachaIntent
		}
		return nil
	case "chip4_cancel":
		if in.GirlID != nil || in.ItemID != nil || in.Choice != nil || in.Count != nil || in.Materials != nil {
			return ErrGachaIntent
		}
		return nil
	case "chip4_exchange":
		if in.GirlID != nil || in.ItemID != nil || in.Materials != nil || in.Choice == nil || in.Count == nil || *in.Count < 1 || *in.Count > 1000 {
			return ErrGachaIntent
		}
		return nil
	case "chip4_draw":
		if in.GirlID != nil || in.Materials != nil || in.Count == nil || !slices.Contains([]int{1, 10, 100}, *in.Count) || in.ItemID == nil || in.Choice == nil {
			return ErrGachaIntent
		}
		band, payment, ok := strings.Cut(*in.Choice, ":")
		if !ok || !slices.Contains([]string{"all", "offense", "guard", "rhythm"}, band) || !slices.Contains([]string{"free", "auto", "ticket", "token"}, payment) || payment == "free" && *in.Count != 1 {
			return ErrGachaIntent
		}
		return nil
	case "chip4_salvage", "chip4_aggregate", "chip4_transcode", "chip4_convert":
		if in.GirlID != nil || in.Count == nil || *in.Count < 1 || *in.Count > 10000 {
			return ErrGachaIntent
		}
	case "chip4_feed", "chip4_rank", "chip4_program", "chip4_frequency", "chip4_reforge", "chip4_choose", "chip4_ascend":
		if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Count == nil || *in.Count < 1 || *in.Count > 6 {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	if in.ItemID == nil {
		return ErrGachaIntent
	}
	item, ok := parseGachaArtifactKey(*in.ItemID)
	if !ok || !item.Chip || in.Action != "chip4_convert" && item.ChipV4 == nil || in.Action == "chip4_convert" && item.ChipV4 != nil {
		return ErrGachaIntent
	}
	if slices.Contains([]string{"chip4_feed", "chip4_rank", "chip4_aggregate", "chip4_ascend"}, in.Action) {
		if in.Choice != nil || len(in.Materials) < 1 || len(in.Materials) > 100 {
			return ErrGachaIntent
		}
		for key, n := range in.Materials {
			copy, valid := parseGachaArtifactKey(key)
			if n < 1 || n > 10000 || (!valid || !copy.Chip) && !(in.Action == "chip4_feed" && gachaChips.Stones[key] > 0) {
				return ErrGachaIntent
			}
		}
	} else if in.Materials != nil {
		return ErrGachaIntent
	}
	needsChoice := slices.Contains([]string{"chip4_program", "chip4_frequency", "chip4_choose", "chip4_transcode"}, in.Action)
	if needsChoice && in.Choice == nil || !needsChoice && in.Action != "chip4_reforge" && in.Choice != nil {
		return ErrGachaIntent
	}
	return nil
}
func applyGachaChipAction(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if !gachaChips.Enabled {
		return ErrGachaCultivationLocked
	}
	if err := validateGachaChipIntent(in); err != nil {
		return err
	}
	next := *s
	next.Mats = maps.Clone(s.Mats)
	next.Daily.ArtifactFree = maps.Clone(s.Daily.ArtifactFree)
	next.ChipInventory = maps.Clone(s.ChipInventory)
	if next.ChipInventory == nil {
		next.ChipInventory = map[string]int{}
	}
	next.Girls = maps.Clone(s.Girls)
	if in.GirlID != nil {
		own := s.Girls[*in.GirlID]
		if !gachaCardOwned(own) {
			return ErrGachaIntent
		}
		c := *own
		c.Chips = slices.Clone(own.Chips)
		next.Girls[*in.GirlID] = &c
	}
	if err := mutateGachaChip(&next, in, out); err != nil {
		return err
	}
	*s = next
	return nil
}
func chipConsume(s *GachaGameState, item gachaArtifactKey, materials map[string]int, n int, blank bool) error {
	if n < 1 {
		return ErrGachaCultivationLocked
	}
	total := 0
	for key, count := range materials {
		v, ok := parseGachaChipV4(key)
		if !ok || v.Base != item.Base || v.Quality != item.Quality || count < 1 || count > n || blank && (v.Level != 1 || v.Rank != 1 || v.XP != 0) {
			return ErrGachaIntent
		}
		if s.ChipInventory[key] < count {
			return ErrGachaFunds
		}
		total += count
	}
	if total != n {
		return ErrGachaIntent
	}
	for key, count := range materials {
		s.ChipInventory[key] -= count
	}
	return nil
}
func chipCurrency(item gachaArtifactKey, mult int) int {
	cost := float64(gachaChips.Qualities[chipQualityIndex(item.Quality)].Dust * mult)
	if gachaChips.Families[item.Family].Core {
		cost *= 1.5
	}
	return int(math.Ceil(cost))
}
func chipBagGrant(s *GachaGameState, item gachaArtifactKey, n int) error {
	if _, ok := parseGachaChipV4(item.id()); !ok || n < 1 {
		return ErrGachaIntent
	}
	if s.ChipInventory[item.id()] > gachaMaxResource-n {
		return ErrGachaCapacity
	}
	s.ChipInventory[item.id()] += n
	return nil
}
func mutateGachaChip(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	switch in.Action {
	case "chip4_cancel":
		s.ChipForge = nil
		return nil
	case "chip4_exchange":
		key, n := *in.Choice, *in.Count
		if strings.HasPrefix(key, "c4:") {
			item, ok := parseGachaChipV4(key)
			if !ok || !gachaChips.Families[item.Family].Core || item.Quality != "purple" || item.Level != 1 || item.Rank != 1 || item.XP != 0 || item.ChipV4.Program != "" || len(item.ChipV4.Frequencies)+len(item.ChipV4.Modules) > 0 {
				return ErrGachaIntent
			}
			if err := gemSpend(s, map[string]int{"chip_dust": chipCurrency(item, 12) * n}); err != nil {
				return err
			}
			return chipBagGrant(s, item, n)
		}
		cost := map[string]int{}
		switch {
		case key == "chip_shard":
			cost["chip_dust"] = 2 * n
		case strings.HasPrefix(key, "chip_core_") && gachaItems.Items[key].Name != "" && chipQualityIndex(historicalQuality(strings.TrimPrefix(key, "chip_core_"))) >= 7:
			cost["chip_dust"] = 4096 * (chipQualityIndex(historicalQuality(strings.TrimPrefix(key, "chip_core_"))) - 6) * n
		case key == "chip_xp_2" || key == "chip_xp_3":
			cost["chip_xp_1"] = gachaChips.Stones[key] / gachaChips.Stones["chip_xp_1"] * n
		default:
			return ErrGachaIntent
		}
		if err := gemSpend(s, cost); err != nil {
			return err
		}
		return gemGrant(s, map[string]int{key: n})
	case "chip4_draw":
		return drawGachaChipV4(s, in, out)
	case "chip4_protocol", "chip4_resonate":
		own := s.Girls[*in.GirlID]
		if *in.Choice == "auto" {
			if in.Action == "chip4_protocol" {
				own.ChipProtocols = nil
			} else {
				own.ChipResonance = ""
			}
			return nil
		}
		if in.Action == "chip4_resonate" {
			if retiredQuality(*in.Choice) || chipQualityIndex(*in.Choice) < 0 {
				return ErrGachaIntent
			}
			own.ChipResonance = *in.Choice
			if chipEquippedBonus(own).Resonance != *in.Choice {
				return ErrGachaCultivationLocked
			}
		} else {
			ids := strings.Split(*in.Choice, ",")
			if len(ids) < 1 || len(ids) > 2 || len(ids) == 2 && ids[0] == ids[1] {
				return ErrGachaIntent
			}
			own.ChipProtocols = ids
			ledger := chipEquippedBonus(own)
			if len(ledger.Pairs) != len(ids) {
				return ErrGachaCultivationLocked
			}
		}
		return nil
	}
	item, _ := parseGachaArtifactKey(*in.ItemID)
	if retiredQuality(item.Quality) && !slices.Contains([]string{"chip4_feed", "chip4_rank", "chip4_salvage"}, in.Action) {
		return ErrGachaCultivationLocked
	}
	if gachaChips.Families[item.Family].BasicOnly && slices.Contains([]string{"chip4_program", "chip4_frequency", "chip4_reforge", "chip4_choose"}, in.Action) {
		return ErrGachaCultivationLocked
	}
	if in.GirlID == nil {
		n := *in.Count
		if s.ChipInventory[*in.ItemID] < n {
			return ErrGachaFunds
		}
		switch in.Action {
		case "chip4_convert":
			next, err := newGachaChip(item.Family, item.Quality, int(item.Base[len(item.Base)-1]-'0'))
			if err != nil {
				return err
			}
			next.Level, next.Rank = item.Level, item.Rank
			if item.Level < 150 {
				next.XP = int(float64(item.XP) * float64(chipXPNeed(next)) / float64(gachaArtifactXPNeeded(item.Level)))
			}
			if err := chipBagGrant(s, next, n); err != nil {
				return err
			}
			s.ChipInventory[*in.ItemID] -= n
		case "chip4_salvage":
			bank := int64(chipInvestedXP(item)) * 7 / 10 * int64(n)
			if bank > int64(gachaMaxResource) {
				return ErrGachaCapacity
			}
			if err := gemGrant(s, map[string]int{"chip_dust": chipCurrency(item, n), "chip_xp_bank": int(bank)}); err != nil {
				return err
			}
			s.ChipInventory[*in.ItemID] -= n
		case "chip4_transcode":
			slot, err := strconv.Atoi(*in.Choice)
			if err != nil || slot < 1 || slot > 6 || slot == item.ChipV4.Slot {
				return ErrGachaIntent
			}
			if err := gemSpend(s, map[string]int{"chip_dust": chipCurrency(item, 3*n)}); err != nil {
				return err
			}
			item.ChipV4.Slot = slot
			item.Base = fmt.Sprintf("%s_%d", item.Family, slot)
			item.ChipV4.Frequencies = nil
			if err := chipBagGrant(s, item, n); err != nil {
				return err
			}
			s.ChipInventory[*in.ItemID] -= n
		case "chip4_aggregate":
			q := chipQualityIndex(item.Quality)
			if n != 1 || q >= 6 || item.Level != 1 || item.Rank != 1 || item.XP != 0 {
				return ErrGachaIntent
			}
			if err := chipConsume(s, item, in.Materials, 3, true); err != nil {
				return err
			}
			next, err := newGachaChip(item.Family, gachaChips.Qualities[q+1].ID, item.ChipV4.Slot)
			if err != nil {
				return err
			}
			if err := chipBagGrant(s, next, 1); err != nil {
				return err
			}
		default:
			return ErrGachaIntent
		}
		out.Drops = append(out.Drops, "芯片库存已更新")
		return nil
	}
	own := s.Girls[*in.GirlID]
	slot := *in.Count - 1
	if slot >= len(own.Chips) || own.Chips[slot] != *in.ItemID || own.ChipLocks&(1<<slot) != 0 || item.ChipV4.Slot != slot+1 {
		return ErrGachaCultivationLocked
	}
	c := item.ChipV4
	q := chipQualityIndex(item.Quality)
	if s.ChipForge != nil && s.ChipForge.GirlID == *in.GirlID && s.ChipForge.Slot == slot+1 && in.Action != "chip4_choose" {
		return ErrGachaCultivationLocked
	}
	switch in.Action {
	case "chip4_feed":
		if err := feedGachaArtifact(s, &item, in, out); err != nil {
			return err
		}
	case "chip4_rank":
		if err := chipConsume(s, item, in.Materials, chipRankCost(item), false); err != nil {
			return err
		}
		item.Rank++
	case "chip4_program":
		if !slices.Contains(gachaChips.Families[item.Family].Programs, *in.Choice) || c.Program == *in.Choice {
			return ErrGachaIntent
		}
		if c.Program != "" {
			if err := gemSpend(s, map[string]int{"chip_dust": chipCurrency(item, 4)}); err != nil {
				return err
			}
		}
		c.Program = *in.Choice
		// Retain chosen modules; directed slots choose a nonduplicating fallback.
	case "chip4_frequency":
		next := strings.Split(*in.Choice, ",")
		if len(next) != gachaChips.Qualities[q].Frequencies || slices.Equal(next, c.Frequencies) {
			return ErrGachaIntent
		}
		old := slices.Clone(c.Frequencies)
		c.Frequencies = next
		if _, ok := parseGachaChipV4(item.id()); !ok {
			return ErrGachaIntent
		}
		// Filling newly unlocked frequency slots is free if prior choices remain.
		if len(old) > 0 && (len(next) < len(old) || !slices.Equal(next[:len(old)], old)) {
			if err := gemSpend(s, map[string]int{"chip_dust": chipCurrency(item, 2)}); err != nil {
				return err
			}
		}
	case "chip4_reforge":
		if s.ChipForge != nil || c.Program == "" || chipRandomModuleCount(item) == 0 {
			return ErrGachaCultivationLocked
		}
		cost := chipCurrency(item, 2)
		fill := len(c.Modules) < chipRandomModuleCount(item)
		if fill {
			cost = 0
		}
		lock := ""
		if in.Choice != nil {
			lock = *in.Choice
			if !slices.Contains(c.Modules, lock) {
				return ErrGachaIntent
			}
			cost *= 2
		}
		offers, err := chipModuleOffers(item, lock, gachaRandom)
		if err != nil {
			return err
		}
		if err := gemSpend(s, map[string]int{"chip_dust": cost}); err != nil {
			return err
		}
		s.ChipForge = &GachaChipForge{GirlID: *in.GirlID, Slot: slot + 1, Item: *in.ItemID, Offers: offers, Locked: lock, Fill: fill}
		out.Drops = append(out.Drops, "模块候选已保存，每个位置选择一项后烧录")
		return nil
	case "chip4_choose":
		draft := s.ChipForge
		if draft == nil || draft.GirlID != *in.GirlID || draft.Slot != slot+1 || draft.Item != *in.ItemID {
			return ErrGachaCultivationLocked
		}
		selected := strings.Split(*in.Choice, ",")
		if len(selected) != len(draft.Offers) {
			return ErrGachaIntent
		}
		for i, k := range selected {
			preserved := draft.Fill && i < len(c.Modules) && c.Modules[i] == k
			if !slices.Contains(draft.Offers[i], k) || slices.Contains(selected[:i], k) || slices.Contains(gachaChips.Programs[c.Program].Directed, k) && k != draft.Locked && !preserved {
				return ErrGachaIntent
			}
		}
		c.Modules = selected
		s.ChipForge = nil
	case "chip4_ascend":
		index := q - 6
		if index < 0 || index >= 5 || item.Level != 150 || item.Rank < gachaChips.AscendRanks[index] {
			return ErrGachaCultivationLocked
		}
		material := item
		material.Quality = "red"
		if err := chipConsume(s, material, in.Materials, gachaChips.AscendCopies[index], true); err != nil {
			return err
		}
		next := gachaChips.Qualities[q+1].ID
		shards := gachaChips.AscendShards[index]
		if gachaChips.Families[item.Family].Core {
			shards = (shards*3 + 1) / 2
		}
		if err := gemSpend(s, map[string]int{"chip_core_" + qualityCore(next): 1, "chip_shard": shards}); err != nil {
			return err
		}
		item.Quality = next
	default:
		return ErrGachaIntent
	}
	if _, ok := parseGachaChipV4(item.id()); !ok {
		return ErrGachaIntent
	}
	own.Chips[slot] = item.id()
	out.Drops = append(out.Drops, item.name()+"已更新")
	return nil
}
func chipDirected(item gachaArtifactKey) []string {
	used := slices.Clone(item.ChipV4.Modules)
	out := []string{}
	for _, preferred := range gachaChips.Programs[item.ChipV4.Program].Directed {
		k := preferred
		if slices.Contains(used, k) {
			for _, id := range slices.Sorted(maps.Keys(gachaChips.Modules)) {
				if !gachaChips.Modules[id].Special && !slices.Contains(used, id) {
					k = id
					break
				}
			}
		}
		out = append(out, k)
		used = append(used, k)
	}
	return out
}
func chipModuleOffers(item gachaArtifactKey, locked string, random func(int) (int, error)) ([][]string, error) {
	n := chipRandomModuleCount(item)
	out := [][]string{}
	used := slices.Clone(gachaChips.Programs[item.ChipV4.Program].Directed)
	fill := len(item.ChipV4.Modules) < n
	if fill {
		used = append(used, item.ChipV4.Modules...)
	}
	// Reserve candidate IDs per row so every combination is selectable.
	// Keeping a special module through ascension is allowed at its old index.
	for i := 0; i < n; i++ {
		if fill && i < len(item.ChipV4.Modules) {
			out = append(out, []string{item.ChipV4.Modules[i]})
			continue
		}
		if locked != "" && slices.Index(item.ChipV4.Modules, locked) == i {
			out = append(out, []string{locked})
			continue
		}
		pool := []string{}
		for _, k := range slices.Sorted(maps.Keys(gachaChips.Modules)) {
			m := gachaChips.Modules[k]
			if k != locked && !slices.Contains(used, k) && (!m.Special || chipQualityIndex(item.Quality) >= 7 && i == gachaChips.Qualities[chipQualityIndex(item.Quality)].Modules-3) {
				for range m.Weight {
					pool = append(pool, k)
				}
			}
		}
		choices := []string{}
		for len(choices) < 3 {
			if len(pool) == 0 {
				return nil, ErrGachaRunState
			}
			r, e := random(len(pool))
			if e != nil {
				return nil, e
			}
			k := pool[r]
			choices = append(choices, k)
			pool = slices.DeleteFunc(pool, func(v string) bool { return v == k })
		}
		out = append(out, choices)
		used = append(used, choices...)
	}
	return out, nil
}
func gachaChipDrawFamilies(band, quality string) []string {
	var families []string
	for _, id := range slices.Sorted(maps.Keys(gachaChips.Families)) {
		family := gachaChips.Families[id]
		if (band == "all" || family.Band == band) && gachaArtifactDrawFamilyAllowed(quality, family.BasicOnly, family.Core) {
			families = append(families, id)
		}
	}
	return families
}

func drawGachaChipV4(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaChipIntent(in); err != nil {
		return err
	}
	n := *in.Count
	_, method, _ := strings.Cut(*in.Choice, ":")
	if *in.ItemID != s.Daily.Date {
		return ErrGachaArtifactFree
	}
	// A stale free request must never turn into a paid draw after another
	// device uses the shared free quota. Paid requests leave that quota alone.
	payment := GachaArtifactPayment{Resource: "chip_ticket", Amount: n}
	freeUsed := s.Daily.ArtifactFree["chip_ticket"]
	switch method {
	case "free":
		if freeUsed || n != 1 {
			return ErrGachaArtifactFree
		}
		payment.Resource, payment.Amount = "free", 0
	case "auto", "ticket", "token":
		var err error
		payment, err = gachaArtifactBatchPayment(s, "chip_ticket", n, gachaCultivation.Artifacts.DrawToken)
		if err != nil {
			return err
		}
	default:
		return ErrGachaIntent
	}
	if len(gachaChipDrawFamilies("all", "white")) == 0 {
		return ErrGachaRunState
	}
	for range n {
		roll, err := gachaRandom(10000)
		if err != nil {
			return err
		}
		key := ""
		if roll < 2000 {
			key = "chip_xp_1"
			if roll < 100 {
				key = "chip_xp_3"
			} else if roll < 600 {
				key = "chip_xp_2"
			}
			if err := gemGrant(s, map[string]int{key: 1}); err != nil {
				return err
			}
		} else {
			q, e := gachaRandom(10000)
			if e != nil {
				return e
			}
			quality := gachaArtifactQualityAt(q)
			families := gachaChipDrawFamilies("all", quality)
			r, e := gachaRandom(len(families) * 6)
			if e != nil {
				return e
			}
			item, e := newGachaChip(families[r/6], quality, r%6+1)
			if e != nil {
				return e
			}
			if err := chipBagGrant(s, item, 1); err != nil {
				return err
			}
			key = item.id()
		}
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: key, Quantity: 1})
	}
	switch payment.Resource {
	case "free":
		if s.Daily.ArtifactFree == nil {
			s.Daily.ArtifactFree = map[string]bool{}
		}
		s.Daily.ArtifactFree["chip_ticket"] = true
	case "token":
		s.Token -= payment.Amount
	default:
		s.Mats["chip_ticket"] -= payment.Amount
	}
	out.ArtifactPayment = &payment
	out.Drops = append(out.Drops, fmt.Sprintf("芯片随机抽取%d次", n))
	return nil
}
