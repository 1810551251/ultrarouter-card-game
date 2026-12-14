package model

import (
	"maps"
	"slices"
	"strings"
)

func restoredQuality(id string) string {
	switch id {
	case "radiant":
		return "stellar"
	case "oracle":
		return "apocalypse"
	case "genesis":
		return "origin"
	}
	return id
}

func restoredEquipmentKey(key string) string {
	if key == "" {
		return key
	}
	parts := strings.Split(key, ":")
	if len(parts) < 3 {
		return key
	}
	quality := restoredQuality(parts[2])
	switch parts[0] {
	case "g2":
		if quality != "stellar" || len(parts) != 9 {
			return key
		}
		family := gachaGems.Families[parts[1]]
		if parts[7] == "" && !family.BasicOnly && slices.Contains(family.Tendencies, parts[3]) {
			item := gachaArtifactKey{Family: parts[1], Quality: quality, Gem: &gachaGemIdentity{Tendency: parts[3]}}
			if err := rollGemSubs(&item, -1, func(int) (int, error) { return 0, nil }); err != nil {
				return key
			}
			parts[7] = strings.Join(item.Gem.Rolls, ",")
		}
	case "c2":
		if (quality != "stellar" && quality != "apocalypse") || len(parts) != 11 {
			return key
		}
		if parts[6] == "" && parts[7] == "0" && parts[8] == "" {
			template, ok := gachaCurios.Templates[parts[1]]
			if !ok {
				return key
			}
			count := gachaCurios.Qualities[curioQuality(quality)].Lines - 2
			modules := []string{}
			for _, stat := range slices.Sorted(maps.Keys(gachaCurios.Conversion)) {
				if !slices.Contains(template.Directed, stat) && gachaCurios.Conversion[stat] > 0 {
					modules = append(modules, stat)
					if len(modules) == count {
						break
					}
				}
			}
			parts[6] = strings.Join(modules, ",")
		}
	case "c4":
		if len(parts) != 10 || quality == parts[2] {
			return key
		}
	default:
		return key
	}
	parts[2] = quality
	return strings.Join(parts, ":")
}

func restoreRosterEquipment(state *GachaGameState) {
	state.CurioResonance = restoredQuality(state.CurioResonance)
	for _, own := range state.Girls {
		if own == nil {
			continue
		}
		own.ChipResonance = restoredQuality(own.ChipResonance)
		own.GemResonance = restoredQuality(own.GemResonance)
		for _, slots := range [][]string{own.Gems, own.Chips} {
			for index, key := range slots {
				slots[index] = restoredEquipmentKey(key)
			}
		}
		own.Curio = restoredEquipmentKey(own.Curio)
	}
}

var restoredChestIDs = map[string]string{
	"gem_choice_chest_radiant":   "gem_choice_chest_stellar",
	"curio_choice_chest_radiant": "curio_choice_chest_stellar",
	"curio_choice_chest_oracle":  "curio_choice_chest_apocalypse",
	"chip_choice_chest_radiant":  "chip_choice_chest_stellar",
	"chip_choice_chest_oracle":   "chip_choice_chest_apocalypse",
	"chip_choice_chest_genesis":  "chip_choice_chest_origin",
}

func mergeEquipmentStack(inventory map[string]int, key, next string) error {
	count, exists := inventory[key]
	if !exists || key == next {
		return nil
	}
	if count < 0 || count > gachaMaxResource || inventory[next] < 0 || inventory[next] > gachaMaxResource-count {
		return ErrGachaCapacity
	}
	inventory[next] += count
	delete(inventory, key)
	return nil
}

func restoreEquipmentChests(resources map[string]int) error {
	for key, next := range restoredChestIDs {
		if err := mergeEquipmentStack(resources, key, next); err != nil {
			return err
		}
	}
	return nil
}

func restoreGachaEquipment(state *GachaGameState) error {
	restoreRosterEquipment(state)
	if draft := state.ChipForge; draft != nil {
		draft.Item = restoredEquipmentKey(draft.Item)
	}
	for _, inventory := range []map[string]int{state.GemInventory, state.ChipInventory, state.CurioInventory} {
		for key := range inventory {
			if err := mergeEquipmentStack(inventory, key, restoredEquipmentKey(key)); err != nil {
				return err
			}
		}
	}
	if state.Mailbox != nil {
		for _, message := range state.Mailbox.Messages {
			if message != nil {
				if err := restoreEquipmentChests(message.Resources); err != nil {
					return err
				}
			}
		}
	}
	return restoreEquipmentChests(state.Mats)
}
