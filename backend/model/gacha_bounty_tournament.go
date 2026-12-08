package model

import (
	_ "embed"
	"fmt"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

//go:embed catalogs/gacha_bounty.json
var gachaBountyJSON []byte

var gachaBountyRules = func() struct {
	Version     string `json:"version"`
	WaitSeconds int    `json:"round_wait_seconds"`
} {
	var r struct {
		Version     string `json:"version"`
		WaitSeconds int    `json:"round_wait_seconds"`
	}
	if err := common.Unmarshal(gachaBountyJSON, &r); err != nil {
		panic(err)
	}
	if r.Version == "" || r.WaitSeconds <= 30 || r.WaitSeconds > 3600 {
		panic("invalid bounty round wait")
	}
	return r
}()

func bountyCanEdit(day GachaBountyDay, e *GachaBountyEntry, now time.Time) bool {
	cutoff, _, _ := bountyTimes(day.Day)
	if day.Status == "open" {
		return now.Before(cutoff)
	}
	return e != nil && e.Status == "active" && e.Round == day.Round && day.Status == "preparing" && now.UnixMilli() < day.LockAt
}

// Initial input is ordered by user ID. Draws are deterministic across retries,
// but use a private random seed. A random minimum-bye entrant gets an odd bye.
func bountyDraw(day GachaBountyDay, entries []GachaBountyEntry) []GachaBountyMatch {
	entrants := slices.Clone(entries)
	rng := dispatchRNG(dispatchSeed(day.Day, fmt.Sprint(day.Seed), fmt.Sprint(day.Round), "draw"))
	rng.Shuffle(len(entrants), func(i, j int) { entrants[i], entrants[j] = entrants[j], entrants[i] })
	matches := []GachaBountyMatch{}
	makeMatch := func(a GachaBountyEntry, b *GachaBountyEntry) GachaBountyMatch {
		m := GachaBountyMatch{Day: day.Day, Round: day.Round, LeftID: a.UserID, LeftName: a.Name, Status: "preparing", StartAt: day.StartAt, LockAt: day.LockAt, LeftTeams: "[]", RightTeams: "[]", Reports: "[]"}
		if b != nil {
			m.RightID, m.RightName = b.UserID, b.Name
		}
		return m
	}
	if len(entrants)%2 == 1 {
		index := 0
		for i := range entrants {
			if entrants[i].Byes < entrants[index].Byes {
				index = i
			}
		}
		matches = append(matches, makeMatch(entrants[index], nil))
		entrants = append(entrants[:index], entrants[index+1:]...)
	}
	for i := 0; i < len(entrants); i += 2 {
		matches = append(matches, makeMatch(entrants[i], &entrants[i+1]))
	}
	return matches
}

func prepareGachaBountyRound(tx *gorm.DB, day *GachaBountyDay, start time.Time) error {
	entries := []GachaBountyEntry{}
	if err := tx.Omit("Teams").Where("day = ? AND status = ?", day.Day, "active").Order("user_id ASC").Find(&entries).Error; err != nil {
		return err
	}
	if len(entries) == 0 {
		day.Status, day.CompletedAt = "completed", start.UnixMilli()
		return nil
	}
	day.Round++
	day.Status, day.StartAt, day.LockAt = "preparing", start.UnixMilli(), start.Add(-30*time.Second).UnixMilli()
	for _, m := range bountyDraw(*day, entries) {
		if err := tx.Create(&m).Error; err != nil {
			return err
		}
		if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, m.LeftID).Updates(map[string]any{"round": day.Round, "opponent_id": m.RightID}).Error; err != nil {
			return err
		}
		if m.RightID != 0 {
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, m.RightID).Updates(map[string]any{"round": day.Round, "opponent_id": m.LeftID}).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

func lockGachaBountyRound(tx *gorm.DB, day *GachaBountyDay) error {
	matches := []GachaBountyMatch{}
	if err := tx.Where("day = ? AND round = ?", day.Day, day.Round).Find(&matches).Error; err != nil {
		return err
	}
	for _, m := range matches {
		var left GachaBountyEntry
		if err := tx.Where("day = ? AND user_id = ?", day.Day, m.LeftID).First(&left).Error; err != nil {
			return err
		}
		m.LeftTeams, m.LeftVersion = left.Teams, left.Version
		if m.RightID != 0 {
			var right GachaBountyEntry
			if err := tx.Where("day = ? AND user_id = ?", day.Day, m.RightID).First(&right).Error; err != nil {
				return err
			}
			m.RightTeams, m.RightVersion = right.Teams, right.Version
		}
		m.Status = "locked"
		if err := tx.Save(&m).Error; err != nil {
			return err
		}
	}
	day.Status = "locked"
	return nil
}

func playGachaBountyRound(tx *gorm.DB, day *GachaBountyDay) error {
	matches := []GachaBountyMatch{}
	if err := tx.Where("day = ? AND round = ?", day.Day, day.Round).Order("left_id ASC").Find(&matches).Error; err != nil {
		return err
	}
	if len(matches) == 0 {
		return ErrGachaRunState
	}
	winners := []int{}
	for _, m := range matches {
		if m.Status != "locked" {
			return ErrGachaRunState
		}
		winner, loser := m.LeftID, m.RightID
		if m.RightID == 0 {
			m.Status = "bye"
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winner).Update("byes", gorm.Expr("byes + 1")).Error; err != nil {
				return err
			}
		} else {
			var left, right []GachaAdventureDefense
			if err := common.Unmarshal([]byte(m.LeftTeams), &left); err != nil {
				return err
			}
			if err := common.Unmarshal([]byte(m.RightTeams), &right); err != nil {
				return err
			}
			if len(left) != 3 || len(right) != 3 {
				return ErrGachaRunState
			}
			rng := dispatchRNG(dispatchSeed(day.Day, fmt.Sprint(day.Seed), fmt.Sprint(day.Round), fmt.Sprint(m.LeftID), fmt.Sprint(m.RightID)))
			reports := []*GachaCompetitionBout{}
			for i := 0; i < 3 && m.LeftScore < 2 && m.RightScore < 2; i++ {
				bout, _, _, err := fightGachaCompetition(&left[i], &right[i], nil, nil, rng)
				if err != nil {
					return err
				}
				reports = append(reports, bout)
				if bout.LeftWin {
					m.LeftScore++
				} else {
					m.RightScore++
				}
			}
			raw, err := common.Marshal(reports)
			if err != nil {
				return err
			}
			m.Reports, m.Status = GachaDocument(raw), "played"
			if m.RightScore == 2 {
				winner, loser = loser, winner
			}
			// All players eliminated in this round share the next rank after its
			// survivors. It is fixed now; future draws cannot alter it.
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ? AND status = ?", day.Day, loser, "active").Updates(map[string]any{"status": "eliminated", "rank": len(matches) + 1, "eliminated_at": day.StartAt, "opponent_id": 0}).Error; err != nil {
				return err
			}
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winner).Update("wins", gorm.Expr("wins + 1")).Error; err != nil {
				return err
			}
		}
		winners = append(winners, winner)
		if err := tx.Save(&m).Error; err != nil {
			return err
		}
	}
	if len(winners) == 1 {
		if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winners[0]).Updates(map[string]any{"status": "champion", "rank": 1, "opponent_id": 0}).Error; err != nil {
			return err
		}
		day.Status, day.CompletedAt = "completed", day.StartAt
		return nil
	}
	return prepareGachaBountyRound(tx, day, time.UnixMilli(day.StartAt).Add(time.Duration(day.WaitSeconds)*time.Second))
}

func settleGachaBounty(tx *gorm.DB, now time.Time) error {
	if _, err := lockGachaCompetition(tx, "bounty", now); err != nil {
		return err
	}
	var days []GachaBountyDay
	if err := tx.Where("status <> ? AND day <= ?", "settled", gachaDay(now)).Order("day ASC").Find(&days).Error; err != nil {
		return err
	}
	for _, day := range days {
		cutoff, start, settlement := bountyTimes(day.Day)
		if now.Before(cutoff) {
			continue
		}
		if day.Status == "open" {
			if day.RuleVersion == "" {
				day.RuleVersion, day.WaitSeconds = gachaBountyRules.Version, gachaBountyRules.WaitSeconds
			}
			if err := prepareGachaBountyRound(tx, &day, start); err != nil {
				return err
			}
		}
		// Catch up every due round after downtime using the published schedule
		// and saved snapshots. Never read current cultivation to replay the past.
		for day.Status == "preparing" || day.Status == "locked" {
			if day.Round < 1 || day.Round > 64 || day.WaitSeconds <= 30 {
				return ErrGachaRunState
			}
			if day.Status == "preparing" {
				if now.UnixMilli() < day.LockAt {
					break
				}
				if err := lockGachaBountyRound(tx, &day); err != nil {
					return err
				}
			}
			if now.UnixMilli() < day.StartAt {
				break
			}
			if err := playGachaBountyRound(tx, &day); err != nil {
				return err
			}
		}
		if day.Status == "completed" && !now.Before(settlement) {
			board := []GachaBountyEntry{}
			if err := tx.Omit("Teams").Where("day = ?", day.Day).
				Where(clause.Gt{Column: clause.Column{Name: "rank"}, Value: 0}).
				Order(clause.OrderByColumn{Column: clause.Column{Name: "rank"}}).
				Order(clause.OrderByColumn{Column: clause.Column{Name: "user_id"}}).
				Find(&board).Error; err != nil {
				return err
			}
			awardAt := time.UnixMilli(max(settlement.UnixMilli(), day.CompletedAt))
			for _, e := range board {
				for _, r := range gachaBountyRewards {
					if r.MaxRank == 0 || e.Rank <= r.MaxRank {
						if err := queueGachaCompetitionMail(tx, e.UserID, "bounty:"+day.Day, "赏金淘汰赛排名奖励", e.Rank, map[string]int{"limited_ticket": r.Tickets, "gem_ticket": r.Tickets, "chip_ticket": r.Tickets, "bounty_coin": r.Coins}, awardAt); err != nil {
							return err
						}
						break
					}
				}
			}
			day.Status = "settled"
		}
		if err := tx.Save(&day).Error; err != nil {
			return err
		}
	}
	return nil
}
