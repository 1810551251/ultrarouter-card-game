package model

import (
	"math"
	"testing"
)

// Structural/growth checks only: intentionally no win-rate or balance matrix.
func TestMigrationCatalogAndDifficulty(t *testing.T) {
	count, bosses := 0, 0
	for _, c := range gachaMigration.Chapters {
		for id, n := range c.Nodes {
			p := gachaVoyage.Stages[id]
			if p == nil || p.Name != n.Name || p.Description != n.Description || p.EnemyCount != 6 || p.Waves != 1 || len(p.MonsterTeam) != 6 || p.Guard != "" || p.Img != c.Image {
				t.Fatalf("invalid migration stage %s", id)
			}
			d := gachaDifficulty.issue(id)
			if d == nil || d.HP != 100 || d.Atk != 100 || d.Def != 100 || d.Level != n.Level || d.Mechanic != "" {
				t.Fatalf("legacy multiplier leaked into %s", id)
			}
			if p.HasBoss {
				bosses++
				if p.MonsterTeam[1] != p.MainBoss || p.MonsterTeam[4] != p.SubBoss {
					t.Fatalf("boss slots %s", id)
				}
			}
			count++
		}
	}
	if count != 202 || bosses != 57 {
		t.Fatalf("unexpected coverage %d / %d", count, bosses)
	}
	if len(gachaVoyage.Stages["s1"].MonsterTeam) != 0 {
		t.Fatal("early chapters changed")
	}
}

func TestGachaBellCourtAndExtendedStory(t *testing.T) {
	for _, id := range []string{"v1s5", "v2s5", "v3s5", "v4s5", "r1", "n6"} {
		t.Run(id, func(t *testing.T) {
			point := gachaVoyage.Stages[id]
			state := battleTestState([]string{"c01", "c06", "c08", "c12"}, 40, 3)
			report, err := simulateGachaCombat(state, gachaCombatStage(point.GachaStage, gachaDifficulty.issue(id)), battleTestRNG())
			if err != nil {
				t.Fatal(err)
			}
			last := report.Waves[len(report.Waves)-1]
			if len(last) != 3 || last[0].Boss || last[1].Boss || !last[2].Boss || last[2].Slot != 4 || last[2].Rage != 100 || last[2].Img != "content/bosses/"+point.BellBoss+"/assets/portrait.webp" {
				t.Fatal("missing bell court or opening cast")
			}
		})
	}
	for _, chapter := range gachaVoyage.Chapters[9:] {
		for _, id := range chapter.Routes["story"] {
			t.Run(id, func(t *testing.T) {
				stage := gachaCombatStage(*gachaStage(id), gachaDifficulty.issue(id))
				state := highSeasReachabilityPlayer(t, highSeasReviewFormations[0].team, gachaVoyage.Stages[id].CaptainMin)
				report, err := simulateGachaCombat(state, stage, difficultyRNG(42))
				if err != nil {
					t.Fatal(err)
				}
				requireHighSeasEncounter(t, stage, report)
				t.Logf("win=%v rounds=%d stars=%d", report.Win, report.Rounds, report.Stars)
			})
		}
	}
}

func TestMigrationSharedGrowthAndLevels(t *testing.T) {
	b := GachaStats{HP: 1000, Atk: 100, Def: 80, Spd: 70}
	hp, atk, def, spd := gachaBaseGrowth(b, 59, 7)
	l, s := gachaCatalog.Growth.LevelStatGrow, gachaCatalog.Growth.StarStatGrow
	expected := []float64{1000 * (1 + l.HP*59) * (1 + s.HP*7), 100 * (1 + l.Atk*59) * (1 + s.Atk*7), 80 * (1 + l.Def*59) * (1 + s.Def*7), 70 * (1 + l.Spd*59) * (1 + s.Spd*7)}
	for i, x := range []float64{hp, atk, def, spd} {
		if math.Abs(x-expected[i]) > .00001 {
			t.Fatal("card growth changed")
		}
	}
	for id := range gachaMigration.Monsters {
		previous := GachaBattleUnit{}
		for level := 60; level <= 150; level++ {
			u, star := migrationEnemy(id, 1, level, "main")
			if star < 8 || star > 12 || u.Level != level || u.MonsterID != id || u.BossRole != "main" || u.MaxHP < previous.MaxHP || u.Atk < previous.Atk || u.SpAtk < previous.SpAtk || u.Def < previous.Def || u.SpDef < previous.SpDef || u.Spd < previous.Spd {
				t.Fatalf("non-monotone cultivation %s at %d", id, level)
			}
			previous = u
		}
	}
}
