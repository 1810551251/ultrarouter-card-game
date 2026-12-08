package model

import (
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// One row per player/tier/week. Freeze the accepted friends at first completion
// so deleting friends cannot improve the previous week's cosmetic eligibility.
type GachaDualScore struct {
	Week    string        `gorm:"type:varchar(8);primaryKey" json:"week"`
	Tier    string        `gorm:"type:varchar(16);primaryKey" json:"tier"`
	UserID  int           `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	Name    string        `gorm:"type:varchar(128)" json:"name"`
	Rounds  int           `json:"rounds"`
	Score   int           `json:"score"`
	Circle  GachaDocument `json:"-"`
	Awarded bool          `json:"awarded"`
	Settled bool          `json:"settled"`
}
type GachaDualFriendView struct {
	Week     string           `json:"week"`
	Rows     []GachaDualScore `json:"rows"`
	Save     *GachaGameState  `json:"save"`
	Revision int64            `json:"revision"`
}

func acceptedFriendIDs(tx *gorm.DB, userID int) ([]int, error) {
	var links []GachaFriendLink
	if err := tx.Where("accepted = ? AND (low = ? OR high = ?)", true, userID, userID).Limit(100).Find(&links).Error; err != nil {
		return nil, err
	}
	ids := []int{userID}
	for _, l := range links {
		id := l.Low
		if id == userID {
			id = l.High
		}
		ids = append(ids, id)
	}
	slices.Sort(ids)
	return ids, nil
}
func recordGachaDualScore(tx *gorm.DB, userID int, s *GachaGameState) error {
	d := s.Progression.DualWings
	if d == nil || d.Phase != 2 {
		return nil
	}
	var row GachaDualScore
	if err := tx.Where("week = ? AND tier = ? AND user_id = ?", d.Week, d.Tier, userID).Find(&row).Error; err != nil {
		return err
	}
	if row.UserID == 0 {
		ids, err := acceptedFriendIDs(tx, userID)
		if err != nil {
			return err
		}
		raw, err := common.Marshal(ids)
		if err != nil {
			return err
		}
		var user User
		if err := tx.Select("id", "display_name").First(&user, userID).Error; err != nil {
			return err
		}
		row = GachaDualScore{Week: d.Week, Tier: d.Tier, UserID: userID, Name: user.DisplayName, Rounds: d.Rounds, Score: d.Score, Circle: GachaDocument(raw)}
	} else {
		row.Rounds = min(row.Rounds, d.Rounds)
		row.Score = max(row.Score, d.Score)
	}
	return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "week"}, {Name: "tier"}, {Name: "user_id"}}, DoUpdates: clause.AssignmentColumns([]string{"rounds", "score"})}).Create(&row).Error
}
func dualFriendWinner(self GachaDualScore, rows []GachaDualScore) bool {
	if len(rows) < 2 {
		return false
	}
	fast, best := true, true
	for _, v := range rows {
		if v.UserID == self.UserID {
			continue
		}
		if v.Rounds < self.Rounds || v.Rounds == self.Rounds && v.UserID < self.UserID {
			fast = false
		}
		if v.Score > self.Score || v.Score == self.Score && v.UserID < self.UserID {
			best = false
		}
	}
	return fast || best
}
func GetGachaDualFriends(userID int, week string, now time.Time) (*GachaDualFriendView, error) {
	if week == "previous" {
		week = gachaWeekKey(now.AddDate(0, 0, -7))
	}
	if week == "" {
		week = gachaWeekKey(now)
	}
	if !validGachaWeek(week) || week > gachaWeekKey(now) {
		return nil, ErrGachaIntent
	}
	out := &GachaDualFriendView{Week: week, Rows: []GachaDualScore{}}
	err := gachaTransaction(func(tx *gorm.DB) error {
		if _, err := lockGachaCompetition(tx, "friends", now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		// Every access settles all previously completed weeks, including offline gaps.
		var pending []GachaDualScore
		if err := tx.Where("user_id = ? AND week < ? AND settled = ?", userID, gachaWeekKey(now), false).Order("week ASC").Limit(100).Find(&pending).Error; err != nil {
			return err
		}
		for _, self := range pending {
			var ids []int
			if err := common.Unmarshal([]byte(self.Circle), &ids); err != nil {
				return err
			}
			var rows []GachaDualScore
			if err := tx.Where("week = ? AND tier = ? AND user_id IN ?", self.Week, self.Tier, ids).Find(&rows).Error; err != nil {
				return err
			}
			award := dualFriendWinner(self, rows)
			if award {
				s.Friends.Frame = true
			}
			if err := tx.Model(&self).Updates(map[string]any{"settled": true, "awarded": award}).Error; err != nil {
				return err
			}
		}
		ids, err := acceptedFriendIDs(tx, userID)
		if err != nil {
			return err
		}
		if err := tx.Where("week = ? AND user_id IN ?", week, ids).Order("tier ASC, score DESC, rounds ASC, user_id ASC").Find(&out.Rows).Error; err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		out.Save, out.Revision = s, p.Revision
		return nil
	})
	return out, err
}
