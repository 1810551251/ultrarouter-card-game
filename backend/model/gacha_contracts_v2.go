package model

import (
	"fmt"
	"slices"
	"time"
)

const gachaContractVersion = 2

// Seven lodges count successful activities independently of banked contracts.
// An activity is emitted only inside its original idempotent settlement.
type GachaSevenLodges struct {
	Disabled   bool     `json:"disabled,omitempty"`
	Version    int      `json:"rule_version"`
	Activities []string `json:"activities"`
	Claimed    []int    `json:"claimed"`
}

func normalizeSevenLodges(p *GachaProgressionState, enabled ...bool) error {
	for i := range p.Weeks {
		w := &p.Weeks[i]
		if w.Seven == nil {
			// No retroactive invention of events from a capped weekly counter.
			w.Seven = &GachaSevenLodges{Version: gachaContractVersion, Activities: []string{}, Claimed: []int{}}
			w.Seven.Disabled = len(enabled) > 0 && !enabled[0]
		}
		s := w.Seven
		if s.Version != gachaContractVersion || len(s.Activities) > 7 || len(s.Claimed) > 3 {
			return ErrGachaRunState
		}
		for j, k := range s.Activities {
			if !slices.Contains(gachaProgressionActivities, k) || slices.Contains(s.Activities[:j], k) {
				return ErrGachaRunState
			}
		}
		for j, n := range s.Claimed {
			if !slices.Contains([]int{3, 5, 7}, n) || n > len(s.Activities) || slices.Contains(s.Claimed[:j], n) {
				return ErrGachaRunState
			}
		}
	}
	return nil
}

func recordSevenLodges(p *GachaProgressionState, kind string, now time.Time) {
	for i := range p.Weeks {
		w := &p.Weeks[i]
		if w.Week == gachaWeekKey(now) && w.Seven != nil && !w.Seven.Disabled && !slices.Contains(w.Seven.Activities, kind) {
			w.Seven.Activities = append(w.Seven.Activities, kind)
			return
		}
	}
}

func claimSevenLodges(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	for i := range s.Progression.Weeks {
		w := &s.Progression.Weeks[i]
		if w.Week != *in.ItemID {
			continue
		}
		n := *in.Count
		if w.Seven == nil || w.Seven.Disabled || len(w.Seven.Activities) < n || slices.Contains(w.Seven.Claimed, n) {
			return ErrGachaProgressionLimit
		}
		marks := map[int]int{3: 10, 5: 20, 7: 30}[n]
		permits := 0
		if n == 5 {
			permits = 5
		}
		if s.Progression.Marks > gachaMaxResource-marks || s.Progression.Permits > gachaMaxResource-permits || n == 7 && s.Mats["constellation_badge"] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		if n == 7 {
			if err := grantGachaSourceShards(s, gachaGirl(*in.GirlID), "growth", 10); err != nil {
				return err
			}
			s.Mats["constellation_badge"]++
			out.Drops = append(out.Drops, "合法自选碎片 +10、星象徽章 +1")
		}
		s.Progression.Marks += marks
		s.Progression.Permits += permits
		w.Seven.Claimed = append(w.Seven.Claimed, n)
		out.Drops = append(out.Drops, fmt.Sprintf("七宿 %d 档已入账：契约印 +%d、招募券 +%d", n, marks, permits))
		return nil
	}
	return ErrGachaProgressionLimit
}

func gachaResolvedSquad(s *GachaGameState, mode string) ([]string, string) {
	if ids, ok := s.ModeSquads[mode]; ok {
		return slices.Clone(ids), "mode_squads." + mode
	}
	return slices.Clone(s.Squad), "squad"
}

func dispatchDeadline(day string) time.Time {
	d, err := gachaCalendarDay(day)
	if err != nil {
		return time.Time{}
	}
	return d.AddDate(0, 0, 1).Add(4 * time.Hour)
}

// L1 uses the previous contract day during the grace window. L2 unlocks
// signing the new calendar day's contract immediately after midnight.
func contractSigningDay(s *GachaGameState, now time.Time) string {
	day := gachaDay(now)
	midnight, err := gachaCalendarDay(day)
	if err == nil && now.Before(midnight.Add(4*time.Hour)) && (s.Dispatch == nil || contractCreditLevel(s.Dispatch.Credit) < 2) {
		return gachaDay(midnight.AddDate(0, 0, -1))
	}
	return day
}

func activeGachaContract(s *GachaGameState) (*GachaSignedClause, string) {
	if s.Daily.Dispatch != nil && s.Daily.Dispatch.Contract != nil {
		return s.Daily.Dispatch.Contract, s.Daily.Date
	}
	if s.Dispatch != nil && s.Dispatch.PreviousContract != nil {
		return s.Dispatch.PreviousContract, s.Dispatch.PreviousDate
	}
	return nil, s.Daily.Date
}

func archiveGachaContract(s *GachaGameState, now time.Time) {
	if s.Dispatch == nil {
		return
	}
	if s.Daily.Dispatch != nil && s.Daily.Dispatch.Contract != nil && !now.Before(dispatchDeadline(s.Daily.Date)) {
		expireContractCredit(s.Dispatch, s.Daily.Dispatch.Contract)
	}
	if s.Daily.Dispatch != nil && s.Daily.Dispatch.Contract != nil && now.Before(dispatchDeadline(s.Daily.Date)) {
		s.Dispatch.PreviousDate = s.Daily.Date
		s.Dispatch.PreviousContract = s.Daily.Dispatch.Contract
	}
}

func dispatchContractForDay(s *GachaGameState, day string, now time.Time) *GachaSignedClause {
	if !now.Before(dispatchDeadline(day)) {
		return nil
	}
	if day == s.Daily.Date && s.Daily.Dispatch != nil {
		return s.Daily.Dispatch.Contract
	}
	if s.Dispatch != nil && day == s.Dispatch.PreviousDate {
		return s.Dispatch.PreviousContract
	}
	return nil
}

func signedDispatchRule(signed *GachaSignedClause) *GachaDispatchClause {
	if signed.Rule != nil {
		return signed.Rule
	}
	return dispatchClause(signed.ID)
}

func snapshotDispatchRule(signed *GachaSignedClause) {
	if signed.Rule != nil {
		return
	}
	rule := dispatchClause(signed.ID)
	if rule == nil {
		return
	}
	copy := *rule
	copy.Reward = map[string]int{}
	for id, n := range rule.Reward {
		copy.Reward[id] = n
	}
	signed.Rule = &copy
	// Legacy contracts retain their original two-person/round conditions.
	if signed.RuleVersion == 0 {
		signed.RuleVersion = 1
	}
}
