package model

// Counterplay is battle-local. Cuts of the same kind keep the strongest value;
// a weaker reapplication never extends a stronger effect. Two turns means the
// current round and the next round, including regeneration at round start.
func (b *gachaCombat) equipmentCut(dst *gachaCombatUnit, kind string, value float64, turns int) bool {
	if !dst.Alive || value <= 0 || !b.chipDebuffAllowed(dst) {
		return false
	}
	var strength, remaining *int
	cap := 80
	switch kind {
	case "heal_cut":
		strength, remaining = &dst.HealCut, &dst.HealCutT
	case "shield_cut":
		strength, remaining = &dst.ShieldCut, &dst.ShieldCutT
	case "counter_cut":
		strength, remaining, cap = &dst.CounterCut, &dst.CounterCutT, 70
	default:
		return false
	}
	n := max(0, min(cap, gemBonusRound(value)))
	if n == 0 {
		return false
	}
	active := *remaining > 0
	if !active || n > *strength {
		*strength, *remaining = n, max(1, min(3, turns))
	} else if n == *strength {
		*remaining = max(*remaining, max(1, min(3, turns)))
	}
	b.joineryNewDebuff(dst, active)
	return true
}

func (b *gachaCombat) equipmentCounterplayRoundStart() {
	for _, team := range [][]*gachaCombatUnit{b.allies, b.waves[b.wave]} {
		for _, u := range team {
			for _, pair := range [][2]*int{{&u.HealCut, &u.HealCutT}, {&u.ShieldCut, &u.ShieldCutT}, {&u.CounterCut, &u.CounterCutT}} {
				*pair[1] = max(0, *pair[1]-1)
				if *pair[1] == 0 {
					*pair[0] = 0
				}
			}
		}
	}
}

func equipmentShieldAmount(dst *gachaCombatUnit, amount float64) int {
	cut := 0
	if dst.ShieldCutT > 0 {
		cut = min(80, max(0, dst.ShieldCut))
	}
	return max(0, gemBonusRound(amount*(1-float64(cut)/100)))
}

func equipmentCounterMultiplier(dst *gachaCombatUnit) float64 {
	if dst.CounterCutT > 0 {
		return 1 - float64(min(70, max(0, dst.CounterCut)))/100
	}
	return 1
}

func (b *gachaCombat) equipmentStripShield(dst *gachaCombatUnit, percent float64) int {
	if !dst.Alive || dst.Shield <= 0 || percent <= 0 || !b.chipDebuffAllowed(dst) {
		return 0
	}
	n := min(dst.Shield, gemBonusRound(float64(dst.Shield)*min(40, percent)/100))
	dst.Shield -= n
	return n
}

// One proc per attacker/target/round. Multi-hit, extra actions and generated
// attacks cannot multiply shield removal or continually reapply cleansed cuts.
func (b *gachaCombat) equipmentCounterplayHit(src, dst *gachaCombatUnit) int {
	if src.Side == dst.Side || !src.Alive || !dst.Alive || b.counterplayDerived || b.curioDerived || src.gem != nil && src.gem.Followup || src.chip != nil && src.chip.Derived {
		return 0
	}
	if src.counterplayHits == nil {
		src.counterplayHits = map[string]int{}
	}
	if src.counterplayHits[dst.UID] == b.rounds+1 {
		return 0
	}
	src.counterplayHits[dst.UID] = b.rounds + 1
	for _, kind := range []string{"heal_cut", "shield_cut", "counter_cut"} {
		b.equipmentCut(dst, kind, src.gemValue(kind)+src.chipValue(kind), 2)
	}
	return b.equipmentStripShield(dst, src.gemValue("shield_strip")+src.chipValue("shield_strip"))
}
