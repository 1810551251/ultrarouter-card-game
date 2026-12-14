package model

import (
	"encoding/json"
	"maps"
	"reflect"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func choiceChestString(value string) *string { return &value }
func choiceChestInt(value int) *int          { return &value }

func TestChoiceChestEveryQualityMatchesReward(t *testing.T) {
	count := 0
	for id, item := range gachaItems.Items {
		if item.ChoiceChest == nil || item.ChoiceChest.Kind == "cards" || item.ChoiceChest.Kind == "shards" || item.ChoiceChest.Kind == "materials" {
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
			quality := item.Quality
			switch item.Quality {
			case "stellar", "apocalypse", "origin":
				quality = "white"
				if item.ChoiceChest.Kind == "gems" && gachaGems.Families[*in.Choice].Core || item.ChoiceChest.Kind == "chips" && gachaChips.Families[*in.Choice].Core {
					quality = "purple"
				}
			}
			switch item.ChoiceChest.Kind {
			case "gems":
				reward, ok := parseGachaGemKey(key)
				if !ok || reward.Quality != quality || reward.Family != *in.Choice || reward.Level != 1 || reward.Rank != 1 || state.GemInventory[key] != 1 {
					t.Fatal("incorrect gem reward")
				}
			case "chips":
				reward, ok := parseGachaChipV4(key)
				if !ok || reward.Quality != quality || reward.Family != *in.Choice || reward.ChipV4.Slot != 6 || state.ChipInventory[key] != 1 {
					t.Fatal("incorrect chip reward")
				}
			case "curios":
				reward, ok := parseGachaCurio(key)
				if !ok || reward.Quality != quality || reward.Template != *in.Choice || reward.Level != 1 || reward.Rank != 1 || state.CurioInventory[key] != 1 {
					t.Fatal("incorrect curio reward")
				}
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
	chip, err := newGachaChip("quantum", "purple", 1)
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

func TestChoiceChestFixedShardsAwardOneAndKeepCardsLocked(t *testing.T) {
	fixed := map[string]string{"ssr_choice_chest": "c16", "sr_choice_chest": "c24", "s_choice_chest": "xs220"}
	for chestID, id := range fixed {
		t.Run(chestID, func(t *testing.T) {
			require.Equal(t, []string{id}, gachaItems.Items[chestID].ChoiceChest.Choices)
			require.Equal(t, "shards", gachaItems.Items[chestID].ChoiceChest.Kind)
			state := newGachaState(time.Now())
			state.Mats[chestID] = 3
			delete(state.Girls, id)
			in := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString(chestID), Choice: &id}
			out := &GachaActionResult{}
			require.NoError(t, applyGachaChoiceChest(state, in, out))
			require.Equal(t, []GachaPullResult{{GirlID: id, Shards: 1}}, out.Results)
			require.Empty(t, out.ArtifactLoot)
			require.Equal(t, []string{gachaGirl(id).Name + "碎片 ×1"}, out.Drops)
			require.Equal(t, 1, state.Girls[id].Shards)
			require.Zero(t, state.Girls[id].Star)
			require.Equal(t, 2, state.Mats[chestID])
			state.Girls[id] = &GachaOwnedGirl{Level: 7, Star: 3, Shards: gachaMaxResource - 1, Gems: newGachaGemSlots()}
			out = &GachaActionResult{}
			require.NoError(t, applyGachaChoiceChest(state, in, out))
			require.Equal(t, []GachaPullResult{{GirlID: id, Shards: 1}}, out.Results)
			require.Equal(t, gachaMaxResource, state.Girls[id].Shards)
			require.Equal(t, 3, state.Girls[id].Star)
			require.Equal(t, 7, state.Girls[id].Level)
			require.Equal(t, 1, state.Mats[chestID])
			bad := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString(chestID), Choice: choiceChestString("c01")}
			require.ErrorIs(t, validateGachaChoiceChestIntent(bad), ErrGachaIntent)
			in.Count = choiceChestInt(2)
			require.ErrorIs(t, validateGachaChoiceChestIntent(in), ErrGachaIntent)
			in.Count = nil
			before, _ := json.Marshal(state)
			require.ErrorIs(t, applyGachaChoiceChest(state, in, &GachaActionResult{}), ErrGachaCapacity)
			after, _ := json.Marshal(state)
			require.Equal(t, before, after, "capacity failure must not consume chest or alter character")
		})
	}
}

func TestChoiceChestAllCardsUseWholeCardUnlockCost(t *testing.T) {
	chestID := "all_card_choice_chest"
	choices := gachaItems.Items[chestID].ChoiceChest.Choices
	require.Len(t, choices, len(gachaCatalog.Girls))
	for index, girl := range gachaCatalog.Girls {
		id := girl.ID
		require.Equal(t, id, choices[index])
		t.Run(id, func(t *testing.T) {
			state := newGachaState(time.Now())
			state.Mats[chestID] = 3
			state.Girls[id] = &GachaOwnedGirl{Shards: 7, Gems: newGachaGemSlots()}
			in := GachaActionIntent{Action: "choice_chest_open", ItemID: &chestID, Choice: &id}
			out := &GachaActionResult{}
			require.NoError(t, applyGachaChoiceChest(state, in, out))
			require.True(t, out.Results[0].IsNew)
			require.True(t, gachaCardOwned(state.Girls[id]))
			require.Equal(t, 7, state.Girls[id].Shards)
			out = &GachaActionResult{}
			require.NoError(t, applyGachaChoiceChest(state, in, out))
			need := gachaCatalog.Rarity[girl.Rarity].ShardToUnlock
			require.Equal(t, need, out.Results[0].Shards)
			require.True(t, out.Results[0].Dup)
			require.Equal(t, 7+need, state.Girls[id].Shards)
			require.Zero(t, state.Girls[id].Copies)
			require.Equal(t, 1, state.Mats[chestID])
			state.Girls[id].Shards = gachaMaxResource - need + 1
			before, _ := json.Marshal(state)
			require.ErrorIs(t, applyGachaChoiceChest(state, in, &GachaActionResult{}), ErrGachaCapacity)
			after, _ := json.Marshal(state)
			require.Equal(t, before, after)
		})
	}
}

func TestChoiceChestAllCultivationMaterialsAndAtomicBatch(t *testing.T) {
	spec := gachaItems.Items["cultivation_choice_chest"].ChoiceChest
	for _, id := range spec.Choices {
		t.Run(id, func(t *testing.T) {
			state := newGachaState(time.Now())
			state.Mats["cultivation_choice_chest"] = 50
			state.Progression = &GachaProgressionState{}
			in := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString("cultivation_choice_chest"), Choice: choiceChestString(id), Count: choiceChestInt(50)}
			current, _ := gachaIssuedResource(state, id)
			if gachaItems.Items[id].Category == "evidence" {
				current = gachaEvidence(state)[id]
			}
			out := &GachaActionResult{}
			require.NoError(t, applyGachaChoiceChest(state, in, out))
			require.Zero(t, state.Mats["cultivation_choice_chest"])
			after, _ := gachaIssuedResource(state, id)
			if gachaItems.Items[id].Category == "evidence" {
				after = state.Casebook.Evidence[id]
				require.NoError(t, normalizeGachaCasebook(state))
			}
			require.Equal(t, current+50, after)
			require.Equal(t, []GachaArtifactLoot{{ItemID: id, Quantity: 50}}, out.ArtifactLoot)
			require.ErrorIs(t, applyGachaChoiceChest(state, in, &GachaActionResult{}), ErrGachaFunds)
		})
	}
	for _, material := range gachaTraining.Experience.Materials {
		require.Contains(t, spec.Choices, material.ID)
	}
	for _, material := range gachaTraining.EffortMaterials {
		require.Contains(t, spec.Choices, material.ID)
	}
	for _, tier := range gachaTraining.BreakMaterials {
		for id := range tier.Materials {
			require.Contains(t, spec.Choices, id)
		}
	}
	state := newGachaState(time.Now())
	state.Mats["cultivation_choice_chest"], state.Mats["forge_ore"] = 50, gachaMaxResource-49
	in := GachaActionIntent{Action: "choice_chest_open", ItemID: choiceChestString("cultivation_choice_chest"), Choice: choiceChestString("forge_ore"), Count: choiceChestInt(50)}
	before := maps.Clone(state.Mats)
	require.ErrorIs(t, applyGachaChoiceChest(state, in, &GachaActionResult{}), ErrGachaCapacity)
	require.Equal(t, before, state.Mats)
	for _, bad := range []string{"cultivation_choice_chest", "ssr_choice_chest", "shard:c04", "limited_ticket", "not-an-item"} {
		in.Choice = &bad
		require.ErrorIs(t, validateGachaChoiceChestIntent(in), ErrGachaIntent)
	}
	in.Choice = choiceChestString("forge_ore")
	for _, n := range []int{-1, 0, 1001} {
		in.Count = choiceChestInt(n)
		require.ErrorIs(t, validateGachaChoiceChestIntent(in), ErrGachaIntent)
	}
}
