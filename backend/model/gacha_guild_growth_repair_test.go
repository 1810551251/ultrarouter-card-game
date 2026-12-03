package model

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGuildLegacyMaximumRepairCoversEveryCapacityBoundary(t *testing.T) {
	now := time.Date(2026, 12, 2, 10, 0, 0, 0, gameZone)
	for _, version := range []int{0, 2} {
		for members := 1; members <= 55; members++ {
			t.Run(fmt.Sprintf("version_%d_members_%d", version, members), func(t *testing.T) {
				_, owner := guildTestState(now)
				owner.Members = nil
				for id := 1; id <= members; id++ {
					owner.Members = append(owner.Members, GachaGuildMember{UserID: id, Name: fmt.Sprint(id)})
				}
				owner.GrowthVersion, owner.XP = version, 260000
				if version == 0 {
					owner.XP = 3000
				}
				originalXP := owner.XP
				expected := 1
				for 10+5*(expected-1) < members {
					expected++
				}
				require.Equal(t, expected, guildLevel(owner))
				require.Equal(t, version, owner.GrowthVersion, "read-only capacity projection must not mutate source")
				require.Nil(t, owner.GrowthRepair)
				require.True(t, validGachaGuildOwner(owner, 1, owner.Code))
				require.True(t, migrateGuildOwner(owner))
				require.Equal(t, expected, guildLevel(owner))
				require.Equal(t, guildLevelXP[expected-1], owner.XP)
				require.Equal(t, guildGrowthVersion, owner.GrowthVersion)
				require.Equal(t, &GachaGuildGrowthRepair{Version: guildGrowthVersion, PreviousVersion: version, PreviousXP: originalXP, Members: members, XP: owner.XP, Reason: guildGrowthRepairReason}, owner.GrowthRepair)
				before := *owner
				require.True(t, migrateGuildOwner(owner))
				require.Equal(t, before, *owner)
			})
		}
	}
}

func TestGuildGrowthRepairNeverRebasesAfterProgressOrDeparture(t *testing.T) {
	now := time.Date(2026, 12, 2, 10, 0, 0, 0, gameZone)
	state, owner := guildTestState(now)
	owner.GrowthVersion, owner.XP = 2, 260000
	for id := 3; id <= 18; id++ {
		owner.Members = append(owner.Members, GachaGuildMember{UserID: id})
	}
	owner.TotalDamage, owner.BossHP = 100, guildRaids[0].HP-100
	owner.RaidHP[1] = owner.BossHP
	owner.Cargo = [3]int{80, 10, 2}
	state.GuildProgress.Coins, state.GuildProgress.Claims = 800, 3
	require.True(t, migrateGuildOwner(owner))
	require.Equal(t, 3, guildLevel(owner))
	require.Equal(t, guildLevelXP[2], owner.XP)
	repair := *owner.GrowthRepair
	owner.Members = owner.Members[:2]
	require.NoError(t, guildAddProgress(state, owner, guildLevelXP[3]-guildLevelXP[2], 25, now))
	require.Equal(t, 4, guildLevel(owner))
	require.Equal(t, guildLevelXP[3], owner.XP)
	require.True(t, migrateGuildOwner(owner))
	require.Equal(t, guildLevelXP[3], owner.XP)
	require.Equal(t, repair, *owner.GrowthRepair)
	require.Equal(t, 100, owner.TotalDamage)
	require.Equal(t, guildRaids[0].HP-100, owner.BossHP)
	require.Equal(t, [3]int{80, 10, 2}, owner.Cargo)
	require.Equal(t, 825, state.GuildProgress.Coins)
	require.Equal(t, 3, state.GuildProgress.Claims)
	require.NoError(t, guildAddProgress(state, owner, guildLevelXP[9], 0, now))
	require.True(t, migrateGuildOwner(owner))
	require.Equal(t, 10, guildLevel(owner), "true growth after the repair may reach and retain the maximum")
	require.Equal(t, repair, *owner.GrowthRepair)
}

func TestGuildGrowthRepairPreservesNonMaximumAndCurrentSaves(t *testing.T) {
	now := time.Now()
	for _, version := range []int{2, 3, guildGrowthVersion} {
		for _, xp := range []int{0, 1800, 6000, 28000, 259999, 260000} {
			if version == 2 && xp == 260000 {
				continue
			}
			_, owner := guildTestState(now)
			owner.GrowthVersion, owner.XP = version, xp
			beforeLevel := guildLevel(owner)
			expected := xp
			if version != guildGrowthVersion {
				expected, _ = guildMapGrowthXP(xp, guildGrowthV3LevelXP[:])
			}
			require.True(t, migrateGuildOwner(owner))
			require.Equal(t, expected, owner.XP)
			require.Equal(t, beforeLevel, guildLevel(owner))
			require.Equal(t, guildGrowthVersion, owner.GrowthVersion)
			require.Nil(t, owner.GrowthRepair)
		}
	}
	for _, members := range []int{0, 56} {
		_, owner := guildTestState(now)
		owner.GrowthVersion, owner.XP = 2, 260000
		owner.Members = make([]GachaGuildMember, members)
		before := *owner
		require.False(t, migrateGuildOwner(owner))
		require.Equal(t, before, *owner, "invalid migration must leave source untouched")
	}
	_, owner := guildTestState(now)
	owner.GrowthVersion = 99
	require.False(t, migrateGuildOwner(owner))
}

func TestGuildGrowthRepairAuditRejectsCorruptedHistory(t *testing.T) {
	for _, corrupt := range []func(*GachaGuildGrowthRepair){
		func(r *GachaGuildGrowthRepair) { r.Version = 99 },
		func(r *GachaGuildGrowthRepair) { r.PreviousVersion = 3 },
		func(r *GachaGuildGrowthRepair) { r.PreviousXP-- },
		func(r *GachaGuildGrowthRepair) { r.Members = 56 },
		func(r *GachaGuildGrowthRepair) { r.XP = 1 },
		func(r *GachaGuildGrowthRepair) { r.Reason = "" },
	} {
		_, owner := guildTestState(time.Now())
		owner.GrowthVersion, owner.XP = 2, 260000
		require.True(t, migrateGuildOwner(owner))
		corrupt(owner.GrowthRepair)
		require.False(t, migrateGuildOwner(owner))
	}
}

func TestGuildGrowthV4KeepsEveryLegacyLevelAndProgressRatio(t *testing.T) {
	for _, version := range []int{0, 2, 3} {
		table := guildGrowthV3LevelXP[:]
		if version == 0 {
			table = guildLegacyLevelXP[:]
		}
		for level := 1; level < len(table); level++ {
			for _, numerator := range []int{0, 1, 2, 3} {
				t.Run(fmt.Sprintf("version_%d_level_%d_quarter_%d", version, level, numerator), func(t *testing.T) {
					_, owner := guildTestState(time.Now())
					span := table[level] - table[level-1]
					owner.GrowthVersion, owner.XP = version, table[level-1]+span*numerator/4
					originalXP := owner.XP
					expected := guildLevelXP[level-1] + int(int64(originalXP-table[level-1])*int64(guildLevelXP[level]-guildLevelXP[level-1])/int64(span))
					require.Equal(t, level, guildLevel(owner))
					require.Equal(t, originalXP, owner.XP, "read-only projection must not mutate")
					require.True(t, migrateGuildOwner(owner))
					require.Equal(t, level, guildLevel(owner))
					require.Equal(t, expected, owner.XP)
					require.Nil(t, owner.GrowthRepair)
					before := *owner
					require.True(t, migrateGuildOwner(owner))
					require.Equal(t, before, *owner)
				})
			}
		}
	}
}

func TestGuildGrowthV4KeepsOriginalVersionThreeRepairAudit(t *testing.T) {
	for _, auditVersion := range []int{0, 3} {
		for _, oldXP := range []int{6000, 10000, 260000} {
			_, owner := guildTestState(time.Now())
			owner.GrowthVersion, owner.XP = 3, oldXP
			owner.GrowthRepair = &GachaGuildGrowthRepair{Version: auditVersion, PreviousVersion: 2, PreviousXP: 260000,
				Members: 18, XP: 6000, Reason: guildGrowthRepairReason}
			audit := *owner.GrowthRepair
			expected, valid := guildMapGrowthXP(oldXP, guildGrowthV3LevelXP[:])
			require.True(t, valid)
			beforeLevel := guildLevel(owner)
			require.True(t, migrateGuildOwner(owner))
			require.Equal(t, expected, owner.XP)
			require.Equal(t, beforeLevel, guildLevel(owner))
			require.Equal(t, audit, *owner.GrowthRepair, "historic audit XP and missing version are immutable")
			owner.Members = owner.Members[:1]
			require.True(t, migrateGuildOwner(owner))
			require.Equal(t, expected, owner.XP, "membership changes cannot reapply the old repair")
			require.Equal(t, audit, *owner.GrowthRepair)
		}
	}
	for _, corrupt := range []func(*GachaGuildState){
		func(g *GachaGuildState) { g.GrowthRepair.Version = 4 },
		func(g *GachaGuildState) { g.GrowthRepair.XP++ },
		func(g *GachaGuildState) { g.XP = 5999 },
		func(g *GachaGuildState) { g.GrowthVersion = 2 },
	} {
		_, owner := guildTestState(time.Now())
		owner.GrowthVersion, owner.XP = 3, 6000
		owner.GrowthRepair = &GachaGuildGrowthRepair{PreviousVersion: 2, PreviousXP: 260000,
			Members: 18, XP: 6000, Reason: guildGrowthRepairReason}
		corrupt(owner)
		before := *owner
		require.False(t, migrateGuildOwner(owner))
		require.Equal(t, before, *owner)
	}
}

type guildGrowthBudgetRow struct {
	Policy          string `json:"policy"`
	StartWeekday    int    `json:"start_weekday_monday_zero"`
	ImmediateRoster bool   `json:"immediate_roster"`
	ClearTiming     string `json:"clear_timing"`
	MemberDailyXP   int    `json:"member_daily_xp"`
	ReachedDay      []int  `json:"reached_day_by_level"`
	Days            int    `json:"days"`
	MemberDays      int    `json:"member_days"`
	DailyXP         int    `json:"daily_xp"`
	MissionXP       int    `json:"mission_xp"`
	BossXP          int    `json:"boss_xp"`
}

// A discrete daily budget, not a battle clear simulation. Each member pays
// daily contributions once; newly opened capacity fills today or next day.
func guildGrowthBudget(startWeekday int, weekly bool, bosses int, immediate, raids, endOfWeek bool) guildGrowthBudgetRow {
	dailyXP := 40
	if raids {
		dailyXP += 2 * gachaMarket.Guild.RaidXP
	}
	for _, task := range guildDailyTasks {
		dailyXP += task.XP
	}
	timing := "immediate_theoretical"
	if endOfWeek {
		timing = "end_of_week"
	}
	row := guildGrowthBudgetRow{StartWeekday: startWeekday, ImmediateRoster: immediate, ClearTiming: timing, MemberDailyXP: dailyXP, ReachedDay: []int{0}}
	xp, level, lastWeek := 0, 1, -1
	progress, awarded := map[string]int{}, map[string]bool{}
	cleared := map[int]bool{}
	for day := 1; day < 1000; day++ {
		week := (startWeekday + day - 1) / 7
		if week != lastWeek {
			lastWeek, progress, awarded, cleared = week, map[string]int{}, map[string]bool{}, map[int]bool{}
		}
		paid := 0
		for {
			target := guildBaseCapacity + guildCapacityStep*(level-1)
			if paid == 0 || immediate {
				members := target - paid
				paid += members
				xp += members * dailyXP
				row.MemberDays += members
				row.DailyXP += members * dailyXP
				progress["supply"] += members
				if raids {
					progress["raid"] += 2 * members
				}
				progress["active"] += 3 * members
			}
			if weekly {
				for _, rule := range guildWeeklyMissions {
					if !awarded[rule.ID] && progress[rule.ID] >= rule.Target {
						awarded[rule.ID] = true
						xp += rule.XP
						row.MissionXP += rule.XP
					}
				}
			}
			if !endOfWeek || (startWeekday+day-1)%7 == 6 {
				for index, rule := range guildRaids {
					if rule.Level <= level && rule.Level <= bosses && !cleared[index] {
						cleared[index] = true
						xp += rule.XP
						row.BossXP += rule.XP
					}
				}
			}
			previousLevel := level
			for level < len(guildLevelXP) && xp >= guildLevelXP[level] {
				level++
				row.ReachedDay = append(row.ReachedDay, day)
			}
			if level == len(guildLevelXP) {
				row.Days = day
				return row
			}
			if previousLevel == level {
				break
			}
		}
	}
	return row
}

func TestGuildGrowthV4TwoHundredDayContributionBudget(t *testing.T) {
	dailyXP := 40 + 2*gachaMarket.Guild.RaidXP
	for _, task := range guildDailyTasks {
		dailyXP += task.XP
	}
	require.Equal(t, 330, dailyXP)
	missionXP := 0
	for _, rule := range guildWeeklyMissions {
		missionXP += rule.XP
	}
	require.Equal(t, 3800, missionXP)
	require.Equal(t, [...]int{0, 27100, 82700, 184500, 346500, 593700, 932000, 1362100, 1912200, 2580300}, guildLevelXP)
	rows := []guildGrowthBudgetRow{}
	policies := []struct {
		name      string
		weekly    bool
		bosses    int
		raids     bool
		endOfWeek bool
		minimum   int
		maximum   int
	}{
		{"daily_only", false, 0, true, true, 219, 220},
		{"weekly_no_clear", true, 0, true, true, 207, 209},
		{"weekly_first_three", true, 3, true, true, 204, 206},
		{"weekly_all_unlocked", true, 10, true, true, 199, 201},
		{"all_immediate_theoretical", true, 10, true, false, 198, 200},
		{"daily_without_raid", false, 0, false, true, 344, 345},
		{"weekly_without_raid", true, 0, false, true, 324, 326},
	}
	for _, policy := range policies {
		for weekday := range 7 {
			for _, immediate := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s_start_%d_immediate_%t", policy.name, weekday, immediate), func(t *testing.T) {
					row := guildGrowthBudget(weekday, policy.weekly, policy.bosses, immediate, policy.raids, policy.endOfWeek)
					row.Policy = policy.name
					require.Len(t, row.ReachedDay, 10)
					require.GreaterOrEqual(t, row.Days, policy.minimum)
					require.LessOrEqual(t, row.Days, policy.maximum)
					require.GreaterOrEqual(t, row.DailyXP+row.MissionXP+row.BossXP, guildLevelXP[9])
					require.Equal(t, row.MemberDays*row.MemberDailyXP, row.DailyXP)
					require.Less(t, row.MemberDays, 55*row.Days, "cannot start with max-level membership")
					if !immediate && weekday == 0 && policy.name == "weekly_all_unlocked" {
						require.Equal(t, []int{0, 7, 17, 31, 49, 72, 99, 129, 163, 200}, row.ReachedDay)
					}
					rows = append(rows, row)
				})
			}
		}
	}
	if output := os.Getenv("GACHA_REVIEW_OUTPUT"); output != "" {
		capacities := []int{}
		for index := range guildLevelXP {
			capacities = append(capacities, guildBaseCapacity+index*guildCapacityStep)
		}
		raw, err := json.MarshalIndent(map[string]any{"version": guildGrowthVersion, "level_xp": guildLevelXP,
			"base_capacity": guildBaseCapacity, "capacity_step": guildCapacityStep, "member_capacity": capacities,
			"per_member_daily_xp": dailyXP, "weekly_mission_xp": missionXP,
			"scope":   "Full capacity at each current level; shared missions once per week. End-of-week boss clears assume a living boss is retained until the week's final attempts. Immediate clear rows are theoretical sensitivity only: clearing every boss early removes later raid attempts. No-raid rows exclude the raid weekly mission. This is an XP budget, not combat proof.",
			"results": rows}, "", "  ")
		require.NoError(t, err)
		require.NoError(t, os.MkdirAll(output, 0755))
		require.NoError(t, os.WriteFile(filepath.Join(output, "guild-growth-budget.json"), append(raw, '\n'), 0644))
	}
}
