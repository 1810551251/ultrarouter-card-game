package model

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func curioTestItem(t *testing.T, template, quality string) gachaCurio {
	t.Helper()
	i := gachaCurio{Template: template, Quality: quality, Level: 1, Rank: 1}
	require.NoError(t, curioFillModules(&i))
	for i.Pending > 0 {
		i.Modules[i.Pending-1] = i.Candidates[0]
		i.Pending = 0
		i.Candidates = nil
		if n := slices.Index(i.Modules, "_"); n >= 0 {
			require.NoError(t, curioCandidates(&i, n))
		}
	}
	_, ok := parseGachaCurio(i.id())
	require.True(t, ok)
	return i
}
func TestEquipmentFeedingRejectsEveryOtherEquipmentType(t *testing.T) {
	gems := gemTestItem(t, "ruby", "white")
	curio := curioTestItem(t, "01", "white")
	id, slot := "c01", 1
	chip := "edge_1"
	cases := []struct {
		action, key string
		count       *int
		rejected    []string
	}{
		{"gem2_feed", gems.id(), &slot, []string{chip, curio.id(), "chip_xp_1", "curio_xp_1", "gem_dust"}},
		{"chip_level", chip, &slot, []string{gems.id(), curio.id(), "gem_xp_1", "curio_xp_1"}},
		{"curio_feed", curio.id(), nil, []string{gems.id(), chip, "gem_xp_1", "chip_xp_1"}},
	}
	for _, c := range cases {
		for _, material := range c.rejected {
			in := GachaActionIntent{RequestID: uuid.NewString(), Action: c.action, GirlID: &id, ItemID: &c.key, Count: c.count, Materials: map[string]int{material: 1}}
			require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent, c.action+" accepted "+material)
		}
	}
}
func TestCurioIndependentSlotAndReturnPreserveCarry(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.CurioInventory = map[string]int{}
	id := "c01"
	a, b := curioTestItem(t, "01", "white"), curioTestItem(t, "06", "purple")
	s.CurioInventory[a.id()] = 1
	s.CurioInventory[b.id()] = 1
	carry, carryXP := s.Girls[id].Carry, s.Girls[id].CarryXP
	for _, i := range []gachaCurio{a, b} {
		key := i.id()
		require.NoError(t, applyGachaCurioAction(s, GachaActionIntent{Action: "curio_equip", GirlID: &id, ItemID: &key}, &GachaActionResult{}))
		require.Equal(t, carry, s.Girls[id].Carry)
		require.Equal(t, carryXP, s.Girls[id].CarryXP)
	}
	require.Equal(t, b.id(), s.Girls[id].Curio)
	require.Equal(t, 1, s.CurioInventory[a.id()])
	require.Zero(t, s.CurioInventory[b.id()])
	key := b.id()
	require.NoError(t, applyGachaCurioAction(s, GachaActionIntent{Action: "curio_remove", GirlID: &id, ItemID: &key}, &GachaActionResult{}))
	require.Empty(t, s.Girls[id].Curio)
	require.Equal(t, 1, s.CurioInventory[b.id()])
}
func TestCurioRankAcceptsTrainedCopiesAndNeverUsesStubs(t *testing.T) {
	for _, quality := range []string{"white", "red", "stellar", "galaxy", "apocalypse"} {
		s := newGachaState(time.Unix(1, 0))
		s.CurioInventory = map[string]int{}
		id := "c01"
		i := curioTestItem(t, "01", quality)
		i.Rank = 16
		if curioQuality(quality) >= 7 {
			i.Bound = id
		}
		copy := i
		copy.Level = 150
		copy.Rank = 60
		key := i.id()
		s.Girls[id].Curio = key
		s.CurioInventory[copy.id()] = i.rankCost()
		in := GachaActionIntent{Action: "curio_rank", GirlID: &id, ItemID: &key, Materials: map[string]int{copy.id(): i.rankCost()}}
		require.NoError(t, applyGachaCurioAction(s, in, &GachaActionResult{}))
		next, ok := parseGachaCurio(s.Girls[id].Curio)
		require.True(t, ok)
		require.Equal(t, 17, next.Rank)
		require.Equal(t, 1, next.Level)
		require.Zero(t, s.Mats["curio_stub"])
		require.Zero(t, s.CurioInventory[copy.id()])
	}
}
func TestCurioFeedAndCapacityRollback(t *testing.T) {
	for _, full := range []bool{false, true} {
		s := newGachaState(time.Unix(1, 0))
		s.CurioInventory = map[string]int{}
		id := "c01"
		i := curioTestItem(t, "01", "white")
		i.Level = 149
		copy := curioTestItem(t, "06", "red")
		copy.Level = 150
		copy.Rank = 60
		key := i.id()
		s.Girls[id].Curio = key
		s.CurioInventory[copy.id()] = 2
		if full {
			s.Mats["curio_xp_bank"] = gachaMaxResource
		}
		before := gemTestJSON(t, s)
		in := GachaActionIntent{Action: "curio_feed", GirlID: &id, ItemID: &key, Materials: map[string]int{copy.id(): 2}}
		err := applyGachaCurioAction(s, in, &GachaActionResult{})
		if full {
			require.ErrorIs(t, err, ErrGachaCapacity)
			require.Equal(t, before, gemTestJSON(t, s))
			continue
		}
		require.NoError(t, err)
		next, ok := parseGachaCurio(s.Girls[id].Curio)
		require.True(t, ok)
		require.Equal(t, 150, next.Level)
		require.Equal(t, 1, s.CurioInventory[copy.id()])
		require.Equal(t, i.investedXP()+copy.fodderXP(), next.investedXP()+int64(s.Mats["curio_xp_bank"]))
	}
}
func TestCurioModuleChoiceIsPersistentAndCannotRerollForFree(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	id := "c01"
	i := curioTestItem(t, "06", "red")
	key := i.id()
	slot := 1
	s.Girls[id].Curio = key
	s.Mats["curio_stub"] = 500
	in := GachaActionIntent{Action: "curio_reforge", GirlID: &id, ItemID: &key, Count: &slot}
	require.NoError(t, applyGachaCurioAction(s, in, &GachaActionResult{}))
	key = s.Girls[id].Curio
	next, ok := parseGachaCurio(key)
	require.True(t, ok)
	require.Len(t, next.Candidates, 3)
	before := gemTestJSON(t, s)
	require.Error(t, applyGachaCurioAction(s, in, &GachaActionResult{}))
	require.Equal(t, before, gemTestJSON(t, s))
	choice := next.Candidates[1]
	in.Action = "curio_choose"
	in.Choice = &choice
	require.NoError(t, applyGachaCurioAction(s, in, &GachaActionResult{}))
	chosen, _ := parseGachaCurio(s.Girls[id].Curio)
	require.Equal(t, choice, chosen.Modules[0])
	require.Empty(t, chosen.Candidates)
	require.Zero(t, chosen.Pending)
}

func TestCurioHandoverMovesOneItemAtomicallyAndPreservesBothCarries(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.CurioInventory = map[string]int{}
	from, to := "c01", "c02"
	if !gachaCardOwned(s.Girls[to]) {
		s.Girls[to] = &GachaOwnedGirl{Star: 1, Level: 1, Gems: newGachaGemSlots()}
	}
	i, old := curioTestItem(t, "08", "stellar"), curioTestItem(t, "01", "white")
	i.Bound = from
	locked := curioTestItem(t, "10", "stellar")
	locked.Open = true
	locked.Bound = to
	s.Girls[from].Curio = i.id()
	s.Girls[to].Curio = locked.id()
	key := i.id()
	before := gemTestJSON(t, s)
	in := GachaActionIntent{Action: "curio_handover", GirlID: &from, ItemID: &key, Choice: &to}
	require.ErrorIs(t, applyGachaCurioAction(s, in, &GachaActionResult{}), ErrGachaCultivationLocked)
	require.Equal(t, before, gemTestJSON(t, s))
	s.Girls[to].Curio = old.id()
	carryA, carryB := s.Girls[from].Carry, s.Girls[to].Carry
	require.NoError(t, applyGachaCurioAction(s, in, &GachaActionResult{}))
	require.Empty(t, s.Girls[from].Curio)
	moved, ok := parseGachaCurio(s.Girls[to].Curio)
	require.True(t, ok)
	require.Equal(t, to, moved.Bound)
	require.Equal(t, 1, s.CurioInventory[old.id()])
	require.Equal(t, carryA, s.Girls[from].Carry)
	require.Equal(t, carryB, s.Girls[to].Carry)
}
