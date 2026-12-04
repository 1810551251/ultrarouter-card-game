package model

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// This is a deterministic combat-budget harness. It uses the production combat
// engine, net-damage clamp and contribution recorder, carrying shared HP after
// each real fight. It deliberately holds guild XP/level fixed for the week; the
// database action tests separately cover transactions, rewards and daily resets.
func TestGuildRaidV4WeeklyCooperationMatrix(t *testing.T) {
	if os.Getenv("GACHA_GUILD_WEEKLY_COOP") != "1" {
		t.Skip("opt-in continuous guild cooperation review")
	}
	seeds, seedStart := 2, 12000
	for name, target := range map[string]*int{"GACHA_GUILD_WEEKLY_SEEDS": &seeds, "GACHA_GUILD_WEEKLY_SEED_OFFSET": &seedStart} {
		if raw := os.Getenv(name); raw != "" {
			value, err := strconv.Atoi(raw)
			require.NoError(t, err)
			*target = value
		}
	}
	require.GreaterOrEqual(t, seeds, 1)
	require.LessOrEqual(t, seeds, 16)
	require.GreaterOrEqual(t, seedStart, 0)
	require.LessOrEqual(t, seedStart, 100000)
	levels := []int{50, 60, 70, 80, 90, 100, 110, 125, 140, 150}
	bands := []string{"mature", "max_investment"}
	modes := []string{"focused_current", "all_unlocked"}
	type attack struct {
		Sequence  int    `json:"sequence"`
		Day       int    `json:"day"`
		UserID    int    `json:"user_id"`
		Formation string `json:"formation"`
		Stage     int    `json:"stage"`
		Seed      int    `json:"seed"`
		BeforeHP  int    `json:"before_hp"`
		Damage    int    `json:"net_damage"`
		AfterHP   int    `json:"after_hp"`
		Rounds    int    `json:"rounds"`
		Survivors int    `json:"survivors"`
		TimedOut  bool   `json:"timed_out"`
		Cleared   bool   `json:"cleared"`
	}
	type boss struct {
		Stage       int `json:"stage"`
		GuildLevel  int `json:"required_guild_level"`
		InitialHP   int `json:"initial_hp"`
		RemainingHP int `json:"remaining_hp"`
		Damage      int `json:"net_damage"`
		Attempts    int `json:"attempts"`
		FinishDay   int `json:"finish_day"`
		FinishAt    int `json:"finish_at_attempt"`
	}
	type member struct {
		UserID      int    `json:"user_id"`
		Active      bool   `json:"active"`
		Formation   string `json:"formation,omitempty"`
		Attempts    int    `json:"attempts"`
		Damage      int    `json:"net_damage"`
		DailyCounts [7]int `json:"daily_counts"`
	}
	type row struct {
		GuildLevel    int      `json:"guild_level"`
		CardLevel     int      `json:"card_and_captain_level"`
		Capacity      int      `json:"capacity"`
		ActiveMembers int      `json:"active_members"`
		Band          string   `json:"investment_band"`
		Mode          string   `json:"mode"`
		WeekSample    int      `json:"week_sample"`
		Budget        int      `json:"attempt_budget"`
		Used          int      `json:"attempts_used"`
		Unused        int      `json:"unused_attempts"`
		InitialHP     int      `json:"initial_selected_hp"`
		RemainingHP   int      `json:"remaining_selected_hp"`
		Damage        int      `json:"net_damage"`
		Cleared       int      `json:"bosses_cleared"`
		Complete      bool     `json:"all_selected_cleared"`
		FinishDay     int      `json:"finish_day"`
		Bosses        []boss   `json:"bosses"`
		Members       []member `json:"members"`
		Attacks       []attack `json:"attacks"`
	}
	fixtures := map[string]*GachaGameState{}
	for _, band := range bands {
		for _, level := range levels {
			for _, formation := range highSeasReviewFormations {
				key := fmt.Sprintf("%s/L%d/%s", formation.name, level, band)
				fixtures[key] = guildTrainedReviewPlayer(t, formation.team, level, band)
			}
		}
	}
	before, err := json.Marshal(fixtures)
	require.NoError(t, err)
	var rows []row
	totalFights := 0
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	for bandIndex, band := range bands {
		for modeIndex, mode := range modes {
			for levelIndex, cardLevel := range levels {
				guildLevel := levelIndex + 1
				for sample := range seeds {
					t.Run(fmt.Sprintf("%s/%s/guild%d/week%d", band, mode, guildLevel, sample), func(t *testing.T) {
						_, owner := guildTestState(now)
						owner.XP = guildLevelXP[levelIndex]
						owner.GrowthVersion = guildGrowthVersion
						capacity := guildCapacity(owner)
						active := capacity * 7 / 10
						require.LessOrEqual(t, active*10, capacity*7, "floor attendance must never exceed 70 percent")
						entry := row{GuildLevel: guildLevel, CardLevel: cardLevel, Capacity: capacity, ActiveMembers: active,
							Band: band, Mode: mode, WeekSample: sample, Budget: active * 14, Members: make([]member, capacity)}
						owner.Members = nil
						for user := 1; user <= capacity; user++ {
							role := "member"
							if user == 1 {
								role = "leader"
							}
							owner.Members = append(owner.Members, GachaGuildMember{UserID: user, Name: fmt.Sprintf("review-%d", user), Role: role})
							entry.Members[user-1] = member{UserID: user, Active: user <= active}
							if user <= active {
								entry.Members[user-1].Formation = highSeasReviewFormations[(user-1)%len(highSeasReviewFormations)].name
							}
						}
						selected := slices.Clone(guildRaidOrder[:guildLevel])
						if mode == "focused_current" {
							selected = []int{guildRaidOrder[levelIndex]}
						}
						bossIndex := map[int]int{}
						for _, stage := range selected {
							rule := guildRaids[stage-1]
							bossIndex[stage] = len(entry.Bosses)
							entry.Bosses = append(entry.Bosses, boss{Stage: stage, GuildLevel: rule.Level, InitialHP: rule.HP, RemainingHP: rule.HP})
							entry.InitialHP += rule.HP
						}
						require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
						current := 0
						for day := 1; day <= 7 && current < len(selected); day++ {
							for round := 0; round < 2 && current < len(selected); round++ {
								for user := 1; user <= active && current < len(selected); user++ {
									stage := selected[current]
									contributor := &entry.Members[user-1]
									require.Less(t, contributor.DailyCounts[day-1], 2)
									require.Less(t, contributor.Attempts, 14)
									key := fmt.Sprintf("%s/L%d/%s", contributor.Formation, cardLevel, band)
									state := fixtures[key]
									hp := owner.RaidHP[stage]
									sequence := len(entry.Attacks) + 1
									seed := seedStart + (((bandIndex*len(modes)+modeIndex)*len(levels)+levelIndex)*seeds+sample)*1000 + sequence
									report, err := simulateGuildRaid(state, owner, stage-1, difficultyRNG(seed))
									require.NoError(t, err)
									require.Equal(t, hp, report.Waves[0][0].HP, "every fight starts with the prior stored shared HP")
									require.Equal(t, guildRaids[stage-1].HP, report.Waves[0][0].MaxHP)
									require.Len(t, report.Allies, 6)
									require.LessOrEqual(t, report.Rounds, 20)
									damage := guildRaidDamage(report)
									require.GreaterOrEqual(t, damage, 0)
									require.LessOrEqual(t, damage, hp)
									require.NoError(t, recordGuildRaidContribution(owner, stage, user, damage))
									// Same persisted HP/clear-bit update as applyGuildRaidStage:
									// healing inside a fight cannot heal the stored shared HP.
									owner.RaidHP[stage] -= damage
									owner.TotalDamage += damage
									cleared := owner.RaidHP[stage] == 0
									if cleared {
										owner.RaidCleared |= 1 << (stage - 1)
									}
									syncGuildRaidBoss(owner)
									require.Equal(t, cleared, report.Win)
									contributor.Attempts++
									contributor.DailyCounts[day-1]++
									contributor.Damage += damage
									b := &entry.Bosses[bossIndex[stage]]
									b.Attempts++
									b.Damage += damage
									b.RemainingHP = owner.RaidHP[stage]
									if cleared {
										b.FinishDay, b.FinishAt = day, sequence
										entry.Cleared++
										current++
									}
									entry.Attacks = append(entry.Attacks, attack{Sequence: sequence, Day: day, UserID: user,
										Formation: contributor.Formation, Stage: stage, Seed: seed, BeforeHP: hp, Damage: damage,
										AfterHP: owner.RaidHP[stage], Rounds: report.Rounds, Survivors: report.AliveN, TimedOut: report.TimedOut, Cleared: cleared})
									if current == len(selected) {
										entry.FinishDay = day
									}
								}
							}
						}
						entry.Used = len(entry.Attacks)
						entry.Unused = entry.Budget - entry.Used
						entry.Damage = owner.TotalDamage
						entry.Complete = current == len(selected)
						memberDamage, memberAttempts := 0, 0
						for _, member := range entry.Members {
							require.LessOrEqual(t, member.Attempts, 14)
							dailyAttempts := 0
							for _, count := range member.DailyCounts {
								require.LessOrEqual(t, count, 2)
								dailyAttempts += count
							}
							require.Equal(t, member.Attempts, dailyAttempts)
							if !member.Active {
								require.Zero(t, member.Attempts)
								require.Zero(t, member.Damage)
							}
							memberDamage += member.Damage
							memberAttempts += member.Attempts
						}
						bossDamage, bossAttempts := 0, 0
						for _, boss := range entry.Bosses {
							require.Equal(t, boss.InitialHP, boss.RemainingHP+boss.Damage)
							stageDamage, stageAttempts := 0, 0
							for _, contribution := range owner.RaidDamage[boss.Stage] {
								stageDamage += contribution.Damage
								stageAttempts += contribution.Attempts
							}
							require.Equal(t, boss.Damage, stageDamage)
							require.Equal(t, boss.Attempts, stageAttempts)
							bossDamage += boss.Damage
							bossAttempts += boss.Attempts
							entry.RemainingHP += boss.RemainingHP
						}
						require.Equal(t, entry.Damage, memberDamage)
						require.Equal(t, entry.Damage, bossDamage)
						require.Equal(t, entry.Used, memberAttempts)
						require.Equal(t, entry.Used, bossAttempts)
						require.Equal(t, entry.InitialHP, entry.Damage+entry.RemainingHP)
						require.GreaterOrEqual(t, entry.Unused, 0)
						require.Equal(t, guildLevelXP[levelIndex], owner.XP, "weekly combat review holds the guild-level snapshot fixed")
						require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
						if !entry.Complete {
							require.Equal(t, entry.Budget, entry.Used)
						}
						totalFights += entry.Used
						rows = append(rows, entry)
						t.Logf("guild=%d band=%s mode=%s active=%d/%d week=%d clear=%d/%d attempts=%d/%d finish_day=%d remaining_hp=%d",
							guildLevel, band, mode, active, capacity, sample, entry.Cleared, len(selected), entry.Used, entry.Budget, entry.FinishDay, entry.RemainingHP)
					})
				}
			}
		}
	}
	after, err := json.Marshal(fixtures)
	require.NoError(t, err)
	require.Equal(t, sha256.Sum256(before), sha256.Sum256(after), "the engine must not mutate shared immutable player fixtures")
	require.Len(t, rows, len(bands)*len(modes)*len(levels)*seeds)
	hashes := guildTrainedReviewHashes(t)
	source, err := os.ReadFile("gacha_guild_weekly_cooperation_test.go")
	require.NoError(t, err)
	hashes["gacha_guild_weekly_cooperation_test.go"] = fmt.Sprintf("%x", sha256.Sum256(bytes.ReplaceAll(source, []byte("\r\n"), []byte("\n"))))
	guildRaidReviewWrite(t, "guild-weekly-cooperation.json", map[string]any{
		"rows": rows, "groups": len(rows), "fights": totalFights, "weeks_per_scenario": seeds, "seed_start": seedStart,
		"levels_by_guild_level": levels, "formations": highSeasReviewTeams(), "runtime_rules": guildRaids, "source_sha256": hashes,
		"policy": "Full roster at each fixed guild level; floor(capacity*0.70) active members with two daily attacks for seven days. Each active member owns one fixed, legal six-card formation, alternating roster IDs between the two formations. Boss HP and contributions persist after every real seeded fight; allies reset for each fresh attack. Focused mode attacks only the newly unlocked boss, all_unlocked shares the same weekly attempt budget across every unlocked boss in unlock order. No weekly XP growth, resource affordability, rewards, claims or DB transactions are modeled here. The combat and contribution rules are production functions, with production net-damage clamping; weekly participation cannot accumulate beyond this week.",
	})
	guildRaidReviewWrite(t, "guild-weekly-fixtures.json", fixtures)
}
