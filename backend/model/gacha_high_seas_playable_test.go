package model

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"slices"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
)

// Preserve the older numeric control for comparison, but use real awakening
// gates and an explicitly selected branch so these fixtures can pass the same
// cultivation/progression validation as a saved player. No higher peak is used.
func highSeasPlayableReviewPlayer(t *testing.T, team []string, level, captain int) *GachaGameState {
	t.Helper()
	state := highSeasReviewPlayer(t, team, level, captain)
	for _, id := range team {
		card := state.Girls[id]
		for card.Star >= gachaFirstAdvancedStar && 30+gachaCultivation.AdvancedAwakening[card.Star-gachaFirstAdvancedStar]*10 > level {
			card.Star--
		}
		card.Awakening = gachaCultivation.AdvancedAwakening[card.Star-gachaFirstAdvancedStar]
		branches := GachaAwakeningBranches(id)
		require.NotEmpty(t, branches)
		card.Branch = branches[0].ID
		require.LessOrEqual(t, 30+card.Awakening*10, level)
		require.LessOrEqual(t, gachaPeakLevel(card), captain)
	}
	validateHighSeasPlayableFixture(t, state)
	return state
}

func validateHighSeasPlayableFixture(t *testing.T, state *GachaGameState) {
	t.Helper()
	require.NoError(t, normalizeGachaArtifacts(state))
	require.NoError(t, migrateGachaEffort(state))
	require.NoError(t, syncGachaCaptain(state))
	state.ProgressionRules = DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(state, difficultyTestDay, state.ProgressionRules))
	for id, own := range state.Girls {
		state.Progression.TrialWins[id] = own.Awakening
	}
	require.NoError(t, normalizeGachaProgression(state, difficultyTestDay, state.ProgressionRules))
	require.NoError(t, validateGachaBuildState(state))
	require.NoError(t, initializeGachaInvestments(state))
}

func highSeasPlayableReviewParameters(t *testing.T) (int, int) {
	t.Helper()
	if os.Getenv("GACHA_HIGH_SEAS_PLAYABLE_REVIEW") != "1" {
		t.Skip("opt-in legal player roster combat review")
	}
	seeds, seedStart := 16, 16000
	for name, target := range map[string]*int{"GACHA_HIGH_SEAS_PLAYABLE_SEEDS": &seeds, "GACHA_HIGH_SEAS_PLAYABLE_SEED_OFFSET": &seedStart} {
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
	return seeds, seedStart
}

func highSeasPlayableReviewHashes(t *testing.T) map[string]string {
	t.Helper()
	hashes := guildTrainedReviewHashes(t)
	for _, name := range []string{"gacha_high_seas_playable_test.go", "gacha_high_seas.go", "gacha_high_seas.json",
		"gacha_high_seas_scale.json", "gacha_difficulty.go", "gacha_difficulty.json", "gacha_voyage.go", "gacha_experience.go"} {
		data, err := os.ReadFile(name)
		require.NoError(t, err)
		hashes[name] = fmt.Sprintf("%x", sha256.Sum256(bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))))
	}
	return hashes
}

// Eligibility is checked for each individual node with its existing prerequisite
// clear flags seeded. This is combat coverage, not a full account playthrough.
func highSeasPlayableOpenNode(t *testing.T, state *GachaGameState, point *GachaVoyagePoint) {
	t.Helper()
	for _, key := range append(slices.Clone(point.Requires), point.UnlockStage, point.ChapterGate) {
		if key != "" {
			state.Cleared[key] = true
		}
	}
	require.NoError(t, checkGachaVoyagePoint(state, point))
}

type highSeasPlayableFight struct {
	Seed      int  `json:"seed"`
	Win       bool `json:"win"`
	Stars     int  `json:"stars"`
	Rounds    int  `json:"rounds"`
	Survivors int  `json:"survivors"`
	TimedOut  bool `json:"timed_out"`
}

type highSeasPlayableRow struct {
	Stage      string                  `json:"stage"`
	Mode       string                  `json:"mode"`
	Formation  string                  `json:"formation"`
	Captain    int                     `json:"captain_level"`
	Level      int                     `json:"card_level"`
	Target     bool                    `json:"target"`
	Power      int                     `json:"power"`
	Samples    int                     `json:"samples"`
	Wins       int                     `json:"wins"`
	ThreeStars int                     `json:"three_stars"`
	Fights     []highSeasPlayableFight `json:"fights"`
}

func TestGachaHighSeasPlayableRosterMatrix(t *testing.T) {
	seeds, seedStart := highSeasPlayableReviewParameters(t)
	smoke := os.Getenv("GACHA_HIGH_SEAS_PLAYABLE_SMOKE") == "1"
	type node struct {
		Stage          string `json:"stage"`
		Mode           string `json:"mode"`
		TargetLevel    int    `json:"target_level"`
		SamplesPerBand int    `json:"samples_per_band"`
		TargetWins     int    `json:"target_wins"`
		LowWins        int    `json:"low_wins"`
		TargetStars    int    `json:"target_three_stars"`
		TargetInBand   bool   `json:"target_50_to_90pct"`
		LowInBand      bool   `json:"low_at_most_25pct"`
	}
	var rows []highSeasPlayableRow
	var nodes []node
	fixtures := map[string]*GachaGameState{}
	for chapterIndex, chapter := range gachaVoyage.Chapters[4:] {
		// A bounded follow-up checks early, middle and final bosses after a
		// strength-only adjustment; it is not another full balance search.
		if smoke && !slices.Contains([]int{0, 2, 6, 12, 18}, chapterIndex) {
			continue
		}
		captain := 60 + chapterIndex*5
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			target := 50 + chapterIndex*5 + []int{0, 5, 8}[tier]
			for _, key := range chapter.Routes[mode] {
				if smoke && key != chapter.Routes[mode][len(chapter.Routes[mode])-1] {
					continue
				}
				t.Run(key, func(t *testing.T) {
					aggregate := node{Stage: key, Mode: mode, TargetLevel: target, SamplesPerBand: len(highSeasReviewFormations) * seeds}
					for _, formation := range highSeasReviewFormations {
						for _, level := range []int{target - 8, target} {
							state := highSeasPlayableReviewPlayer(t, formation.team, level, captain)
							point := gachaVoyage.Stages[key]
							highSeasPlayableOpenNode(t, state, point)
							stage, err := issueGachaCombatStage(point.GachaStage, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
							require.NoError(t, err)
							power, err := GachaSquadPower(state)
							require.NoError(t, err)
							entry := highSeasPlayableRow{Stage: key, Mode: mode, Formation: formation.name, Captain: captain,
								Level: level, Target: level == target, Power: power, Samples: seeds}
							for seed := range seeds {
								report, err := simulateGachaCombat(state, stage, difficultyRNG(seedStart+seed))
								require.NoError(t, err)
								require.Len(t, report.Allies, 6)
								require.Len(t, report.Waves, 2+tier)
								if tier == 2 {
									require.NotEmpty(t, point.Guard)
									require.True(t, slices.ContainsFunc(report.Waves[len(report.Waves)-1], func(unit GachaBattleUnit) bool {
										return unit.GirlID == point.Guard
									}))
								}
								entry.Fights = append(entry.Fights, highSeasPlayableFight{Seed: seedStart + seed, Win: report.Win, Stars: report.Stars,
									Rounds: report.Rounds, Survivors: report.AliveN, TimedOut: report.TimedOut})
								if report.Win {
									entry.Wins++
								}
								if report.Stars == 3 {
									entry.ThreeStars++
								}
							}
							if entry.Target {
								aggregate.TargetWins += entry.Wins
								aggregate.TargetStars += entry.ThreeStars
							} else {
								aggregate.LowWins += entry.Wins
							}
							rows = append(rows, entry)
							fixtureKey := fmt.Sprintf("%s/%s/L%d/C%d", formation.name, mode, level, captain)
							if fixtures[fixtureKey] == nil {
								fixtures[fixtureKey] = state
							}
						}
					}
					aggregate.TargetInBand = aggregate.TargetWins*100 >= 50*aggregate.SamplesPerBand && aggregate.TargetWins*100 <= 90*aggregate.SamplesPerBand
					aggregate.LowInBand = aggregate.LowWins*100 <= 25*aggregate.SamplesPerBand
					nodes = append(nodes, aggregate)
					t.Logf("stage=%s target=%d/%d low=%d/%d three_stars=%d", key, aggregate.TargetWins, aggregate.SamplesPerBand, aggregate.LowWins, aggregate.SamplesPerBand, aggregate.TargetStars)
				})
			}
		}
	}
	expectedNodes := 152
	if smoke {
		expectedNodes = 15
	}
	require.Len(t, nodes, expectedNodes)
	require.Len(t, rows, expectedNodes*len(highSeasReviewFormations)*2)
	guildRaidReviewWrite(t, "high-seas-playable-matrix.json", map[string]any{
		"rows": rows, "nodes": nodes, "groups": len(rows), "fights": len(rows) * seeds, "seeds": seeds, "seed_start": seedStart,
		"source_sha256": highSeasPlayableReviewHashes(t), "formations": highSeasReviewTeams(),
		"representative_smoke_only": smoke,
		"policy":                    "Fixed historical numeric training control with explicitly selected first legal awakening branch. Cards below level50 use six stars/awakening1, cards at least50 use seven stars/awakening2. Peak never exceeds current card/captain level. Every fixture passes artifact, effort, captain, progression, build and investment validation. Captain follows the chapter unlock level; lower card level is target minus8. Existing prerequisite flags are seeded for independent node combat coverage; this is not a continuous account acquisition or cultivation playthrough. Band flags are observations, not pass/fail assertions.",
	})
	guildRaidReviewWrite(t, "high-seas-playable-fixtures.json", fixtures)
}

func TestGachaHighSeasPlayableMaterialSources(t *testing.T) {
	seeds, seedStart := highSeasPlayableReviewParameters(t)
	seedStart += 1000
	type result struct {
		Stage      string                  `json:"stage"`
		Formation  string                  `json:"formation"`
		Materials  []string                `json:"materials"`
		Level      int                     `json:"card_and_captain_level"`
		Grade      int                     `json:"break_grade"`
		Plus       int                     `json:"break_plus"`
		Power      int                     `json:"power"`
		Wins       int                     `json:"wins"`
		ThreeStars int                     `json:"three_stars"`
		Fights     []highSeasPlayableFight `json:"fights"`
	}
	var rows []result
	fixtures := map[string]*GachaGameState{}
	coveredMaterials, coveredStages := map[string]bool{}, map[string]bool{}
	for tierIndex, tier := range gachaTraining.BreakMaterials {
		var route []string
		for _, chapter := range gachaVoyage.Chapters[4:] {
			if first := gachaVoyage.Stages[chapter.Routes["story"][0]]; first.CaptainMin == tier.Level {
				route = chapter.Routes["story"]
				break
			}
		}
		require.Len(t, route, 3)
		require.Equal(t, tier.Materials, gachaBreakMaterials(6, tierIndex+1))
		for _, key := range route {
			point := gachaVoyage.Stages[key]
			var materials []string
			for _, prize := range point.Prize {
				if tier.Materials[prize.Item] > 0 && prize.Amount > 0 {
					materials = append(materials, prize.Item)
					coveredMaterials[prize.Item] = true
				}
			}
			slices.Sort(materials)
			require.NotEmpty(t, materials)
			coveredStages[key] = true
			t.Run(key, func(t *testing.T) {
				threeStars := 0
				for _, formation := range highSeasReviewFormations {
					state := guildTrainedReviewPlayer(t, formation.team, tier.Level, "mature")
					for _, id := range formation.team {
						state.Girls[id].Training.Grade = 6
						state.Girls[id].Training.Plus = tierIndex
					}
					for _, requiredTier := range gachaTraining.BreakMaterials {
						for id := range requiredTier.Materials {
							require.Zero(t, state.Mats[id], "the source must be farmable before its own breakthrough materials are granted")
						}
					}
					validateHighSeasPlayableFixture(t, state)
					highSeasPlayableOpenNode(t, state, point)
					power, err := GachaSquadPower(state)
					require.NoError(t, err)
					stage, err := issueGachaCombatStage(point.GachaStage, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
					require.NoError(t, err)
					entry := result{Stage: key, Formation: formation.name, Materials: materials, Level: tier.Level, Grade: 6, Plus: tierIndex, Power: power}
					for seed := range seeds {
						report, err := simulateGachaCombat(state, stage, difficultyRNG(seedStart+seed))
						require.NoError(t, err)
						entry.Fights = append(entry.Fights, highSeasPlayableFight{Seed: seedStart + seed, Win: report.Win, Stars: report.Stars,
							Rounds: report.Rounds, Survivors: report.AliveN, TimedOut: report.TimedOut})
						if report.Win {
							entry.Wins++
						}
						if report.Stars == 3 {
							entry.ThreeStars++
							threeStars++
						}
					}
					rows = append(rows, entry)
					fixtures[key+"/"+formation.name] = state
				}
				require.Positive(t, threeStars, "the real legal roster must demonstrate three-star access before buying this breakthrough")
			})
		}
	}
	require.Len(t, coveredStages, 15)
	require.Len(t, coveredMaterials, 20)
	guildRaidReviewWrite(t, "high-seas-playable-materials.json", map[string]any{
		"rows": rows, "fights": len(rows) * seeds, "nodes": len(coveredStages), "materials": len(coveredMaterials),
		"seeds": seeds, "seed_start": seedStart, "source_sha256": highSeasPlayableReviewHashes(t),
		"policy": "Legal mature roster at material opening levels70/90/110/130/150 with red breakthrough plus0/1/2/3/4 already purchased. Stronger other cultivation than the seven-star matrix is explicitly required. All twenty advanced breakthrough material inventories are zero; the next breakthrough is unpurchased. Prerequisite clear flags are seeded, so this tests source farmability rather than a complete account route.",
	})
	guildRaidReviewWrite(t, "high-seas-playable-material-fixtures.json", fixtures)
}

// A small trained-team witness supplements the unchanged weak-team smoke.
// It proves an observed route at the requested 50/55/58 level offsets without
// pretending that the seven-star control remains sufficient after hardening.
func TestGachaHighSeasTrainedStrengthWitness(t *testing.T) {
	_, seedStart := highSeasPlayableReviewParameters(t)
	var rows []highSeasPlayableRow
	for _, chapterIndex := range []int{0, 2, 6, 12, 18} {
		chapter := gachaVoyage.Chapters[chapterIndex+4]
		captain := 60 + chapterIndex*5
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			level := captain - []int{10, 5, 2}[tier]
			route := chapter.Routes[mode]
			key := route[len(route)-1]
			t.Run(key, func(t *testing.T) {
				wins := 0
				for _, formation := range highSeasReviewFormations {
					state := guildTrainedReviewPlayer(t, formation.team, level, "mature")
					state.Captain.Level = captain
					validateHighSeasPlayableFixture(t, state)
					point := gachaVoyage.Stages[key]
					highSeasPlayableOpenNode(t, state, point)
					stage, err := issueGachaCombatStage(point.GachaStage, &GachaRunSnapshot{Squad: formation.team}, state.Cleared)
					require.NoError(t, err)
					power, err := GachaSquadPower(state)
					require.NoError(t, err)
					row := highSeasPlayableRow{Stage: key, Mode: mode, Formation: formation.name,
						Captain: captain, Level: level, Target: true, Power: power, Samples: 3}
					for offset := range row.Samples {
						seed := seedStart + 2000 + offset
						report, err := simulateGachaCombat(state, stage, difficultyRNG(seed))
						require.NoError(t, err)
						row.Fights = append(row.Fights, highSeasPlayableFight{Seed: seed, Win: report.Win, Stars: report.Stars,
							Rounds: report.Rounds, Survivors: report.AliveN, TimedOut: report.TimedOut})
						if report.Win {
							row.Wins++
							wins++
						}
						if report.Stars == 3 {
							row.ThreeStars++
						}
					}
					rows = append(rows, row)
				}
				require.Positive(t, wins, "no trained-team clear witness at the chapter's target card level")
			})
		}
	}
	guildRaidReviewWrite(t, "high-seas-trained-witness.json", map[string]any{
		"rows": rows, "fights": 90, "nodes": 15, "source_sha256": highSeasPlayableReviewHashes(t),
		"policy": "Legal mature investment; target levels chapter minus10/5/2. Five representative chapters only, three seeds per team. No win-rate band optimization.",
	})
}
