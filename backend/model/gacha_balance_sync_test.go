package model

import (
	"github.com/stretchr/testify/require"
	"testing"
)

func TestBalanceSyncCriticalDefenseOnlyReducesBonus(t *testing.T) {
	_, a, e := chipCombatFixture()
	a.CD = 100
	for _, tc := range []struct{ guard, want float64 }{{0, 2}, {50, 1.5}, {100, 1}, {225, 1}} {
		e.gemState().Bonus["crit_reduce"] = tc.guard
		require.InDelta(t, tc.want, gemCritMultiplier(a, e, false), 1e-9)
	}
	a.gemState().Bonus["skill_cd"] = 100
	e.gemState().Bonus["crit_reduce"] = 50
	require.InDelta(t, 2, gemCritMultiplier(a, e, true), 1e-9)
}

func TestBalanceSyncSharedGemChipBurnBudget(t *testing.T) {
	b, a, e := chipCombatFixture()
	ally := *a
	ally.UID = "a1"
	b.allies = append(b.allies, &ally)
	e.gemState().Burns = []gachaGemBurn{
		{Damage: 150, Until: 5, Source: a.UID, SourceSide: a.Side},
		{Damage: 200, Until: 5, TickEnd: true, Source: ally.UID, SourceSide: ally.Side},
	}
	b.gemRoundStart()
	require.Equal(t, 850, e.HP)
	b.chipBurnRoundEnd()
	require.Equal(t, 760, e.HP)
	b.chipBurnRoundEnd()
	require.Equal(t, 760, e.HP)
	b.rounds++
	b.gemRoundStart()
	b.chipBurnRoundEnd()
	require.Equal(t, 520, e.HP)
}

func TestBalanceSyncExplosionBudgetSharedAcrossFallenTargets(t *testing.T) {
	b, a, e := chipCombatFixture()
	other := *e
	other.UID = "e1"
	survivor := *e
	survivor.UID = "e2"
	b.waves[0] = []*gachaCombatUnit{e, &other, &survivor}
	burn := gachaGemBurn{Damage: 1000, Until: 5, TickEnd: true, Source: a.UID, SourceSide: a.Side, Explode: 100}
	e.gemState().Burns = []gachaGemBurn{burn, burn}
	other.gemState().Burns = []gachaGemBurn{burn}
	other.HP = 1
	e.HP, e.Alive = 0, false
	b.chipBurnExplosion(e)
	require.False(t, other.Alive)
	require.Equal(t, 880, survivor.HP)
	require.Empty(t, e.gem.Burns)
	require.Empty(t, other.gem.Burns)
	survivor.gemState().Burns = []gachaGemBurn{burn}
	b.chipBurnRoundEnd()
	require.Equal(t, 640, survivor.HP)
}

func TestBalanceSyncBudgetPrecedesMitigationAndUsesFloor(t *testing.T) {
	b, _, e := chipCombatFixture()
	e.MaxHP = 1001
	require.Equal(t, 240, b.equipmentBurnBudget(e, 500, false))
	require.Zero(t, b.equipmentBurnBudget(e, 500, false))
	require.Equal(t, 120, b.equipmentBurnBudget(e, 500, true))
	b.rounds++
	require.Equal(t, 20, b.equipmentBurnBudget(e, 20.4, false))
	require.Equal(t, 220, b.equipmentBurnBudget(e, 500, false))
}

func TestBalanceSyncGearMatchesWorkbenchAtLevel150(t *testing.T) {
	own := &GachaOwnedGirl{WeaponLevel: 150, Equipment: map[string]GachaEquipmentPiece{}}
	for _, slot := range gachaEquipment.Slots {
		own.Equipment[slot.ID] = GachaEquipmentPiece{Level: 150}
	}
	want := GachaStats{HP: 12160, Atk: 3798, Def: 1141, Spd: 32}
	require.Equal(t, want, gachaEquipmentFlatForStat("atk", own))
}
