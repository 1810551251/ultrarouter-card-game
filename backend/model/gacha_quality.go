package model

import "strings"

var qualitySuccessors = map[string]string{"stellar": "radiant", "apocalypse": "oracle", "origin": "genesis"}

func retiredQuality(id string) bool { return qualitySuccessors[id] != "" }

func basicEquipmentKey(key string) string {
	parts := strings.SplitN(key, ":", 4)
	if len(parts) != 4 || !retiredQuality(parts[2]) {
		return key
	}
	switch parts[0] {
	case "g2":
		if item, ok := parseGachaGemKey(key); ok {
			item.Gem = &gachaGemIdentity{Tendency: gachaGems.Families[item.Family].Tendencies[0]}
			return item.id()
		}
	case "c4":
		if item, ok := parseGachaChipV4(key); ok {
			item.ChipV4 = &gachaChipIdentity{Slot: item.ChipV4.Slot}
			return item.id()
		}
	case "c2":
		if item, ok := parseGachaCurio(key); ok {
			item.Modules, item.Candidates, item.Pending, item.Bound, item.Open = nil, nil, 0, "", false
			return item.id()
		}
	}
	return key
}

func stripRetiredEquipment(state *GachaGameState) error {
	if retiredQuality(state.CurioResonance) {
		state.CurioResonance = ""
	}
	if draft := state.ChipForge; draft != nil {
		if item, ok := parseGachaChipV4(draft.Item); ok && retiredQuality(item.Quality) {
			state.ChipForge = nil
		}
	}
	for _, own := range state.Girls {
		if own == nil {
			continue
		}
		if retiredQuality(own.ChipResonance) {
			own.ChipResonance = ""
		}
		if retiredQuality(own.GemResonance) {
			own.GemResonance = ""
		}
		for _, slots := range [][]string{own.Gems, own.Chips} {
			for index, key := range slots {
				slots[index] = basicEquipmentKey(key)
			}
		}
		own.Curio = basicEquipmentKey(own.Curio)
	}
	for _, inventory := range []map[string]int{state.GemInventory, state.ChipInventory, state.CurioInventory} {
		for key, n := range inventory {
			next := basicEquipmentKey(key)
			if key == next {
				continue
			}
			if n < 0 || n > gachaMaxResource || inventory[next] < 0 || inventory[next] > gachaMaxResource-n {
				return ErrGachaCapacity
			}
			inventory[next] += n
			delete(inventory, key)
		}
	}
	return nil
}

func qualityCore(id string) string {
	for old, successor := range qualitySuccessors {
		if id == successor {
			return old
		}
	}
	return id
}

func basicQualityStats(base float64, level, rank int, stats map[string]float64) gachaGemBonus {
	flat := gachaGemBonus{}
	for stat := range stats {
		if stat == "cd" {
			stat = "atk"
		}
		flat[stat] = base + float64(level+rank-2)
	}
	return flat
}

func historicalQuality(id string) string {
	if next := qualitySuccessors[id]; next != "" {
		return next
	}
	return id
}
