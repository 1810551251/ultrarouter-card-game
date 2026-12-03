package model

import "math"

// Guild raids opt in explicitly. Existing story encounters and PvP keep their
// original mechanics and random sequence when this list is empty.
func (b *gachaCombat) applyGuildAfflictions(source, target *gachaCombatUnit) {
	if b.pvp || source.Side != "enemy" || !source.Alive || !source.Boss || source.girl != nil || !target.Alive ||
		target.Joinery != nil && target.Joinery.Invulnerable > 0 {
		return
	}
	for _, effect := range b.guildAfflictions {
		chance := min(1.0, max(0.1, 0.8+float64(source.EHR-target.Res)/200))
		if b.rng.Float64() >= chance {
			continue
		}
		wasActive := false
		switch effect {
		case "silence":
			wasActive = target.SilenceT > 0
			target.SilenceT = max(target.SilenceT, 1)
		case "armor_break":
			wasActive = target.DefBreakT > 0
			target.DefBreak, target.DefBreakT = max(target.DefBreak, 30), max(target.DefBreakT, 2)
		case "slow":
			wasActive = target.SlowT > 0
			target.Slow, target.SlowT = max(target.Slow, 20), max(target.SlowT, 2)
		case "venom":
			wasActive = target.DotT > 0
			dot := min(int(math.Round(float64(target.MaxHP)*0.02)), int(math.Round(source.effectiveAttack()*0.35)))
			target.Dot, target.DotT = max(target.Dot, max(1, dot)), max(target.DotT, 2)
		default:
			continue
		}
		b.joineryNewDebuff(target, wasActive)
	}
}
