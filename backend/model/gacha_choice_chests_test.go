package model

import (
	"maps"
	"reflect"
	"testing"
)

func choiceChestString(value string) *string { return &value }
func choiceChestInt(value int) *int { return &value }

func TestChoiceChestEveryQualityMatchesReward(t *testing.T) {
	count := 0
	for id, item := range gachaItems.Items {
		if item.ChoiceChest == nil {
			continue
		}
		count++
		t.Run(id, func(t *testing.T) {
			in := GachaActionIntent{RequestID: "11111111-1111-4111-8111-111111111111", Action: "choice_chest_open", ItemID: choiceChestString(id), Choice: choiceChestString(item.ChoiceChest.Choices[0])}
			if item.ChoiceChest.Kind == "chips" {
				in.Count = choiceChestInt(6)
			}
			if err := ValidateGachaAction(in); err != nil {
				t.Fatal(err)
			}
			state := GachaGameState{Mats: map[string]int{id: 2}}
			var result GachaActionResult
			if err := applyGachaChoiceChest(&state, in, &result); err != nil {
				t.Fatal(err)
			}
			if state.Mats[id] != 1 || len(result.ArtifactLoot) != 1 || result.ArtifactLoot[0].Quantity != 1 {
				t.Fatal("one chest must produce exactly one item")
			}
			key := result.ArtifactLoot[0].ItemID
			switch item.ChoiceChest.Kind {
			case "gems":
				reward, ok := parseGachaGemKey(key)
				if !ok || reward.Quality != item.Quality || reward.Family != *in.Choice || reward.Level != 1 || reward.Rank != 1 || state.GemInventory[key] != 1 {
					t.Fatal("incorrect gem reward")
				}
			case "chips":
				reward, ok := parseGachaChipV4(key)
				if !ok || reward.Quality != item.Quality || reward.Family != *in.Choice || reward.ChipV4.Slot != 6 || state.ChipInventory[key] != 1 {
					t.Fatal("incorrect chip reward")
				}
			case "curios":
				reward, ok := parseGachaCurio(key)
				if !ok || reward.Quality != item.Quality || reward.Template != *in.Choice || reward.Level != 1 || reward.Rank != 1 || state.CurioInventory[key] != 1 {
					t.Fatal("incorrect curio reward")
				}
			}
			if item.Source != "" {
				t.Fatal("acquisition sources are intentionally unset")
			}
		})
	}
	if count != 18 {
		t.Fatalf("got %d chests, want 18", count)
	}
}

func TestChoiceChestInvalidChoicesAndFields(t *testing.T) {
	base := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString("gem_choice_chest_gold"), Choice: choiceChestString("ruby")}
	for _, alter := range []func(*GachaActionIntent){
		func(in *GachaActionIntent) { in.Choice = choiceChestString("ruby:red") },
		func(in *GachaActionIntent) { in.ItemID = choiceChestString("gem_choice_chest_white") },
		func(in *GachaActionIntent) { in.ItemID = nil },
		func(in *GachaActionIntent) { in.Choice = nil },
		func(in *GachaActionIntent) { in.Count = choiceChestInt(100) },
		func(in *GachaActionIntent) { in.Materials = map[string]int{"forge_ore": 1} },
		func(in *GachaActionIntent) { in.GirlID = choiceChestString("c01") },
	} {
		in := base
		alter(&in)
		if err := validateGachaChoiceChestIntent(in); err != ErrGachaIntent {
			t.Fatal("forged or unsupported choice accepted", err)
		}
	}
	for _, slot := range []int{0, 7, -1, 100} {
		in := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString("chip_choice_chest_origin"), Choice: choiceChestString("quantum"), Count: choiceChestInt(slot)}
		if validateGachaChoiceChestIntent(in) != ErrGachaIntent {
			t.Fatal("invalid slot accepted")
		}
	}
	in := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString("curio_choice_chest_apocalypse"), Choice: choiceChestString("11")}
	if validateGachaChoiceChestIntent(in) != ErrGachaIntent {
		t.Fatal("unsupported annex quality accepted")
	}
}

func TestChoiceChestFailureDoesNotConsumeInventory(t *testing.T) {
	id := "chip_choice_chest_origin"
	in := GachaActionIntent{Action: "choice_chest_open", ItemID: &id, Choice: choiceChestString("quantum"), Count: choiceChestInt(1)}
	chip, err := newGachaChip("quantum", "origin", 1)
	if err != nil {
		t.Fatal(err)
	}
	state := GachaGameState{Mats: map[string]int{id: 2}, ChipInventory: map[string]int{chip.id(): gachaMaxResource}}
	beforeMats, beforeChips := maps.Clone(state.Mats), maps.Clone(state.ChipInventory)
	var result GachaActionResult
	if err := applyGachaChoiceChest(&state, in, &result); err != ErrGachaCapacity {
		t.Fatal("expected capacity rejection", err)
	}
	if !reflect.DeepEqual(state.Mats, beforeMats) || !reflect.DeepEqual(state.ChipInventory, beforeChips) || len(result.ArtifactLoot) != 0 {
		t.Fatal("capacity failure changed inventory or receipt")
	}
	state.Mats[id] = 0
	if err := applyGachaChoiceChest(&state, in, &result); err != ErrGachaFunds || len(result.ArtifactLoot) != 0 {
		t.Fatal("empty chest inventory produced a reward")
	}
}
