package model

import (
	"reflect"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestReformMigrationIsResourceNeutralAndIdempotent(t *testing.T) {
	for plus, want := range [][2]int{{6, 1}, {6, 5}, {7, 3}, {8, 3}, {9, 3}} {
		s := newGachaState(time.Unix(1, 0))
		s.ReformEdition = 0
		o := s.Girls["c01"]
		o.Level = 150
		o.Training = &GachaCardTraining{Grade: 6, Plus: plus + 1}
		o.IVValues = []int{1, 2, 3, 4, 5, 6}
		o.IVLocks = 8 | 16
		o.Investment = &GachaCardInvestment{Paid: map[string]int{"gear_rivet": 12, "gold": 100}}
		if err := migrateGachaReform(s); err != nil {
			t.Fatal(err)
		}
		if o.Training.Grade != want[0] || o.Training.Plus != want[1] || !reflect.DeepEqual(o.IVValues, []int{1, 2, 3, 5, 6, 4}) || o.IVLocks != 8|32 {
			t.Fatalf("migration mismatch: %+v", o)
		}
		if err := migrateGachaReform(s); err != nil {
			t.Fatal(err)
		}
		if o.Investment.Paid["stellar_core"] != 0 || o.Investment.Paid["gear_rivet"] != 12 || s.Mats["stellar_core"] != 0 || s.Gold != 600*gachaGoldUnit {
			t.Fatal("migration minted a refund or resource")
		}
	}
}

func TestReformPreLedgerGearUsesHistoricalMaterialAndPrice(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.CardInvestmentEdition = 0
	s.ReformEdition = 0
	o := s.Girls["c01"]
	o.Level = 60
	o.Star = 5
	o.Equipment = map[string]GachaEquipmentPiece{"head": {Level: 10, Star: 3}}
	if err := initializeGachaInvestments(s); err != nil {
		t.Fatal(err)
	}
	if o.Investment.Paid["gear_rivet"] != 12 || o.Investment.Paid["stellar_core"] != 0 {
		t.Fatalf("historical refund inflated: %+v", o.Investment)
	}
	if err := migrateGachaReform(s); err != nil {
		t.Fatal(err)
	}
	if err := resetGachaCard(s, gachaGirl("c01"), o, &GachaActionResult{}, false); err != nil {
		t.Fatal(err)
	}
	if s.Mats["stellar_core"] != 0 || s.Mats["gear_rivet"] != 12 {
		t.Fatal("rebirth minted the new rare currency")
	}
	if err := resetGachaCard(s, gachaGirl("c01"), o, &GachaActionResult{}, false); err == nil {
		t.Fatal("repeat rebirth refunded twice")
	}
}

func TestReformArtifactExperienceAndFodderReturnExactlyOnce(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	id, key, slot := "c01", "ruby~red", 1
	o := s.Girls[id]
	o.Sockets = 1
	o.Gems[0] = key
	s.GemInventory[key] = 2
	s.Mats["gem_xp_1"] = 10
	in := GachaActionIntent{Action: "gem_level", GirlID: &id, ItemID: &key, Count: &slot, Materials: map[string]int{"gem_xp_1": 1}}
	if err := advanceGachaArtifact(s, in, &GachaActionResult{}); err != nil {
		t.Fatal(err)
	}
	item, ok := parseGachaArtifactKey(o.Gems[0])
	if !ok || item.Level != 1 || item.XP != 20 {
		t.Fatalf("XP lost: %+v", item)
	}
	key = o.Gems[0]
	in.Action = "gem_rank"
	in.Materials = nil
	if err := advanceGachaArtifact(s, in, &GachaActionResult{}); err != nil {
		t.Fatal(err)
	}
	item, ok = parseGachaArtifactKey(o.Gems[0])
	if !ok || item.Rank != 2 || item.XP != 20 || s.GemInventory["ruby~red"] != 1 {
		t.Fatal("rank consumed the wrong physical item")
	}
	trainedKey := o.Gems[0]
	if err := resetGachaCard(s, gachaGirl(id), o, &GachaActionResult{}, false); err != nil {
		t.Fatal(err)
	}
	if s.Mats["gem_xp_1"] != 9 || s.GemInventory["ruby~red"] != 1 || s.GemInventory[trainedKey] != 1 {
		t.Fatal("rebirth refunded both the trained item and its inputs")
	}
	if err := resetGachaCard(s, gachaGirl(id), o, &GachaActionResult{}, false); err == nil {
		t.Fatal("repeat return succeeded")
	}
	if s.GemInventory[trainedKey] != 1 {
		t.Fatal("repeat return duplicated item")
	}
}

func TestReformArtifactBoundaryAndLock(t *testing.T) {
	for _, key := range []string{"ruby!1.1.40", "ruby!150.1.1", "ruby!151.1", "ruby!1.61", "ruby!1.1.01", "ruby!1.1.-1", "ruby~blue"} {
		if _, ok := parseGachaArtifactKey(key); ok {
			t.Fatalf("accepted noncanonical/overflow key %s", key)
		}
	}
	s := newGachaState(time.Unix(1, 0))
	id, key, slot := "c01", "edge_1", 1
	o := s.Girls[id]
	o.Star = 6
	o.Chips = []string{key}
	o.ChipLocks = 1
	s.Mats["chip_xp_1"] = 1
	in := GachaActionIntent{Action: "chip_level", GirlID: &id, ItemID: &key, Count: &slot, Materials: map[string]int{"chip_xp_1": 1}}
	if err := advanceGachaArtifact(s, in, &GachaActionResult{}); err != ErrGachaCultivationLocked {
		t.Fatal(err)
	}
	if s.Mats["chip_xp_1"] != 1 || o.Chips[0] != key {
		t.Fatal("locked chip mutated")
	}
	o.ChipLocks = 0
	in.Materials = map[string]int{"gem_xp_1": 1}
	if err := advanceGachaArtifact(s, in, &GachaActionResult{}); err != ErrGachaIntent {
		t.Fatal("cross-kind stone accepted", err)
	}
}

func TestUnifiedArtifactRankAcceptsAnyGrowthButOnlyMatchingInventory(t *testing.T) {
	for _, material := range []string{"edge_1~red", "edge_1~red!150.60", "edge_1~red!30.10.7"} {
		s := newGachaState(time.Unix(1, 0))
		id, key, slot := "c01", "edge_1~red!20.3.5", 1
		s.Girls[id].Star, s.Girls[id].Chips = 6, []string{key}
		s.ChipInventory[material] = 2
		in := GachaActionIntent{Action: "chip_rank", GirlID: &id, ItemID: &key, Count: &slot, Materials: map[string]int{material: 2}}
		require.NoError(t, advanceGachaArtifact(s, in, &GachaActionResult{}))
		require.Equal(t, "edge_1~red!20.4.5", s.Girls[id].Chips[0])
		require.Zero(t, s.ChipInventory[material])
	}
	for _, material := range []string{"edge_2~red", "tempo_1~red", "edge_1~gold", "ruby~red", "chip_xp_1"} {
		s := newGachaState(time.Unix(1, 0))
		id, key, slot := "c01", "edge_1~red", 1
		s.Girls[id].Star, s.Girls[id].Chips = 6, []string{key}
		s.ChipInventory[material] = 1
		before := gemTestJSON(t, s)
		in := GachaActionIntent{Action: "chip_rank", GirlID: &id, ItemID: &key, Count: &slot, Materials: map[string]int{material: 1}}
		require.Error(t, advanceGachaArtifact(s, in, &GachaActionResult{}))
		require.Equal(t, before, gemTestJSON(t, s))
	}
}

func TestUnifiedArtifactFeedConservesXPAndPreflightsAllMaterials(t *testing.T) {
	for _, kind := range []string{"chip", "gem2"} {
		t.Run(kind, func(t *testing.T) {
			for _, scenario := range []string{"mixed", "capacity", "missing", "cross_kind", "equipped_only", "max_level", "lock"} {
				t.Run(scenario, func(t *testing.T) {
					s := newGachaState(time.Unix(1, 0))
					id, slot := "c01", 1
					target, _ := parseGachaArtifactKey("edge_1~red!149.12")
					material, _ := parseGachaArtifactKey("tempo_2~blue!150.60")
					stock, bank, stone, action := s.ChipInventory, "chip_xp_bank", "chip_xp_1", "chip_level"
					if kind == "gem2" {
						target = gemTestItem(t, "ruby", "white")
						target.Level = 149
						material = gemTestItem(t, "jade", "red")
						material.Level = 150
						material.Rank = 60
						stock, bank, stone, action = s.GemInventory, "gem_xp_bank", "gem_xp_1", "gem2_feed"
					}
					if scenario == "max_level" {
						target.Level = 150
					}
					key := target.id()
					o := s.Girls[id]
					o.Star = 6
					o.Sockets = 2
					if kind == "gem2" {
						o.Gems[0] = key
						o.Gems[1] = material.id()
					} else {
						o.Chips = []string{key, material.id()}
					}
					stock[material.id()] = 2
					s.Mats[stone] = 1
					in := GachaActionIntent{Action: action, GirlID: &id, Count: &slot, ItemID: &key, Materials: map[string]int{stone: 1, material.id(): 2}}
					switch scenario {
					case "capacity":
						s.Mats[bank] = gachaMaxResource
					case "missing":
						in.Materials[stone] = 2
					case "cross_kind":
						in.Materials["carry_xp_1"] = 1
						s.Mats["carry_xp_1"] = 1
					case "equipped_only":
						stock[material.id()] = 0
					case "lock":
						if kind == "gem2" {
							key = gemTestItem(t, "ruby", "green").id()
						} else {
							o.ChipLocks = 1
						}
					}
					before := gemTestJSON(t, s)
					out := &GachaActionResult{}
					var err error
					if kind == "gem2" {
						err = applyGachaGemAction(s, in, out)
					} else {
						err = advanceGachaArtifact(s, in, out)
					}
					if scenario != "mixed" {
						require.Error(t, err)
						require.Equal(t, before, gemTestJSON(t, s))
						return
					}
					require.NoError(t, err)
					trained := ""
					stock = s.ChipInventory
					if kind == "gem2" {
						trained = s.Girls[id].Gems[0]
						stock = s.GemInventory
					} else {
						trained = s.Girls[id].Chips[0]
					}
					next, ok := parseGachaArtifactKey(trained)
					require.True(t, ok)
					require.Equal(t, 150, next.Level)
					require.Zero(t, next.XP)
					require.Equal(t, 1, stock[material.id()], "stop spending copies at cap")
					require.Zero(t, s.Mats[stone])
					require.Equal(t, gachaArtifactInvestedXP(target)+20+gachaArtifactFodderXP(material), gachaArtifactInvestedXP(next)+int64(s.Mats[bank]))
				})
			}
		})
	}
}

func TestReformGoldDrawOrdinalAndCapacity(t *testing.T) {
	s := newGachaState(time.Date(2026, 12, 8, 12, 0, 0, 0, gameZone))
	s.Gold = 15000 * gachaGoldUnit
	day := s.Daily.Date
	n := 1
	in := GachaActionIntent{Action: "gold_draw", Choice: &day, Count: &n}
	if err := applyGachaGoldDraw(s, in, &GachaActionResult{}); err != nil {
		t.Fatal(err)
	}
	gold := s.Gold
	if err := applyGachaGoldDraw(s, in, &GachaActionResult{}); err == nil || s.Gold != gold {
		t.Fatal("stale ordinal charged twice")
	}
	s.Gold = gachaMaxGold
	n = 2
	if err := applyGachaGoldDraw(s, in, &GachaActionResult{}); err != ErrGachaCapacity || s.Daily.GoldDraws != 1 {
		t.Fatal("capacity failure consumed a draw")
	}
	total, expected := 0, 0
	for _, prize := range gachaGoldDrawPrizes {
		if prize.Weight < 2 {
			t.Fatal("probability below 2%")
		}
		total += prize.Weight
		expected += prize.Weight * prize.Gold
	}
	if total != 100 || expected != 715000*gachaGoldUnit {
		t.Fatal("invalid published draw probabilities")
	}
}
