package model

import (
	"math/rand/v2"
	"slices"
)

var almanacCrew = []string{"c08", "c07", "c28", "c16", "c04", "c06"}

func validateAlmanacTrial(in GachaActionIntent) error {
	if in.Count == nil || *in.Count < 0 || *in.Count > 4 {
		return ErrGachaIntent
	}
	q := *in.Count
	if q == 0 {
		if in.Squad != nil || in.Choice == nil || !slices.Contains(almanacWishes, *in.Choice) {
			return ErrGachaIntent
		}
		return nil
	}
	if in.Squad == nil || q < 4 && in.Choice != nil || q == 4 && (in.Choice == nil || (*in.Choice != "left" && *in.Choice != "right")) {
		return ErrGachaIntent
	}
	ids := *in.Squad
	if len(ids) != []int{0, 4, 4, 6, 6}[q] || q == 1 && ids[3] != "c06" {
		return ErrGachaIntent
	}
	for i, id := range ids {
		if !slices.Contains(almanacCrew, id) || slices.Contains(ids[:i], id) {
			return ErrGachaIntent
		}
	}
	return nil
}

func prepareAlmanacBattle(b *gachaCombat, stage GachaStage) {
	for i, u := range b.allies {
		switch stage.drill {
		case 0:
			if i == 0 {
				u.Rage = 100
			} else {
				u.HP = u.MaxHP / 2
			}
		case 1:
			if i == 0 {
				u.Taunt = 1
			}
		case 2:
			b.roundLimit = 6
			if i == 0 {
				u.Rage = 100
			}
		case 3:
			if stage.shore == 1 {
				b.roundLimit = 6
			}
		case 4:
			if stage.bridge {
				u.Shield = u.MaxHP / 3
			} else {
				u.Rage = 100
			}
			if stage.shore == 1 && i == 0 {
				u.Taunt = 2
			}
		}
	}
}

func almanacTrial(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	q := *in.Count
	var teams [][]string
	if q == 0 {
		teams = [][]string{{*in.Choice, "c08", "c06", "c01"}}
	} else if q <= 2 {
		teams = [][]string{*in.Squad}
	} else {
		teams = [][]string{(*in.Squad)[:3], (*in.Squad)[3:]}
	}
	success := true
	for i, team := range teams {
		trial := &GachaGameState{Squad: team, Girls: map[string]*GachaOwnedGirl{}}
		for _, id := range team {
			trial.Girls[id] = &GachaOwnedGirl{Star: 3, Level: 20, Gems: newGachaGemSlots()}
		}
		stage := GachaStage{ID: "almanac", Name: "同舟归港", Waves: 1, EnemyCount: 3, EnemyLv: 20, StarRound: 6, HPScale: 4, AtkScale: 2.0, drill: q, shore: i}
		switch q {
		case 1:
			stage.Waves = 2
			stage.HPScale = 2.2
			stage.AtkScale = 3
		case 2:
			stage.HPScale = 4.5
		case 3:
			if i == 0 {
				stage.Mechanic = "venom"
			} else {
				stage.HPScale = 2.5
			}
		case 4:
			stage.bridge = (i == 0) == (*in.Choice == "left")
			if i == 0 {
				stage.Mechanic = "silence"
			} else {
				stage.AtkScale = 4
			}
		}
		// Keep the same encounter for retries and side-by-side character trials.
		rng := rand.New(rand.NewPCG(uint64(q+1), uint64(i+1)))
		report, err := simulateGachaCombat(trial, stage, rng)
		if err != nil {
			return err
		}
		out.Practice = append(out.Practice, report)
		success = success && report.Win
		if q == 1 {
			for _, e := range report.Events {
				for _, unit := range e.Units {
					if unit.UID == report.Allies[3].UID {
						success = success && unit.Alive
					}
				}
			}
		}
		if q == 2 {
			casts := 0
			for _, e := range report.Events {
				if e.Skill && !e.Passive && !e.Skipped && e.Round <= 6 && slices.ContainsFunc(report.Allies, func(u GachaBattleUnit) bool { return u.UID == e.Src }) {
					casts++
				}
			}
			success = success && casts >= 2
		}
	}
	if q > 0 {
		page := &s.Almanac.Pages[q-1]
		page.Attempts = min(999, page.Attempts+1)
		if success {
			out.Drops = append(out.Drops, "编队成功")
			if !page.Solved {
				page.Solved = true
				s.Almanac.add(200)
			}
		} else {
			out.Drops = append(out.Drops, "本次未达成编队目标")
		}
	}
	return nil
}
