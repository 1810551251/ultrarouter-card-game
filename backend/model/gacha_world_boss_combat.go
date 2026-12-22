package model

import (
	cryptorand "crypto/rand"
	"encoding/binary"
	"math"
	"math/rand"
	"slices"
	"sort"
)

type GachaWorldBossReplayAlly struct {
	UID    string `json:"uid"`
	GirlID string `json:"girl_id"`
	Name   string `json:"name"`
	Rarity string `json:"rarity"`
	Elem   string `json:"elem"`
	Role   string `json:"role"`
	Img    string `json:"img"`
	Slot   int    `json:"slot"`
	Level  int    `json:"level"`
	Star   int    `json:"star"`
	MaxHP  int    `json:"max_hp"`
	Atk    int    `json:"atk"`
	Def    int    `json:"def"`
	Spd    int    `json:"spd"`
	Damage int64  `json:"damage"`
}

type GachaWorldBossReplayWing struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	MaxHP         int64  `json:"max_hp"`
	HP            int64  `json:"hp"`
	RespawnRounds int    `json:"respawn_rounds"`
}

type GachaWorldBossReplayBoss struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Phase         int    `json:"phase"`
	PhaseName     string `json:"phase_name"`
	Level         int    `json:"level"`
	ServerMaxHP   int64  `json:"server_max_hp"`
	ServerStartHP int64  `json:"server_start_hp"`
	ServerEndHP   int64  `json:"server_end_hp"`
	MaxToughness  int    `json:"max_toughness"`
	OverloadCap   int    `json:"overload_cap"`
	FrenzyActive  bool   `json:"frenzy_active"`
}

type GachaWorldBossEvent struct {
	TeamHP        map[string]int `json:"team_hp"`
	Type          string         `json:"type"`
	Round         int            `json:"round"`
	Actor         string         `json:"actor,omitempty"`
	ActorName     string         `json:"actor_name,omitempty"`
	Target        string         `json:"target,omitempty"`
	Targets       []string       `json:"targets,omitempty"`
	Skill         string         `json:"skill,omitempty"`
	Elem          string         `json:"elem,omitempty"`
	Ult           bool           `json:"ult,omitempty"`
	Crit          bool           `json:"crit,omitempty"`
	Damage        int64          `json:"damage,omitempty"`
	Heal          int            `json:"heal,omitempty"`
	Shield        int            `json:"shield,omitempty"`
	Hits          int            `json:"hits,omitempty"`
	TotalDamage   int64          `json:"total_damage,omitempty"`
	BossToughness int            `json:"boss_toughness"`
	BossMaxTough  int            `json:"boss_max_tough,omitempty"`
	BossRage      int            `json:"boss_rage,omitempty"`
	Overload      int            `json:"overload,omitempty"`
	Phase         int            `json:"phase,omitempty"`
	LeftWingHP    int64          `json:"left_wing_hp"`
	RightWingHP   int64          `json:"right_wing_hp"`
	BrokenRounds  int            `json:"broken_rounds,omitempty"`
	Enraged       bool           `json:"enraged,omitempty"`
	GazeTarget    string         `json:"gaze_target,omitempty"`
	AllyHP        int            `json:"ally_hp"`
	AllyMaxHP     int            `json:"ally_max_hp,omitempty"`
	AllyShield    int            `json:"ally_shield,omitempty"`
	AllyRage      int            `json:"ally_rage,omitempty"`
	Erosion       int            `json:"erosion,omitempty"`
	Note          string         `json:"note,omitempty"`
}

type GachaWorldBossReplay struct {
	Practice     bool                       `json:"practice"`
	Phantom      bool                       `json:"phantom"`
	MaxRounds    int                        `json:"max_rounds"`
	RoundsPlayed int                        `json:"rounds_played"`
	TotalDamage  int64                      `json:"total_damage"`
	PeakHit      int64                      `json:"peak_hit"`
	BreakCount   int                        `json:"break_count"`
	WingBreaks   int                        `json:"wing_breaks"`
	Enraged      bool                       `json:"enraged"`
	KillingBlow  bool                       `json:"killing_blow"`
	FrenzyActive bool                       `json:"frenzy_active"`
	Boss         GachaWorldBossReplayBoss   `json:"boss"`
	Wings        []GachaWorldBossReplayWing `json:"wings"`
	Allies       []GachaWorldBossReplayAlly `json:"allies"`
	Events       []GachaWorldBossEvent      `json:"events"`
}

type wbAllyActor struct {
	unit        *gachaCombatUnit
	hp          int
	maxHP       int
	shield      int
	rage        int
	erosion     int
	atkUpTurns  int
	atkUpRatio  float64
	defUpTurns  int
	totalDamage int64
	gazeTurns   int
	alive       bool
}

type wbWingState struct {
	id           string
	name         string
	maxHP        int64
	hp           int64
	respawnLeft  int
	respawnTurns int
}

func wbCryptoRNG() *rand.Rand {
	var raw [8]byte
	if _, err := cryptorand.Read(raw[:]); err != nil {
		return rand.New(rand.NewSource(1))
	}
	return rand.New(rand.NewSource(int64(binary.LittleEndian.Uint64(raw[:]))))
}

func wbPhaseForPercent(pct float64) GachaWorldBossPhaseCfg {
	phases := gachaWorldBossCfg.Boss.Phases
	for _, p := range phases {
		if pct <= p.HpThresholdMax && pct >= p.HpThresholdMin {
			return p
		}
	}
	if len(phases) > 0 {
		return phases[len(phases)-1]
	}
	return GachaWorldBossPhaseCfg{Phase: 1, Name: "镇海星骸 · 烬穹", AtkM: 2.85, DefM: 2.65, Spd: 188, CritRate: 0.28, CritDmg: 1.85, Toughness: 24}
}

func simulateGachaWorldBoss(state *GachaGameState, squad []string, level int, serverStartHP, serverMaxHP int64, practice, phantom bool) (*GachaWorldBossReplay, error) {
	if state == nil || len(squad) == 0 || len(squad) > GachaSquadLimit {
		return nil, ErrGachaTeam
	}
	clone := *state
	clone.Squad = slices.Clone(squad)
	units, err := gachaSquadUnits(&clone, "ally", "wb-a")
	if err != nil {
		return nil, err
	}
	rng := wbCryptoRNG()
	cfg := gachaWorldBossCfg.Boss
	if level < 1 {
		level = 1
	}
	hpPct := 100.0
	if serverMaxHP > 0 {
		hpPct = math.Max(0, math.Min(100, float64(serverStartHP)*100.0/float64(serverMaxHP)))
	}
	if phantom {
		hpPct = 100.0
	}
	phaseCfg := wbPhaseForPercent(hpPct)
	frenzyActive := !phantom && serverMaxHP > 0 && hpPct <= float64(cfg.FrenzyHpPercent)

	allies := make([]*wbAllyActor, len(units))
	var teamAtkSum int64
	var teamDefSum int64
	for i, u := range units {
		atk := u.Atk
		if u.SpAtk > atk {
			atk = u.SpAtk
		}
		if atk < 120 {
			atk = 120
		}
		teamAtkSum += int64(atk)
		teamDefSum += int64(max(80, u.Def))
		allies[i] = &wbAllyActor{
			unit:  u,
			hp:    max(500, u.MaxHP),
			maxHP: max(500, u.MaxHP),
			rage:  50,
			alive: true,
		}
	}
	avgAtk := float64(teamAtkSum) / float64(len(allies))
	avgDef := float64(teamDefSum) / float64(len(allies))
	tierScale := 1.0 + float64(level-1)*0.11
	bossBaseAtk := math.Max(380, avgAtk*0.36*phaseCfg.AtkM*tierScale)
	bossBaseDef := math.Max(220, avgDef*0.42*phaseCfg.DefM*tierScale)
	wingBaseHP := int64(math.Max(18000, float64(teamAtkSum)*12.5*tierScale))

	wings := []*wbWingState{
		{id: "left_wing_eclipse_ring", name: "左翼 · 蚀日星环", maxHP: wingBaseHP, hp: wingBaseHP, respawnTurns: 5},
		{id: "right_wing_abyss_bellbone", name: "右翼 · 归墟钟骨", maxHP: wingBaseHP, hp: wingBaseHP, respawnTurns: 5},
	}
	if len(cfg.Parts) >= 2 {
		wings[0].id = cfg.Parts[0].ID
		wings[0].name = cfg.Parts[0].Name
		wings[0].respawnTurns = max(3, cfg.Parts[0].RespawnRounds)
		wings[1].id = cfg.Parts[1].ID
		wings[1].name = cfg.Parts[1].Name
		wings[1].respawnTurns = max(3, cfg.Parts[1].RespawnRounds)
	}

	toughnessMax := max(18, phaseCfg.Toughness)
	toughness := toughnessMax
	brokenRounds := 0
	bossDefDebuffTurns := 0
	bossDefDebuffRatio := 0.0
	bossRage := 25
	sunPressureStacks := 0
	overload := 0
	overloadCap := max(8, cfg.SpecialMechanics.StarDevourOverload.HitThreshold)
	maxRounds := max(1, cfg.MaxRounds)
	enrageRound := max(10, cfg.EnrageRound)

	var totalDamage int64
	var peakHit int64
	breakCount := 0
	wingBreaks := 0
	enraged := false
	events := make([]GachaWorldBossEvent, 0, 260)

	emit := func(ev GachaWorldBossEvent) {
		ev.TeamHP = make(map[string]int, len(allies))
		for _, ally := range allies {
			ev.TeamHP[ally.unit.UID] = max(0, ally.hp)
		}
		ev.TotalDamage = totalDamage
		ev.BossToughness = toughness
		ev.BossMaxTough = toughnessMax
		ev.BossRage = bossRage
		ev.Overload = overload
		ev.Phase = phaseCfg.Phase
		ev.LeftWingHP = wings[0].hp
		ev.RightWingHP = wings[1].hp
		ev.BrokenRounds = brokenRounds
		ev.Enraged = enraged
		events = append(events, ev)
	}

	triggerBreak := func(round int, actorID, actorName string) {
		if brokenRounds > 0 {
			return
		}
		toughness = 0
		brokenRounds = max(1, cfg.SpecialMechanics.ToughnessBreak.DurationRounds)
		breakCount++
		for _, ally := range allies {
			if !ally.alive {
				continue
			}
			ally.rage = min(100, ally.rage+cfg.SpecialMechanics.ToughnessBreak.AlliesGainRage)
			ally.atkUpTurns = max(ally.atkUpTurns, brokenRounds)
			ally.atkUpRatio = math.Max(ally.atkUpRatio, cfg.SpecialMechanics.ToughnessBreak.AlliesAtkBonus)
			if ally.gazeTurns > 0 {
				ally.gazeTurns = 0
			}
		}
		emit(GachaWorldBossEvent{
			Type:      "boss_break",
			Round:     round,
			Actor:     actorID,
			ActorName: actorName,
			Note:      "星骨韧性击破！全队获能 +25、攻击 +20%，Boss 进入 2 回合易伤！",
		})
	}

	damageToughness := func(round, amount int, actorID, actorName string) {
		if brokenRounds > 0 || amount <= 0 {
			return
		}
		toughness -= amount
		if toughness <= 0 {
			triggerBreak(round, actorID, actorName)
		}
	}

	aliveAllies := func() []*wbAllyActor {
		out := make([]*wbAllyActor, 0, len(allies))
		for _, ally := range allies {
			if ally.alive {
				out = append(out, ally)
			}
		}
		return out
	}

	roundsPlayed := 0
	for round := 1; round <= maxRounds; round++ {
		if len(aliveAllies()) == 0 {
			break
		}
		roundsPlayed = round
		roundCrits := 0
		roundUltsOnDebuffed := 0

		// Respawn broken wings
		for _, w := range wings {
			if w.hp <= 0 && w.respawnLeft > 0 {
				w.respawnLeft--
				if w.respawnLeft == 0 {
					w.hp = w.maxHP
					emit(GachaWorldBossEvent{
						Type:   "wing_respawn",
						Round:  round,
						Target: w.id,
						Note:   w.name + " 自星骸重组！",
					})
				}
			}
		}

		// Enrage activation at Round 15
		if round == enrageRound && !enraged {
			enraged = true
			emit(GachaWorldBossEvent{
				Type:  "boss_enrage",
				Round: round,
				Note:  "猩红日蚀降临！烬穹进入狂暴状态，每回合攻击 +35%、无视防御递增！",
			})
		}

		emit(GachaWorldBossEvent{
			Type:  "round_start",
			Round: round,
			Note:  phaseCfg.Name,
		})

		// Black Sun Gaze on rounds 3, 7, 11, 15
		if slices.Contains(cfg.SpecialMechanics.BlackSunGaze.TriggerRounds, round) {
			candidates := aliveAllies()
			if len(candidates) > 0 {
				sort.Slice(candidates, func(i, j int) bool {
					if candidates[i].totalDamage != candidates[j].totalDamage {
						return candidates[i].totalDamage > candidates[j].totalDamage
					}
					return candidates[i].unit.Slot < candidates[j].unit.Slot
				})
				marked := candidates[0]
				marked.gazeTurns = max(1, cfg.SpecialMechanics.BlackSunGaze.DurationRounds)
				emit(GachaWorldBossEvent{
					Type:       "black_sun_gaze",
					Round:      round,
					GazeTarget: marked.unit.UID,
					ActorName:  marked.unit.Name,
					Note:       "黑日凝视锁定 " + marked.unit.Name + "（伤害 +45%、获能 +20，未破韧将遭处决）",
				})
			}
		}

		// Build turn order (allies + Boss)
		type turnEntry struct {
			isBoss bool
			ally   *wbAllyActor
			spd    int
			order  int
		}
		order := make([]turnEntry, 0, len(allies)+1)
		for _, ally := range allies {
			if ally.alive {
				order = append(order, turnEntry{ally: ally, spd: max(60, ally.unit.Spd), order: ally.unit.Slot})
			}
		}
		bossSpd := phaseCfg.Spd
		if wings[1].hp > 0 {
			bossSpd += 20
		}
		if brokenRounds > 0 {
			bossSpd = int(float64(bossSpd) * (1.0 - cfg.SpecialMechanics.ToughnessBreak.ActionBarPushback))
		}
		order = append(order, turnEntry{isBoss: true, spd: bossSpd, order: 99})
		sort.Slice(order, func(i, j int) bool {
			if order[i].spd != order[j].spd {
				return order[i].spd > order[j].spd
			}
			return order[i].order < order[j].order
		})

		for _, actor := range order {
			if len(aliveAllies()) == 0 {
				break
			}
			if !actor.isBoss {
				ally := actor.ally
				if !ally.alive {
					continue
				}
				isUlt := ally.rage >= 100
				skill := ally.unit.girl.Skills.Normal
				skillMult := skill.Mult
				hits := max(1, skill.Hits)
				if isUlt {
					skill = ally.unit.girl.Skills.Skill
					if ally.unit.activeSkill != nil && ally.unit.activeSkill.Name != "" {
						skill = *ally.unit.activeSkill
					}
					skillMult = math.Max(1.45, skill.Mult)
					hits = max(1, skill.Hits)
					ally.rage = min(100, ally.unit.castRefund)
				} else {
					if skillMult <= 0 {
						skillMult = 1.0
					}
					rageGain := 34 + ally.unit.rageBonus
					if ally.gazeTurns > 0 {
						rageGain += cfg.SpecialMechanics.BlackSunGaze.AllyRagePerAction
					}
					ally.rage = min(100, ally.rage+rageGain)
				}

				// Support heal / shield skills still deal secondary resonance damage so every slot feels responsive
				if isUlt && (skill.HealMult > 0 || skill.ShieldMult > 0) {
					statAtk := float64(max(ally.unit.Atk, ally.unit.SpAtk))
					if skill.HealMult > 0 {
						healAmt := int(math.Round(statAtk * skill.HealMult * (1.0 + ally.unit.healBoost) * 0.9))
						for _, friend := range aliveAllies() {
							friend.hp = min(friend.maxHP, friend.hp+healAmt)
						}
						emit(GachaWorldBossEvent{
							Type:      "ally_support",
							Round:     round,
							Actor:     ally.unit.UID,
							ActorName: ally.unit.Name,
							Skill:     skill.Name,
							Elem:      ally.unit.Elem,
							Ult:       true,
							Heal:      healAmt,
							AllyRage:  ally.rage,
							Note:      ally.unit.Name + " 施放「" + skill.Name + "」回复全队生命",
						})
					}
					if skill.ShieldMult > 0 {
						shAmt := int(math.Round(statAtk * skill.ShieldMult * 0.85))
						for _, friend := range aliveAllies() {
							friend.shield = min(friend.maxHP, friend.shield+shAmt)
						}
						emit(GachaWorldBossEvent{
							Type:      "ally_support",
							Round:     round,
							Actor:     ally.unit.UID,
							ActorName: ally.unit.Name,
							Skill:     skill.Name,
							Elem:      ally.unit.Elem,
							Ult:       true,
							Shield:    shAmt,
							AllyRage:  ally.rage,
							Note:      ally.unit.Name + " 展开星盾守护全队",
						})
					}
					if skill.TeamAtkUp > 0 {
						for _, friend := range aliveAllies() {
							friend.atkUpTurns = max(friend.atkUpTurns, max(2, skill.BuffTurns))
							friend.atkUpRatio = math.Max(friend.atkUpRatio, float64(skill.TeamAtkUp)/100.0)
						}
					}
					if skill.Cleanse > 0 {
						for _, friend := range aliveAllies() {
							friend.erosion = max(0, friend.erosion-skill.Cleanse)
						}
					}
					if skill.Mult <= 0 {
						skillMult = 0.75
					}
				}

				// Compute attack damage against Boss (and splash/focus active wings)
				atkStat := float64(ally.unit.Atk)
				if ally.unit.girl.AtkType == "magic" && ally.unit.SpAtk > 0 {
					atkStat = float64(ally.unit.SpAtk)
				}
				if ally.atkUpTurns > 0 {
					atkStat *= 1.0 + ally.atkUpRatio
				}
				effDef := bossBaseDef
				defReduction := 0.0
				if brokenRounds > 0 {
					defReduction += math.Abs(cfg.SpecialMechanics.ToughnessBreak.BossDefDebuff)
				}
				if bossDefDebuffTurns > 0 {
					defReduction += math.Abs(bossDefDebuffRatio)
				}
				if skill.IgnoreDefPct > 0 {
					defReduction += float64(skill.IgnoreDefPct) / 100.0
				}
				if defReduction > 0.85 {
					defReduction = 0.85
				}
				effDef *= (1.0 - defReduction)

				mitigation := 1000.0 / (1000.0 + math.Max(0, effDef))
				dmg := atkStat * skillMult * (1.0 + ally.unit.skillBoost) * mitigation * 3.8
				if wings[0].hp > 0 {
					dmg *= (1.0 - cfg.Parts[0].Aura.BossFinalDamageReduction)
				}
				if brokenRounds > 0 {
					inc := cfg.SpecialMechanics.ToughnessBreak.BossDamageTakenIncrease
					if enraged {
						inc = cfg.SpecialMechanics.ToughnessBreak.BossDamageTakenIncreaseEnraged
					}
					dmg *= (1.0 + inc)
				}
				if ally.gazeTurns > 0 {
					dmg *= (1.0 + cfg.SpecialMechanics.BlackSunGaze.AllyDamageBonus)
				}
				if frenzyActive {
					dmg *= (1.0 + cfg.FrenzyDamageBonus)
				}

				critChance := math.Min(0.95, math.Max(0.05, float64(ally.unit.CR)/100.0))
				isCrit := rng.Float64() < critChance
				if isCrit {
					roundCrits++
					cd := math.Max(1.5, float64(ally.unit.CD)/100.0)
					if brokenRounds > 0 {
						cd += cfg.SpecialMechanics.ToughnessBreak.BossCritDamageTakenIncrease
					}
					dmg *= cd
				}
				dmg *= 0.94 + rng.Float64()*0.12
				finalDmg := max(int64(1), int64(math.Round(dmg)))

				if isUlt && (brokenRounds > 0 || bossDefDebuffTurns > 0) {
					roundUltsOnDebuffed++
				}
				if isUlt && skill.DefBreak > 0 {
					bossDefDebuffTurns = max(bossDefDebuffTurns, max(2, skill.DefBreakTurns))
					bossDefDebuffRatio = math.Min(bossDefDebuffRatio, -float64(skill.DefBreak)/100.0)
				}

				// Target priority: focus alive wing first when single-target or splash 65% to wings on AoE
				targetID := "boss"
				if wings[0].hp > 0 && (ally.unit.Slot%2 == 0 || wings[1].hp <= 0) {
					targetID = wings[0].id
					wings[0].hp = max(int64(0), wings[0].hp-finalDmg)
				} else if wings[1].hp > 0 {
					targetID = wings[1].id
					wings[1].hp = max(int64(0), wings[1].hp-finalDmg)
				}

				totalDamage += finalDmg
				ally.totalDamage += finalDmg
				if finalDmg > peakHit {
					peakHit = finalDmg
				}
				if ally.unit.lifeSteal > 0 {
					ally.hp = min(ally.maxHP, ally.hp+int(float64(finalDmg)*ally.unit.lifeSteal*0.08))
				}

				toughDmg := 1
				if isUlt {
					toughDmg = 3
				} else if hits > 1 {
					toughDmg = 2
				}
				overload += min(3, hits)
				bossRage = min(100, bossRage+4)

				emit(GachaWorldBossEvent{
					Type:      "ally_attack",
					Round:     round,
					Actor:     ally.unit.UID,
					ActorName: ally.unit.Name,
					Target:    targetID,
					Skill:     skill.Name,
					Elem:      ally.unit.Elem,
					Ult:       isUlt,
					Crit:      isCrit,
					Damage:    finalDmg,
					Hits:      hits,
					AllyHP:    ally.hp,
					AllyMaxHP: ally.maxHP,
					AllyRage:  ally.rage,
				})

				// Check wing destruction rewards
				for idx, w := range wings {
					if w.hp == 0 && w.respawnLeft == 0 {
						w.respawnLeft = w.respawnTurns
						wingBreaks++
						if idx == 0 {
							for _, f := range aliveAllies() {
								f.rage = min(100, f.rage+30)
								f.erosion = max(0, f.erosion-2)
							}
							emit(GachaWorldBossEvent{
								Type:      "wing_break",
								Round:     round,
								Actor:     ally.unit.UID,
								ActorName: ally.unit.Name,
								Target:    w.id,
								Note:      w.name + " 粉碎！Boss 减伤失效，全队获能 +30 并净化 2 层星蚀！",
							})
						} else {
							bossDefDebuffTurns = max(bossDefDebuffTurns, 3)
							bossDefDebuffRatio = math.Min(bossDefDebuffRatio, -0.35)
							emit(GachaWorldBossEvent{
								Type:      "wing_break",
								Round:     round,
								Actor:     ally.unit.UID,
								ActorName: ally.unit.Name,
								Target:    w.id,
								Note:      w.name + " 粉碎！Boss 防御 -35%（3 回合）！",
							})
						}
						damageToughness(round, 10, ally.unit.UID, ally.unit.Name)
					}
				}

				damageToughness(round, toughDmg, ally.unit.UID, ally.unit.Name)

				// Star Devour Overload check (12 hits)
				if overload >= overloadCap {
					overload -= overloadCap
					if roundCrits >= 4 || roundUltsOnDebuffed >= 3 {
						backlashDmg := int64(math.Round(avgAtk * cfg.SpecialMechanics.StarDevourOverload.PlayerBacklashTrueDamageTeamAtkRatio * 4.5))
						totalDamage += backlashDmg
						ally.totalDamage += backlashDmg
						if backlashDmg > peakHit {
							peakHit = backlashDmg
						}
						emit(GachaWorldBossEvent{
							Type:      "overload_backlash",
							Round:     round,
							Actor:     ally.unit.UID,
							ActorName: ally.unit.Name,
							Target:    "boss",
							Damage:    backlashDmg,
							Note:      "熵逆反噬触发！高额真伤重创烬穹并削减韧性 -4！",
						})
						damageToughness(round, cfg.SpecialMechanics.StarDevourOverload.PlayerBacklashToughnessDamage, ally.unit.UID, ally.unit.Name)
					} else {
						counterAtk := bossBaseAtk * cfg.SpecialMechanics.StarDevourOverload.BossCounterAoeMultiplier
						targets := make([]string, 0, len(allies))
						for _, f := range aliveAllies() {
							targets = append(targets, f.unit.UID)
							hitDmg := wbApplyDamageToAlly(f, counterAtk, 0.15)
							f.rage = max(0, f.rage-cfg.SpecialMechanics.StarDevourOverload.BossCounterStealRage)
							_ = hitDmg
						}
						emit(GachaWorldBossEvent{
							Type:    "overload_counter",
							Round:   round,
							Actor:   "boss",
							Targets: targets,
							Skill:   "噬星过载 · 黑日反震",
							Note:    "过载引爆！烬穹释放黑日反震并窃取全队 15 怒气！",
						})
					}
				}
			} else {
				// Boss Turn
				if brokenRounds > 0 {
					emit(GachaWorldBossEvent{
						Type:  "boss_stunned",
						Round: round,
						Actor: "boss",
						Note:  "烬穹处于 BREAK 破韧硬直，跳过本回合行动！",
					})
					continue
				}

				enrageAtkMult := 1.0
				enrageDefIgnore := 0.0
				if enraged {
					er := float64(round - enrageRound + 1)
					enrageAtkMult += er * cfg.SpecialMechanics.CrimsonEclipseEnrage.AtkBonusPerRound
					enrageDefIgnore = math.Min(cfg.SpecialMechanics.CrimsonEclipseEnrage.DefIgnoreCap, er*cfg.SpecialMechanics.CrimsonEclipseEnrage.DefIgnorePerRound)
				}
				pressureMult := 1.0 + float64(sunPressureStacks)*0.08
				effBossAtk := bossBaseAtk * enrageAtkMult * pressureMult
				extraErosion := 0
				if wings[1].hp > 0 {
					extraErosion = 1
				}

				if round == maxRounds {
					// Round 20 Zero Law finale
					targets := make([]string, 0, len(allies))
					var sumHit int64
					for _, f := range aliveAllies() {
						targets = append(targets, f.unit.UID)
						sumHit += int64(wbApplyDamageToAlly(f, effBossAtk*4.5, 0.7))
					}
					emit(GachaWorldBossEvent{
						Type:    "boss_ult",
						Round:   round,
						Actor:   "boss",
						Targets: targets,
						Skill:   "第零律令 · 葬星终焉",
						Ult:     true,
						Damage:  sumHit,
						Note:    "第 20 回合终幕降临，本轮讨伐结算！",
					})
				} else if bossRage >= 100 {
					bossRage = 0
					sunPressureStacks = min(10, sunPressureStacks+1)
					ult := phaseCfg.UltimateSkill
					targets := make([]string, 0, len(allies))
					var sumHit int64
					for _, f := range aliveAllies() {
						targets = append(targets, f.unit.UID)
						f.shield = int(float64(f.shield) * (1.0 - ult.ShieldShredRatio))
						if ult.DispelBuffCount > 0 {
							f.atkUpTurns = 0
						}
						detonateMult := 1.0 + float64(f.erosion)*ult.StarErosionDetonatePerStack
						f.erosion = 0
						hit := wbApplyDamageToAlly(f, effBossAtk*ult.DamageMultiplier*detonateMult, math.Min(0.85, ult.DefPenetration+enrageDefIgnore))
						sumHit += int64(hit)
					}
					emit(GachaWorldBossEvent{
						Type:    "boss_ult",
						Round:   round,
						Actor:   "boss",
						Targets: targets,
						Skill:   ult.Name,
						Ult:     true,
						Damage:  sumHit,
						Note:    "全屏星蚀引爆！烬穹叠层「噬日威压」×" + wbItoa(sunPressureStacks),
					})
				} else {
					bossRage = min(100, bossRage+35)
					normal := phaseCfg.NormalSkill
					picked := wbPickBossTargets(aliveAllies(), normal.Target)
					targets := make([]string, 0, len(picked))
					var sumHit int64
					for idx, f := range picked {
						targets = append(targets, f.unit.UID)
						mult := normal.DamageMultiplier
						if idx > 0 && normal.SecondaryMultiplier > 0 {
							mult = normal.SecondaryMultiplier
						}
						if normal.RageSteal > 0 {
							f.rage = max(0, f.rage-normal.RageSteal)
						}
						addEr := normal.ApplyStarErosionStacks + extraErosion
						if addEr > 0 {
							f.erosion = min(8, f.erosion+addEr)
						}
						hit := wbApplyDamageToAlly(f, effBossAtk*mult, math.Min(0.85, normal.DefPenetration+enrageDefIgnore))
						sumHit += int64(hit)
						if normal.SplashTrueDmgIfErosionGe3 > 0 && f.erosion >= 3 {
							for _, other := range aliveAllies() {
								if other.unit.UID != f.unit.UID {
									sumHit += int64(wbApplyDamageToAlly(other, effBossAtk*normal.SplashTrueDmgIfErosionGe3, 0.8))
								}
							}
						}
					}
					emit(GachaWorldBossEvent{
						Type:    "boss_attack",
						Round:   round,
						Actor:   "boss",
						Targets: targets,
						Skill:   normal.Name,
						Damage:  sumHit,
					})
				}
			}
		}

		// End of round: Left wing rage drain, Black Sun Gaze countdown/execution, BREAK recovery
		if wings[0].hp > 0 {
			for _, f := range aliveAllies() {
				f.rage = max(0, f.rage-8)
			}
		}
		for _, f := range allies {
			if f.atkUpTurns > 0 {
				f.atkUpTurns--
			}
			if f.defUpTurns > 0 {
				f.defUpTurns--
			}
			if f.alive && f.gazeTurns > 0 {
				f.gazeTurns--
				if f.gazeTurns == 0 && brokenRounds == 0 {
					execDmg := wbApplyDamageToAlly(f, bossBaseAtk*cfg.SpecialMechanics.BlackSunGaze.ExecutionMultiplierIfNotBroken, 0.45)
					emit(GachaWorldBossEvent{
						Type:       "gaze_execute",
						Round:      round,
						Actor:      "boss",
						Target:     f.unit.UID,
						GazeTarget: f.unit.UID,
						ActorName:  f.unit.Name,
						Skill:      "黑日凝视 · 日蚀处决",
						Damage:     int64(execDmg),
						AllyHP:     f.hp,
						AllyMaxHP:  f.maxHP,
						Note:       "未能在时限内破韧！" + f.unit.Name + " 遭受日蚀处决重创！",
					})
				}
			}
		}
		if bossDefDebuffTurns > 0 {
			bossDefDebuffTurns--
			if bossDefDebuffTurns == 0 {
				bossDefDebuffRatio = 0
			}
		}
		if brokenRounds > 0 {
			brokenRounds--
			if brokenRounds == 0 {
				toughnessMax = min(cfg.SpecialMechanics.ToughnessBreak.ToughnessMaxCap, toughnessMax+cfg.SpecialMechanics.ToughnessBreak.ToughnessIncrementAfterRecover)
				toughness = toughnessMax
				emit(GachaWorldBossEvent{
					Type:  "boss_recover",
					Round: round,
					Actor: "boss",
					Note:  "烬穹重组星骨韧性（上限提升至 " + wbItoa(toughnessMax) + "）！",
				})
			}
		}
	}

	serverEndHP := serverStartHP
	if !practice && !phantom {
		serverEndHP = max(int64(0), serverStartHP-totalDamage)
	}
	replayAllies := make([]GachaWorldBossReplayAlly, len(allies))
	for i, ally := range allies {
		own := state.Girls[ally.unit.GirlID]
		lv, star := 1, 1
		if own != nil {
			lv, star = max(1, own.Level), max(1, own.Star)
		}
		replayAllies[i] = GachaWorldBossReplayAlly{
			UID:    ally.unit.UID,
			GirlID: ally.unit.GirlID,
			Name:   ally.unit.Name,
			Rarity: ally.unit.girl.Rarity,
			Elem:   ally.unit.Elem,
			Role:   ally.unit.girl.Role,
			Img:    ally.unit.girl.Img,
			Slot:   ally.unit.Slot,
			Level:  lv,
			Star:   star,
			MaxHP:  ally.maxHP,
			Atk:    max(ally.unit.Atk, ally.unit.SpAtk),
			Def:    ally.unit.Def,
			Spd:    ally.unit.Spd,
			Damage: ally.totalDamage,
		}
	}
	replayWings := []GachaWorldBossReplayWing{
		{ID: wings[0].id, Name: wings[0].name, MaxHP: wings[0].maxHP, HP: wings[0].maxHP, RespawnRounds: wings[0].respawnTurns},
		{ID: wings[1].id, Name: wings[1].name, MaxHP: wings[1].maxHP, HP: wings[1].maxHP, RespawnRounds: wings[1].respawnTurns},
	}

	return &GachaWorldBossReplay{
		Practice:     practice,
		Phantom:      phantom,
		MaxRounds:    maxRounds,
		RoundsPlayed: roundsPlayed,
		TotalDamage:  totalDamage,
		PeakHit:      peakHit,
		BreakCount:   breakCount,
		WingBreaks:   wingBreaks,
		Enraged:      enraged,
		FrenzyActive: frenzyActive,
		Boss: GachaWorldBossReplayBoss{
			ID:            cfg.ID,
			Name:          cfg.Name,
			Phase:         phaseCfg.Phase,
			PhaseName:     phaseCfg.Name,
			Level:         level,
			ServerMaxHP:   serverMaxHP,
			ServerStartHP: serverStartHP,
			ServerEndHP:   serverEndHP,
			MaxToughness:  phaseCfg.Toughness,
			OverloadCap:   overloadCap,
			FrenzyActive:  frenzyActive,
		},
		Wings:  replayWings,
		Allies: replayAllies,
		Events: events,
	}, nil
}

func wbApplyDamageToAlly(ally *wbAllyActor, rawAtk, defPen float64) int {
	if !ally.alive {
		return 0
	}
	effDef := float64(max(60, ally.unit.Def)) * (1.0 - math.Min(0.85, defPen))
	mit := 700.0 / (700.0 + effDef)
	dmg := rawAtk * mit
	if ally.gazeTurns > 0 {
		dmg *= 1.6
	}
	final := max(1, int(math.Round(dmg)))
	rem := final
	if ally.shield > 0 {
		absorbed := min(ally.shield, rem)
		ally.shield -= absorbed
		rem -= absorbed
	}
	ally.hp -= rem
	if ally.hp <= 0 {
		ally.hp = 0
		ally.alive = false
	}
	return final
}

func wbPickBossTargets(alive []*wbAllyActor, rule string) []*wbAllyActor {
	if len(alive) == 0 {
		return nil
	}
	switch rule {
	case "front_row":
		front := make([]*wbAllyActor, 0, 3)
		for _, a := range alive {
			if a.unit.Slot < 3 {
				front = append(front, a)
			}
		}
		if len(front) > 0 {
			return front
		}
		return alive[:min(3, len(alive))]
	case "front_row_and_highest_atk_back":
		out := make([]*wbAllyActor, 0, 4)
		var bestBack *wbAllyActor
		for _, a := range alive {
			if a.unit.Slot < 3 {
				out = append(out, a)
			} else if bestBack == nil || max(a.unit.Atk, a.unit.SpAtk) > max(bestBack.unit.Atk, bestBack.unit.SpAtk) {
				bestBack = a
			}
		}
		if bestBack != nil {
			out = append(out, bestBack)
		}
		if len(out) > 0 {
			return out
		}
		return alive[:min(3, len(alive))]
	case "lowest_hp_and_highest_atk":
		low := alive[0]
		high := alive[0]
		for _, a := range alive[1:] {
			if a.hp < low.hp {
				low = a
			}
			if max(a.unit.Atk, a.unit.SpAtk) > max(high.unit.Atk, high.unit.SpAtk) {
				high = a
			}
		}
		if low.unit.UID == high.unit.UID {
			return []*wbAllyActor{low}
		}
		return []*wbAllyActor{low, high}
	default:
		return alive
	}
}

func wbItoa(v int) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	var buf [20]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
