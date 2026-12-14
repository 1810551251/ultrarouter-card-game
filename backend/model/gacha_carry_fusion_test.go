package model

import (
	"reflect"
	"testing"
)

func TestCarryFusionValidatesBeforeSpending(t *testing.T) {
	quality := "green"
	intent := GachaActionIntent{Action: "carry_fuse", Choice: &quality, Materials: map[string]int{"keepsake_lens": 3}}
	state := &GachaGameState{Gold: 1600 * gachaGoldUnit, CarryInventory: map[string]int{"keepsake_lens": 3}, CarryStoredXP: map[string]map[int]int{"keepsake_lens": {40: 1}}}
	if err := applyGachaCarryFusion(state, intent, &GachaActionResult{}); err != ErrGachaFunds {
		t.Fatalf("trained copies must not be consumed: %v", err)
	}
	if state.Gold != 1600*gachaGoldUnit || state.CarryInventory["keepsake_lens"] != 3 || state.CarryStoredXP["keepsake_lens"][40] != 1 {
		t.Fatal("failed fusion changed inventory or currency")
	}
	state.CarryInventory["keepsake_lens"] = 4
	result := &GachaActionResult{}
	if err := applyGachaCarryFusion(state, intent, result); err != nil {
		t.Fatal(err)
	}
	if state.Gold != 0 || state.CarryInventory["keepsake_lens"] != 1 || state.CarryStoredXP["keepsake_lens"][40] != 1 {
		t.Fatal("fusion failed to conserve the trained copy and exact cost")
	}
	if state.CarryInventory["keepsake_log"]+state.CarryInventory["keepsake_banner"] != 1 || len(result.Drops) != 1 {
		t.Fatal("fusion must grant exactly one item from the published pool")
	}
}

func TestCarryFusionRejectsForgedInputs(t *testing.T) {
	for _, materials := range []map[string]int{
		{}, {"keepsake_lens": 2}, {"keepsake_lens": 4}, {"keepsake_lens": -3},
		{"keepsake_log": 3}, {"keepsake_lens": 2, "keepsake_log": 1}, {"unknown": 3},
	} {
		quality := "green"
		intent := GachaActionIntent{Action: "carry_fuse", Choice: &quality, Materials: materials}
		if validateGachaCarryFusionIntent(intent) != ErrGachaIntent {
			t.Fatalf("accepted invalid materials: %v", materials)
		}
	}
	quality, item := "green", "keepsake_dial"
	intent := GachaActionIntent{Action: "carry_fuse", Choice: &quality, ItemID: &item, Materials: map[string]int{"keepsake_lens": 3}}
	if validateGachaCarryFusionIntent(intent) != ErrGachaIntent {
		t.Fatal("client selected the random output")
	}
}

func TestCarryFusionGoldAndCapacityFailuresAreAtomic(t *testing.T) {
	quality := "blue"
	intent := GachaActionIntent{Action: "carry_fuse", Choice: &quality, Materials: map[string]int{"keepsake_log": 1, "keepsake_banner": 2}}
	for _, funds := range []bool{false, true} {
		state := &GachaGameState{Gold: 4799 * gachaGoldUnit, CarryInventory: map[string]int{"keepsake_log": 1, "keepsake_banner": 2}}
		if funds {
			state.Gold = 4800 * gachaGoldUnit
			state.CarryInventory["keepsake_seal"] = gachaMaxResource
		}
		before := map[string]int{}
		for id, count := range state.CarryInventory {
			before[id] = count
		}
		gold := state.Gold
		if err := applyGachaCarryFusion(state, intent, &GachaActionResult{}); err == nil {
			t.Fatal("fusion unexpectedly succeeded")
		}
		if state.Gold != gold || !reflect.DeepEqual(before, state.CarryInventory) {
			t.Fatal("failed fusion changed state")
		}
	}
}
