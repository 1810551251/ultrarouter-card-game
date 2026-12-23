package model

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

func validateGachaChoiceChestIntent(in GachaActionIntent) error {
	if in.Action != "choice_chest_open" || in.ItemID == nil || in.Choice == nil || in.GirlID != nil || in.Squad != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Config != nil || in.Materials != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	item, exists := gachaItems.Items[*in.ItemID]
	if !exists || item.ChoiceChest == nil || !slices.Contains(item.ChoiceChest.Choices, *in.Choice) || (in.Enabled != nil) != (item.ChoiceChest.DuplicateShards > 0) {
		return ErrGachaIntent
	}
	switch item.ChoiceChest.Kind {
	case "cards":
		girl := gachaGirl(*in.Choice)
		if in.Count != nil || girl == nil || (*in.ItemID != "all_card_choice_chest" && (girl.Rarity != item.ChoiceChest.Rarity || girl.Rarity == "SSR" && gachaCardHasSource(girl, "world"))) {
			return ErrGachaIntent
		}
	case "shards":
		if in.Count != nil || len(item.ChoiceChest.Choices) != 1 || gachaGirl(*in.Choice) == nil {
			return ErrGachaIntent
		}
	case "materials":
		if *in.ItemID != "cultivation_choice_chest" || in.Count == nil || *in.Count < 1 || *in.Count > 1000 || *in.Choice == *in.ItemID {
			return ErrGachaIntent
		}
		if _, ok := gachaIssuedResource(&GachaGameState{}, *in.Choice); !ok || strings.HasPrefix(*in.Choice, "shard:") {
			return ErrGachaIntent
		}
	case "gems":
		_, exists := gachaGems.Families[*in.Choice]
		if in.Count != nil || !exists || gemQualityIndex(item.Quality) < 3 {
			return ErrGachaIntent
		}
	case "chips":
		_, exists := gachaChips.Families[*in.Choice]
		if !exists || chipQualityIndex(item.Quality) < 3 || in.Count == nil || *in.Count < 1 || *in.Count > 6 {
			return ErrGachaIntent
		}
	case "curios":
		_, exists := gachaCurios.Templates[*in.Choice]
		if !exists || in.Count != nil || curioQuality(item.Quality) < 3 || !slices.Contains(gachaCurioDrawTemplates(item.Quality), *in.Choice) {
			return ErrGachaIntent
		}
	case "boxes":
		if in.Count != nil || *in.Choice == *in.ItemID {
			return ErrGachaIntent
		}
		if _, ok := gachaItems.Items[*in.Choice]; !ok {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	return nil
}

// Invoked inside ApplyGachaAction's existing locked, idempotent transaction.
// Stage all changes so capacity or random-generation errors consume no chest.
func applyGachaChoiceChest(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaChoiceChestIntent(in); err != nil {
		return err
	}
	item := gachaItems.Items[*in.ItemID]
	if item.ChoiceChest.Kind == "chips" && !gachaChips.Enabled || item.ChoiceChest.Kind == "curios" && !gachaCurios.Enabled {
		return ErrGachaCultivationLocked
	}
	if s.Mats[*in.ItemID] < 1 {
		return ErrGachaFunds
	}
	next := *s
	next.Mats = maps.Clone(s.Mats)
	if item.ChoiceChest.Kind == "boxes" {
		id := *in.Choice
		if next.Mats[id] < 0 || next.Mats[id] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		next.Mats[id]++
		next.Mats[*in.ItemID]--
		*s = next
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: id, Quantity: 1})
		out.Drops = append(out.Drops, gachaMailResourceName(id)+" ×1")
		return nil
	}
	if item.ChoiceChest.Kind == "materials" {
		count, id := *in.Count, *in.Choice
		if next.Mats[*in.ItemID] < count {
			return ErrGachaFunds
		}
		current, ok := gachaIssuedResource(&next, id)
		evidence := gachaItems.Items[id].Category == "evidence"
		if evidence {
			current = 0
			if s.Casebook != nil {
				current = s.Casebook.Evidence[id]
			}
		}
		if !ok || current < 0 || current > gachaMaxResource-count {
			return ErrGachaCapacity
		}
		if id == "marks" {
			if s.Progression == nil {
				return ErrGachaRunState
			}
			progression := *s.Progression
			next.Progression = &progression
		}
		if evidence {
			book := GachaCasebook{Date: s.Daily.Date, Opened: []string{}}
			if s.Casebook != nil {
				book = *s.Casebook
			}
			book.Evidence = maps.Clone(book.Evidence)
			next.Casebook = &book
			gachaEvidence(&next)[id] = current + count
		} else {
			setGachaMailResource(&next, id, current+count)
		}
		next.Mats[*in.ItemID] -= count
		*s = next
		out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: id, Quantity: count})
		out.Drops = append(out.Drops, fmt.Sprintf("%s ×%d", gachaMailResourceName(id), count))
		return nil
	}
	if item.ChoiceChest.Kind == "cards" || item.ChoiceChest.Kind == "shards" {
		girl := gachaGirl(*in.Choice)
		next.Girls = maps.Clone(s.Girls)
		if next.Girls == nil {
			next.Girls = map[string]*GachaOwnedGirl{}
		}
		own := next.Girls[girl.ID]
		if in.Enabled != nil && *in.Enabled != gachaCardOwned(own) {
			return ErrGachaChoiceChanged
		}
		pull := GachaPullResult{GirlID: girl.ID}
		if own == nil {
			own = &GachaOwnedGirl{Gems: newGachaGemSlots()}
		} else {
			copy := *own
			own = &copy
		}
		if item.ChoiceChest.Kind == "shards" {
			if own.Shards < 0 || own.Shards >= gachaMaxResource {
				return ErrGachaCapacity
			}
			own.Shards++
			pull.Shards = 1
		} else if !gachaCardOwned(own) {
			pull.IsNew = true
			own.Level, own.Star = 1, gachaInitialStars(girl)
		} else {
			shards := gachaCatalog.Rarity[girl.Rarity].ShardToUnlock
			if item.ChoiceChest.DuplicateShards > 0 {
				shards = item.ChoiceChest.DuplicateShards
			}
			if shards < 1 || own.Shards > gachaMaxResource-shards {
				return ErrGachaCapacity
			}
			own.Shards += shards
			pull.Dup, pull.Shards = true, shards
		}
		next.Girls[girl.ID] = own
		next.Mats[*in.ItemID]--
		*s = next
		out.Results = append(out.Results, pull)
		if item.ChoiceChest.Kind == "shards" {
			out.Drops = append(out.Drops, girl.Name+"碎片 ×1")
		} else if pull.Dup {
			out.Drops = append(out.Drops, fmt.Sprintf("%s 整卡 ×1，已拥有，转为同卡碎片 ×%d", girl.Name, pull.Shards))
		} else {
			out.Drops = append(out.Drops, girl.Name+" 整卡 ×1")
		}
		return nil
	}
	next.GemInventory = maps.Clone(s.GemInventory)
	next.ChipInventory = maps.Clone(s.ChipInventory)
	next.CurioInventory = maps.Clone(s.CurioInventory)
	if next.GemInventory == nil {
		next.GemInventory = map[string]int{}
	}
	if next.ChipInventory == nil {
		next.ChipInventory = map[string]int{}
	}
	if next.CurioInventory == nil {
		next.CurioInventory = map[string]int{}
	}
	var key, name string
	quality := item.Quality
	switch item.ChoiceChest.Kind {
	case "gems":
		gem, err := newGachaGem(*in.Choice, quality)
		if err != nil {
			return err
		}
		key = gem.id()
		if next.GemInventory[key] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		next.GemInventory[key]++
		name = gachaGems.Qualities[gemQualityIndex(quality)].Name + "·" + gachaGems.Families[*in.Choice].Name
	case "chips":
		chip, err := newGachaChip(*in.Choice, quality, *in.Count)
		if err != nil {
			return err
		}
		if err := chipBagGrant(&next, chip, 1); err != nil {
			return err
		}
		key = chip.id()
		name = fmt.Sprintf("%s·%s芯片 %d号位", gachaChips.Qualities[chipQualityIndex(quality)].Name, gachaChips.Families[*in.Choice].Name, *in.Count)
	case "curios":
		curio := gachaCurio{Template: *in.Choice, Quality: quality, Level: 1, Rank: 1}
		if err := curioFillModules(&curio); err != nil {
			return err
		}
		if err := curioGrant(&next, curio, 1); err != nil {
			return err
		}
		key, name = curio.id(), curio.name()
	}
	// Include equipped copies in the same resource bound as persisted inventories.
	stock := next.GemInventory[key] + next.ChipInventory[key] + next.CurioInventory[key]
	for _, own := range next.Girls {
		if own == nil {
			continue
		}
		for _, worn := range own.Gems {
			if worn == key {
				stock++
			}
		}
		for _, worn := range own.Chips {
			if worn == key {
				stock++
			}
		}
		if own.Curio == key {
			stock++
		}
	}
	if stock > gachaMaxResource {
		return ErrGachaCapacity
	}
	next.Mats[*in.ItemID]--
	*s = next
	out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: key, Quantity: 1})
	out.Drops = append(out.Drops, name+" ×1")
	return nil
}
