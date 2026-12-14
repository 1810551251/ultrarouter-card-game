package model

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

func isGachaCurioAction(action string) bool { return strings.HasPrefix(action, "curio_") }
func validateGachaCurioIntent(in GachaActionIntent) error {
	if in.Squad != nil || in.Config != nil || in.Enabled != nil || in.RoomID != nil || in.QueueID != nil || in.OpponentID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	if in.Action == "curio_draw" {
		if in.GirlID != nil || in.Materials != nil || in.Count == nil || (*in.Count != 1 && *in.Count != 10) || in.Choice == nil || !slices.Contains([]string{"all", "main", "annex"}, *in.Choice) || in.ItemID == nil || !slices.Contains([]string{"auto", "ticket", "token"}, *in.ItemID) {
			return ErrGachaIntent
		}
		return nil
	}
	if in.Action == "curio_resonate" {
		if in.GirlID != nil || in.Materials != nil || in.Count != nil || in.ItemID != nil || in.Choice == nil || (*in.Choice != "auto" && curioQuality(*in.Choice) < 3) {
			return ErrGachaIntent
		}
		return nil
	}
	if in.ItemID == nil {
		return ErrGachaIntent
	}
	i, ok := parseGachaCurio(*in.ItemID)
	if !ok {
		return ErrGachaIntent
	}
	bag := in.Action == "curio_salvage" || in.Action == "curio_transcode"
	if bag {
		if in.GirlID != nil {
			return ErrGachaIntent
		}
	} else if in.GirlID == nil || gachaGirl(*in.GirlID) == nil {
		return ErrGachaIntent
	}
	if in.Action != "curio_feed" && in.Action != "curio_rank" && in.Action != "curio_ascend" && in.Materials != nil {
		return ErrGachaIntent
	}
	if !slices.Contains([]string{"curio_salvage", "curio_reforge", "curio_choose"}, in.Action) && in.Count != nil {
		return ErrGachaIntent
	}
	if !slices.Contains([]string{"curio_transcode", "curio_choose", "curio_handover"}, in.Action) && in.Choice != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "curio_handover":
		if in.Choice == nil || *in.Choice == *in.GirlID || gachaGirl(*in.Choice) == nil {
			return ErrGachaIntent
		}
	case "curio_equip", "curio_remove", "curio_unseal", "curio_reseal":
	case "curio_feed":
		if len(in.Materials) < 1 || len(in.Materials) > 100 {
			return ErrGachaIntent
		}
		for key, n := range in.Materials {
			_, valid := parseGachaCurio(key)
			if (!valid && gachaCurios.Stones[key] <= 0) || n < 1 || n > 10000 {
				return ErrGachaIntent
			}
		}
	case "curio_rank", "curio_ascend":
		if len(in.Materials) < 1 || len(in.Materials) > 100 {
			return ErrGachaIntent
		}
		for key, n := range in.Materials {
			copy, valid := parseGachaCurio(key)
			if !valid || copy.Template != i.Template || n < 1 || n > 10000 {
				return ErrGachaIntent
			}
			if in.Action == "curio_rank" && copy.Quality != i.Quality || in.Action == "curio_ascend" && copy.Quality != "red" {
				return ErrGachaIntent
			}
		}
	case "curio_salvage":
		if in.Count == nil || *in.Count < 1 || *in.Count > 10000 {
			return ErrGachaIntent
		}
	case "curio_transcode":
		if in.Choice == nil || *in.Choice == i.Template {
			return ErrGachaIntent
		}
		target, exists := gachaCurios.Templates[*in.Choice]
		if !exists || target.Annex != gachaCurios.Templates[i.Template].Annex {
			return ErrGachaIntent
		}
	case "curio_reforge", "curio_choose":
		if in.Count == nil || *in.Count < 1 || *in.Count > len(i.Modules) {
			return ErrGachaIntent
		}
		if in.Action == "curio_choose" && (in.Choice == nil || *in.Count != i.Pending || !slices.Contains(i.Candidates, *in.Choice)) {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	return nil
}
func applyGachaCurioAction(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaCurioIntent(in); err != nil {
		return err
	}
	next := *s
	next.Mats = maps.Clone(s.Mats)
	if next.Mats == nil {
		next.Mats = map[string]int{}
	}
	next.CurioInventory = maps.Clone(s.CurioInventory)
	next.Girls = maps.Clone(s.Girls)
	if next.CurioInventory == nil {
		next.CurioInventory = map[string]int{}
	}
	if in.GirlID != nil {
		own := s.Girls[*in.GirlID]
		if !gachaCardOwned(own) {
			return ErrGachaIntent
		}
		copy := *own
		next.Girls[*in.GirlID] = &copy
	}
	if in.Action == "curio_handover" {
		own := s.Girls[*in.Choice]
		if !gachaCardOwned(own) {
			return ErrGachaIntent
		}
		copy := *own
		next.Girls[*in.Choice] = &copy
	}
	result := *out
	result.Drops = slices.Clone(out.Drops)
	result.ArtifactLoot = slices.Clone(out.ArtifactLoot)
	if err := mutateGachaCurio(&next, in, &result); err != nil {
		return err
	}
	if !validGachaCurioState(&next) {
		return ErrGachaRunState
	}
	*s = next
	*out = result
	return nil
}
func curioGrant(s *GachaGameState, i gachaCurio, n int) error {
	if _, ok := parseGachaCurio(i.id()); !ok {
		return ErrGachaRunState
	}
	owned := s.CurioInventory[i.id()]
	for _, own := range s.Girls {
		if own != nil && own.Curio == i.id() {
			owned++
		}
	}
	if n < 1 || owned > gachaMaxResource-n {
		return ErrGachaCapacity
	}
	s.CurioInventory[i.id()] += n
	return nil
}
func curioCandidates(i *gachaCurio, slot int) error {
	pool := []string{}
	for _, key := range slices.Sorted(maps.Keys(gachaCurios.Conversion)) {
		if slices.Contains(gachaCurios.Templates[i.Template].Directed, key) {
			continue
		}
		used := false
		for n, k := range i.Modules {
			if n != slot && k == key {
				used = true
			}
		}
		if !used {
			pool = append(pool, key)
		}
	}
	if len(pool) < 3 {
		return ErrGachaRunState
	}
	candidates := []string{}
	for range 3 {
		n, err := gachaRandom(len(pool))
		if err != nil {
			return err
		}
		candidates = append(candidates, pool[n])
		pool = append(pool[:n], pool[n+1:]...)
	}
	i.Pending, i.Candidates = slot+1, candidates
	return nil
}
func curioFillModules(i *gachaCurio) error {
	if retiredQuality(i.Quality) {
		return nil
	}
	count := max(0, gachaCurios.Qualities[curioQuality(i.Quality)].Lines-2)
	old := len(i.Modules)
	for len(i.Modules) < count {
		i.Modules = append(i.Modules, "_")
	}
	if len(i.Modules) > old {
		return curioCandidates(i, old)
	}
	return nil
}
func curioConsume(s *GachaGameState, materials map[string]int, want int) error {
	total := 0
	for key, n := range materials {
		if s.CurioInventory[key] < n {
			return ErrGachaFunds
		}
		total += n
	}
	if total != want {
		return ErrGachaIntent
	}
	for key, n := range materials {
		s.CurioInventory[key] -= n
	}
	return nil
}
func mutateGachaCurio(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if in.Action == "curio_resonate" {
		if retiredQuality(*in.Choice) {
			return ErrGachaIntent
		}
		if *in.Choice == "auto" {
			s.CurioResonance = ""
		} else {
			s.CurioResonance = *in.Choice
		}
		return nil
	}
	if in.Action == "curio_draw" {
		return drawGachaCurios(s, in, out)
	}
	i, _ := parseGachaCurio(*in.ItemID)
	q := gachaCurios.Qualities[curioQuality(i.Quality)]
	t := gachaCurios.Templates[i.Template]
	if q.FlatOnly && !slices.Contains([]string{"curio_equip", "curio_remove", "curio_feed", "curio_rank", "curio_salvage"}, in.Action) {
		return ErrGachaCultivationLocked
	}
	if in.Action == "curio_salvage" {
		n := *in.Count
		if s.CurioInventory[i.id()] < n {
			return ErrGachaFunds
		}
		xp := i.investedXP() * 7 / 10 * int64(n)
		if xp > int64(gachaMaxResource) {
			return ErrGachaCapacity
		}
		if err := gemGrant(s, map[string]int{"curio_stub": q.Dust * n, "curio_xp_bank": int(xp)}); err != nil {
			return err
		}
		s.CurioInventory[i.id()] -= n
		out.Drops = append(out.Drops, fmt.Sprintf("存根 +%d；返还经验 %d", q.Dust*n, xp))
		return nil
	}
	if in.Action == "curio_transcode" {
		if s.CurioInventory[i.id()] < 1 {
			return ErrGachaFunds
		}
		if curioQuality(i.Quality) >= 7 || i.Pending > 0 {
			return ErrGachaCultivationLocked
		}
		if err := gemSpend(s, map[string]int{"curio_stub": q.Dust * 3}); err != nil {
			return err
		}
		s.CurioInventory[i.id()]--
		i.Template = *in.Choice
		i.Modules = nil
		if err := curioFillModules(&i); err != nil {
			return err
		}
		if err := curioGrant(s, i, 1); err != nil {
			return err
		}
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: i.id(), Quantity: 1})
		out.Drops = append(out.Drops, i.name())
		return nil
	}
	own := s.Girls[*in.GirlID]
	if in.Action == "curio_equip" {
		if own.Curio == i.id() {
			return ErrGachaIntent
		}
		if s.CurioInventory[i.id()] < 1 {
			return ErrGachaFunds
		}
		if i.Bound != "" && i.Bound != *in.GirlID {
			return ErrGachaCultivationLocked
		}
		if own.Curio != "" {
			old, _ := parseGachaCurio(own.Curio)
			if old.Open {
				return ErrGachaCultivationLocked
			}
			own.Curio = ""
			if err := curioGrant(s, old, 1); err != nil {
				return err
			}
		}
		s.CurioInventory[i.id()]--
		if !q.FlatOnly && curioQuality(i.Quality) >= 7 && (t.Seal != "public" || t.Handover) {
			i.Bound = *in.GirlID
		}
		own.Curio = i.id()
		return nil
	}
	if own.Curio != *in.ItemID {
		return ErrGachaCultivationLocked
	}
	switch in.Action {
	case "curio_remove":
		if i.Open {
			return ErrGachaCultivationLocked
		}
		own.Curio = ""
		return curioGrant(s, i, 1)
	case "curio_handover":
		if curioQuality(i.Quality) < 7 || !t.Handover {
			return ErrGachaCultivationLocked
		}
		target := s.Girls[*in.Choice]
		if target.Curio != "" {
			old, ok := parseGachaCurio(target.Curio)
			if !ok || old.Open {
				return ErrGachaCultivationLocked
			}
			target.Curio = ""
			if err := curioGrant(s, old, 1); err != nil {
				return err
			}
		}
		i.Bound = *in.Choice
		target.Curio = i.id()
		own.Curio = ""
		out.Drops = append(out.Drops, "交班完成 · "+i.name())
		return nil
	case "curio_unseal", "curio_reseal":
		if curioQuality(i.Quality) < 7 || t.Seal != "wax" || i.Open == (in.Action == "curio_unseal") {
			return ErrGachaIntent
		}
		i.Open = in.Action == "curio_unseal"
	case "curio_feed":
		if i.Level >= 150 {
			return ErrGachaCultivationLocked
		}
		values := map[string]int64{}
		for key, n := range in.Materials {
			xp, available := int64(gachaCurios.Stones[key]), s.Mats[key]
			if xp == 0 {
				copy, _ := parseGachaCurio(key)
				xp, available = copy.fodderXP(), s.CurioInventory[key]
			}
			if available < n {
				return ErrGachaFunds
			}
			values[key] = xp
		}
		for _, key := range slices.Sorted(maps.Keys(in.Materials)) {
			if i.Level >= 150 {
				break
			}
			remaining := -int64(i.XP)
			for level := i.Level; level < 150; level++ {
				step := i
				step.Level = level
				remaining += int64(step.xpNeed())
			}
			n := min(int64(in.Materials[key]), (remaining+values[key]-1)/values[key])
			xp := int64(i.XP) + n*values[key]
			if gachaCurios.Stones[key] > 0 {
				s.Mats[key] -= int(n)
			} else {
				s.CurioInventory[key] -= int(n)
			}
			for i.Level < 150 && xp >= int64(i.xpNeed()) {
				xp -= int64(i.xpNeed())
				i.Level++
			}
			if i.Level == 150 {
				if xp > int64(gachaMaxResource) {
					return ErrGachaCapacity
				}
				if err := gemGrant(s, map[string]int{"curio_xp_bank": int(xp)}); err != nil {
					return err
				}
				xp = 0
			}
			i.XP = int(xp)
			out.Drops = append(out.Drops, fmt.Sprintf("升级材料 −%d", n))
		}
	case "curio_rank":
		if i.Rank >= 60 {
			return ErrGachaCultivationLocked
		}
		if err := curioConsume(s, in.Materials, i.rankCost()); err != nil {
			return err
		}
		i.Rank++
	case "curio_ascend":
		index := curioQuality(i.Quality) - 6
		if index < 0 || index > 2 || t.Annex && index == 2 || i.Level != 150 || i.Rank < gachaCurios.AscendRanks[index] || i.Pending > 0 {
			return ErrGachaCultivationLocked
		}
		if err := curioConsume(s, in.Materials, gachaCurios.AscendCopies[index]); err != nil {
			return err
		}
		if err := gemSpend(s, map[string]int{"curio_stub": gachaCurios.AscendDust[index]}); err != nil {
			return err
		}
		i.Quality = gachaCurios.Qualities[curioQuality(i.Quality)+1].ID
		if t.Seal != "public" || t.Handover {
			i.Bound = *in.GirlID
		}
		if err := curioFillModules(&i); err != nil {
			return err
		}
	case "curio_reforge":
		if i.Pending > 0 {
			return ErrGachaCultivationLocked
		}
		if err := gemSpend(s, map[string]int{"curio_stub": q.Dust * 2}); err != nil {
			return err
		}
		if err := curioCandidates(&i, *in.Count-1); err != nil {
			return err
		}
	case "curio_choose":
		i.Modules[*in.Count-1] = *in.Choice
		i.Pending = 0
		i.Candidates = nil
		if empty := slices.Index(i.Modules, "_"); empty >= 0 {
			if err := curioCandidates(&i, empty); err != nil {
				return err
			}
		}
	}
	own.Curio = i.id()
	out.Drops = append(out.Drops, fmt.Sprintf("%s · Lv.%d / %d阶", i.name(), i.Level, i.Rank))
	return nil
}
func drawGachaCurios(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaCurioIntent(in); err != nil {
		return err
	}
	n := *in.Count
	payment, err := gachaArtifactBatchPayment(s, "curio_ticket", n, gachaCurios.TokenCost)
	if err != nil {
		return err
	}
	for range n {
		roll, err := gachaRandom(10000)
		if err != nil {
			return err
		}
		stone := ""
		for _, key := range []string{"curio_xp_1", "curio_xp_2", "curio_xp_3"} {
			if roll < gachaCurios.DrawStones[key] {
				stone = key
				break
			}
			roll -= gachaCurios.DrawStones[key]
		}
		if stone != "" {
			if err := gemGrant(s, map[string]int{stone: 1}); err != nil {
				return err
			}
			out.Drops = append(out.Drops, gachaItems.Items[stone].Name+" ×1")
			out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: stone, Quantity: 1})
			continue
		}
		ticket, err := gachaRandom(10000)
		if err != nil {
			return err
		}
		quality := ""
		for _, q := range gachaCurios.Qualities {
			if ticket < q.Weight {
				quality = q.ID
				break
			}
			ticket -= q.Weight
		}
		templates := gachaCurioDrawTemplates(quality)
		number, err := gachaRandom(len(templates))
		if err != nil {
			return err
		}
		i := gachaCurio{Template: templates[number], Quality: quality, Level: 1, Rank: 1}
		if err := curioFillModules(&i); err != nil {
			return err
		}
		if err := curioGrant(s, i, 1); err != nil {
			return err
		}
		out.Drops = append(out.Drops, i.name())
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: i.id(), Quantity: 1})
	}
	if payment.Resource == "token" {
		s.Token -= payment.Amount
	} else {
		s.Mats["curio_ticket"] -= payment.Amount
	}
	out.ArtifactPayment = &payment
	return nil
}

func gachaCurioDrawTemplates(quality string) []string {
	grade := curioQuality(historicalQuality(quality))
	var templates []string
	if grade < 0 {
		return templates
	}
	for _, id := range slices.Sorted(maps.Keys(gachaCurios.Templates)) {
		if !gachaCurios.Templates[id].Annex || grade <= 8 {
			templates = append(templates, id)
		}
	}
	return templates
}
