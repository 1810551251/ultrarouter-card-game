package model

import (
	"errors"
	"fmt"
	"slices"
)

type GachaVoyagePrize struct {
	Item   string `json:"item"`
	Amount int    `json:"amount"`
}

type GachaVoyagePoint struct {
	GachaStage
	Kind                 string             `json:"kind"`
	WinQuota             int                `json:"win_quota,omitempty"`
	CardShardDrops       []GachaVoyagePrize `json:"card_shard_drops,omitempty"`
	Description          string             `json:"description"`
	Requires             []string           `json:"requires,omitempty"`
	ChapterGate          string             `json:"chapter_gate,omitempty"`
	CaptainMin           int                `json:"captain_min,omitempty"`
	ScaleToCaptain       bool               `json:"scale_to_captain,omitempty"`
	DailyLimit           int                `json:"daily_limit,omitempty"`
	AttemptPurchasePrice int                `json:"attempt_purchase_price,omitempty"`
	SweepEnabled         bool               `json:"sweep_enabled,omitempty"`
	GroupID              string             `json:"group_id,omitempty"`
	AttemptKey           string             `json:"attempt_key,omitempty"`
	Prize                []GachaVoyagePrize `json:"prize,omitempty"`
	SweepPrize           []GachaVoyagePrize `json:"sweep_prize,omitempty"`
}

type GachaVoyageChest struct {
	ID    string             `json:"id"`
	Stars int                `json:"stars"`
	Prize []GachaVoyagePrize `json:"prize"`
}

type GachaVoyageChapter struct {
	ID       string                        `json:"id"`
	Name     string                        `json:"name"`
	Landmark string                        `json:"landmark"`
	Routes   map[string][]string           `json:"routes"`
	Chests   map[string][]GachaVoyageChest `json:"chests"`
}

type GachaVoyageCatalog struct {
	Chapters             []GachaVoyageChapter         `json:"chapters"`
	Stages               map[string]*GachaVoyagePoint `json:"stages"`
	Resources            []string                     `json:"resources"`
	DailyGroups          []GachaDailyDungeonGroup     `json:"daily_groups,omitempty"`
	FirstClear           []GachaVoyagePrize           `json:"first_clear"`
	FirstThree           []GachaVoyagePrize           `json:"first_three"`
	AttemptPackSize      int                          `json:"attempt_pack_size"`
	AttemptPurchaseLimit int                          `json:"attempt_purchase_limit"`
}

func gachaVoyageCardShardCandidates(point *GachaVoyagePoint) []*GachaGirl {
	if point == nil {
		return nil
	}
	var candidates []*GachaGirl
	for _, drop := range point.CardShardDrops {
		girl, whole := voyageCardPrize(drop.Item)
		if !whole && gachaCardCanDropFromVoyage(girl) {
			candidates = append(candidates, girl)
		}
	}
	return candidates
}

// High-rarity dungeon cards use the explicit voyage roster; they are excluded
// from permanent summons. Lower rarities can also drop from the common roster.
func gachaCardCanDropFromVoyage(girl *GachaGirl) bool {
	if girl == nil || gachaCardHasSource(girl, "world") {
		return false
	}
	if girl.Rarity == "SR" || girl.Rarity == "SSR" {
		return gachaCardHasSource(girl, "voyage") && !gachaCardHasSource(girl, "summon")
	}
	return !(len(girl.Sources) == 1 && girl.Sources[0] == "shop")
}

func awardGachaVoyageCardShards(state *GachaGameState, point *GachaVoyagePoint, count int) ([]string, error) {
	if point == nil || len(point.CardShardDrops) != 1 || count < 1 || count > 3 {
		return nil, ErrGachaRunState
	}
	candidates := gachaVoyageCardShardCandidates(point)
	if len(candidates) != 1 {
		return nil, ErrGachaCardSource
	}
	amount := point.CardShardDrops[0].Amount
	if amount < 1 || amount > gachaMaxResource/count {
		return nil, ErrGachaCapacity
	}
	girl := candidates[0]
	if err := grantGachaSourceShards(state, girl, "voyage_dungeon", amount*count); err != nil {
		return nil, err
	}
	return []string{fmt.Sprintf("%s碎片 ×%d", girl.Name, amount*count)}, nil
}

var gachaVoyage = buildGachaVoyage()
var ErrGachaVoyageLimit = errors.New("voyage attempts exhausted")
var ErrGachaVoyageChest = errors.New("voyage chest is unavailable")

// Ordinary routes begin with three original stages, then five coastal stops.
var bellVoyage = [...]struct {
	leader string
	story  [8]string
}{
	{"hart", [8]string{
		"林中圣所收到一封落款明天的求救信。信上只有一句话，‘别让第十三声钟响起。’",
		"猎犬衔着信封的另一半越过溪谷。追上去，听听它胸前那枚碎铃。",
		"冰里冻着十二个一模一样的清晨。萤烛从第十三扇窗里探出身，递给灯里一盏明天才会点亮的灯。",
		"浮标下系着昨夜放走的船。割断回环的缆绳，把迷航的人送回岸上。",
		"青苔盖住了旧脚印，暮钟重卫仍在向空船行礼。找出铠甲里的灯塔钥匙。",
		"渡鸦衔来的灯芯全是湿的。独眼铃使在风里逐个念出失踪者的名字。",
		"两座灯塔只剩一束光。顺着鹿角投下的长影，登上雾湾最后一艘领港船。",
		"青晞不肯吹熄角灯。它怕黑暗降临，最后一船人便永远找不到岸。替它点亮真正的灯塔。",
	}},
	{"kiln", [8]string{
		"从天空遗迹俯看，整座要塞是一口倒扣的钟。失踪的领港船正悬在钟口。",
		"烬角一锤砸开地面，熔岩从裂隙倒灌上天。护住拆钟索的学徒。",
		"回廊尽头的炉门又开了。十二声钟响过，所有人都回到了刚进门的那一刻。",
		"给木桩刻下今天的日期。若时间再回头，就靠这道刻痕认路。",
		"吞炭炉蜥把木桩嚼碎，尾刃上却多了一道刻痕。傅煤心认出了夜校的记号，跟着它去找失踪的学徒。",
		"铜帆起锚，一排没人的盔甲自愿下船。它们要替学徒守住最后一班岗。",
		"余烬顺流飘成一行字，‘把钟舌交给海里唱歌的人。’",
		"烬角将炉膛对准了你。让他看清远去的铜帆，接过他用胸骨铸成的钟舌。",
	}},
	{"siren", [8]string{
		"钟舌一沾海水便开始唱歌。夜潮栈道下，一整支船队悬停在浪尖。",
		"神殿墙上刻满水手的名字。每拨动一根琴弦，便有一行字渗出海水。",
		"绯澜在空王座前唱了三年。她说只要不唱完最后一小节，船就还没沉。",
		"贝壳拼出半张航图。赶走叼走浮桥木栓的猎犬，找回失船的泊位。",
		"银帆里藏着一封家书。写信的人请家里别等他吃饭，锅里还温着一碗汤。",
		"泊零驮着灯塔浮上海面，珊瑚执戟使齐齐切断琴弦。让救援艇沿空出来的水道靠近。",
		"趁冷月落进船坞，把获救的人逐个念给铃使听。名册上仍缺一位船长。",
		"绯澜松开最后一根弦。潮水送来船长的星盘，背面刻着一个名字，弥夜。",
	}},
	{"abyss-lord", [8]string{
		"逐星长阶有十二级，你却走了十三步。回头时，来路已经变成一条灯火通明的街。",
		"观星台的镜头对着地面。巨兽赤母的第九片背鳞上，有人正在收拾行李。",
		"弥夜把黑日托在掌心。她每倒拨一次星盘，就能为街坊多争取一秒。",
		"灯里拿那盏明天的灯烘干纸页。蛾翅上的字逐一飞回信上，‘除非所有人都到了长栈。’",
		"碎镜映着搬家的街坊。每次时间重来，他们都得重新背起刚刚放下的行囊。",
		"霜帆升起，信使递来第一份落脚名册。药铺、产院和夜校还没有去处。",
		"把星盘转向长栈，空出的泊位一一点亮。弥夜第一次将目光从黑日移开。",
		"‘如果我松手，谁来接住他们？’半座钟盘碎裂，弥夜披上黑日的羽衣。灯里翻开名册，朝长栈喊出第一个名字。",
	}},
}

// The order is also sent to the voyage dossier. Rotate the opening pair so
// even a single two-enemy wave can introduce the chapter's other followers.
func bellPatrol(chapter, offset int) []string {
	pool := [][]string{
		{"wolf", "golem", "mage", "lantern-wisp"},
		{"cinder", "golem", "wolf", "quill"},
		{"reef", "mage", "lantern-wisp", "wolf"},
		{"quill", "mage", "golem", "cinder", "reef", "lantern-wisp"},
	}[chapter]
	start := offset % len(pool)
	return append(slices.Clone(pool[start:]), pool[:start]...)
}

func buildGachaVoyage() GachaVoyageCatalog {
	book := GachaVoyageCatalog{Stages: map[string]*GachaVoyagePoint{}, FirstClear: []GachaVoyagePrize{{"field_notes", 1}}, FirstThree: []GachaVoyagePrize{{"expedition_atlas", 1}}}
	regions := []struct {
		name, landmark, element, mechanic string
		stations, veteran, abyss          []string
	}{
		{"雾森边境", "雾灯港", "plant", "regrowth", []string{"芦岸浮标", "苔舟浅滩", "渡鸦风口", "双岬灯塔", "雾湾领港人"}, []string{"封航水闸", "失灯哨所", "雾角信号塔"}, []string{"枯潮树庭", "无光领航台"}},
		{"火与遗迹", "余烬船坞", "fire", "fury", []string{"砂岩栈桥", "风炉前哨", "铜帆码头", "余烬水道", "赤礁守门人"}, []string{"熔砂回湾", "火壶要港", "铁帆熔炉"}, []string{"逆风灰港", "沸海王座"}},
		{"潮汐与月影", "月汐航标", "water", "barrier", []string{"贝影浮桥", "银帆水道", "鲸歌曲湾", "冷月船厂", "满潮掌舵人"}, []string{"潮钟内海", "深水祭坛", "锁月港"}, []string{"镜潮回廊", "月蚀暗礁"}},
		{"星穹终境", "子午星盘", "star", "reflection", []string{"星尘栈道", "碎镜银滩", "霜帆航标", "天穹泊位", "星盘观测者"}, []string{"南极光隘口", "霜晷船台", "群星内港"}, []string{"逆照长夜", "落星罗盘"}},
	}
	for index, region := range regions {
		number := index + 1
		arc := bellVoyage[index]
		chapter := GachaVoyageChapter{ID: fmt.Sprintf("c%d", number), Name: region.name, Landmark: region.landmark, Routes: map[string][]string{}, Chests: map[string][]GachaVoyageChest{}}
		legacy := gachaCatalog.Stages[index*3 : index*3+3]
		for node, base := range legacy {
			point := &GachaVoyagePoint{GachaStage: base, Kind: "story", Description: arc.story[node]}
			point.BellPool = bellPatrol(index, node)
			if point.HasBoss {
				point.BellBoss = arc.leader
			}
			if base.UnlockStage != "" {
				point.Requires = []string{base.UnlockStage}
			}
			if index > 0 && node == 0 {
				prior := book.Chapters[index-1].Routes["story"]
				point.ChapterGate = prior[len(prior)-1]
			}
			book.Stages[base.ID] = point
			chapter.Routes["story"] = append(chapter.Routes["story"], base.ID)
		}
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			names := [][]string{region.stations, region.veteran, region.abyss}[tier]
			for node, name := range names {
				base := legacy[2]
				id := fmt.Sprintf("v%d%s%d", number, []string{"s", "h", "n"}[tier], node+1)
				level := base.EnemyLv + 2*node + tier*12
				point := &GachaVoyagePoint{GachaStage: GachaStage{ID: id, Name: name, Img: base.Img, Cost: base.Cost + tier*2, EnemyLv: level, Waves: 1 + tier, EnemyCount: 2 + index/2, StarRound: 6 + tier*2, Exp: base.Exp + 10*node + 45*tier, HasBoss: node == len(names)-1, EnemyElem: region.element}, Kind: mode, Description: "沿航标穿过" + region.landmark + "，夺回本段航道。", CaptainMin: []int{0, 8, 15}[tier], Prize: []GachaVoyagePrize{{"gold", 90 + 45*number + 60*tier}, {[]string{"training_ink", "gear_rivet", "break_seal"}[tier], number + 1}}}
				point.BellPool = bellPatrol(index, 3+node+tier)
				if tier == 0 {
					point.Description = arc.story[3+node]
				}
				if point.HasBoss {
					point.BellBoss = arc.leader
					if tier > 0 {
						switch index {
						case 0:
							point.BellBoss = "moth-queen"
							point.Description = "夜鸦把名册钉在鹿角上。丹缄展开翅膀，把自己的名字留在黑日看得见的那一面。护住后排，取回那一页。"
						case 1:
							point.Description = "炉蜥吐出十三枚刻痕，烬角终于数清学徒。多出来的那一个，是明天才来报到的傅煤心。"
						case 2:
							point.BellBoss = "frost-whale"
							point.Description = "冰层下的灯塔竟朝海底发光。泊零要把这片海一直冻到最后一双湿鞋踏上岸。为它点亮返航灯。"
						case 3:
							point.Description = "长栈上千人同时答到。弥夜仍听不见，裂开的第二只钟盘正在吞掉他们的声音。"
						}
					}
				}
				if tier == 2 {
					point.Prize = append(point.Prize, GachaVoyagePrize{"effort_advanced", 1})
				} else {
					amount := 2
					if tier == 1 || point.HasBoss {
						amount = 4
					}
					point.Prize = append(point.Prize, GachaVoyagePrize{"effort_stone", amount})
				}
				if tier > 0 || point.HasBoss {
					point.Mechanic = region.mechanic
				}
				if tier == 1 {
					point.DailyLimit = 3
				}
				route := chapter.Routes[mode]
				if len(route) > 0 {
					point.Requires = []string{route[len(route)-1]}
				} else {
					prior := chapter.Routes[[]string{"", "story", "hard"}[tier]]
					point.Requires = []string{prior[len(prior)-1]}
					if index > 0 {
						previous := book.Chapters[index-1].Routes[mode]
						point.Requires = append(point.Requires, previous[len(previous)-1])
					}
				}
				book.Stages[id] = point
				chapter.Routes[mode] = append(route, id)
			}
			length := len(chapter.Routes[mode])
			for step := 1; step <= 3; step++ {
				prizes := []GachaVoyagePrize{{"gold", 150 * number * step}, {[]string{"training_manual", "forge_ore", "route_badge"}[step-1], (tier + 1) * step}}
				chapter.Chests[mode] = append(chapter.Chests[mode], GachaVoyageChest{ID: fmt.Sprintf("%s-%s-%d", chapter.ID, mode, step), Stars: length * step, Prize: prizes})
			}
		}
		book.Chapters = append(book.Chapters, chapter)
	}
	addHighSeasChapters(&book)
	configureMigration(&book)
	configureVoyageRewards(&book)
	addGachaDailyDungeons(&book)
	configureVoyageShardDrops(&book)
	scalePrizes := func(prizes []GachaVoyagePrize) {
		for index, prize := range prizes {
			if prize.Item == "gold" {
				prizes[index].Amount *= gachaGoldUnit
			}
		}
	}
	for _, chapter := range book.Chapters {
		for _, chests := range chapter.Chests {
			for _, chest := range chests {
				scalePrizes(chest.Prize)
			}
		}
	}
	for _, point := range book.Stages {
		if point.Kind == "rift" && point.HasBoss {
			point.BellBoss = map[string]string{"fire": "kiln", "water": "frost-whale", "plant": "hart", "star": "eclipse-colossus", "dark": "moth-queen", "time": "abyss-lord"}[point.EnemyElem]
		}
		scalePrizes(point.Prize)
		point.SweepEnabled = point.RelicTier == 0 && slices.Contains([]string{"story", "hard", "nightmare", "resources"}, point.Kind)
		if point.SweepEnabled {
			point.SweepPrize = slices.Clone(point.Prize)
		}
	}
	book.AttemptPackSize, book.AttemptPurchaseLimit = 3, 10
	return book
}

func checkGachaVoyagePoint(state *GachaGameState, point *GachaVoyagePoint) error {
	if point == nil {
		return nil
	}
	if point.CaptainMin > 0 && gachaCaptainLevel(state) < point.CaptainMin {
		return ErrGachaLocked
	}
	if point.UnlockStage != "" && !state.Cleared[point.UnlockStage] {
		return ErrGachaLocked
	}
	for _, previous := range point.Requires {
		if !state.Cleared[previous] && !state.VoyagePasses["requires:"+previous] {
			return ErrGachaLocked
		}
	}
	if point.ChapterGate != "" && !state.VoyagePasses[point.ID] && !state.Cleared[point.ID] && !state.Cleared[point.ChapterGate] {
		return ErrGachaLocked
	}
	if point.DailyLimit > 0 && state.Daily.VoyageAttempts[gachaVoyageAttemptKey(point)] >= gachaVoyageAttemptLimit(state, point) {
		return ErrGachaVoyageLimit
	}
	return nil
}

func migrateGachaVoyage(state *GachaGameState) {
	// A star record is meaningful only after a confirmed clear. Never turn a
	// stray star value into a clear or use it to unlock stages and chests.
	for id, stars := range state.Stars {
		if !state.Cleared[id] || stars <= 0 {
			delete(state.Stars, id)
		} else if stars > gachaMaxStars {
			state.Stars[id] = gachaMaxStars
		}
	}
	if state.VoyageEdition >= 2 {
		return
	}
	// A pass only substitutes for the new final prerequisite. It never
	// creates clears, stars, sweeps or chest claims on the five new nodes.
	for _, chapter := range gachaVoyage.Chapters[13:] {
		route := chapter.Routes["story"]
		if state.Cleared[route[2]] {
			if state.VoyagePasses == nil {
				state.VoyagePasses = map[string]bool{}
			}
			state.VoyagePasses["requires:"+route[7]] = true
		}
	}
	legacy := state.VoyageEdition == 0
	state.VoyageEdition = 2
	if !legacy {
		return
	}
	for _, chapter := range gachaVoyage.Chapters[1:] {
		id := chapter.Routes["story"][0]
		if legacyGate := gachaVoyage.Stages[id].UnlockStage; legacyGate != "" && state.Cleared[legacyGate] {
			if state.VoyagePasses == nil {
				state.VoyagePasses = map[string]bool{}
			}
			state.VoyagePasses[id] = true
		}
	}
}

func grantGachaVoyagePrize(state *GachaGameState, prizes []GachaVoyagePrize) ([]string, error) {
	seen := map[string]bool{}
	for _, prize := range prizes {
		current, valid := gachaIssuedResource(state, prize.Item)
		girl, whole := voyageCardPrize(prize.Item)
		if whole && girl != nil {
			valid = prize.Amount == 1
			if own := state.Girls[girl.ID]; gachaCardOwned(own) {
				current = own.Copies
			}
		}
		if !valid || seen[prize.Item] || (girl != nil && (gachaCardHasSource(girl, "world") || !gachaCardHasSource(girl, "voyage"))) {
			return nil, ErrGachaRunState
		}
		seen[prize.Item] = true
		if prize.Amount < 1 || current < 0 || current > gachaResourceLimit(prize.Item)-prize.Amount {
			return nil, ErrGachaCapacity
		}
	}
	var drops []string
	for _, prize := range prizes {
		if girl, whole := voyageCardPrize(prize.Item); whole {
			grantVoyageCard(state, girl)
			drops = append(drops, girl.Name+"整卡 ×1")
			continue
		}
		current, _ := gachaIssuedResource(state, prize.Item)
		setGachaMailResource(state, prize.Item, current+prize.Amount)
		drops = append(drops, fmt.Sprintf("%s x%d", gachaMailResourceName(prize.Item), prize.Amount))
	}
	return drops, nil
}

func findGachaVoyageChest(id string) (*GachaVoyageChest, []string) {
	for _, chapter := range gachaVoyage.Chapters {
		for mode, chests := range chapter.Chests {
			for _, chest := range chests {
				if chest.ID == id {
					return &chest, chapter.Routes[mode]
				}
			}
		}
	}
	return nil, nil
}

func validateGachaVoyageIntent(intent GachaActionIntent) error {
	if intent.ItemID == nil || intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil || intent.Choice != nil || intent.Config != nil || intent.Materials != nil {
		return ErrGachaIntent
	}
	if chest, _ := findGachaVoyageChest(*intent.ItemID); chest == nil {
		return ErrGachaIntent
	}
	return nil
}

func claimGachaVoyageChest(state *GachaGameState, id string, result *GachaActionResult) error {
	chest, route := findGachaVoyageChest(id)
	if chest == nil {
		return ErrGachaIntent
	}
	stars := 0
	for _, point := range route {
		if state.Cleared[point] {
			stars += min(gachaMaxStars, max(0, state.Stars[point]))
		}
	}
	if state.VoyageClaims[id] || stars < chest.Stars {
		return ErrGachaVoyageChest
	}
	drops, err := grantGachaVoyagePrize(state, chest.Prize)
	if err != nil {
		return err
	}
	if state.VoyageClaims == nil {
		state.VoyageClaims = map[string]bool{}
	}
	state.VoyageClaims[id] = true
	result.Drops = drops
	return nil
}

func awardGachaVoyageMilestones(state *GachaGameState, point *GachaVoyagePoint, stars int, result *GachaFinishResult) error {
	if point == nil || point.Kind == "resources" || point.Kind == "rift" {
		return nil
	}
	var prizes []GachaVoyagePrize
	if !state.Cleared[point.ID] {
		prizes = slices.Clone(gachaVoyage.FirstClear)
	}
	if stars == gachaMaxStars && state.Stars[point.ID] < gachaMaxStars {
		prizes = append(prizes, gachaVoyage.FirstThree...)
	}
	drops, err := grantGachaVoyagePrize(state, prizes)
	result.Drops = append(result.Drops, drops...)
	return err
}

func awardGachaDirectedLoot(state *GachaGameState, point *GachaVoyagePoint, snapshot *GachaRunSnapshot, result *GachaFinishResult) error {
	drops, err := grantGachaVoyagePrize(state, point.Prize)
	if err != nil {
		return err
	}
	result.Drops = append(result.Drops, drops...)
	if len(point.CardShardDrops) > 0 {
		cardDrops, err := awardGachaVoyageCardShards(state, point, 1)
		if err != nil {
			return err
		}
		result.Drops = append(result.Drops, cardDrops...)
	}
	return awardGachaExperience(state, snapshot.Squad, point.Exp, &result.Drops)
}

func settleGachaVoyagePoint(state *GachaGameState, point *GachaVoyagePoint, snapshot *GachaRunSnapshot, report *GachaBattleReport, result *GachaFinishResult) error {
	if !result.Win || !report.Win {
		return nil
	}
	if err := awardGachaDirectedLoot(state, point, snapshot, result); err != nil {
		return err
	}
	result.Stars = report.Stars
	result.IsBest = report.Stars > state.Stars[point.ID]
	state.Cleared[point.ID] = true
	state.Stars[point.ID] = max(report.Stars, state.Stars[point.ID])
	settleGachaVigil(state, &point.GachaStage, snapshot, report, result)
	// Dispatch is settled once by FinishGachaRun, including losses and abandonment.
	return nil
}
