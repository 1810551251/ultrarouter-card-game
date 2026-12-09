package model

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

var highSeasReviewFormations = []struct {
	name string
	team []string
}{
	{"frost_chain", []string{"c24", "c11", "c05", "c14", "c17", "c26"}},
	{"rain_escort", []string{"c24", "c11", "c10", "c25", "c17", "c26"}},
}

func requireHighSeasEncounter(t *testing.T, stage GachaStage, report *GachaBattleReport) {
	t.Helper()
	require.Len(t, report.Allies, GachaSquadLimit)
	require.Len(t, report.Waves, stage.Waves)
	if len(stage.MonsterTeam) > 0 {
		require.Len(t, report.Waves, 1)
		require.Len(t, report.Waves[0], len(stage.MonsterTeam))
		for slot, id := range stage.MonsterTeam {
			unit := report.Waves[0][slot]
			require.Equal(t, id, unit.MonsterID)
			require.Equal(t, slot, unit.Slot)
			require.Equal(t, id == stage.MainBoss || id == stage.SubBoss, unit.Boss)
		}
	} else if stage.Guard != "" {
		require.True(t, slices.ContainsFunc(report.Waves[len(report.Waves)-1], func(unit GachaBattleUnit) bool {
			return unit.GirlID == stage.Guard
		}), "the named guard must remain in the terminal wave")
	}
}

func highSeasReachabilityPlayer(t *testing.T, team []string, level int) *GachaGameState {
	t.Helper()
	state := guildTrainedReviewPlayer(t, team, level, "mature")
	if level >= 140 {
		// This is a reachable high-investment endgame witness, not a claim
		// that an early mature build or every roster clears the final bosses.
		// Retain ordinary equipment, and stop well below the 150 effort cap.
		const effortStage = 80
		for _, own := range state.Girls {
			own.Training.Stage = effortStage
			for _, stat := range gachaTraining.EffortStats {
				own.Training.Effort[stat.ID] = gachaTraining.EffortStages[effortStage].Cap
			}
		}
	}
	validateHighSeasPlayableFixture(t, state)
	return state
}

// Browser and economy checks need the production catalog even when the optional
// large combat matrices are omitted from a bounded verification run.
func TestGachaHighSeasExportCatalog(t *testing.T) {
	guildRaidReviewWrite(t, "voyage-catalog.json", gachaVoyage)
}

func highSeasReviewPlayer(t *testing.T, team []string, level, captain int) *GachaGameState {
	t.Helper()
	state := difficultyPlayer(team, level, 7, level-1, true)
	state.Teams = [][]string{slices.Clone(team), {}, {}, {}}
	state.TeamOn = 1
	state.Captain.Level = captain
	// Only this roster is collected: no hidden all-card collection bonus.
	for id := range state.Girls {
		if !slices.Contains(team, id) {
			delete(state.Girls, id)
		}
	}
	for _, id := range team {
		card := state.Girls[id]
		card.Training.Grade = 4
		card.Training.Stage = 2
		card.Training.Effort = map[string]int{"hp": 800, "atk": 800, "def": 800, "spd": 800, "res": 800}
	}
	require.NoError(t, validateGachaBuildState(state), "review fixtures must pass production cultivation validation")
	return state
}

// This test uses the same fixed difficulty issuance and combat engine as a
// server run. Output is optional, outside the source tree in review containers.
func TestGachaHighSeasCombatMatrix(t *testing.T) {
	seeds := 8
	seedStart := 0
	if raw := os.Getenv("GACHA_HIGH_SEAS_SEEDS"); raw != "" {
		var err error
		seeds, err = strconv.Atoi(raw)
		require.NoError(t, err)
		require.GreaterOrEqual(t, seeds, 1)
		require.LessOrEqual(t, seeds, 128)
	}
	if raw := os.Getenv("GACHA_HIGH_SEAS_SEED_OFFSET"); raw != "" {
		var err error
		seedStart, err = strconv.Atoi(raw)
		require.NoError(t, err)
		require.GreaterOrEqual(t, seedStart, 0)
		require.LessOrEqual(t, seedStart, 100_000)
	}
	extraStages := map[string]bool{}
	var extraKeys []string
	if raw := os.Getenv("GACHA_HIGH_SEAS_MATRIX_EXTRA_STAGES"); raw != "" {
		for _, key := range strings.Split(raw, ",") {
			key = strings.TrimSpace(key)
			point := gachaVoyage.Stages[key]
			require.NotNil(t, point, "extra matrix stage must exist")
			found := false
			for _, chapter := range gachaVoyage.Chapters[4:] {
				for _, route := range chapter.Routes {
					found = found || slices.Contains(route, key)
				}
			}
			require.True(t, found, "extra matrix stage must belong to a high seas campaign route")
			if !extraStages[key] {
				extraStages[key] = true
				extraKeys = append(extraKeys, key)
			}
		}
		slices.Sort(extraKeys)
	}
	type result struct {
		Stage      string `json:"stage"`
		Formation  string `json:"formation"`
		Level      int    `json:"level"`
		Target     bool   `json:"target"`
		Power      int    `json:"power"`
		Samples    int    `json:"samples"`
		SeedStart  int    `json:"seed_start"`
		Wins       int    `json:"wins"`
		Rounds     int    `json:"total_rounds"`
		Stars      int    `json:"total_stars"`
		ThreeStars int    `json:"three_stars"`
	}
	var rows []result
	fixtures := map[string]*GachaGameState{}
	for _, formation := range highSeasReviewFormations {
		for index, chapter := range gachaVoyage.Chapters[4:] {
			for tier, mode := range []string{"story", "hard", "nightmare"} {
				route := chapter.Routes[mode]
				target := 50 + index*5 + []int{0, 5, 8}[tier]
				for _, key := range route {
					if key != route[len(route)-1] && !extraStages[key] {
						continue
					}
					for _, level := range []int{target - 8, target} {
						t.Run(fmt.Sprintf("%s/%s/%d", formation.name, key, level), func(t *testing.T) {
							state := highSeasReviewPlayer(t, formation.team, level, 60+index*5)
							power, err := GachaSquadPower(state)
							require.NoError(t, err)
							row := result{Stage: key, Formation: formation.name, Level: level, Target: level == target, Power: power, Samples: seeds, SeedStart: seedStart}
							base := gachaStage(key)
							stage, err := issueGachaCombatStage(*base, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
							require.NoError(t, err)
							for seed := range seeds {
								report, err := simulateGachaCombat(state, stage, difficultyRNG(seedStart+seed))
								require.NoError(t, err)
								requireHighSeasEncounter(t, stage, report)
								if report.Win {
									row.Wins++
								}
								if report.Stars == 3 {
									row.ThreeStars++
								}
								row.Rounds += report.Rounds
								row.Stars += report.Stars
							}
							rows = append(rows, row)
							if index == 0 && level == target {
								fixtures[formation.name+"/"+mode] = state
							}
							t.Logf("stage=%s team=%s level=%d power=%d wins=%d/%d three_stars=%d total_rounds=%d", key, formation.name, level, power, row.Wins, seeds, row.ThreeStars, row.Rounds)
						})
					}
				}
			}
		}
	}
	if output := os.Getenv("GACHA_REVIEW_OUTPUT"); output != "" {
		require.NoError(t, os.MkdirAll(output, 0755))
		metadata := map[string]any{"seeds": seeds, "seed_start": seedStart, "formations": highSeasReviewTeams(), "extra_stages": extraKeys,
			"training":      map[string]any{"stars": 7, "skill": "level-1", "break_grade": 4, "break_plus": 0, "effort_stage": 2, "effort_each_stat": 800, "weapon_level": 20, "other_gear_level": 15, "other_gear_star": 1},
			"source_sha256": highSeasReviewHashes()}
		for name, value := range map[string]any{"high-seas-matrix.json": rows, "high-seas-fixtures.json": fixtures, "high-seas-metadata.json": metadata, "voyage-catalog.json": gachaVoyage} {
			data, err := json.MarshalIndent(value, "", "  ")
			require.NoError(t, err)
			require.NoError(t, os.WriteFile(filepath.Join(output, name), append(data, '\n'), 0644))
		}
	}
}

func highSeasReviewTeams() map[string][]string {
	teams := map[string][]string{}
	for _, formation := range highSeasReviewFormations {
		teams[formation.name] = formation.team
	}
	return teams
}

func highSeasReviewHashes() map[string]string {
	hashes := map[string]string{}
	for name, data := range map[string][]byte{"gacha_high_seas.json": highSeasData, "gacha_high_seas_scale.json": highSeasScaleData, "gacha_difficulty.json": gachaDifficultyData, "gacha_training.json": gachaTrainingJSON} {
		hashes[name] = fmt.Sprintf("%x", sha256.Sum256(data))
	}
	return hashes
}

// First and middle nodes have full enemy waves rather than the terminal boss.
// Exercise every actual route node so a calibrated boss cannot hide an
// unreachable farming source or a stronger prerequisite.
func TestGachaHighSeasAllRouteCombatCoverage(t *testing.T) {
	const seeds = 3
	seedStart := 500
	if raw := os.Getenv("GACHA_HIGH_SEAS_SEED_OFFSET"); raw != "" {
		offset, err := strconv.Atoi(raw)
		require.NoError(t, err)
		require.GreaterOrEqual(t, offset, 0)
		require.LessOrEqual(t, offset, 100_000)
		seedStart = offset + 400
	}
	type result struct {
		Stage      string `json:"stage"`
		Mode       string `json:"mode"`
		Formation  string `json:"formation"`
		Captain    int    `json:"captain_level"`
		Level      int    `json:"target_level"`
		Power      int    `json:"power"`
		Samples    int    `json:"samples"`
		SeedStart  int    `json:"seed_start"`
		Wins       int    `json:"wins"`
		ThreeStars int    `json:"three_stars"`
	}
	var rows []result
	for index, chapter := range gachaVoyage.Chapters[4:] {
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			target := 50 + index*5 + []int{0, 5, 8}[tier]
			for _, key := range chapter.Routes[mode] {
				t.Run(key, func(t *testing.T) {
					wins := 0
					for _, formation := range highSeasReviewFormations {
						state := highSeasReachabilityPlayer(t, formation.team, target)
						state.Captain.Level = 60 + index*5
						validateHighSeasPlayableFixture(t, state)
						base := gachaStage(key)
						stage, err := issueGachaCombatStage(*base, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
						require.NoError(t, err)
						power, err := GachaSquadPower(state)
						require.NoError(t, err)
						row := result{Stage: key, Mode: mode, Formation: formation.name, Captain: 60 + index*5, Level: target, Power: power, Samples: seeds, SeedStart: seedStart}
						for seed := range seeds {
							report, err := simulateGachaCombat(state, stage, difficultyRNG(seedStart+seed))
							require.NoError(t, err)
							requireHighSeasEncounter(t, stage, report)
							if report.Win {
								row.Wins++
								wins++
							}
							if report.Stars == 3 {
								row.ThreeStars++
							}
						}
						rows = append(rows, row)
						t.Logf("stage=%s formation=%s target=%d wins=%d/%d three_stars=%d", key, formation.name, target, row.Wins, seeds, row.ThreeStars)
					}
					require.Positive(t, wins, "legal mature cultivation must have a viable path through every prerequisite and material source")
				})
			}
		}
	}
	if output := os.Getenv("GACHA_REVIEW_OUTPUT"); output != "" {
		require.NoError(t, os.MkdirAll(output, 0755))
		data, err := json.MarshalIndent(map[string]any{"seeds": seeds, "seed_start": seedStart, "source_sha256": highSeasReviewHashes(), "rows": rows,
			"fixture": "legal mature cultivation, with effort stage 80 for level 140+ endgame witnesses; three-seed structural reachability, not a balance search"}, "", "  ")
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(filepath.Join(output, "high-seas-route-coverage.json"), append(data, '\n'), 0644))
	}
}

// Farming must become available before spending the very materials it yields.
// Compare both existing six-card teams at each tier's opening level and the
// previous red breakthrough, with legal mature training in the other systems.
func TestGachaHighSeasMaterialSourcesReachThreeStarsBeforeBreakthrough(t *testing.T) {
	const seeds, seedStart = 8, 5000
	type result struct {
		Stage      string   `json:"stage"`
		Formation  string   `json:"formation"`
		Materials  []string `json:"materials"`
		Level      int      `json:"level"`
		Grade      int      `json:"break_grade"`
		Plus       int      `json:"break_plus"`
		Power      int      `json:"power"`
		Samples    int      `json:"samples"`
		SeedStart  int      `json:"seed_start"`
		Wins       int      `json:"wins"`
		ThreeStars int      `json:"three_stars"`
	}
	var rows []result
	coveredMaterials, coveredStages := map[string]bool{}, map[string]bool{}
	for _, tier := range gachaTraining.BreakMaterials {
		grade, priorPlus := -1, -1
		for index, rule := range gachaTraining.Grades {
			for plus, level := range rule.PlusLevels {
				if level == tier.Level && gachaBreakMaterials(index, plus+1) != nil {
					grade, priorPlus = index, plus
					break
				}
			}
			if grade >= 0 {
				break
			}
		}
		require.NotEqual(t, -1, grade, "each material tier must fund a reachable breakthrough")
		var route []string
		for _, chapter := range gachaVoyage.Chapters[4:] {
			if first := gachaVoyage.Stages[chapter.Routes["story"][0]]; first.CaptainMin == tier.Level {
				route = chapter.Routes["story"]
				break
			}
		}
		require.Len(t, route, 3, "each material tier must open with three ordinary sources")
		require.Equal(t, tier.Materials, gachaBreakMaterials(grade, priorPlus+1), "the next, unpurchased breakthrough must require this tier")
		for _, key := range route {
			point := gachaVoyage.Stages[key]
			var materials []string
			for _, prize := range point.Prize {
				if tier.Materials[prize.Item] > 0 && prize.Amount > 0 {
					materials = append(materials, prize.Item)
					coveredMaterials[prize.Item] = true
				}
			}
			require.NotEmpty(t, materials)
			slices.Sort(materials)
			coveredStages[key] = true
			t.Run(key, func(t *testing.T) {
				threeStars := 0
				for _, formation := range highSeasReviewFormations {
					state := highSeasReachabilityPlayer(t, formation.team, tier.Level)
					for _, id := range formation.team {
						state.Girls[id].Training.Grade = grade
						state.Girls[id].Training.Plus = priorPlus
					}
					for _, materialTier := range gachaTraining.BreakMaterials {
						for id := range materialTier.Materials {
							require.Zero(t, state.Mats[id], "farming fixture must not receive advanced materials")
						}
					}
					for _, prior := range point.Requires {
						state.Cleared[prior] = true
					}
					require.NoError(t, validateGachaBuildState(state))
					require.NoError(t, checkGachaVoyagePoint(state, point))
					power, err := GachaSquadPower(state)
					require.NoError(t, err)
					stage, err := issueGachaCombatStage(point.GachaStage, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
					require.NoError(t, err)
					row := result{Stage: key, Formation: formation.name, Materials: materials, Level: tier.Level, Grade: grade,
						Plus: priorPlus, Power: power, Samples: seeds, SeedStart: seedStart}
					for seed := range seeds {
						report, err := simulateGachaCombat(state, stage, difficultyRNG(seedStart+seed))
						require.NoError(t, err)
						require.Len(t, report.Allies, GachaSquadLimit)
						if report.Win {
							row.Wins++
						}
						if report.Stars == 3 {
							row.ThreeStars++
							threeStars++
						}
					}
					rows = append(rows, row)
					t.Logf("stage=%s team=%s level=%d grade=%d plus=%d wins=%d/%d three_stars=%d", key, formation.name, tier.Level, grade, priorPlus, row.Wins, seeds, row.ThreeStars)
				}
				require.Positive(t, threeStars, "a material source must have an observed three-star path before its own breakthrough is purchased")
			})
		}
	}
	require.Len(t, coveredMaterials, 20)
	require.Len(t, coveredStages, 15)
	if output := os.Getenv("GACHA_REVIEW_OUTPUT"); output != "" {
		require.NoError(t, os.MkdirAll(output, 0755))
		data, err := json.MarshalIndent(map[string]any{"seeds": seeds, "seed_start": seedStart, "source_sha256": highSeasReviewHashes(),
			"formations": highSeasReviewTeams(), "materials": len(coveredMaterials), "nodes": len(coveredStages),
			"fixture": "legal investment at the material opening level, effort stage 80 for level 140+, immediately before its first funded breakthrough; no advanced materials granted",
			"rows":    rows}, "", "  ")
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(filepath.Join(output, "high-seas-material-three-stars.json"), append(data, '\n'), 0644))
	}
}

// This opt-in search records every candidate and never changes production
// configuration. Final verification must use a disjoint seed range.
func TestGachaHighSeasScaleCalibration(t *testing.T) {
	if os.Getenv("GACHA_HIGH_SEAS_CALIBRATE") != "1" {
		t.Skip("explicit capped calibration job only")
	}
	seeds, seedStart := 4, 0
	for _, field := range []struct {
		name    string
		into    *int
		maximum int
	}{{"GACHA_HIGH_SEAS_CALIBRATION_SEEDS", &seeds, 32}, {"GACHA_HIGH_SEAS_CALIBRATION_SEED_OFFSET", &seedStart, 100_000}} {
		if raw := os.Getenv(field.name); raw != "" {
			value, err := strconv.Atoi(raw)
			require.NoError(t, err)
			require.GreaterOrEqual(t, value, 0)
			require.LessOrEqual(t, value, field.maximum)
			*field.into = value
		}
	}
	require.Positive(t, seeds)
	filter := map[string]bool{}
	if raw := os.Getenv("GACHA_HIGH_SEAS_CALIBRATION_STAGES"); raw != "" {
		for _, key := range strings.Split(raw, ",") {
			require.NotNil(t, gachaStage(key))
			filter[key] = true
		}
	}
	type candidate struct {
		Stage      string    `json:"stage"`
		HP         float64   `json:"hp"`
		Atk        float64   `json:"atk"`
		Def        float64   `json:"def"`
		TargetWins [2]int    `json:"target_wins"`
		LowWins    [2]int    `json:"low_wins"`
		Samples    int       `json:"samples_per_formation"`
		Score      int       `json:"score"`
		Rounds     [2][2]int `json:"rounds_by_formation_low_target"`
		Power      [2][2]int `json:"power_by_formation_low_target"`
	}
	var all, selected []candidate
	hpFactors := []float64{0.8, 0.9, 1, 1.1, 1.2}
	atkFactors := []float64{0.68, 0.78, 0.88, 0.94, 1, 1.06, 1.12, 1.2, 1.35, 1.5, 1.7}
	if os.Getenv("GACHA_HIGH_SEAS_CALIBRATE_FINE") == "1" {
		atkFactors = []float64{0.72, 0.84, 0.92, 1, 1.08, 1.16}
	}
	absolute := func(value int) int {
		if value < 0 {
			return -value
		}
		return value
	}
	for index, chapter := range gachaVoyage.Chapters[4:] {
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			route := chapter.Routes[mode]
			for _, key := range route {
				if len(filter) > 0 && !filter[key] || len(filter) == 0 && key != route[len(route)-1] {
					continue
				}
				t.Run(key, func(t *testing.T) {
					target := 50 + index*5 + []int{0, 5, 8}[tier]
					var players [2][2]*GachaGameState
					var power [2][2]int
					for team, formation := range highSeasReviewFormations {
						for side, level := range []int{target - 8, target} {
							players[team][side] = highSeasReviewPlayer(t, formation.team, level, 60+index*5)
							var err error
							power[team][side], err = GachaSquadPower(players[team][side])
							require.NoError(t, err)
						}
					}
					base := gachaStage(key)
					stage, err := issueGachaCombatStage(*base, &GachaRunSnapshot{Squad: highSeasReviewFormations[0].team}, map[string]bool{})
					require.NoError(t, err)
					best := candidate{Score: int(^uint(0) >> 1)}
					seen := map[[2]float64]bool{}
					for _, hp := range hpFactors {
						for _, atk := range atkFactors {
							trial := stage
							trial.HPScale = math.Round(max(1, base.HPScale*hp)*1000) / 1000
							trial.AtkScale = math.Round(max(1, base.AtkScale*atk)*1000) / 1000
							identity := [2]float64{trial.HPScale, trial.AtkScale}
							if seen[identity] {
								continue
							}
							seen[identity] = true
							row := candidate{Stage: key, HP: trial.HPScale, Atk: trial.AtkScale, Def: max(1, base.DefScale), Samples: seeds, Power: power}
							for team := range players {
								for side, state := range players[team] {
									for seed := range seeds {
										report, err := simulateGachaCombat(state, trial, difficultyRNG(seedStart+seed))
										require.NoError(t, err)
										row.Rounds[team][side] += report.Rounds
										if report.Win {
											if side == 0 {
												row.LowWins[team]++
											} else {
												row.TargetWins[team]++
											}
										}
									}
								}
							}
							targetWins, lowWins := row.TargetWins[0]+row.TargetWins[1], row.LowWins[0]+row.LowWins[1]
							lowLimit := int(float64(seeds*2) * 0.18)
							minTarget, maxTarget := int(math.Ceil(float64(seeds*2)*0.55)), int(float64(seeds*2)*0.85)
							idealTarget := int(math.Round(float64(seeds*2) * 0.72))
							row.Score = max(0, lowWins-lowLimit)*40 + max(0, minTarget-targetWins)*35 + max(0, targetWins-maxTarget)*12 + absolute(targetWins-idealTarget)*4 + absolute(row.TargetWins[0]-row.TargetWins[1])*2
							all = append(all, row)
							if row.Score < best.Score {
								best = row
							}
						}
					}
					selected = append(selected, best)
					t.Logf("stage=%s hp=%.3f atk=%.3f target=%v low=%v score=%d", key, best.HP, best.Atk, best.TargetWins, best.LowWins, best.Score)
				})
			}
		}
	}
	output := os.Getenv("GACHA_REVIEW_OUTPUT")
	require.NotEmpty(t, output, "calibration requires an external evidence destination")
	require.NoError(t, os.MkdirAll(output, 0755))
	require.NotEmpty(t, selected)
	if len(filter) > 0 {
		require.Len(t, selected, len(filter), "all requested calibration nodes must be measured")
	}
	data, err := json.MarshalIndent(map[string]any{"seed_start": seedStart, "seeds": seeds, "formations": highSeasReviewTeams(), "source_sha256": highSeasReviewHashes(), "hp_factors": hpFactors, "atk_factors": atkFactors, "selected": selected, "candidates": all}, "", "  ")
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(output, "high-seas-calibration.json"), append(data, '\n'), 0644))
}

func TestGachaHighSeasRejectsCardsOutsideVoyageSources(t *testing.T) {
	for _, girl := range gachaCatalog.Girls {
		if !gachaCardHasSource(&girl, "world") && gachaCardHasSource(&girl, "voyage") {
			continue
		}
		for _, prefix := range []string{"card:", "shard:"} {
			state := newGachaState(difficultyTestDay)
			before, err := json.Marshal(state)
			require.NoError(t, err)
			_, err = grantGachaVoyagePrize(state, []GachaVoyagePrize{{"token", 100}, {prefix + girl.ID, 1}})
			require.ErrorIs(t, err, ErrGachaRunState, prefix+girl.ID)
			after, err := json.Marshal(state)
			require.NoError(t, err)
			require.JSONEq(t, string(before), string(after), "invalid reward sets must not partially grant earlier resources")
		}
	}
}

func TestGachaVoyageStoryChestsSupplyCurrentTrainingAndLeaveTeamShortfall(t *testing.T) {
	levels := []int{10, 25, 40, 55, 60, 65, 70, 75, 80}
	for level := 85; level <= 150; level += 5 {
		levels = append(levels, level)
	}
	require.Len(t, gachaVoyage.Chapters, len(levels))
	previousXP, previousInk, previousSeals := 0, 0, 0
	for index, chapter := range gachaVoyage.Chapters {
		t.Run(chapter.ID, func(t *testing.T) {
			book := "astral_treatise"
			switch {
			case levels[index] < 20:
				book = "training_manual"
			case levels[index] < 40:
				book = "field_notes"
			case levels[index] < 70:
				book = "expedition_atlas"
			}
			state := newGachaState(time.Now())
			for _, id := range chapter.Routes["story"] {
				state.Cleared[id], state.Stars[id] = true, 3
			}
			for _, chest := range chapter.Chests["story"] {
				amounts := map[string]int{}
				for _, prize := range chest.Prize {
					require.Zero(t, amounts[prize.Item], "a chest must not have duplicate reward keys")
					amounts[prize.Item] = prize.Amount
				}
				require.Positive(t, amounts["token"])
				require.Positive(t, amounts[book])
				require.Positive(t, amounts["training_ink"])
				require.Positive(t, amounts["break_seal"])
				require.NoError(t, claimGachaVoyageChest(state, chest.ID, &GachaActionResult{}))
				before, err := json.Marshal(state)
				require.NoError(t, err)
				require.ErrorIs(t, claimGachaVoyageChest(state, chest.ID, &GachaActionResult{}), ErrGachaVoyageChest)
				after, err := json.Marshal(state)
				require.NoError(t, err)
				require.JSONEq(t, string(before), string(after), "a previous claim cannot receive the richer chest again")
			}
			totalXP, fiveLevels := 0, 0
			for _, material := range gachaTraining.Experience.Materials {
				totalXP += material.XP * state.Mats[material.ID]
			}
			start := min(levels[index], 145)
			for level := start; level < start+5; level++ {
				fiveLevels += gachaLevelCost(level)
			}
			require.GreaterOrEqual(t, totalXP, fiveLevels*2)
			require.Less(t, totalXP, fiveLevels*3, "one-time chests must still leave over half a six-card team's next five levels to earn")
			require.GreaterOrEqual(t, totalXP, previousXP)
			require.GreaterOrEqual(t, state.Mats["training_ink"], previousInk)
			require.GreaterOrEqual(t, state.Mats["break_seal"], previousSeals)
			previousXP, previousInk, previousSeals = totalXP, state.Mats["training_ink"], state.Mats["break_seal"]
			t.Logf("chapter=%s level=%d tokens=%d xp=%d six_card_five_levels=%d ink=%d seals=%d", chapter.ID, levels[index], state.Token, totalXP, 6*fiveLevels, previousInk, previousSeals)
		})
	}
}

func TestGachaHighSeasAdvancedMaterialsHavePermanentOrdinarySources(t *testing.T) {
	known := map[string]GachaBreakMaterialTier{}
	for _, tier := range gachaTraining.BreakMaterials {
		for id := range tier.Materials {
			require.NotEmpty(t, gachaItems.Items[id].Name)
			known[id] = tier
		}
	}
	require.Len(t, known, 20)
	first := map[string]int{}
	chapters := map[string]int{}
	for _, chapter := range gachaVoyage.Chapters[4:] {
		point := gachaVoyage.Stages[chapter.Routes["story"][0]]
		level := point.CaptainMin
		seen := map[string]bool{}
		for node, id := range chapter.Routes["story"] {
			stage := gachaVoyage.Stages[id]
			require.Equal(t, 5, stage.Cost)
			require.Zero(t, stage.DailyLimit, "ordinary material farming must stay repeatable")
			require.Equal(t, stage.Prize, stage.SweepPrize)
			state := newGachaState(time.Now())
			before := map[string]int{}
			for material := range known {
				before[material] = state.Mats[material]
			}
			_, err := grantGachaVoyagePrize(state, stage.SweepPrize)
			require.NoError(t, err, id)
			for _, prize := range stage.SweepPrize {
				tier, advanced := known[prize.Item]
				if !advanced {
					continue
				}
				require.GreaterOrEqual(t, level, tier.Level)
				require.Less(t, level, tier.Level+20)
				expected := 1 + (level-tier.Level)/10
				if node < 2 {
					expected++
				}
				require.Equal(t, expected, prize.Amount)
				suffix := []string{"crystal", "leaf", "core"}[node]
				require.True(t, strings.HasSuffix(prize.Item, suffix) || node == 2 && strings.HasSuffix(prize.Item, "sigil"))
				require.Equal(t, before[prize.Item]+prize.Amount, state.Mats[prize.Item])
				if first[prize.Item] == 0 {
					first[prize.Item] = level
				}
				seen[prize.Item] = true
			}
		}
		if level < 70 {
			require.Empty(t, seen)
			continue
		}
		require.Len(t, seen, 4, "every advanced chapter must cover all four required material types")
		for material := range seen {
			chapters[material]++
			total := 0
			for _, chest := range chapter.Chests["story"] {
				for _, prize := range chest.Prize {
					if prize.Item == material {
						total += prize.Amount
					}
				}
			}
			cost := known[material].Materials[material]
			require.GreaterOrEqual(t, total*2, cost, "one-time chests provide at least half one card's tier")
			require.Less(t, total, cost, "one-time rewards must leave farming for the six-card team")
		}
	}
	for id, tier := range known {
		require.Equal(t, tier.Level, first[id], "the material must be available exactly when its breakthrough unlocks")
		require.Equal(t, map[bool]int{true: 1, false: 4}[tier.Level == 150], chapters[id])
	}
}

func TestGachaCaptainLegacyVoyageSettlementUsesPaidCost(t *testing.T) {
	for _, sample := range []struct {
		id   string
		paid int
	}{{"s1", 2}, {"s12", 18}, {"v1h3", 7}, {"v4n2", 22}, {"r1", 12}} {
		t.Run(sample.id, func(t *testing.T) {
			state := newGachaState(time.Now())
			state.Captain = &GachaCaptain{Level: 60}
			state.Stamina -= sample.paid
			stage := gachaStage(sample.id)
			require.NotNil(t, stage)
			result := &GachaFinishResult{Win: false}
			settleGachaCaptainRun(state, stage, &GachaRunSnapshot{RulesVersion: gachaCaptainLootVersion}, result)
			require.Equal(t, sample.paid, state.Captain.XP)
			require.Equal(t, 120-sample.paid, state.Stamina)
			require.Equal(t, []string{fmt.Sprintf("船长经验 +%d", sample.paid)}, result.Drops)
		})
	}
}

func TestGachaEveryHardNightmareStageAwardsFarmableCardShards(t *testing.T) {
	levels := []int{10, 25, 40, 55, 60, 65, 70, 75, 80}
	for level := 85; level <= 150; level += 5 {
		levels = append(levels, level)
	}
	for chapterIndex, chapter := range gachaVoyage.Chapters {
		level := levels[chapterIndex]
		for _, mode := range []string{"hard", "nightmare"} {
			for _, id := range chapter.Routes[mode] {
				point := gachaVoyage.Stages[id]
				require.Len(t, point.CardShardDrops, 1, "%s", id)
				candidates := gachaVoyageCardShardCandidates(point)
				require.Len(t, candidates, 1, "%s", id)
				for _, girl := range candidates {
					require.True(t, gachaCardCanDropFromVoyage(girl), "%s", girl.ID)
					if girl.Rarity == "SR" {
						require.GreaterOrEqual(t, level, 60, "%s", id)
					}
					if girl.Rarity == "SSR" {
						require.GreaterOrEqual(t, level, 100, "%s", id)
					}
				}

				state := newGachaState(time.Now())
				before := 0
				for _, girl := range gachaCatalog.Girls {
					if own := state.Girls[girl.ID]; own != nil {
						before += own.Shards
					}
				}
				drops, err := awardGachaVoyageCardShards(state, point, 3)
				require.NoError(t, err, "%s", id)
				require.Equal(t, []string{fmt.Sprintf("%s碎片 ×%d", candidates[0].Name, point.CardShardDrops[0].Amount*3)}, drops, "%s", id)
				after := 0
				for _, girl := range gachaCatalog.Girls {
					if own := state.Girls[girl.ID]; own != nil {
						after += own.Shards
					}
				}
				require.Equal(t, before+point.CardShardDrops[0].Amount*3, after, "each repeat or sweep awards the published fixed shard")
			}
		}
	}
	choiceCard := gachaGirl("xs030")
	require.NotNil(t, choiceCard)
	require.False(t, gachaCardCanDropFromVoyage(choiceCard), "SR choice cards without a voyage source stay out")
	require.False(t, gachaCardCanDropFromVoyage(&GachaGirl{Rarity: "SR", Sources: []string{"shop"}}), "permanent shop-only cards stay out")
	require.False(t, gachaCardCanDropFromVoyage(gachaGirl("xs040")), "Strong World cards stay out")
}
