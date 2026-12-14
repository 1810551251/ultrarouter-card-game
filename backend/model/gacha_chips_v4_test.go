package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"math/rand/v2"
	"testing"
)

func chipCombatFixture() (*gachaCombat, *gachaCombatUnit, *gachaCombatUnit) {
	a := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a0", Alive: true, HP: 1000}, Side: "ally", MaxHP: 1000, Atk: 100, Def: 20, Spd: 100, Level: 1}}
	e := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: "e0", Alive: true, HP: 1000}, Side: "enemy", MaxHP: 1000, Atk: 100, Def: 20, Spd: 100, Level: 1}}
	b := &gachaCombat{allies: []*gachaCombatUnit{a}, waves: [][]*gachaCombatUnit{{e}}, rounds: 1, formula: gachaCatalog.Formula, rng: rand.New(rand.NewPCG(10, 20)), report: &GachaBattleReport{}}
	return b, a, e
}

func TestChipShieldSupportReturnsRageAtMostTwicePerRound(t *testing.T) {
	b, u, _ := chipCombatFixture()
	applyChipCombat(u, gachaGemBonus{"support_rage": 1, "shield_power": 5, "weak_support": 10})
	u.Rage = 0
	skill := GachaSkill{ShieldMult: 1, RageGain: 2}
	for i := 0; i < 3; i++ {
		hit := b.support(u, u, skill)
		require.Equal(t, 116, hit.Shield)
		if i < 2 {
			require.Equal(t, 3, hit.RageDelta)
		} else {
			require.Equal(t, 2, hit.RageDelta)
		}
	}
	require.Equal(t, 8, u.Rage)
	b.rounds++
	require.Equal(t, 3, b.support(u, u, skill).RageDelta)
}

func TestChipBurnHonorsImmunityAndCanBeCleansed(t *testing.T) {
	b, u, v := chipCombatFixture()
	applyChipCombat(u, gachaGemBonus{"burn": 20})
	applyChipCombat(v, gachaGemBonus{"debuff_immune": 100})
	b.chipAfterHit(u, v, &GachaBattleTarget{Damage: 10}, true, false)
	require.Empty(t, v.gem.Burns)
	v.chip.Bonus["debuff_immune"] = 0
	b.chipAfterHit(u, v, &GachaBattleTarget{Damage: 10}, true, false)
	require.Len(t, v.gem.Burns, 1)
	v.DefBreak, v.DefBreakT = 10, 2
	b.chipCleanse(v)
	require.Zero(t, v.DefBreak)
	require.Len(t, v.gem.Burns, 1)
	b.chipCleanse(v)
	require.Empty(t, v.gem.Burns)
	v.Joinery = &GachaJoineryState{}
	v.gem.Burns = []gachaGemBurn{{Damage: 20, Until: 3}, {Damage: 30, Until: 3}}
	b.joineryCleanse(v, 1)
	require.Len(t, v.gem.Burns, 1)
}

func TestChipNourishShieldUsesTargetHealthBeforeTheCombinedHeal(t *testing.T) {
	b, u, _ := chipCombatFixture()
	ally := *u
	ally.UID, ally.HP = "a1", 150
	u.HP = 100
	b.allies = append(b.allies, &ally)
	applyChipCombat(u, gachaGemBonus{"weak_support": 10, "shield_power": 5})
	hit := b.support(u, u, GachaSkill{HealMult: 2, ShieldMult: 1, LowHPShield: .5})
	require.Equal(t, 220, hit.Heal)
	require.Equal(t, 173, hit.Shield, "healing first must not discard the chosen weak target's shield bonus")
}

func TestChipPulseWaitsForNextCastAndNormalLimitCountsExtras(t *testing.T) {
	b, u, v := chipCombatFixture()
	applyChipCombat(u, gachaGemBonus{"pulse": 40, "extra_normal": 60, "extra_normal_limit": 4})
	b.rounds = 3
	b.chipRoundStart()
	b.chipBeforeAction(u)
	b.chipAfterAction(u, GachaBattleEvent{})
	b.rounds = 4
	b.chipRoundStart()
	b.chipBeforeAction(u)
	require.Equal(t, 1.4, b.chipDamage(u, v, true, false))
	b.chipAfterAction(u, GachaBattleEvent{Skill: true})
	require.Zero(t, u.chip.PulseReady)
	u.chip.Actions = 100
	b.chipAfterAction(u, GachaBattleEvent{})
	require.Equal(t, 2, u.chip.ExtraNormals, "casts do not consume the extra-normal quota")
}

func TestChipBurnCreditsSourceAndLeechesOnlyActualDamage(t *testing.T) {
	b, u, v := chipCombatFixture()
	u.HP = 500
	v.gemState().Burns = []gachaGemBurn{{Damage: 100, Until: 3, TickEnd: true, Source: u.UID, SourceSide: u.Side, Leech: 30}}
	v.chipState().BurnBoostRound = 1
	v.chip.BurnBoost = 30
	b.chipBurnRoundEnd()
	require.Equal(t, 870, v.HP)
	require.Equal(t, 539, u.HP)
	require.Equal(t, u.UID, b.report.Events[0].Src)
	b.rounds = 2
	v.HP = 10
	b.chipBurnRoundEnd()
	require.Zero(t, v.HP)
	require.Equal(t, 542, u.HP)
	require.Empty(t, v.gem.Burns)
}

func TestChipRepeatSupportKeepsTargetsCleanseAndNoRageCost(t *testing.T) {
	b, u, v := chipCombatFixture()
	u.HP = 100
	u.Rage = 23
	u.DotT = 2
	u.Dot = 5
	u.PoisonLayers = 2
	girl := *gachaGirl("c01")
	girl.Skills.Skill = GachaSkill{Name: "support", Target: "self", HealMult: 2, ShieldMult: 1, Cleanse: 1}
	u.girl = &girl
	applyChipCombat(u, gachaGemBonus{"repeat_skill": 50})
	b.chipRepeatSkill(u, GachaBattleEvent{Skill: true})
	require.Equal(t, 150, u.HP)
	require.Equal(t, 50, u.Shield)
	require.Zero(t, u.DotT)
	require.Zero(t, u.PoisonLayers)
	require.Equal(t, 23, u.Rage)
	require.Equal(t, 1000, v.HP)
	require.Len(t, b.report.Events, 1)
	require.True(t, b.report.Events[0].Passive)
	require.True(t, b.report.Events[0].Skill)
	require.False(t, u.chip.Derived)
	require.False(t, u.gem.Followup)
}

func TestChipTeamRescueAndCarryCannotResetLimitedUses(t *testing.T) {
	b, u, _ := chipCombatFixture()
	applyChipCombat(u, gachaGemBonus{"team_low_rescue": 35, "team_low_shield": 20})
	u.HP = 299
	b.chipCheckTeamRescue(u)
	require.Equal(t, 649, u.HP)
	require.Equal(t, 200, u.Shield)
	u.HP = 100
	b.chipCheckTeamRescue(u)
	require.Equal(t, 100, u.HP)
	u.chip.ExtraNormals = 4
	u.chip.ShieldUses = 3
	u.chip.Reset40 = 2
	u.chip.ExtraAction = true
	u.gem.Casts = 3
	u.gem.Hit = true
	_, next, _ := chipCombatFixture()
	applyChipCombat(next, u.chip.Bonus)
	restoreChipCarry(next, chipCarry(u))
	require.Equal(t, 4, next.chip.ExtraNormals)
	require.Equal(t, 3, next.chip.ShieldUses)
	require.Equal(t, 2, next.chip.Reset40)
	require.True(t, next.chip.ExtraAction)
	require.Equal(t, 3, next.gem.Casts)
	require.True(t, next.gem.Hit)
}

func TestChipModuleUnlockPreservesEarlierSelectionsAndDoesNotCharge(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, slot := "c01", 1
	i, _ := newGachaChip("nova", "genesis", 1)
	i.Level = 150
	i.ChipV4.Program = "nova_1"
	i.ChipV4.Modules = []string{"attack", "killheal"}
	key := i.id()
	s.Girls[id].Chips = []string{key}
	s.Mats["chip_dust"] = 0
	in := GachaActionIntent{Action: "chip4_reforge", GirlID: &id, Count: &slot, ItemID: &key}
	require.NoError(t, mutateGachaChip(s, in, &GachaActionResult{}))
	require.True(t, s.ChipForge.Fill)
	require.True(t, validGachaChipForge(s))
	require.Equal(t, []string{"attack"}, s.ChipForge.Offers[0])
	require.Equal(t, []string{"killheal"}, s.ChipForge.Offers[1])
	require.Zero(t, s.Mats["chip_dust"])
	s.ChipForge.Offers[0] = []string{"health"}
	require.False(t, validGachaChipForge(s))
}

func TestChipFrequencyFillIsFreeAndCoreExchangeIsBounded(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, slot := "c01", 1
	i, _ := newGachaChip("nova", "genesis", 1)
	i.ChipV4.Frequencies = []string{"atk", "cr", "cd"}
	key, choice := i.id(), "atk,cr,cd,skill"
	s.Girls[id].Chips = []string{key}
	s.Mats["chip_dust"] = 0
	require.NoError(t, mutateGachaChip(s, GachaActionIntent{Action: "chip4_frequency", GirlID: &id, Count: &slot, ItemID: &key, Choice: &choice}, &GachaActionResult{}))
	core, _ := newGachaChip("quantum", "purple", 1)
	choice = core.id()
	s.Mats["chip_dust"] = 144
	require.NoError(t, mutateGachaChip(s, GachaActionIntent{Action: "chip4_exchange", Count: &slot, Choice: &choice}, &GachaActionResult{}))
	require.Equal(t, 1, s.ChipInventory[choice])
	require.Zero(t, s.Mats["chip_dust"])
	core.Quality = "genesis"
	choice = core.id()
	require.Error(t, mutateGachaChip(s, GachaActionIntent{Action: "chip4_exchange", Count: &slot, Choice: &choice}, &GachaActionResult{}))
}

func TestChipV4ReferenceValuesAndThresholdQuality(t *testing.T) {
	item, err := newGachaChip("nova", "red", 1)
	require.NoError(t, err)
	item.Level, item.Rank = 150, 30
	flat, _ := chipItemBonus(item)
	require.Equal(t, 10305.0, flat["atk"])
	require.Equal(t, 1, chipRankCost(item))
	item.Rank = 59
	require.Equal(t, 2, chipRankCost(item))
	own := &GachaOwnedGirl{}
	for i := 1; i <= 6; i++ {
		v, _ := newGachaChip("nova", "red", i)
		if i > 4 {
			v.Quality = "purple"
		}
		own.Chips = append(own.Chips, v.id())
	}
	ledger := chipEquippedBonus(own)
	require.Contains(t, ledger.Sets, "nova:2:red")
	require.Contains(t, ledger.Sets, "nova:4:red")
	require.Contains(t, ledger.Sets, "nova:6:purple")
	require.Equal(t, 30.0, ledger.Bonus["skill_crit_extra"], "mechanism shape is threshold quality and never gets completion scaling")
}
func TestChipV4RejectsInvalidFrequencyAndPreservesDirectedModules(t *testing.T) {
	item, _ := newGachaChip("nova", "red", 1)
	item.ChipV4.Frequencies = []string{"atk", "atk"}
	_, ok := parseGachaChipV4(item.id())
	require.False(t, ok)
	item.ChipV4.Frequencies = []string{"execute", "first_cast_crit"}
	_, ok = parseGachaChipV4(item.id())
	require.False(t, ok)
	item.ChipV4.Frequencies = []string{"atk", "cr", "execute"}
	_, ok = parseGachaChipV4(item.id())
	require.True(t, ok)
	item.Quality = "blue"
	item.ChipV4.Frequencies = []string{"first_cast_crit"}
	_, ok = parseGachaChipV4(item.id())
	require.False(t, ok)
	item.Quality = "red"
	item.ChipV4.Frequencies = nil
	item.ChipV4.Program = "nova_1"
	item.ChipV4.Modules = []string{"pulse", "attack"}
	_, ok = parseGachaChipV4(item.id())
	require.True(t, ok, "program changes retain previously selected modules")
	require.NotContains(t, chipDirected(item), "pulse")
}
func TestChipV4RankAcceptsTrainedCopiesButNoOtherCategory(t *testing.T) {
	s, _ := dispatchTestState(t)
	id := "c01"
	slot := 1
	subject, _ := newGachaChip("nova", "red", 1)
	key := subject.id()
	s.Girls[id].Chips = []string{key}
	fodder := subject
	fodder.ChipV4 = &gachaChipIdentity{Slot: 1}
	fodder.Level, fodder.Rank, fodder.XP = 100, 15, 100
	s.ChipInventory[fodder.id()] = 1
	in := GachaActionIntent{Action: "chip4_rank", GirlID: &id, Count: &slot, ItemID: &key, Materials: map[string]int{fodder.id(): 1}}
	require.NoError(t, validateGachaChipIntent(in))
	require.NoError(t, mutateGachaChip(s, in, &GachaActionResult{}))
	got, ok := parseGachaChipV4(s.Girls[id].Chips[0])
	require.True(t, ok)
	require.Equal(t, 2, got.Rank)
	require.Zero(t, s.ChipInventory[fodder.id()])
	in.Action = "chip4_feed"
	in.Materials = map[string]int{"gem_xp_1": 1}
	require.Error(t, validateGachaChipIntent(in))
}
func TestChipV4CapacityFailureRollsBackAndFeatureGate(t *testing.T) {
	s, _ := dispatchTestState(t)
	item, _ := newGachaChip("nova", "red", 1)
	key, n := item.id(), 1
	s.ChipInventory[key] = 1
	s.Mats["chip_dust"] = gachaMaxResource
	in := GachaActionIntent{Action: "chip4_salvage", ItemID: &key, Count: &n}
	before, _ := common.Marshal(s)
	enabled := gachaChips.Enabled
	gachaChips.Enabled = true
	t.Cleanup(func() { gachaChips.Enabled = enabled })
	require.ErrorIs(t, applyGachaChipAction(s, in, &GachaActionResult{}), ErrGachaCapacity)
	after, _ := common.Marshal(s)
	require.Equal(t, string(before), string(after))
	gachaChips.Enabled = false
	require.ErrorIs(t, applyGachaChipAction(s, in, &GachaActionResult{}), ErrGachaCultivationLocked)
}
func TestChipV4NoEquipmentHasNoEffects(t *testing.T) {
	own := &GachaOwnedGirl{}
	ledger := chipEquippedBonus(own)
	require.Empty(t, ledger.Bonus)
	require.Empty(t, ledger.Flat)
	s := &GachaGameState{Squad: []string{"c01"}, Girls: map[string]*GachaOwnedGirl{"c01": own}}
	require.Empty(t, chipTeamBonus(s))
	u := &gachaCombatUnit{}
	applyChipCombat(u, ledger.Bonus)
	require.Nil(t, u.chip)
	require.Nil(t, u.gem)
}
func TestChipV4ModulesOfferThreeUniqueChoicesAndKeepOne(t *testing.T) {
	item, _ := newGachaChip("nova", "genesis", 1)
	item.Level = 150
	item.ChipV4.Program = "nova_1"
	item.ChipV4.Modules = []string{"attack", "health", "defense", "killheal"}
	offers, err := chipModuleOffers(item, "attack", func(n int) (int, error) { return 0, nil })
	require.NoError(t, err)
	require.Equal(t, []string{"attack"}, offers[0])
	require.Len(t, offers, 4)
	for _, row := range offers[1:] {
		require.Len(t, row, 3)
		require.NotContains(t, row, "attack")
		require.NotContains(t, row, "pulse")
		require.NotContains(t, row, "echo")
		require.NotEqual(t, row[0], row[1])
		require.NotEqual(t, row[1], row[2])
	}
}

func TestChipExtraAttackDoesNotRepeatSkillDebuffsOrRageDrain(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	applyChipCombat(attacker, gachaGemBonus{"crit_extra": 30})
	skill := &GachaSkill{DotPct: .1, DotCap: 1, RageDrain: 20}
	attacker.activeSkill = skill
	defender.Rage = 80
	combat.chipExtra(attacker, defender, 30, 0)
	require.Equal(t, 80, defender.Rage)
	require.Zero(t, defender.DotT)
	require.Less(t, defender.HP, defender.MaxHP)
	require.Same(t, skill, attacker.activeSkill)
	require.False(t, attacker.chip.Derived)
	require.False(t, attacker.gem.Followup)
	combat.damageOptions(attacker, defender, .1, 0, false, 0, true, true)
	require.Equal(t, 60, defender.Rage)
	require.Positive(t, defender.DotT)
}

func TestChipBurnStrengthCapIncludesItsQualityMultiplier(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	applyChipCombat(attacker, gachaGemBonus{"burn": 190, "burn_power": 100})
	combat.chipAfterHit(attacker, defender, &GachaBattleTarget{Damage: 1}, true, false)
	require.Len(t, defender.gem.Burns, 1)
	require.Equal(t, 200, defender.gem.Burns[0].Damage)
}

func TestChipBurnHealingPenaltyAppliesToEquipmentRecovery(t *testing.T) {
	cases := []struct {
		name string
		heal func(*gachaCombat, *gachaCombatUnit)
	}{
		{"gem_regen", func(combat *gachaCombat, owner *gachaCombatUnit) {
			owner.gem.Bonus["regen"] = 10
			combat.gemRoundStart()
		}},
		{"chip_weak_heal", func(combat *gachaCombat, owner *gachaCombatUnit) {
			applyChipCombat(owner, gachaGemBonus{"weak_heal": 10})
			combat.chipRoundStart()
		}},
		{"curio_heal", func(combat *gachaCombat, owner *gachaCombatUnit) {
			combat.curioEffect(owner, GachaCurioEffect{Kind: "heal"}, 10)
		}},
		{"team_rescue", func(combat *gachaCombat, owner *gachaCombatUnit) {
			applyChipCombat(owner, gachaGemBonus{"team_low_rescue": 10})
			combat.chipCheckTeamRescue(owner)
		}},
	}
	for _, scenario := range cases {
		t.Run(scenario.name, func(t *testing.T) {
			combat, owner, _ := chipCombatFixture()
			owner.HP = 100
			owner.gemState().Burns = []gachaGemBurn{{TickEnd: true, Until: 5, HealBlock: 30}}
			scenario.heal(combat, owner)
			require.Equal(t, 170, owner.HP)
		})
	}
}

func TestEquipmentRecoveryReducesTheAmountBeforeClampingToMissingHealth(t *testing.T) {
	combat, owner, _ := chipCombatFixture()
	owner.HP, owner.DotT = 970, 2
	owner.gemState().Burns = []gachaGemBurn{{TickEnd: true, Until: 5, HealBlock: 30}}
	result := combat.curioEffect(owner, GachaCurioEffect{Kind: "heal"}, 10)
	require.Equal(t, 30, result[0].Heal)
	require.Equal(t, owner.MaxHP, owner.HP)
}

func TestChipBurnCapsLifestealReductionAtEightyPercent(t *testing.T) {
	combat, attacker, defender := chipCombatFixture()
	attacker.HP, attacker.lifeSteal = 100, .3
	attacker.gemState().Burns = []gachaGemBurn{{TickEnd: true, Until: 5, HealBlock: 100}}
	hit := combat.damageOptions(attacker, defender, 1, 0, false, 0, true, false)
	require.Positive(t, hit.Damage)
	require.Equal(t, 6, hit.SelfHeal)
	require.Equal(t, 106, attacker.HP)
}
