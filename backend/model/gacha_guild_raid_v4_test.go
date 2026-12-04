package model

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func guildRaidReviewWrite(t *testing.T, name string, value any) {
	t.Helper()
	if output := os.Getenv("GACHA_REVIEW_OUTPUT"); output != "" {
		require.NoError(t, os.MkdirAll(output, 0755))
		data, err := json.MarshalIndent(value, "", "  ")
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(filepath.Join(output, name), append(data, '\n'), 0644))
	}
}

func guildRaidReviewHashes(t *testing.T) map[string]string {
	t.Helper()
	hashes := map[string]string{}
	for _, name := range []string{"gacha_guild_progression.go", "gacha_modes.go", "gacha_game_battle.go", "gacha_guild_afflictions.go", "gacha_joinery.go", "gacha_guild_raid_v4_test.go", "catalogs/gacha_market.json", "catalogs/gacha_catalog.json", "catalogs/gacha_training.json", "catalogs/gacha_cultivation.json"} {
		data, err := os.ReadFile(name)
		require.NoError(t, err)
		hashes[name] = fmt.Sprintf("%x", sha256.Sum256(bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))))
	}
	return hashes
}

func TestGuildRaidV4Catalog(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	owner.XP = guildLevelXP[9]
	expected := [][4]int{
		{1, 1300000, 550, 80}, {6, 4900000, 1175, 120},
		{2, 8500000, 1800, 160}, {7, 25250000, 3400, 220},
		{3, 42000000, 5000, 280}, {8, 88500000, 7500, 365},
		{4, 135000000, 10000, 450}, {9, 247500000, 14000, 575},
		{5, 360000000, 18000, 700}, {10, 472500000, 22000, 825},
	}
	views := guildRaidViews(state, owner, now)
	require.Len(t, views, 10)
	type row struct {
		GachaGuildRaidView
		Attack       int  `json:"attack"`
		Defense      int  `json:"defense"`
		BaseHP       int  `json:"base_hp"`
		BaseAttack   int  `json:"base_attack"`
		BaseDefense  int  `json:"base_defense"`
		LegacyStage  bool `json:"legacy_stage"`
		ClearGuildXP int  `json:"clear_guild_xp"`
	}
	var catalog []row
	for index, values := range expected {
		stage, hp, attack, defense := values[0], values[1], values[2], values[3]
		rule, view := guildRaids[stage-1], views[index]
		require.Equal(t, stage, guildRaidOrder[index])
		require.Equal(t, index+1, rule.Level)
		require.Equal(t, index+1, view.RequiredLevel)
		require.Equal(t, stage, view.Stage)
		require.Equal(t, hp, rule.HP)
		require.Equal(t, attack, rule.Attack)
		require.Equal(t, defense, rule.Defense)
		require.Equal(t, hp, view.HP)
		require.True(t, view.Unlocked)
		if stage > 5 {
			require.Contains(t, view.Afflictions, "silence")
		} else {
			require.Empty(t, view.Afflictions, "published bosses must not gain new debuffs")
		}
		require.False(t, view.CanClaim)
		if stage <= 5 {
			old := guildRaidV3[stage-1]
			require.Equal(t, old.HP, hp)
			require.Equal(t, old.Attack, attack)
			require.Equal(t, old.Defense, defense)
			require.Equal(t, old.Coins, rule.Coins)
			require.Equal(t, old.Resources, rule.Resources)
			require.Equal(t, old.XP, rule.XP)
			require.Equal(t, old.Mechanic, rule.Mechanic)
			require.Equal(t, old.Description, rule.Description)
		}
		catalog = append(catalog, row{GachaGuildRaidView: view, Attack: attack, Defense: defense,
			BaseHP: hp, BaseAttack: attack, BaseDefense: defense,
			LegacyStage: stage <= 5, ClearGuildXP: rule.XP})
	}
	for level := 1; level <= 10; level++ {
		owner.XP = guildLevelXP[level-1]
		unlocked := 0
		for _, view := range guildRaidViews(state, owner, now) {
			if view.Unlocked {
				unlocked++
			}
		}
		require.Equal(t, level, unlocked, "every level adds exactly one independently selectable raid")
	}
	require.Positive(t, guildRaidTotalHP())
	require.Less(t, guildRaidTotalHP(), int(1<<53), "all shared HP remains exactly representable by browser numbers")
	require.True(t, validGuildRaidHP(owner))
	guildRaidReviewWrite(t, "guild-raid-v4-catalog.json", map[string]any{
		"raid_version": guildRaidVersion, "stage_order": guildRaidOrder, "stages": catalog,
		"attack_stamina": 10, "daily_attempts": 2, "weekly_attempts_per_member": 14,
		"weekly_reset":          "Asia/Shanghai Monday 00:00; every stage restores full HP",
		"participation_rewards": gachaMarket.Guild, "source_sha256": guildRaidReviewHashes(t),
	})
}

func TestGuildRaidV4MigrationPreservesEveryLegacyStageAndEntitlement(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	versions := map[int][]int{
		0: {24000}, 1: {24000, 60000, 120000},
		2: {300000, 900000, 2400000, 5000000, 9000000},
		3: {1300000, 8500000, 42000000, 135000000, 360000000},
	}
	for version, legacy := range versions {
		for active, hp := range legacy {
			t.Run(fmt.Sprintf("v%d/stage%d", version, active+1), func(t *testing.T) {
				state, owner := guildTestState(now)
				owner.RaidVersion, owner.RaidHP = version, nil
				owner.RaidCleared = (1 << active) - 1
				owner.BossHP, owner.BossMaxHP = hp/2+1, hp
				owner.TotalDamage, owner.MyDamage = 321, 123
				owner.RaidDamage = map[int]map[int]GachaGuildRaidContribution{
					active + 1: {2: {Name: "旧贡献", Damage: 123, Attempts: 2}},
				}
				state.Guild = owner
				progress := state.GuildProgress
				progress.Claims, progress.Coins, progress.Attempts = owner.RaidCleared, 777, 2
				progress.Participation[owner.Code] = (1 << len(legacy)) - 1
				progress.Bought["manual"] = 2
				expectedHP := int((int64(owner.BossHP)*int64(guildRaids[active].HP) + int64(hp) - 1) / int64(hp))
				beforeClaims, beforeParticipation := progress.Claims, progress.Participation[owner.Code]
				require.NoError(t, syncGachaGuildProgress(state, now))
				require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
				require.Equal(t, guildRaidVersion, owner.RaidVersion)
				require.Equal(t, expectedHP, owner.RaidHP[active+1])
				require.Equal(t, (1<<active)-1, owner.RaidCleared)
				require.Equal(t, 321, owner.TotalDamage)
				require.Equal(t, 123, owner.MyDamage)
				require.Equal(t, GachaGuildRaidContribution{Name: "旧贡献", Damage: 123, Attempts: 2}, owner.RaidDamage[active+1][2])
				require.Equal(t, beforeClaims, progress.Claims)
				require.Equal(t, beforeParticipation, progress.Participation[owner.Code])
				require.Equal(t, 777, progress.Coins)
				require.Equal(t, 2, progress.Attempts)
				require.Equal(t, 2, progress.Bought["manual"])
				for stage := 6; stage <= 10; stage++ {
					require.Equal(t, guildRaids[stage-1].HP, owner.RaidHP[stage])
					require.Zero(t, owner.RaidCleared&(1<<(stage-1)))
					require.Empty(t, owner.RaidDamage[stage])
					require.Zero(t, progress.Claims&(1<<(stage-1)))
					require.Zero(t, progress.Participation[owner.Code]&(1<<(stage-1)))
				}
				before, err := json.Marshal(owner)
				require.NoError(t, err)
				require.True(t, migrateGuildOwner(owner))
				after, err := json.Marshal(owner)
				require.NoError(t, err)
				require.JSONEq(t, string(before), string(after))
			})
		}
	}
	for _, remaining := range []int{1, 360000000} {
		_, owner := guildTestState(now)
		owner.RaidVersion, owner.RaidHP, owner.RaidCleared = 3, nil, 15
		owner.BossHP, owner.BossMaxHP = remaining, 360000000
		require.True(t, migrateGuildOwner(owner))
		require.Equal(t, remaining, owner.RaidHP[5], "a published v3 boss keeps its exact remaining HP")
	}
	_, completed := guildTestState(now)
	completed.RaidVersion, completed.RaidHP, completed.RaidCleared = 3, nil, 31
	completed.BossHP, completed.BossMaxHP, completed.TotalDamage = 0, 360000000, 546800000
	require.True(t, migrateGuildOwner(completed))
	require.Equal(t, 31, completed.RaidCleared)
	require.Equal(t, 5, guildActiveStage(completed), "old five-stage completion leaves the new level-2 raid available")
	require.Equal(t, 546800000, completed.TotalDamage)
	for stage := 1; stage <= 5; stage++ {
		require.Zero(t, completed.RaidHP[stage])
		require.Equal(t, guildRaids[stage+4].HP, completed.RaidHP[stage+5])
	}
}

func TestGuildRaidV4RejectsMalformedMigrationWithoutMutation(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	for name, mutate := range map[string]func(*GachaGuildState){
		"negative_hp":     func(g *GachaGuildState) { g.BossHP = -1 },
		"wrong_max":       func(g *GachaGuildState) { g.BossMaxHP++ },
		"nonprefix_mask":  func(g *GachaGuildState) { g.RaidCleared = 2 },
		"future_map":      func(g *GachaGuildState) { g.RaidHP = map[int]int{1: 123} },
		"too_much_damage": func(g *GachaGuildState) { g.TotalDamage = 546800001 },
		"new_stage_damage": func(g *GachaGuildState) {
			g.RaidDamage = map[int]map[int]GachaGuildRaidContribution{6: {2: {Name: "非法", Damage: 1, Attempts: 1}}}
		},
	} {
		t.Run(name, func(t *testing.T) {
			_, owner := guildTestState(now)
			owner.RaidVersion, owner.RaidHP = 3, nil
			owner.BossHP, owner.BossMaxHP = 650000, 1300000
			mutate(owner)
			before, err := json.Marshal(owner)
			require.NoError(t, err)
			require.False(t, migrateGuildOwner(owner))
			after, err := json.Marshal(owner)
			require.NoError(t, err)
			require.JSONEq(t, string(before), string(after))
		})
	}
	for name, mutate := range map[string]func(*GachaGuildState){
		"missing_hp":     func(g *GachaGuildState) { delete(g.RaidHP, 10) },
		"unknown_hp":     func(g *GachaGuildState) { g.RaidHP[11] = 1 },
		"unearned_clear": func(g *GachaGuildState) { g.RaidCleared = 1 },
		"unclaimed_dead": func(g *GachaGuildState) { g.RaidHP[10] = 0 },
		"too_high_hp":    func(g *GachaGuildState) { g.RaidHP[10]++ },
		"stale_scalar":   func(g *GachaGuildState) { g.BossHP-- },
	} {
		t.Run("v4/"+name, func(t *testing.T) {
			_, owner := guildTestState(now)
			mutate(owner)
			require.False(t, validGachaGuildOwner(owner, 1, owner.Code))
		})
	}
}

func TestGuildRaidV4SelectionDoesNotRequirePreviousClearAndKeepsIndependentHP(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	owner.XP = guildLevelXP[9]
	state.StaminaMax, state.StaminaTs = 120, now.UnixMilli()
	state.Captain = &GachaCaptain{Level: 30}
	for _, stage := range []int{10, 6} {
		owner.RaidHP[stage] = 1
		before := maps.Clone(owner.RaidHP)
		result := &GachaActionResult{}
		require.NoError(t, applyGuildRaidStage(state, owner, 2, &stage, result, now))
		require.Equal(t, stage, result.GuildBattle.Stage)
		require.Equal(t, 1, result.GuildBattle.Damage)
		require.True(t, result.GuildBattle.Cleared)
		require.Zero(t, owner.RaidHP[stage])
		for other, hp := range before {
			if other != stage {
				require.Equal(t, hp, owner.RaidHP[other], "one battle cannot damage another stage")
			}
		}
		require.Equal(t, 0, guildActiveStage(owner))
		require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
		require.NoError(t, applyGuildClaim(state, owner, &stage, &GachaActionResult{}, now))
		require.ErrorIs(t, applyGuildClaim(state, owner, &stage, &GachaActionResult{}, now), ErrGachaGuildLimit)
	}
	require.Equal(t, (1<<9)|(1<<5), owner.RaidCleared)
	require.Equal(t, owner.RaidCleared, state.GuildProgress.Claims)
	require.Equal(t, owner.RaidCleared, state.GuildProgress.Participation[owner.Code])
	require.Len(t, guildRaidRankingForStage(owner, 10).Entries, 1)
	require.Len(t, guildRaidRankingForStage(owner, 6).Entries, 1)
	require.Empty(t, guildRaidRankingForStage(owner, 1).Entries)
}

func TestGuildRaidV4LevelGatesUpgradeAndWeeklyReset(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	state.StaminaMax, state.StaminaTs = 120, now.UnixMilli()
	state.Captain = &GachaCaptain{Level: 30}
	owner.XP = guildLevelXP[1] - 1
	for _, stage := range []int{0, 6, 10, 11} {
		before, err := json.Marshal(owner)
		require.NoError(t, err)
		require.ErrorIs(t, applyGuildRaidStage(state, owner, 2, &stage, &GachaActionResult{}, now), ErrGachaGuildLimit)
		after, err := json.Marshal(owner)
		require.NoError(t, err)
		require.JSONEq(t, string(before), string(after))
		require.Zero(t, state.GuildProgress.Attempts)
	}
	owner.RaidHP[1] -= 100
	syncGuildRaidBoss(owner)
	beforeHP := maps.Clone(owner.RaidHP)
	require.NoError(t, guildAddProgress(state, owner, 1, 0, now))
	require.Equal(t, 2, guildLevel(owner))
	require.Equal(t, beforeHP, owner.RaidHP, "unlocking a new stage must not heal old progress")
	stage := 6
	require.NoError(t, applyGuildRaidStage(state, owner, 2, &stage, &GachaActionResult{}, now))
	require.Equal(t, beforeHP[1], owner.RaidHP[1])
	require.Less(t, owner.RaidHP[6], beforeHP[6])
	owner.RaidCleared |= 1
	owner.RaidHP[1] = 0
	syncGuildRaidBoss(owner)
	state.GuildProgress.Claims = 1
	state.GuildProgress.Participation[owner.Code] |= 1
	resetGuildBoss(owner, now.AddDate(0, 0, 7))
	require.NoError(t, syncGachaGuildProgress(state, now.AddDate(0, 0, 7)))
	require.Equal(t, newGuildRaidHP(0), owner.RaidHP)
	require.Empty(t, owner.RaidDamage)
	require.Zero(t, owner.RaidCleared)
	require.Zero(t, state.GuildProgress.Claims)
	require.Empty(t, state.GuildProgress.Participation)
	require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
}

func TestGuildRaidV4NewStageClaimCapacityFailureIsAtomic(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	stage := 6
	owner.RaidCleared, owner.RaidHP[stage] = 1<<(stage-1), 0
	syncGuildRaidBoss(owner)
	state.GuildProgress.Participation[owner.Code] = owner.RaidCleared
	state.Mats["training_ink"] = gachaMaxResource
	beforeMats := maps.Clone(state.Mats)
	require.ErrorIs(t, applyGuildClaim(state, owner, &stage, &GachaActionResult{}, now), ErrGachaCapacity)
	require.Equal(t, beforeMats, state.Mats)
	require.Zero(t, state.GuildProgress.Claims)
	require.Zero(t, state.GuildProgress.Coins)
	owner.XP = 0
	state.Mats["training_ink"] = 0
	require.NoError(t, applyGuildClaim(state, owner, &stage, &GachaActionResult{}, now), "earned rights survive a capacity-based level repair")
	require.Equal(t, 1<<(stage-1), state.GuildProgress.Claims)
}

// These fights are observations at full boss HP. The projections dedicate every
// guild attempt to ONE boss; they cannot be added together across all ten raids.
// A week resets HP, so a projection below one boss HP never proves a later clear.
func TestGuildRaidV4CombatMatrix(t *testing.T) {
	seeds, seedStart := 8, 7000
	for name, target := range map[string]*int{"GACHA_GUILD_RAID_SEEDS": &seeds, "GACHA_GUILD_RAID_SEED_OFFSET": &seedStart} {
		if raw := os.Getenv(name); raw != "" {
			value, err := strconv.Atoi(raw)
			require.NoError(t, err)
			*target = value
		}
	}
	require.GreaterOrEqual(t, seeds, 1)
	require.LessOrEqual(t, seeds, 128)
	require.GreaterOrEqual(t, seedStart, 0)
	require.LessOrEqual(t, seedStart, 100000)
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	type fight struct {
		Seed        int            `json:"seed"`
		Damage      int            `json:"damage"`
		Rounds      int            `json:"rounds"`
		Survivors   int            `json:"survivors"`
		Win         bool           `json:"win"`
		TimedOut    bool           `json:"timed_out"`
		BossFinalHP int            `json:"boss_final_hp"`
		MaxImpact   int            `json:"max_impact_damage"`
		Afflictions map[string]int `json:"affliction_snapshot_counts"`
	}
	type projection struct {
		GuildLevel                  int      `json:"guild_level"`
		Members                     int      `json:"members"`
		Unlocked                    bool     `json:"unlocked"`
		Attempts                    int      `json:"all_week_attempts_focused_on_this_boss"`
		MeanDamage                  float64  `json:"mean_damage_repeat_projection"`
		ObservedBestDamage          int      `json:"observed_best_repeat_projection"`
		MeanReachesBossHP           bool     `json:"mean_projection_reaches_boss_hp"`
		ObservedBestReachesBossHP   bool     `json:"observed_best_projection_reaches_boss_hp"`
		WeeksWithoutReset           *float64 `json:"equivalent_weeks_without_reset"`
		CannotAccumulateAcrossWeeks bool     `json:"cannot_accumulate_damage_across_weeks"`
	}
	type row struct {
		Stage       int          `json:"stage"`
		GuildLevel  int          `json:"required_guild_level"`
		Formation   string       `json:"formation"`
		CardLevel   int          `json:"card_and_captain_level"`
		Power       int          `json:"power"`
		BossHP      int          `json:"boss_hp"`
		BossAttack  int          `json:"boss_attack"`
		BossDefense int          `json:"boss_defense"`
		Fights      []fight      `json:"fights"`
		Weekly      []projection `json:"weekly_projections"`
	}
	var rows []row
	for _, formation := range highSeasReviewFormations {
		for _, level := range []int{50, 75, 100, 125, 150} {
			state := highSeasReviewPlayer(t, formation.team, level, level)
			power, err := GachaSquadPower(state)
			require.NoError(t, err)
			for _, stage := range guildRaidOrder {
				t.Run(fmt.Sprintf("%s/L%d/stage%d", formation.name, level, stage), func(t *testing.T) {
					_, owner := guildTestState(now)
					rule := guildRaids[stage-1]
					owner.XP = guildLevelXP[9]
					entry := row{Stage: stage, GuildLevel: rule.Level, Formation: formation.name, CardLevel: level,
						Power: power, BossHP: rule.HP, BossAttack: rule.Attack, BossDefense: rule.Defense}
					total, best := 0, 0
					for seed := range seeds {
						report, err := simulateGuildRaid(state, owner, stage-1, difficultyRNG(seedStart+seed))
						require.NoError(t, err)
						require.Len(t, report.Allies, 6)
						require.Len(t, report.Waves, 1)
						require.Len(t, report.Waves[0], 1)
						require.Equal(t, rule.HP, report.Waves[0][0].HP)
						require.LessOrEqual(t, report.Rounds, 20)
						require.GreaterOrEqual(t, report.AliveN, 0)
						require.LessOrEqual(t, report.AliveN, 6)
						result := fight{Seed: seedStart + seed, Damage: guildRaidDamage(report), Rounds: report.Rounds,
							Survivors: report.AliveN, Win: report.Win, TimedOut: report.TimedOut,
							BossFinalHP: rule.HP, Afflictions: map[string]int{}}
						maxHP := map[string]int{"e0": rule.HP}
						for _, unit := range report.Allies {
							maxHP[unit.UID] = unit.MaxHP
						}
						for _, event := range report.Events {
							for _, target := range event.Targets {
								require.GreaterOrEqual(t, target.Damage, 0)
								require.GreaterOrEqual(t, target.Heal, 0)
								require.GreaterOrEqual(t, target.Reflected, 0)
								result.MaxImpact = max(result.MaxImpact, target.Damage)
							}
							for _, unit := range event.Units {
								require.GreaterOrEqual(t, unit.HP, 0)
								require.LessOrEqual(t, unit.HP, maxHP[unit.UID])
								if unit.UID == "e0" {
									result.BossFinalHP = unit.HP
								} else {
									for effect, active := range map[string]bool{"silence": unit.SilenceT > 0, "armor_break": unit.DefBreakT > 0, "slow": unit.SlowT > 0, "venom": unit.DotT > 0} {
										if active {
											result.Afflictions[effect]++
										}
									}
								}
							}
						}
						require.Equal(t, rule.HP-result.BossFinalHP, result.Damage)
						require.Equal(t, result.Damage == rule.HP, result.Win)
						total += result.Damage
						best = max(best, result.Damage)
						entry.Fights = append(entry.Fights, result)
					}
					for guildLevel := 1; guildLevel <= 10; guildLevel++ {
						members := guildBaseCapacity + guildCapacityStep*(guildLevel-1)
						attempts := members * 14
						mean := float64(total) / float64(seeds) * float64(attempts)
						p := projection{GuildLevel: guildLevel, Members: members, Unlocked: guildLevel >= rule.Level,
							Attempts: attempts, MeanDamage: mean, ObservedBestDamage: best * attempts,
							MeanReachesBossHP: mean >= float64(rule.HP), ObservedBestReachesBossHP: best*attempts >= rule.HP,
							CannotAccumulateAcrossWeeks: true}
						if mean > 0 {
							weeks := float64(rule.HP) / mean
							p.WeeksWithoutReset = &weeks
						}
						entry.Weekly = append(entry.Weekly, p)
					}
					rows = append(rows, entry)
				})
			}
		}
	}
	require.Len(t, rows, 100)
	guildRaidReviewWrite(t, "guild-raid-matrix.json", rows)
	guildRaidReviewWrite(t, "guild-raid-metadata.json", map[string]any{
		"raid_version": guildRaidVersion, "seeds": seeds, "seed_start": seedStart, "groups": len(rows), "fights": len(rows) * seeds,
		"formations": highSeasReviewTeams(), "levels": []int{50, 75, 100, 125, 150}, "stage_order": guildRaidOrder,
		"training":            map[string]any{"stars": 7, "skill": "level-1", "break_grade": 4, "break_plus": 0, "effort_stage": 2, "effort_each_stat": 800, "weapon_level": 20, "other_gear_level": 15, "other_gear_star": 1},
		"source_sha256":       guildRaidReviewHashes(t),
		"projection_limit":    "Full-HP sampled fights repeated arithmetically, every weekly attempt allocated to one boss. These are not guaranteed bounds or ten simultaneous clears. Boss HP resets every week; equivalent weeks without reset are not a completion schedule.",
		"affliction_counts":   "Active status snapshots, not unique applications; player skills and original boss mechanics may also contribute.",
		"guild_debuff_branch": "Guild afflictions replace the old normal-attack venom/silence branch; fury, regrowth, barrier and reflection remain active.",
	})
}
