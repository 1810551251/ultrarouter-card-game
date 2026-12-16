package model

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

type GachaDualTier struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Members    int        `json:"members"`
	Level      int        `json:"level"`
	Stars      int        `json:"stars"`
	Enemy      int        `json:"enemy"`
	HP         [2]float64 `json:"hp"`
	Attack     float64    `json:"attack"`
	Resistance int        `json:"resistance"`
	Stamina    int        `json:"stamina"`
	Gold       int        `json:"gold"`
	Dust       int        `json:"dust"`
	Fast       int        `json:"fast"`
}

var gachaDualTiers = []GachaDualTier{
	{"bronze", "铜", 3, 30, 2, 50, [2]float64{1.6, 2.2}, 1.1, 10, 10, 700, 8, 10},
	{"silver", "银", 4, 40, 3, 62, [2]float64{2.2, 3}, 1.3, 20, 14, 1500, 20, 12},
	{"gold", "金", 5, 55, 4, 72, [2]float64{2.8, 3.8}, 1.5, 30, 18, 2300, 30, 14},
}
var gachaDualMechanics = []string{"barrier", "regrowth", "reflection", "silence", "venom", "fury"}

type GachaDualWings struct {
	Week        string                  `json:"week"`
	Revision    int                     `json:"revision"`
	Candidates  []string                `json:"candidates"`
	Tier        string                  `json:"tier"`
	Mechanic    string                  `json:"mechanic"`
	Double      bool                    `json:"double"`
	Teams       []GachaAdventureDefense `json:"teams,omitempty"`
	Rules       *GachaDualTier          `json:"rules,omitempty"`
	Phase       int                     `json:"phase"`
	Intel       int                     `json:"intel"`
	IntelGoals  []string                `json:"intel_goals,omitempty"`
	Will        int                     `json:"will"`
	Rounds      int                     `json:"rounds"`
	Deaths      int                     `json:"deaths"`
	CleanWins   int                     `json:"clean_wins"`
	SwapUsed    bool                    `json:"swap_used"`
	GoldPaid    int                     `json:"gold_paid"`
	DustPaid    int                     `json:"dust_paid"`
	Refunded    int                     `json:"refunded"`
	Grade       string                  `json:"grade"`
	Score       int                     `json:"score"`
	BestRounds  int                     `json:"best_rounds"`
	BestScore   int                     `json:"best_score"`
	LastRequest string                  `json:"last_request,omitempty"`
	ReadyAt     int64                   `json:"ready_at,omitempty"`
}

type gachaDualCombat struct {
	Intel, Will int
	Extra       string
	Strength    float64
}

// With no dual context these helpers preserve the existing single-mechanic rules.
func (b *gachaCombat) dualMechanicStrength(key string) float64 {
	if b.dual == nil {
		if b.mechanic == key {
			return 1
		}
		return 0
	}
	if b.mechanic == key {
		return b.dual.Strength
	}
	if b.dual.Extra == key {
		return .7 * b.dual.Strength
	}
	return 0
}
func (b *gachaCombat) dualSourceAlive() bool {
	if b.dual == nil {
		return true
	}
	return len(b.waves) > 0 && len(b.waves[0]) > 0 && b.waves[0][0].Alive
}

func syncDualWings(s *GachaGameState, now time.Time) error {
	d := s.Progression.DualWings
	if d == nil || d.Week != gachaWeekKey(now) {
		choices := slices.Clone(gachaDualMechanics)
		rng := dispatchRNG(dispatchSeed("dual-wings", gachaWeekKey(now)))
		rng.Shuffle(len(choices), func(i, j int) { choices[i], choices[j] = choices[j], choices[i] })
		d = &GachaDualWings{Week: gachaWeekKey(now), Revision: 1, Candidates: choices[:3]}
		if s.Progression.Dual.Week == d.Week && s.Progression.Dual.Cleared {
			d.GoldPaid, d.DustPaid = gachaCatalog.ActivityPayouts.DualGold, 20
		}
		s.Progression.DualWings = d
	}
	// An old two-battle run may settle after the new weekly record was created.
	if s.Progression.Dual.Week == d.Week && s.Progression.Dual.Cleared {
		d.GoldPaid = max(d.GoldPaid, gachaCatalog.ActivityPayouts.DualGold)
		d.DustPaid = max(d.DustPaid, 20)
	}
	if d.Revision < 1 || d.Phase < 0 || d.Phase > 2 || d.Refunded < 0 || d.Refunded > 14 || d.GoldPaid < 0 || d.DustPaid < 0 || d.Intel < 0 || d.Intel > 3 || d.Will < 0 || d.Will > 3 || d.ReadyAt < 0 || len(d.Candidates) != 3 || len(d.Teams) != 0 && len(d.Teams) != 2 {
		return ErrGachaRunState
	}
	for _, m := range d.Candidates {
		if !slices.Contains(gachaDualMechanics, m) {
			return ErrGachaRunState
		}
	}
	if len(d.Teams) > 0 && (d.Rules == nil || !slices.Contains(d.Candidates, d.Mechanic) || d.Rules.Stamina < 1 || d.Rules.Stamina > 18 || d.Rules.Fast < 1) {
		return ErrGachaRunState
	}
	return nil
}

func validateDualWingsIntent(in GachaActionIntent) error {
	if !slices.Contains([]string{"dual_prepare", "dual_replace", "dual_fight"}, in.Action) || in.Count == nil || *in.Count < 1 || in.OpponentID != nil || in.Config != nil || in.Materials != nil || in.Enabled != nil || in.RoomID != nil || in.QueueID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "dual_prepare":
		if in.Squad == nil || len(*in.Squad) < 6 || len(*in.Squad) > 12 || in.Choice == nil || in.ItemID == nil || in.GirlID != nil {
			return ErrGachaIntent
		}
	case "dual_replace":
		if in.GirlID == nil || in.ItemID == nil || in.Choice != nil || in.Squad != nil {
			return ErrGachaIntent
		}
	case "dual_fight":
		if in.GirlID != nil || in.ItemID == nil || !validGachaWeek(*in.ItemID) || in.Choice != nil || in.Squad != nil {
			return ErrGachaIntent
		}
	}
	return nil
}

// Revisions restart each week. Bind all three actions to the issued week so a
// delayed prepare/replace cannot match the same revision in a later edition.
// Fight uses the week alone; prepare/replace use week:split or week:outgoing.
func dualWingsIntentPeriod(in GachaActionIntent) (string, string, error) {
	if in.ItemID == nil {
		return "", "", ErrGachaIntent
	}
	if in.Action == "dual_fight" {
		if !validGachaWeek(*in.ItemID) {
			return "", "", ErrGachaIntent
		}
		return *in.ItemID, "", nil
	}
	week, value, ok := strings.Cut(*in.ItemID, ":")
	if !ok || !validGachaWeek(week) || value == "" || strings.Contains(value, ":") {
		return "", "", ErrGachaIntent
	}
	return week, value, nil
}

func applyDualWings(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if err := validateDualWingsIntent(in); err != nil {
		return err
	}
	week, item, err := dualWingsIntentPeriod(in)
	if err != nil {
		return err
	}
	if week != gachaWeekKey(now) {
		return ErrGachaConfigVersion
	}
	if err := syncDualWings(s, now); err != nil {
		return err
	}
	d := s.Progression.DualWings
	if *in.Count != d.Revision {
		return ErrGachaConfigVersion
	}
	if d.ReadyAt > now.UnixMilli() {
		return &GachaRestError{Until: d.ReadyAt}
	}
	switch in.Action {
	case "dual_prepare":
		if !contractFeature(s, "dual") || !s.Cleared["s6"] || len(d.Teams) > 0 && d.Phase != 2 || s.Progression.Dual.Phase == 1 && !s.Progression.Dual.Cleared {
			return ErrGachaProgressionLimit
		}
		p := strings.Split(*in.Choice, ":")
		if len(p) != 3 || !slices.Contains(d.Candidates, p[1]) || p[2] != "single" && p[2] != "double" {
			return ErrGachaIntent
		}
		i := slices.IndexFunc(gachaDualTiers, func(t GachaDualTier) bool { return t.ID == p[0] })
		if i < 0 || p[2] == "double" && p[0] != "gold" {
			return ErrGachaIntent
		}
		rules := gachaDualTiers[i]
		n, err := strconv.Atoi(item)
		if err != nil || n < rules.Members || n > 6 || len(*in.Squad)-n < rules.Members || len(*in.Squad)-n > 6 {
			return ErrGachaDualTeam
		}
		for j, id := range *in.Squad {
			own := s.Girls[id]
			if !gachaCardOwned(own) || own.Level < rules.Level || own.Star < rules.Stars || slices.Contains((*in.Squad)[:j], id) {
				return ErrGachaDualTeam
			}
		}
		teams := []GachaAdventureDefense{}
		for _, ids := range [][]string{(*in.Squad)[:n], (*in.Squad)[n:]} {
			copy := *s
			copy.Squad = slices.Clone(ids)
			teams = append(teams, adventureDefense(&copy))
		}
		d.Teams, d.Rules, d.Tier, d.Mechanic, d.Double = teams, &rules, p[0], p[1], p[2] == "double"
		d.Phase, d.Intel, d.Will, d.Rounds, d.Deaths, d.CleanWins = 0, 0, 0, 0, 0, 0
		d.SwapUsed, d.Grade, d.Score, d.IntelGoals = false, "", 0, nil
		d.Revision++
		out.Drops = append(out.Drops, "双翼两队及培养配置已锁定；第一战胜利后第二队可换一人")
	case "dual_replace":
		if d.Phase != 1 || d.SwapUsed || len(d.Teams) != 2 || d.Rules == nil {
			return ErrGachaProgressionLimit
		}
		index := slices.Index(d.Teams[1].Squad, item)
		own := s.Girls[*in.GirlID]
		if index < 0 || !gachaCardOwned(own) || own.Level < d.Rules.Level || own.Star < d.Rules.Stars || slices.Contains(d.Teams[0].Squad, *in.GirlID) || slices.Contains(d.Teams[1].Squad, *in.GirlID) {
			return ErrGachaDualTeam
		}
		copy := *s
		copy.Squad = []string{*in.GirlID}
		fresh := adventureDefense(&copy)
		d.Teams[1].Squad[index] = *in.GirlID
		d.Teams[1].Girls[*in.GirlID] = fresh.Girls[*in.GirlID]
		if d.Teams[1].PowerVersion < gachaRoleAwakeningVersion {
			d.Teams[1].RoleSubstitute = *in.GirlID
		}
		if d.Teams[1].Sigils == nil {
			d.Teams[1].Sigils = map[string]*GachaSigil{}
		}
		for id, sigil := range fresh.Sigils {
			d.Teams[1].Sigils[id] = sigil
		}
		d.SwapUsed = true
		d.Revision++
		out.Drops = append(out.Drops, "第二队已替换一名成员，站位保持原位")
	case "dual_fight":
		if d.Week != *in.ItemID || d.Phase >= 2 || len(d.Teams) != 2 || d.Rules == nil {
			return ErrGachaProgressionLimit
		}
		if err := checkGachaRunRest(s, now); err != nil {
			return err
		}
		r := *d.Rules
		if s.Stamina < r.Stamina {
			return ErrGachaFunds
		}
		phase := d.Phase
		mechanic := d.Mechanic
		if phase == 1 {
			mechanic = gachaDualMechanics[(slices.Index(gachaDualMechanics, mechanic)+2)%6]
		}
		stage := GachaStage{ID: "dual_wings", Name: fmt.Sprintf("双翼试炼·%s档·第%d战", r.Name, phase+1), EnemyLv: r.Enemy, EnemyElem: weeklyBossElement(d.Week), EnemyRes: r.Resistance, EnemyCount: 3, Waves: 2, StarRound: r.Fast, HPScale: r.HP[phase], AtkScale: r.Attack, Mechanic: mechanic}
		if phase == 1 {
			stage.Waves, stage.HasBoss = 1, true
		}
		state := d.Teams[phase].state()
		state.dualCombat = &gachaDualCombat{Strength: 1}
		if phase == 1 {
			state.dualCombat.Intel, state.dualCombat.Will = d.Intel, d.Will
			if d.Intel >= 3 {
				state.dualCombat.Strength = .5
			}
		}
		if phase == 0 && d.Double {
			state.dualCombat.Extra = gachaDualMechanics[(slices.Index(gachaDualMechanics, mechanic)+1)%6]
		}
		report, err := SimulateGachaCombat(state, stage)
		if err != nil {
			return err
		}
		if err := spendGachaStamina(s, r.Stamina, now, &out.Drops); err != nil {
			return err
		}
		d.ReadyAt = now.UnixMilli() + int64(report.DurationMS)
		trackGachaRunStart(s, now, d.ReadyAt)
		d.Revision++
		d.LastRequest = in.RequestID
		if !report.Win {
			refund := min(r.Stamina/2, 14-d.Refunded)
			if s.Stamina > gachaMaxResource-refund {
				return ErrGachaCapacity
			}
			s.Stamina += refund
			d.Refunded += refund
			out.Drops = append(out.Drops, fmt.Sprintf("挑战失败，返还%d体力；本周已返还%d/14", refund, d.Refunded))
		} else {
			d.Rounds += report.Rounds
			deaths := max(0, report.TotalN-report.AliveN)
			d.Deaths += deaths
			if deaths == 0 {
				d.CleanWins++
			}
			recordGachaProgressionActivity(s, "dual", now)
			if phase == 0 {
				d.IntelGoals, d.Will = dualFirstGoals(report, mechanic, r.Fast)
				d.Intel = len(d.IntelGoals)
				out.Drops = append(out.Drops, fmt.Sprintf("第一战完成：情报%d点，遗志%d层；第二队可换一人", d.Intel, d.Will))
			} else {
				gold, dust := dualWingsReward(d, r)
				goldDelta, dustDelta := max(0, gold-d.GoldPaid), max(0, dust-d.DustPaid)
				goldDelta *= gachaGoldUnit
				if s.Gold > gachaMaxGold-goldDelta || s.Mats["sigil_dust"] > gachaMaxResource-dustDelta {
					return ErrGachaCapacity
				}
				s.Gold += goldDelta
				s.Mats["sigil_dust"] += dustDelta
				d.GoldPaid = max(d.GoldPaid, gold)
				d.DustPaid = max(d.DustPaid, dust)
				d.BestScore = max(d.BestScore, d.Score)
				if d.BestRounds == 0 || d.Rounds < d.BestRounds {
					d.BestRounds = d.Rounds
				}
				out.Drops = append(out.Drops, fmt.Sprintf("%s评级（%d分），本周补差：金币+%d、灵印粉尘+%d", d.Grade, d.Score, goldDelta, dustDelta))
			}
			d.Phase++
		}
		out.ActivityBattle = &GachaActivityBattle{Mode: "dual", Name: stage.Name, Report: report, Drops: slices.Clone(out.Drops)}
	}
	return nil
}

func dualFirstGoals(r *GachaBattleReport, mechanic string, fast int) ([]string, int) {
	goals := []string{}
	if r.Rounds <= fast {
		goals = append(goals, "速攻")
	}
	if r.AliveN == r.TotalN {
		goals = append(goals, "稳固")
	}
	allies := map[string]bool{}
	hp := 0
	for _, u := range r.Allies {
		allies[u.UID] = true
		hp += u.MaxHP
	}
	cast, dead, willAtDeath := map[string]bool{}, map[string]bool{}, map[string]bool{}
	reflected, poisonPeak := 0, 0
	broken, coreKilled, silenceCleared, beforeFury := false, false, false, true
	for _, e := range r.Events {
		if e.Kind == "action" && e.Skill && !e.Skipped && allies[e.Src] {
			cast[e.Src] = true
		}
		for _, hit := range e.Targets {
			if allies[e.Src] {
				reflected += hit.Reflected
			}
			if !allies[hit.UID] && hit.Absorbed > 0 {
				for _, u := range e.Units {
					if u.UID == hit.UID && u.Shield == 0 && e.Wave == 0 {
						broken = true
					}
				}
			}
		}
		for _, u := range e.Units {
			if allies[u.UID] {
				poisonPeak = max(poisonPeak, u.PoisonLayers)
				if !u.Alive && !dead[u.UID] {
					dead[u.UID] = true
					willAtDeath[u.UID] = cast[u.UID]
				}
			} else {
				if u.UID == "e0" && e.Wave == 0 && !u.Alive {
					silenceCleared = true
					if e.Round < 3 {
						coreKilled = true
					}
				}
				if u.AtkUp > 0 {
					beforeFury = false
				}
			}
		}
	}
	success := map[string]bool{"barrier": broken, "regrowth": coreKilled, "silence": silenceCleared, "reflection": reflected*100 <= hp*15, "venom": poisonPeak <= 3, "fury": beforeFury}[mechanic]
	if success {
		goals = append(goals, "破机制")
	}
	will := 0
	for _, v := range willAtDeath {
		if v {
			will++
		}
	}
	return goals, min(3, will)
}

func dualWingsReward(d *GachaDualWings, r GachaDualTier) (int, int) {
	d.Score = 50 + 10*d.CleanWins + 4*d.Intel
	if d.Rounds <= r.Fast*2 {
		d.Score += 20
	} else if d.Rounds <= r.Fast*2+2 {
		d.Score += 10
	}
	d.Score = min(100, d.Score)
	d.Grade = "B"
	if d.Score >= 85 {
		d.Grade = "S"
	} else if d.Score >= 70 {
		d.Grade = "A"
	}
	gold, dust := r.Gold, r.Dust
	if r.ID == "silver" {
		if d.Grade == "S" {
			dust += 3
		} else if d.Grade == "A" {
			dust++
		}
	}
	if r.ID == "gold" {
		if d.Grade == "S" {
			dust += 5
		} else if d.Grade == "A" {
			dust += 2
		}
	}
	if d.Double {
		gold = gold * 110 / 100
		dust += 3
	}
	return gold, dust
}
