package model

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func guildAfflictionActions(events []GachaBattleEvent, uid string) []GachaBattleEvent {
	var actions []GachaBattleEvent
	for _, event := range events {
		if event.Kind == "action" && event.Src == uid {
			actions = append(actions, event)
		}
	}
	return actions
}

func guildAfflictionSnapshot(t *testing.T, event GachaBattleEvent, uid string) GachaBattleSnapshot {
	t.Helper()
	for _, snapshot := range event.Units {
		if snapshot.UID == uid {
			return snapshot
		}
	}
	t.Fatalf("event %d has no snapshot for %s", event.Seq, uid)
	return GachaBattleSnapshot{}
}

func TestGuildSilenceBlocksActiveSkillsRetainsRageAndExpires(t *testing.T) {
	for _, id := range []string{"c11", "xs039"} {
		t.Run(id, func(t *testing.T) {
			b, caster, _ := battleTestSkillCombat(gachaGirl(id))
			for _, ally := range b.allies {
				b.report.Allies = append(b.report.Allies, ally.GachaBattleUnit)
			}
			for _, wave := range b.waves {
				var units []GachaBattleUnit
				for _, enemy := range wave {
					units = append(units, enemy.GachaBattleUnit)
				}
				b.report.Waves = append(b.report.Waves, units)
			}
			b.initJoinery()
			caster.SilenceT = 2
			for remaining := 1; remaining >= 0; remaining-- {
				b.act(caster)
				event := b.report.Events[len(b.report.Events)-1]
				require.Equal(t, "action", event.Kind)
				assert.False(t, event.Skill, "silence blocks both rage and joinery active skills")
				assert.False(t, event.Skipped, "silence allows a normal attack")
				assert.Equal(t, b.formula.RageMax, caster.Rage, "silence cannot spend stored rage")
				assert.Equal(t, remaining, caster.SilenceT)
				for _, snapshot := range event.Units {
					if snapshot.UID == caster.UID {
						assert.Equal(t, remaining, snapshot.SilenceT)
					}
				}
			}
			start := len(b.report.Events)
			b.act(caster)
			found := false
			for _, event := range b.report.Events[start:] {
				if event.Kind == "action" && event.Src == caster.UID {
					found = true
					assert.True(t, event.Skill, "skills resume after the effect expires")
				}
			}
			require.True(t, found)
		})
	}
}

func TestGuildSilenceCanBeCleansedAndDoesNotPersistAfterAStunnedTurn(t *testing.T) {
	for _, joinery := range []bool{false, true} {
		b, healer, patient := battleTestSkillCombat(gachaGirl("c13"))
		if joinery {
			patient.Joinery = &GachaJoineryState{}
		}
		patient.SilenceT = 1
		b.support(healer, patient, GachaSkill{Cleanse: 1})
		assert.Zero(t, patient.SilenceT)
	}
	b, _, patient := battleTestSkillCombat(gachaGirl("c13"))
	patient.Joinery = &GachaJoineryState{Confused: 1, HealBlock: 1}
	patient.SilenceT = 1
	b.joineryCleanse(patient, 1)
	assert.Zero(t, patient.Joinery.Confused, "existing hard-control cleanse priority is retained")
	assert.Equal(t, 1, patient.SilenceT)
	b.joineryCleanse(patient, 1)
	assert.Zero(t, patient.Joinery.HealBlock, "existing heavy-wound cleanse priority is retained")
	assert.Equal(t, 1, patient.SilenceT)
	b.joineryCleanse(patient, 1)
	assert.Zero(t, patient.SilenceT)
	b, caster, _ := battleTestSkillCombat(gachaGirl("c11"))
	caster.SilenceT, caster.StunT = 1, 1
	b.act(caster)
	require.True(t, b.report.Events[0].Skipped)
	assert.Zero(t, caster.SilenceT)
	b.act(caster)
	assert.True(t, b.report.Events[len(b.report.Events)-1].Skill)
}

func TestGuildAfflictionsUseRealCombatStatusesAndRespectContext(t *testing.T) {
	b, target, _ := battleTestSkillCombat(gachaGirl("c11"))
	boss := b.waves[0][0]
	boss.Boss, boss.EHR = true, 200
	b.guildAfflictions = []string{"silence", "armor_break", "slow", "venom"}
	b.applyGuildAfflictions(boss, target)
	assert.Equal(t, 1, target.SilenceT)
	assert.Equal(t, 30, target.DefBreak)
	assert.Equal(t, 2, target.DefBreakT)
	assert.Equal(t, 20, target.Slow)
	assert.Equal(t, 2, target.SlowT)
	assert.Equal(t, 21, target.Dot, "venom is capped to 35% of the boss's 60 attack")
	assert.Equal(t, 2, target.DotT)
	before := target.HP
	b.act(target)
	assert.Less(t, target.HP, before, "the applied damage-over-time is resolved on action")
	assert.Equal(t, 1, target.DotT)
	assert.Equal(t, 1, target.DefBreakT)
	assert.Equal(t, 1, target.SlowT)

	for _, mode := range []string{"pvp", "ordinary_enemy", "dead_target", "dead_source", "story", "invulnerable"} {
		t.Run(mode, func(t *testing.T) {
			combat, ally, _ := battleTestSkillCombat(gachaGirl("c11"))
			source := combat.waves[0][0]
			source.Boss = true
			combat.guildAfflictions = []string{"silence"}
			switch mode {
			case "pvp":
				combat.pvp = true
			case "ordinary_enemy":
				source.Boss = false
			case "dead_target":
				ally.HP, ally.Alive = 0, false
			case "dead_source":
				source.HP, source.Alive = 0, false
			case "story":
				combat.guildAfflictions = nil
			case "invulnerable":
				ally.Joinery = &GachaJoineryState{Invulnerable: 1}
			}
			combat.applyGuildAfflictions(source, ally)
			assert.Zero(t, ally.SilenceT)
			assert.Equal(t, battleTestRNG().Uint64(), combat.rng.Uint64(), "unrelated modes must retain their random sequence")
		})
	}
}

func TestGuildAfflictionsRealAttackDoesNotStackLegacyVenomOrRageDrain(t *testing.T) {
	for _, mechanic := range []string{"venom", "silence"} {
		t.Run(mechanic, func(t *testing.T) {
			b, target, _ := battleTestSkillCombat(gachaGirl("c11"))
			boss := b.waves[0][0]
			boss.Boss, boss.EHR = true, 200
			b.mechanic, b.rounds = mechanic, 2
			b.guildAfflictions = []string{"silence", "venom"}
			beforeHP, beforeRage := target.HP, target.Rage
			b.act(boss)
			actions := guildAfflictionActions(b.report.Events, boss.UID)
			require.Len(t, actions, 1)
			require.Len(t, actions[0].Targets, 1)
			hit := actions[0].Targets[0]
			require.Equal(t, target.UID, hit.UID)
			require.Positive(t, hit.Damage)
			require.Equal(t, beforeHP-hit.Damage, target.HP)
			require.Equal(t, beforeRage, target.Rage, "guild silence blocks the next skill instead of also applying the legacy 15-rage drain")
			require.Zero(t, hit.RageDelta)
			require.Equal(t, 1, target.SilenceT)
			require.Equal(t, 21, target.Dot, "the new 35% attack cap must not be overwritten by the old 75% venom cap")
			require.Equal(t, 2, target.DotT)
			snapshot := guildAfflictionSnapshot(t, actions[0], target.UID)
			require.Equal(t, 1, snapshot.SilenceT)
			require.Equal(t, 21, snapshot.Dot)
			require.Equal(t, 2, snapshot.DotT)
			require.Equal(t, beforeRage, snapshot.Rage)
			// One critical-hit roll and exactly one roll per configured ailment:
			// old venom must not consume another roll even when it would miss.
			expected := battleTestRNG()
			for range 3 {
				expected.Float64()
			}
			require.Equal(t, expected.Uint64(), b.rng.Uint64())
		})
	}
	t.Run("story_silence_retains_its_existing_rage_drain", func(t *testing.T) {
		b, target, _ := battleTestSkillCombat(gachaGirl("c11"))
		boss := b.waves[0][0]
		boss.Boss = true
		b.mechanic, b.rounds = "silence", 2
		b.act(boss)
		actions := guildAfflictionActions(b.report.Events, boss.UID)
		require.Len(t, actions, 1)
		require.Len(t, actions[0].Targets, 1)
		require.Equal(t, -15, actions[0].Targets[0].RageDelta)
		require.Equal(t, b.formula.RageMax-15, target.Rage)
		require.Zero(t, target.SilenceT)
		require.Zero(t, target.DotT)
	})
}

func TestGuildSilenceLegacySnapshotsRemainCompatible(t *testing.T) {
	var old GachaBattleSnapshot
	require.NoError(t, json.Unmarshal([]byte(`{"uid":"a0","hp":10,"rage":100,"alive":true}`), &old))
	assert.Zero(t, old.SilenceT)
	raw, err := json.Marshal(old)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "silenceT")
	old.SilenceT = 1
	raw, err = json.Marshal(old)
	require.NoError(t, err)
	assert.Contains(t, string(raw), `"silenceT":1`)
}

func TestGuildMechanicBudgetsDoNotScaleWithSharedBossHealth(t *testing.T) {
	for _, guild := range []bool{false, true} {
		t.Run(map[bool]string{false: "story_unchanged", true: "guild_capped"}[guild], func(t *testing.T) {
			for _, poisoned := range []bool{false, true} {
				b, _, _ := battleTestSkillCombat(gachaGirl("c11"))
				boss := b.waves[0][0]
				b.mechanic, b.rounds = "regrowth", 3
				boss.HP, boss.MaxHP, boss.Atk = 100000, 1000000, 100
				if guild {
					b.guildAfflictions = []string{"silence"}
				}
				want := 80000
				if guild {
					want = 200
				}
				if poisoned {
					boss.Dot, boss.DotT = 1, 2
					want /= 4
				}
				b.act(boss)
				healed := 0
				for _, event := range b.report.Events {
					if event.Kind == "aura" && event.SkillName == "复苏" {
						for _, target := range event.Targets {
							healed += target.Heal
						}
					}
				}
				require.Equal(t, want, healed, "shared million-HP raid healing must have a per-action combat budget")
			}

			b, _, _ := battleTestSkillCombat(gachaGirl("c11"))
			boss := b.waves[0][0]
			b.mechanic, b.rounds = "barrier", 3
			boss.HP, boss.MaxHP, boss.Atk = 1000000, 1000000, 100
			if guild {
				b.guildAfflictions = []string{"silence"}
			}
			b.act(boss)
			wantShield := 120000
			if guild {
				wantShield = 800
			}
			require.Equal(t, wantShield, boss.Shield)
			if guild {
				b.rounds = 6
				b.act(boss)
				require.Equal(t, wantShield, boss.Shield, "unconsumed guild shields cannot grow past the same total cap")
			}

			b, attacker, _ := battleTestSkillCombat(gachaGirl("c11"))
			boss = b.waves[0][0]
			b.mechanic = "reflection"
			boss.HP, boss.MaxHP = 1000000, 1000000
			if guild {
				b.guildAfflictions = []string{"silence"}
			}
			hit := b.damageOptions(attacker, boss, 1, 0, false, 100000, true, false)
			require.Greater(t, hit.Damage*12/100, attacker.MaxHP*6/100)
			if guild {
				require.Equal(t, attacker.MaxHP*6/100, hit.Reflected)
				require.True(t, attacker.Alive, "one large hit must not reflect the entire attacker's life in guild raids")
			} else {
				require.Equal(t, 7000, hit.Reflected, "story reflection keeps its existing uncapped behavior")
			}
		})
	}
}

func TestGuildSilenceBlocksJoinerySmallSkillWithoutSpendingPeg(t *testing.T) {
	b, caster := joineryBattle(t)
	caster.Rage, caster.SilenceT = 0, 1
	require.Equal(t, 2, caster.Joinery.Peg)
	b.act(caster)
	actions := guildAfflictionActions(b.report.Events, caster.UID)
	require.Len(t, actions, 1)
	require.False(t, actions[0].Skill)
	require.Equal(t, "normal", actions[0].SkillKey)
	require.Equal(t, 35, caster.Rage)
	require.Equal(t, 3, caster.Joinery.Peg, "silence blocks spending a peg, while the completed normal attack still restores one")
	require.Zero(t, caster.Joinery.Cooldown, "a blocked small skill must not start its cooldown")
	require.Zero(t, caster.SilenceT)
	require.Zero(t, guildAfflictionSnapshot(t, actions[0], caster.UID).SilenceT)
	for _, foe := range b.waves[0] {
		require.Empty(t, foe.Joinery.Pulses, "the silenced normal attack cannot plant an active-skill pulse")
	}

	// Rage is still below the ultimate threshold: this must exercise the
	// peg-funded small skill, not merely the already-covered rage ultimate.
	b.act(caster)
	actions = guildAfflictionActions(b.report.Events, caster.UID)
	require.Len(t, actions, 2)
	require.True(t, actions[1].Skill)
	require.Equal(t, "skill", actions[1].SkillKey)
	require.Equal(t, "cut", actions[1].Variant)
	require.Equal(t, 35, caster.Rage)
	require.Equal(t, 2, caster.Joinery.Peg)
	require.Equal(t, 2, caster.Joinery.Cooldown)
	require.Len(t, b.waves[0][0].Joinery.Pulses, 1)
}

func TestGuildSilenceMixedCleanseRetainsHardControlPriorityAndNextAction(t *testing.T) {
	b, healer := joineryBattle(t)
	patient := b.allies[1]
	patient.girl, patient.GirlID = gachaGirl("c11"), "c11"
	patient.Rage = b.formula.RageMax
	patient.StunT, patient.Joinery.Confused, patient.Joinery.HealBlock = 1, 1, 1
	patient.SilenceT, patient.Dot, patient.DotT = 1, 50, 2
	b.support(healer, patient, GachaSkill{Cleanse: 1})
	require.Zero(t, patient.StunT)
	require.Equal(t, 1, patient.Joinery.Confused)
	require.Equal(t, 1, patient.Joinery.HealBlock)
	require.Equal(t, 1, patient.SilenceT)
	b.support(healer, patient, GachaSkill{Cleanse: 2})
	require.Zero(t, patient.Joinery.Confused)
	require.Zero(t, patient.Joinery.HealBlock)
	require.Equal(t, 1, patient.SilenceT, "the three higher-priority ailments consume exactly three cleanses")
	require.Equal(t, 2, patient.DotT)

	b.act(patient)
	actions := guildAfflictionActions(b.report.Events, patient.UID)
	require.Len(t, actions, 1)
	require.False(t, actions[0].Skipped, "cleansed hard control must no longer skip the patient's action")
	require.False(t, actions[0].Skill, "remaining silence still forces a normal attack")
	require.Equal(t, b.formula.RageMax, patient.Rage)
	require.Zero(t, patient.SilenceT)
	snapshot := guildAfflictionSnapshot(t, actions[0], patient.UID)
	require.Zero(t, snapshot.SilenceT)
	require.Zero(t, snapshot.Joinery.Confused)
	require.Equal(t, 1, snapshot.DotT, "cleansing control must not silently remove the remaining damage-over-time")
	b.act(patient)
	actions = guildAfflictionActions(b.report.Events, patient.UID)
	require.Len(t, actions, 2)
	require.True(t, actions[1].Skill)
}

func TestGuildSilenceExpiresBeforeAnExtraActionInTheSameRound(t *testing.T) {
	for _, id := range []string{"c11", "xs039"} {
		t.Run(id, func(t *testing.T) {
			b, caster, _ := battleTestSkillCombat(gachaGirl(id))
			for index, ally := range b.allies {
				ally.Slot = index
				b.report.Allies = append(b.report.Allies, ally.GachaBattleUnit)
			}
			b.report.Waves = make([][]GachaBattleUnit, len(b.waves))
			for wave, units := range b.waves {
				for index, enemy := range units {
					enemy.Slot = index
					b.report.Waves[wave] = append(b.report.Waves[wave], enemy.GachaBattleUnit)
				}
			}
			caster.SilenceT, caster.Extra, caster.Spd = 1, true, 200
			b.roundLimit = 1
			report, err := b.run(1)
			require.NoError(t, err)
			actions := guildAfflictionActions(report.Events, caster.UID)
			require.Len(t, actions, 2, "the real battle scheduler must execute the granted extra action exactly once")
			require.Equal(t, 1, actions[0].Round)
			require.Equal(t, actions[0].Round, actions[1].Round)
			require.False(t, actions[0].Skill)
			require.True(t, actions[1].Skill, "one-action silence cannot extend over the subsequent extra action")
			first := guildAfflictionSnapshot(t, actions[0], caster.UID)
			second := guildAfflictionSnapshot(t, actions[1], caster.UID)
			require.Equal(t, b.formula.RageMax, first.Rage)
			require.Zero(t, first.SilenceT)
			require.True(t, first.Extra)
			require.Zero(t, second.SilenceT)
			require.False(t, second.Extra)
			require.Zero(t, second.Rage, "the released active skill spends the saved rage once")
			if id == "xs039" {
				require.Equal(t, "xs039-skill-2", actions[1].SkillKey)
				require.Equal(t, "field", actions[1].Variant)
			}
		})
	}
}

func TestGuildSilenceAndLethalDamageOverTimeNeverCreateADeadAction(t *testing.T) {
	t.Run("unprotected_unit_dies_without_using_its_extra_action_or_rage", func(t *testing.T) {
		b, caster, _ := battleTestSkillCombat(gachaGirl("c11"))
		caster.HP, caster.Dot, caster.DotT, caster.SilenceT, caster.Extra = 1, 10, 2, 1, true
		enemyHP := b.waves[0][0].HP
		b.act(caster)
		require.False(t, caster.Alive)
		require.Zero(t, caster.HP)
		require.Empty(t, guildAfflictionActions(b.report.Events, caster.UID))
		require.Equal(t, b.formula.RageMax, caster.Rage)
		require.Equal(t, enemyHP, b.waves[0][0].HP)
		require.Len(t, b.report.Events, 1)
		require.Equal(t, "ailment", b.report.Events[0].Kind)
		require.False(t, guildAfflictionSnapshot(t, b.report.Events[0], caster.UID).Alive)
		b.act(caster)
		require.Len(t, b.report.Events, 1, "a second action call for the dead unit cannot emit an attack")
	})
	t.Run("lethal_rescue_cleanses_silence_and_dot_before_the_action", func(t *testing.T) {
		b, owner := joineryBattle(t)
		patient := b.allies[1]
		require.NotNil(t, patient.Joinery.Mark)
		patient.girl, patient.GirlID = gachaGirl("c11"), "c11"
		patient.HP, patient.Rage, patient.Dot, patient.DotT, patient.SilenceT = 1, 100, 10, 2, 1
		owner.SilenceT = 1
		b.act(patient)
		require.True(t, patient.Alive)
		require.Equal(t, 4000, patient.HP)
		require.True(t, patient.Joinery.RescueUsed)
		require.Nil(t, patient.Joinery.Mark)
		require.Equal(t, 1, owner.Joinery.Peg, "silence does not disable the owner's passive lethal protection")
		require.Equal(t, 1, owner.SilenceT, "another unit's action cannot consume the owner's silence duration")
		require.Zero(t, patient.SilenceT)
		require.Zero(t, patient.Dot)
		require.Zero(t, patient.DotT, "post-rescue ticking must not turn a cleansed DoT timer into -1")
		actions := guildAfflictionActions(b.report.Events, patient.UID)
		require.Len(t, actions, 1)
		require.True(t, actions[0].Skill, "the rescued, cleansed patient can spend its preserved rage")
		rescues := 0
		for _, event := range b.report.Events {
			snapshot := guildAfflictionSnapshot(t, event, patient.UID)
			require.True(t, snapshot.Alive)
			require.GreaterOrEqual(t, snapshot.DotT, 0)
			require.Zero(t, snapshot.SilenceT)
			for _, target := range event.Targets {
				if target.UID == patient.UID && target.Rescued {
					rescues++
				}
			}
		}
		require.Equal(t, 1, rescues, "the authoritative report contains one finite lethal rescue")
	})
}
