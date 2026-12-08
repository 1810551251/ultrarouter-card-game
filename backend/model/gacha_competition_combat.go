package model

import (
	"fmt"
	"maps"
	"math/big"
	"math/rand/v2"
)

type GachaCompetitionBout struct {
	Report   *GachaBattleReport `json:"report"`
	LeftWin  bool               `json:"left_win"`
	Decision string             `json:"decision"`
}

// Both sides enter with their original full-team HP denominator, including
// already fallen members. Carry HP is optional and belongs to the caller.
func fightGachaCompetition(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
	a, err := gachaSquadUnits(left.state(), "ally", "a")
	if err != nil {
		return nil, nil, nil, err
	}
	b, err := gachaSquadUnits(right.state(), "enemy", "e")
	if err != nil {
		return nil, nil, nil, err
	}
	maxHP := [2]int64{}
	for _, u := range a {
		maxHP[0] += int64(u.MaxHP)
	}
	for _, u := range b {
		maxHP[1] += int64(u.MaxHP)
	}
	restoreAdventureHealth(a, leftHP)
	restoreAdventureHealth(b, rightHP)
	for n, team := range [][]*gachaCombatUnit{a, b} {
		prior := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := prior[u.GirlID]
			restoreChipCarry(u, v.ChipCarry)
			if v.RescueUsed {
				u.gemState().Rescued = true
			}
			if u.curio != nil {
				if v.CurioUses != nil {
					u.curio.Uses = maps.Clone(v.CurioUses)
				}
				u.curio.First = v.CurioFirst
				u.curio.Started = v.CurioStarted
			}
		}
	}
	report := &GachaBattleReport{Waves: [][]GachaBattleUnit{{}}, Events: []GachaBattleEvent{}}
	for _, u := range a {
		report.Allies = append(report.Allies, u.GachaBattleUnit)
	}
	for _, u := range b {
		report.Waves[0] = append(report.Waves[0], u.GachaBattleUnit)
	}
	combat := gachaCombat{allies: a, waves: [][]*gachaCombatUnit{b}, rng: rng, formula: gachaCatalog.Formula, report: report, pvp: true}
	combat.gemImmortalUsed, combat.chipTeamRescueUsed = map[string]bool{}, map[string]bool{}
	for n, team := range [][]*gachaCombatUnit{a, b} {
		prior := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := prior[u.GirlID]
			combat.gemImmortalUsed[u.Side] = combat.gemImmortalUsed[u.Side] || v.TeamImmortalUsed
			combat.chipTeamRescueUsed[u.Side] = combat.chipTeamRescueUsed[u.Side] || v.TeamChipRescueUsed
		}
	}
	if _, err := combat.run(60); err != nil {
		return nil, nil, nil, err
	}
	win, decision := report.Win, "击败对手"
	na, nb := len(gachaLivingUnits(a)), len(gachaLivingUnits(b))
	if report.TimedOut || na == 0 && nb == 0 {
		if na != nb {
			win = na > nb
			decision = "存活人数裁定"
		} else {
			hp := [2]int64{}
			for _, u := range a {
				hp[0] += int64(max(0, u.HP))
			}
			for _, u := range b {
				hp[1] += int64(max(0, u.HP))
			}
			x := new(big.Int).Mul(big.NewInt(hp[0]), big.NewInt(maxHP[1]))
			y := new(big.Int).Mul(big.NewInt(hp[1]), big.NewInt(maxHP[0]))
			if x.Cmp(y) != 0 {
				win = x.Cmp(y) > 0
				decision = "全队剩余生命比例裁定"
			} else {
				sides := map[string]int{}
				for _, u := range a {
					sides[u.UID] = 0
				}
				for _, u := range b {
					sides[u.UID] = 1
				}
				damage := [2]int64{}
				for _, event := range report.Events {
					for _, target := range event.Targets {
						if target.Cost {
							continue
						}
						if side, ok := sides[target.UID]; ok {
							damage[1-side] += int64(target.Damage + target.Absorbed)
							damage[side] += int64(target.Reflected)
						}
					}
				}
				if damage[0] != damage[1] {
					win = damage[0] > damage[1]
					decision = "有效伤害裁定"
				} else {
					win = rng.IntN(2) == 0
					decision = "全部相同时服务器等概率裁定"
				}
			}
		}
		report.Events = append(report.Events, GachaBattleEvent{Seq: len(report.Events) + 1, Round: report.Rounds, Kind: "notice", SkillName: fmt.Sprintf("%s：%s获胜", decision, map[bool]string{true: "左方", false: "右方"}[win]), Targets: []GachaBattleTarget{}, Units: []GachaBattleSnapshot{}})
	}
	report.Win = win
	leftHP, rightHP = recordAdventureHealth(a, leftHP), recordAdventureHealth(b, rightHP)
	for n, team := range [][]*gachaCombatUnit{a, b} {
		health := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := health[u.GirlID]
			v.ChipCarry = chipCarry(u)
			v.TeamImmortalUsed = combat.gemImmortalUsed[u.Side]
			v.TeamChipRescueUsed = combat.chipTeamRescueUsed[u.Side]
			v.RescueUsed = u.gem != nil && u.gem.Rescued || u.Joinery != nil && u.Joinery.RescueUsed
			if u.curio != nil {
				v.CurioUses = maps.Clone(u.curio.Uses)
				v.CurioFirst = u.curio.First
				v.CurioStarted = u.curio.Started
			}
			health[u.GirlID] = v
		}
	}
	return &GachaCompetitionBout{Report: report, LeftWin: win, Decision: decision}, leftHP, rightHP, nil
}
