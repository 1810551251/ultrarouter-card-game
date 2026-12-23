package model

import (
	_ "embed"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

//go:embed catalogs/gacha_almanac.json
var almanacJSON []byte

type almanacLoot = map[string]int

var almanacRows = func() [][3]almanacLoot {
	var rows [][3]almanacLoot
	if err := common.Unmarshal(almanacJSON, &rows); err != nil || len(rows) != 60 {
		panic("invalid almanac")
	}
	for _, row := range rows {
		for _, loot := range row {
			if len(loot) == 0 {
				panic("empty almanac reward")
			}
			for id, n := range loot {
				if _, ok := gachaMailResource(&GachaGameState{}, id); !ok || n <= 0 {
					panic("invalid almanac reward: " + id)
				}
			}
		}
	}
	return rows
}()

var almanacGoals = map[string]int{"story": 5, "resources": 3, "practice": 3, "return": 1, "arena": 2, "books": 3}
var almanacWishes = []string{"c04", "c07", "c16", "c28"}
var almanacStyles = []string{"season_paper_avatar", "season_paper_frame", "season_lamp_card", "season_lamp_frame", "season_pier_scene", "season_harbor_title"}

type AlmanacPage struct {
	Tasks    map[string]int `json:"tasks"`
	Done     int            `json:"done"`
	Solved   bool           `json:"solved"`
	Attempts int            `json:"attempts"`
}

type GachaAlmanac struct {
	Month   string                 `json:"month"`
	End     int64                  `json:"end"`
	Day     string                 `json:"day"`
	XP      int                    `json:"xp"`
	Duty    int                    `json:"duty"`
	Free    map[string]bool        `json:"free"`
	Pages   []AlmanacPage          `json:"pages"`
	Focus   int                    `json:"focus"`
	Wish    string                 `json:"wish"`
	Claimed []int                  `json:"claimed"`
	Styles  map[string]bool        `json:"styles,omitempty"`
	Pending map[string]almanacLoot `json:"pending,omitempty"`
}

func GrantGachaAlmanac(userID int, month string, now time.Time) error {
	if month != now.In(gameZone).Format("2006-01") {
		return ErrGachaIntent
	}
	return gachaTransaction(func(tx *gorm.DB) error {
		player, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if len(s.Almanac.Claimed) == 3 {
			return nil
		}
		s.Almanac.Claimed = append(s.Almanac.Claimed, 0, 0)
		return storeGachaPlayer(tx, player, s, now)
	})
}

func syncAlmanacAccess(s *GachaGameState) {
	if !HasStarPass(s) || s.Almanac == nil || len(s.Almanac.Claimed) != 1 {
		return
	}
	s.Almanac.Claimed = append(s.Almanac.Claimed, 0, 0)
}

func (a *GachaAlmanac) row(i int) []almanacLoot {
	r := almanacRows[i]
	if len(a.Claimed) > 1 {
		switch i + 1 {
		case 30:
			r[0] = almanacLoot{"gem_choice_chest_red": 1}
		case 40:
			r[0] = almanacLoot{"chip_choice_chest_red": 1}
		case 55:
			r[0] = almanacLoot{"curio_choice_chest_red": 1}
		}
	}
	return r[:len(a.Claimed)]
}

func (a *GachaAlmanac) rewards() [][]almanacLoot {
	rows := make([][]almanacLoot, 0, 60)
	for i := range almanacRows {
		rows = append(rows, a.row(i))
	}
	return rows
}

func almanacItems(s *GachaGameState) *GachaItemAtlas {
	atlas := gachaItems
	if len(s.Almanac.Claimed) == 1 {
		atlas.Items = maps.Clone(atlas.Items)
		for _, id := range []string{"season_ssr_choice", "season_a_choice", "season_paper_frame", "season_lamp_frame", "season_harbor_title"} {
			if s.Mats[id] == 0 && (s.Mailbox == nil || !slices.ContainsFunc(s.Mailbox.Messages, func(m *GachaMailMessage) bool {
				return !m.Claimed && m.Resources[id] > 0
			})) {
				delete(atlas.Items, id)
			}
		}
	}
	return &atlas
}

// Each row is claimed as a contiguous prefix. Only advance after the grant succeeds.
func (a *GachaAlmanac) pending() (almanacLoot, []int) {
	reward := almanacLoot{}
	ends := slices.Clone(a.Claimed)
	for lane, from := range a.Claimed {
		limit := a.XP / 100
		if lane == 2 {
			limit = (a.XP + 50) / 100
		}
		for i := from; i < limit; i++ {
			for key, n := range a.row(i)[lane] {
				reward[key] += n
			}
		}
		ends[lane] = limit
	}
	return reward, ends
}

func syncAlmanac(s *GachaGameState, now time.Time) error {
	t := now.In(gameZone)
	month := t.Format("2006-01")
	day := gachaDay(now)
	a := s.Almanac
	if a != nil {
		if a.Month > month || a.Day > day || a.XP < 0 || a.XP > 6000 || len(a.Claimed) != 1 && len(a.Claimed) != 3 {
			return ErrGachaRunState
		}
		for i, n := range a.Claimed {
			if n < 0 || n*100 > a.XP+max(0, i-1)*50 {
				return ErrGachaRunState
			}
		}
	}
	if a == nil || a.Month != month {
		next := &GachaAlmanac{Month: month, End: time.Date(t.Year(), t.Month()+1, 1, 0, 0, 0, 0, gameZone).UnixMilli(), Claimed: []int{0}, Wish: "c28"}
		if a != nil {
			next.Styles, next.Pending = a.Styles, a.Pending
			if loot, _ := a.pending(); len(loot) > 0 {
				if next.Pending == nil {
					next.Pending = map[string]almanacLoot{}
				}
				next.Pending[a.Month] = loot
			}
		}
		a, s.Almanac = next, next
	}
	for _, prior := range slices.Sorted(maps.Keys(a.Pending)) {
		err := sendGachaMail(s, "daily:almanac:"+prior, "同舟归港 · 航季结算", prior+" 已解锁的手册奖励已送达。自选箱可在背包中开启。", a.Pending[prior], 0, now)
		if errors.Is(err, ErrGachaCapacity) || errors.Is(err, ErrGachaMailboxFull) {
			break
		}
		if err != nil && !errors.Is(err, ErrGachaMailUnavailable) {
			return err
		}
		delete(a.Pending, prior)
	}
	if a.Day != day {
		a.Day = day
		a.Duty = 0
		a.Free = map[string]bool{}
	}
	for len(a.Pages) < min(4, 1+(t.Day()-1)/7) {
		a.Pages = append(a.Pages, AlmanacPage{Tasks: map[string]int{}})
	}
	if log := s.Daily.CaptainLog; log != nil && s.Daily.Date == day {
		points := min(75, gachaCaptainPoints(log))
		if points > a.Duty {
			a.add(20 * (points/25 - a.Duty/25))
			a.Duty = points
		}
	}
	return nil
}

func (a *GachaAlmanac) add(n int) { a.XP = min(6000, a.XP+n) }

func recordAlmanac(s *GachaGameState, task string, n int) {
	a := s.Almanac
	if a == nil || n <= 0 || a.XP >= 6000 {
		return
	}
	daily := task
	if task == "story" || task == "resources" {
		daily = "sail"
	}
	if len(a.Free) < 4 && !a.Free[daily] {
		a.Free[daily] = true
		a.add(30)
	}
	goal := almanacGoals[task]
	if goal == 0 {
		return
	}
	for i := 0; i <= len(a.Pages) && n > 0 && a.XP < 6000; i++ {
		page := i
		if i == 0 {
			page = a.Focus
		} else if i == a.Focus {
			continue
		}
		if page == 0 || page > len(a.Pages) {
			continue
		}
		p := &a.Pages[page-1]
		if p.Done >= 4 || p.Tasks[task] >= goal {
			continue
		}
		used := min(goal-p.Tasks[task], n)
		p.Tasks[task] += used
		n -= used
		if p.Tasks[task] == goal {
			p.Done++
			a.add(200)
		}
	}
}

func almanacVoyage(s *GachaGameState, point *GachaVoyagePoint, n int) {
	if point == nil {
		return
	}
	switch point.Kind {
	case "story", "hard", "nightmare":
		recordAlmanac(s, "story", n)
	case "resources":
		recordAlmanac(s, "resources", n)
	}
}

func validateAlmanac(in GachaActionIntent) error {
	if in.ItemID == nil || len(*in.ItemID) != 7 || in.Materials != nil || in.GirlID != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Config != nil || in.Enabled != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "almanac_claim":
		if in.Count == nil && in.Squad == nil && in.Choice == nil {
			return nil
		}
	case "almanac_focus":
		if in.Count != nil && *in.Count >= 0 && *in.Count <= 4 && in.Squad == nil && in.Choice == nil {
			return nil
		}
	case "almanac_wish":
		if in.Choice != nil && slices.Contains(almanacWishes, *in.Choice) && in.Squad == nil && in.Count == nil {
			return nil
		}
	case "almanac_style":
		if in.Choice != nil && slices.Contains(almanacStyles, *in.Choice) && in.Squad == nil && in.Count == nil {
			return nil
		}
	case "almanac_trial":
		return validateAlmanacTrial(in)
	}
	return ErrGachaIntent
}

func applyAlmanac(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	a := s.Almanac
	if a == nil || a.Month != *in.ItemID {
		return ErrGachaIntent
	}
	switch in.Action {
	case "almanac_claim":
		loot, ends := a.pending()
		if len(loot) == 0 {
			return ErrGachaFunds
		}
		if err := grantGachaDirectResources(s, loot, out, now); err != nil {
			return err
		}
		a.Claimed = ends
		for _, key := range slices.Sorted(maps.Keys(loot)) {
			out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: key, Quantity: loot[key]})
		}
	case "almanac_focus":
		if *in.Count > len(a.Pages) {
			return ErrGachaIntent
		}
		a.Focus = *in.Count
	case "almanac_wish":
		a.Wish = *in.Choice
	case "almanac_style":
		id := *in.Choice
		if s.Mats[id] < 1 {
			return ErrGachaFunds
		}
		if a.Styles == nil {
			a.Styles = map[string]bool{}
		}
		a.Styles[id] = !a.Styles[id]
	case "almanac_trial":
		if *in.Count > len(a.Pages) {
			return ErrGachaIntent
		}
		before := a.XP
		if err := almanacTrial(s, in, out); err != nil {
			return err
		}
		recordAlmanac(s, "practice", 1)
		if a.XP > before {
			out.Drops = append(out.Drops, fmt.Sprintf("航季经验 +%d", a.XP-before))
		}
	default:
		return ErrGachaIntent
	}
	return nil
}
