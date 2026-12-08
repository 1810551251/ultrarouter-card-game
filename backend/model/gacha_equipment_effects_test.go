package model

import (
	"math"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestEquipmentOriginProgramReachesActualDamage(t *testing.T) {
	item, err := newGachaChip("nova", "origin", 4)
	require.NoError(t, err)
	item.ChipV4.Program = "nova_1"
	_, bonus := chipItemBonus(item)
	require.InDelta(t, 52.8, bonus["pulse"], 1e-9)
	b, a, e := chipCombatFixture()
	a.Atk, e.Def = 1000, 300
	e.HP, e.MaxHP = 10000, 10000
	applyChipCombat(a, gachaGemBonus{"pulse": bonus["pulse"]})
	b.rounds = 3
	b.chipRoundStart()
	b.chipBeforeAction(a)
	hit := b.damageOptions(a, e, 1, 0, false, 0, true, true)
	require.Equal(t, int(math.Round(1000*310.0/610*1.528)), hit.Damage)
	require.Equal(t, 10000-hit.Damage, e.HP)
	item.Level, item.Rank, item.ChipV4.Slot = 150, 60, 1
	require.Equal(t, 20.0, chipEffectScale(item), "origin strength stays inside the program cap")
	item.Quality, item.Level, item.Rank, item.ChipV4.Slot = "chaos", 1, 1, 4
	require.Equal(t, gachaChips.Qualities[10].ProgramPower, chipEffectScale(item))
}

func TestEquipmentOriginKeepsFixedProbabilityAndQualitySwitches(t *testing.T) {
	i, _ := newGachaChip("regen", "origin", 1)
	i.ChipV4.Program = "regen_3"
	_, b := chipItemBonus(i)
	require.Equal(t, 30.0, b["debuff_immune"])
	i.Family, i.ChipV4.Program = "rift", "rift_3"
	_, b = chipItemBonus(i)
	require.Equal(t, 1.0, b["double_crit_leech"])
	i.Family, i.ChipV4.Program = "melt", ""
	b = chipEquippedBonus(&GachaOwnedGirl{Chips: []string{i.id()}}).Bonus
	require.Equal(t, 1.0, b["burn_duration"])
	require.InDelta(t, 22, b["burn_power"], 1e-9)
	require.InDelta(t, 4.4, b["rage"], 1e-9)
	require.InDelta(t, 33, b["first_cast"], 1e-9)
}

func TestEquipmentOriginFamilyQualityDoesNotMultiplyWithCopies(t *testing.T) {
	a, _ := newGachaChip("nova", "origin", 1)
	b, _ := newGachaChip("nova", "origin", 2)
	ledger := chipEquippedBonus(&GachaOwnedGirl{Chips: []string{a.id(), b.id()}})
	require.InDelta(t, 4.4, ledger.Bonus["rage"]-gachaChips.Resonances["origin"][0].Bonus["rage"]*1.2, 1e-9)
	require.InDelta(t, 33, ledger.Bonus["first_cast"], 1e-9)
	require.Equal(t, 1.0, ledger.Bonus["first_cast_crit"])
}

func TestEquipmentImmunityBlocksBothVulnerabilitySourcesAndCleansesOne(t *testing.T) {
	for _, kind := range []string{"gem", "chip"} {
		t.Run(kind, func(t *testing.T) {
			b, a, e := chipCombatFixture()
			applyChipCombat(e, gachaGemBonus{"debuff_immune": 100})
			apply := func() {
				if kind == "gem" {
					applyGachaGemCombat(a, gachaGemBonus{"vulnerable": 6})
					b.gemAfterHit(a, e, &GachaBattleTarget{Damage: 10, Crit: true}, true, false)
				} else {
					applyChipCombat(a, gachaGemBonus{"vulnerable3": 6})
					b.chipAfterHit(a, e, &GachaBattleTarget{Damage: 10, Crit: true}, true, false)
				}
			}
			apply()
			require.Zero(t, e.gem.Vulnerable)
			e.chip.Bonus["debuff_immune"] = 0
			apply()
			require.Equal(t, 6.0, e.gem.Vulnerable)
			require.InDelta(t, 1.06, b.gemDamageMultiplier(a, e, false), 1e-9)
			b.chipCleanse(e)
			require.Equal(t, 1.0, b.gemDamageMultiplier(a, e, false))
		})
	}
}

func TestEquipmentVulnerabilityRefreshDoesNotShortenLongerEffect(t *testing.T) {
	b, a, e := chipCombatFixture()
	applyGachaGemCombat(a, gachaGemBonus{"vulnerable": 4})
	e.gemState().Vulnerable, e.gem.VulnerableUntil = 6, 5
	b.gemAfterHit(a, e, &GachaBattleTarget{Damage: 1, Crit: true}, true, false)
	require.Equal(t, 5, e.gem.VulnerableUntil)
	require.Equal(t, 6.0, e.gem.Vulnerable)
}

func TestEquipmentRetainOneHealthIsNotPercentageHealing(t *testing.T) {
	item, _ := newGachaChip("regen", "origin", 1)
	bonus := chipEquippedBonus(&GachaOwnedGirl{Chips: []string{item.id()}}).Bonus
	for _, maximum := range []int{1000, 1000000} {
		b, a, e := chipCombatFixture()
		a.HP, a.MaxHP = 10, maximum
		e.Atk = maximum
		applyChipCombat(a, bonus)
		a.Shield = 0
		hit := b.damageOptions(e, a, 10, 0, false, 0, true, false)
		require.True(t, hit.Rescued)
		require.Equal(t, 1, a.HP)
		require.Equal(t, 1, hit.HPSet)
		b.damageOptions(e, a, 10, 0, false, 0, true, false)
		require.False(t, a.Alive)
	}
}

func TestEquipmentRepeatPreservesAreaSkillAndOnlyRunsOncePerRound(t *testing.T) {
	b, a, e := chipCombatFixture()
	girl := *gachaGirl("c01")
	girl.Skills.Skill = GachaSkill{Name: "area", Target: "allEnemies", Mult: 2}
	a.girl, a.Rage = &girl, 37
	other := *e
	other.UID = "e1"
	b.waves[0] = append(b.waves[0], &other)
	applyChipCombat(a, gachaGemBonus{"repeat_skill": 50})
	b.chipAfterAction(a, GachaBattleEvent{Skill: true})
	require.Equal(t, 906, e.HP)
	require.Equal(t, 906, other.HP)
	require.Equal(t, 37, a.Rage)
	b.chipAfterAction(a, GachaBattleEvent{Skill: true})
	require.Equal(t, 906, e.HP)
	require.False(t, a.chip.Derived)
}

func TestEquipmentRepeatScalesDelayedJoineryPulseAndKeepsResources(t *testing.T) {
	b, a, e := chipCombatFixture()
	a.girl = gachaGirl("xs039")
	a.SpAtk, a.Rage = 100, 37
	a.Joinery = &GachaJoineryState{Peg: 2, Cooldown: 1}
	e.Joinery = &GachaJoineryState{}
	b.joiners = []*gachaCombatUnit{a}
	applyChipCombat(a, gachaGemBonus{"repeat_skill": 50})
	b.chipRepeatSkill(a, GachaBattleEvent{Skill: true, SkillKey: "skill", Variant: "cut"})
	require.Len(t, e.Joinery.Pulses, 1)
	require.Equal(t, 50.0, e.Joinery.Pulses[0].Power)
	require.Equal(t, 37, a.Rage)
	require.Equal(t, 2, a.Joinery.Peg)
	require.Equal(t, 1, a.Joinery.Cooldown)
	before := e.HP
	b.joineryDetonate(e, e.Joinery.Pulses[0].ID)
	require.Equal(t, 47, before-e.HP)
	applyChipCombat(e, gachaGemBonus{"debuff_immune": 100})
	require.False(t, b.joineryImplant(a, e, 100, false))
}

func TestEquipmentCurioAttackDebuffHonorsImmunityAndCleanse(t *testing.T) {
	for _, immune := range []float64{0, 100} {
		b, a, e := chipCombatFixture()
		applyChipCombat(e, gachaGemBonus{"debuff_immune": immune})
		bonus := gachaGemBonus{"enemy_atk_down": 5}
		applyGachaCurioCombat(a, &GachaOwnedGirl{}, bonus, &gachaCurioTeam{Bonus: bonus})
		b.curioRoundStart()
		if immune > 0 {
			require.Zero(t, e.curioAttackDown)
		} else {
			require.Equal(t, 5.0, e.curioAttackDown)
			e.Joinery = &GachaJoineryState{}
			b.chipCleanse(e)
			require.Zero(t, e.curioAttackDown)
		}
	}
}

// These cases enter the original battle constructor and resolver on both sides.
// They detect invalid catalog identities, absent hooks, aliasing and non-finite state;
// the quantitative assertions above establish individual effect semantics.
func TestEquipmentCatalogBattlesAreDeterministicAndDoNotMutateLoadouts(t *testing.T) {
	cases := map[string]func(*testing.T, *GachaOwnedGirl){}
	for id, program := range gachaChips.Programs {
		cases["chip/"+id] = func(t *testing.T, own *GachaOwnedGirl) {
			i, err := newGachaChip(program.Family, "origin", 1)
			require.NoError(t, err)
			i.Level, i.Rank, i.ChipV4.Program = 150, 60, id
			own.Chips = []string{i.id()}
		}
	}
	for id, tendency := range gachaGems.Tendencies {
		cases["gem/"+id] = func(t *testing.T, own *GachaOwnedGirl) {
			i := gemTestItem(t, tendency.Family, "stellar")
			i.Level, i.Rank, i.Gem.Tendency = 150, 60, id
			own.Gems = []string{i.id()}
			own.Sockets = 1
		}
	}
	for id := range gachaCurios.Templates {
		cases["curio/"+id] = func(t *testing.T, own *GachaOwnedGirl) {
			quality := "apocalypse"
			if gachaCurios.Templates[id].Annex {
				quality = "galaxy"
			}
			i := curioTestItem(t, id, quality)
			i.Open = gachaCurios.Templates[id].Seal == "wax"
			own.Curio = i.id()
		}
	}
	require.Len(t, cases, len(gachaChips.Programs)+len(gachaGems.Tendencies)+len(gachaCurios.Templates))
	for name, equip := range cases {
		t.Run(name, func(t *testing.T) {
			// An asymmetric roster still exercises equipment on both sides,
			// without turning this determinism/immutability check into a
			// 60-round mirror match between two tanks and rescue healers.
			a := battleTestState([]string{"c01", "c08", "xs039"}, 80, 5)
			e := battleTestState([]string{"c01", "c08", "xs039"}, 40, 5)
			equip(t, a.Girls["c01"])
			equip(t, e.Girls["c08"])
			before := gemTestJSON(t, a)
			beforeDefense := gemTestJSON(t, e)
			r, err := simulateGachaArena(a, e, battleTestRNG())
			require.NoError(t, err)
			again, err := simulateGachaArena(a, e, battleTestRNG())
			require.NoError(t, err)
			require.Equal(t, r, again)
			require.NotEmpty(t, r.Events)
			require.Equal(t, before, gemTestJSON(t, a))
			require.Equal(t, beforeDefense, gemTestJSON(t, e))
		})
	}
}

func TestEquipmentAllCurioTriggersChangeBattleState(t *testing.T) {
	for id, template := range gachaCurios.Templates {
		triggers := map[string]bool{}
		for _, effect := range template.Effects {
			triggers[effect.Trigger] = true
		}
		for trigger := range triggers {
			t.Run(id+"/"+trigger, func(t *testing.T) {
				quality := "apocalypse"
				if template.Annex {
					quality = "galaxy"
				}
				b, a, e := curioCombatFixture(t, id, quality)
				a.HP, a.Rage, a.DotT, a.Dot = 300, 50, 2, 1
				friend := *a
				friend.UID, friend.curio, friend.Rage = "a1", nil, 60
				b.allies = append(b.allies, &friend)
				b.rounds = 12 // Satisfy all periodic triggers.
				switch trigger {
				case "start", "round":
					b.curioRoundStart()
				case "skill", "normal":
					b.curioAfterAction(a, GachaBattleEvent{Skill: trigger == "skill"})
				case "hit":
					b.damageOptions(e, a, .1, 0, false, 0, true, false)
				case "kill":
					e.HP = 1
					b.damageOptions(a, e, 1, 0, false, 0, true, false)
				case "lethal":
					a.HP = 0
					require.True(t, b.joineryLethal(a))
				default:
					t.Fatalf("uncovered trigger %s", trigger)
				}
				found := false
				for _, event := range b.report.Events {
					if event.SkillName == template.Name+" · 觉醒" {
						found = true
						require.NotEmpty(t, event.Targets)
					}
				}
				require.True(t, found, "real combat hook must reach awakening")
				require.NotEmpty(t, a.curio.Uses)
				uses := gemTestJSON(t, a.curio.Uses)
				require.False(t, b.curioTrigger(a, trigger), "once per round")
				require.Equal(t, uses, gemTestJSON(t, a.curio.Uses))
			})
		}
	}
}
