package model

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCounterplayDirectHitCapsAndNoRepeat(t *testing.T) {
	b, a, e := chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"shield_strip": 30, "heal_cut": 50, "counter_cut": 50})
	applyChipCombat(a, gachaGemBonus{"shield_strip": 30, "shield_cut": 100, "heal_cut": 50, "counter_cut": 50})
	e.Shield, e.counter = 500, 1
	hit := b.damageOptions(a, e, 1, 0, false, 0, true, false)
	require.Equal(t, 200, hit.ShieldRemoved)
	require.Equal(t, 300-hit.Absorbed, e.Shield)
	require.Equal(t, 80, e.HealCut)
	require.Equal(t, 80, e.ShieldCut)
	require.Equal(t, 70, e.CounterCut)
	require.Equal(t, 2, e.HealCutT)
	require.Equal(t, 20, equipmentHealingAmount(e, 100))
	require.Equal(t, 20, equipmentShieldAmount(e, 100))
	require.Zero(t, b.damageOptions(a, e, 1, 0, false, 0, true, false).ShieldRemoved)
}

func TestCounterplaySameHitSuppressesCounterAndBreakCounter(t *testing.T) {
	b, a, e := chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"counter_cut": 50})
	e.counter = 1
	hit := b.damageOptions(a, e, 1, 0, false, 0, true, false)
	require.Equal(t, 10, hit.Reflected)
	b, a, e = chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"counter_cut": 50})
	applyChipCombat(e, gachaGemBonus{"broken_counter": 10})
	e.Shield = 1
	hit = b.damageOptions(a, e, 1, 0, false, 0, true, false)
	require.Equal(t, 50, hit.Reflected)
}

func TestCounterplayCleansingImmunityAndRoundExpiry(t *testing.T) {
	b, a, e := chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"heal_cut": 60, "shield_strip": 30})
	e.Shield = 400
	applyChipCombat(e, gachaGemBonus{"debuff_immune": 100})
	require.Zero(t, b.equipmentCounterplayHit(a, e))
	require.Zero(t, e.HealCutT)
	require.Equal(t, 400, e.Shield)
	e.chip.Bonus["debuff_immune"] = 0
	require.True(t, b.equipmentCut(e, "heal_cut", 60, 2))
	b.rounds++
	b.equipmentCounterplayRoundStart()
	require.Equal(t, 1, e.HealCutT)
	b.equipmentCut(e, "heal_cut", 20, 3)
	require.Equal(t, 1, e.HealCutT, "weak sources cannot perpetuate a strong debuff")
	b.equipmentCounterplayRoundStart()
	require.Zero(t, e.HealCutT)
	require.Equal(t, 100, equipmentHealingAmount(e, 100))
	b.equipmentCut(e, "heal_cut", 60, 2)
	b.equipmentCut(e, "shield_cut", 40, 2)
	b.chipCleanse(e)
	require.Zero(t, e.HealCutT)
	require.Equal(t, 2, e.ShieldCutT, "one cleanse removes only one debuff")
}

func TestCounterplayDerivedHitsNeverProcAndBurnUsesStrongest(t *testing.T) {
	b, a, e := chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"heal_cut": 50, "shield_strip": 20})
	a.gem.Followup = true
	e.Shield = 400
	require.Zero(t, b.equipmentCounterplayHit(a, e))
	require.Zero(t, e.HealCutT)
	a.gem.Followup = false
	b.counterplayDerived = true
	require.Zero(t, b.equipmentCounterplayHit(a, e))
	require.Zero(t, e.HealCutT)
	b.counterplayDerived = false
	b.equipmentCounterplayHit(a, e)
	e.gemState().Burns = []gachaGemBurn{{HealBlock: 30, Until: 3}}
	require.Equal(t, 50, equipmentHealingAmount(e, 100), "30% burn and 50% wound do not stack")
	e.DotT = 1
	require.Equal(t, 25, equipmentHealingAmount(e, 100), "poison is a separate multiplier")
	e.HP = 500
	hit := b.support(a, e, GachaSkill{HealMult: 1, ShieldMult: 1})
	require.Equal(t, 25, hit.Heal)
}

func TestCounterplayCurioTargetsEnemyAndPersistsInReplay(t *testing.T) {
	b, a, e := curioCombatFixture(t, "05", "galaxy")
	e.Shield = 500
	require.True(t, b.curioTrigger(a, "skill"))
	require.Less(t, e.Shield, 500)
	require.Positive(t, e.ShieldCut)
	require.Zero(t, a.ShieldCut)
	last := b.report.Events[len(b.report.Events)-1]
	require.Equal(t, e.ShieldCut, last.Units[1].ShieldCut)
	require.Positive(t, last.Targets[1].ShieldRemoved)
	previous := e.Shield
	require.False(t, b.curioTrigger(a, "skill"))
	require.Equal(t, previous, e.Shield)
}
