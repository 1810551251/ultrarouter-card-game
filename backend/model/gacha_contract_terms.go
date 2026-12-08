package model

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

const gachaDispatchContractVersion = 3

type GachaContractTerm struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Rule    string   `json:"rule"`
	Clauses []string `json:"clauses"`
	AP      int      `json:"ap"`
	Passed  int      `json:"passed"`
}

type GachaContractExtensions struct {
	Orders           GachaExclusiveOrderRules `json:"orders"`
	PreviewSamples   int                      `json:"preview_samples"`
	Version          int                      `json:"version"`
	Terms            []GachaContractTerm      `json:"terms"`
	CreditThresholds []int                    `json:"credit_thresholds"`
	MaterialPercent  int                      `json:"material_percent"`
	FragmentCap      int                      `json:"fragment_cap"`
}

type GachaContractWeek struct {
	Week          string   `json:"week"`
	Fragments     int      `json:"fragments"`
	Kinds         []string `json:"kinds"`
	TripleClaimed bool     `json:"triple_claimed"`
}

type GachaContractMember struct {
	Borrowed bool   `json:"borrowed,omitempty"`
	ID       string `json:"id"`
	Role     string `json:"role"`
	Element  string `json:"element"`
	Star     int    `json:"star"`
}

func contractCreditLevel(score int) int {
	level := 1
	for i, threshold := range gachaDispatch.ContractsV2.CreditThresholds {
		if score >= threshold {
			level = i + 1
		}
	}
	return level
}

func contractLimits(score int) (int, int) {
	level, slots, ap := contractCreditLevel(score), 1, 3
	if level >= 3 {
		slots = 2
	}
	if level >= 6 {
		ap = 4
	}
	return slots, ap
}

// Choice is a canonical, ordered list: base+a1+a4. No client reward or AP is read.
func contractTerms(choice string) (string, []GachaContractTerm, error) {
	parts := strings.Split(choice, "+")
	if len(parts) > 3 || dispatchClause(parts[0]) == nil {
		return "", nil, ErrGachaIntent
	}
	terms := []GachaContractTerm{}
	last, total := -1, 0
	for _, id := range parts[1:] {
		i := slices.IndexFunc(gachaDispatch.ContractsV2.Terms, func(t GachaContractTerm) bool { return t.ID == id })
		if i <= last || i < 0 {
			return "", nil, ErrGachaIntent
		}
		term := gachaDispatch.ContractsV2.Terms[i]
		if !slices.Contains(term.Clauses, parts[0]) {
			return "", nil, ErrGachaIntent
		}
		terms = append(terms, term)
		total += term.AP
		last = i
	}
	if total > 4 || slices.Contains(parts, "a7") && slices.Contains(parts, "a8") || slices.Contains(parts, "a2") && slices.Contains(parts, "a4") {
		return "", nil, ErrGachaIntent
	}
	return parts[0], terms, nil
}

func signGachaContract(state *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	base, terms, err := contractTerms(*in.Choice)
	if err != nil {
		return err
	}
	day, book := state.Daily.Dispatch, state.Dispatch
	signDay := contractSigningDay(state, now)
	previous := signDay != state.Daily.Date
	old := day.Contract
	if previous {
		old = book.PreviousContract
	}
	if !gachaCardOwned(state.Girls[*in.GirlID]) && !selectedBorrowLeader(state, *in.GirlID) {
		return ErrGachaCultivationLocked
	}
	slots, cap := contractLimits(book.Credit)
	ap := 0
	for _, term := range terms {
		ap += term.AP
	}
	if len(terms) > slots || ap > cap {
		return ErrGachaCultivationLocked
	}
	revision := 1
	if in.Action == "contract_resign" {
		// A started, failed, settled or active encounter makes the contract binding.
		if old == nil || old.RuleVersion != gachaDispatchContractVersion || old.Revision != *in.Count || old.Revision != 1 || old.Started || old.Progress != 0 || old.Claimed || len(terms) != 0 {
			return ErrGachaCultivationLocked
		}
		revision = old.Revision + 1
	} else if old != nil {
		return ErrGachaCultivationLocked
	}
	signed := &GachaSignedClause{ID: base, Leader: *in.GirlID, RuleVersion: gachaDispatchContractVersion, Revision: revision, Terms: terms, Week: gachaWeekKey(now), MaterialPercent: gachaDispatch.ContractsV2.MaterialPercent}
	signed.BorrowLeader = selectedBorrowLeader(state, *in.GirlID)
	if d, err := gachaCalendarDay(signDay); err == nil {
		signed.Week = gachaWeekKey(d)
	}
	snapshotDispatchRule(signed)
	role := gachaGirl(signed.Leader).Role
	if base == "courier" && (role == "tank" || role == "heal") || base == "breach" && role == "support" || base == "choir" && (role == "adps" || role == "sdps") {
		signed.Affinity = true
	}
	if previous {
		book.PreviousDate, book.PreviousContract = signDay, signed
	} else {
		day.Contract = signed
	}
	out.Drops = append(out.Drops, "已立约 · "+signed.Rule.Name)
	return nil
}

func contractAP(s *GachaSignedClause) int {
	ap := 0
	for _, term := range s.Terms {
		if term.Passed == s.Rule.Target {
			ap += term.AP
		}
	}
	return ap
}

func contractTermPassed(id string, stage *GachaStage, snap *GachaRunSnapshot, report *GachaBattleReport) bool {
	if snap.Borrowed != nil && id != "a9" {
		copy := *snap
		copy.ContractMembers = slices.DeleteFunc(slices.Clone(snap.ContractMembers), func(m GachaContractMember) bool { return m.Borrowed })
		copy.Squad = slices.Clone(snap.Squad[1:])
		snap = &copy
		if id == "a5" {
			ids := map[string]bool{}
			for _, u := range report.Allies {
				if slices.Contains(snap.Squad, u.GirlID) {
					ids[u.UID] = true
				}
			}
			for _, e := range report.Events {
				for _, u := range e.Units {
					if ids[u.UID] && !u.Alive {
						return false
					}
				}
			}
			return len(snap.Squad) > 0
		}
	}
	switch id {
	case "a1":
		return len(snap.ContractMembers) == len(snap.Squad) && !slices.ContainsFunc(snap.ContractMembers, func(m GachaContractMember) bool { return m.Role == "heal" || m.Role == "healer" })
	case "a2":
		return len(snap.ContractMembers) > 0 && !slices.ContainsFunc(snap.ContractMembers, func(m GachaContractMember) bool { return m.Element != snap.ContractMembers[0].Element })
	case "a3":
		return report.Rounds > 0 && report.Rounds <= stage.StarRound-1
	case "a4":
		return len(snap.Squad) == 1
	case "a5":
		return report.TotalN == len(snap.Squad) && report.AliveN == report.TotalN
	case "a6":
		return len(snap.Squad) <= 4
	case "a7":
		return snap.ContractStageKind == "hard"
	case "a8":
		return snap.ContractStageKind == "nightmare"
	case "a9":
		return len(snap.ContractMembers) > 0 && snap.ContractMembers[0].Star > 0 && snap.ContractMembers[0].Star <= 4
	case "a10":
		return !snap.ContractSweep
	}
	return false
}

func contractWeek(book *GachaDispatchState, week string) *GachaContractWeek {
	for i := range book.ContractWeeks {
		if book.ContractWeeks[i].Week == week {
			return &book.ContractWeeks[i]
		}
	}
	return nil
}

func syncContractWeeks(book *GachaDispatchState, now time.Time) {
	current, previous := gachaWeekKey(now), gachaWeekKey(now.AddDate(0, 0, -7))
	book.ContractWeeks = slices.DeleteFunc(book.ContractWeeks, func(w GachaContractWeek) bool { return w.Week != current && w.Week != previous })
	if contractWeek(book, current) == nil {
		book.ContractWeeks = append(book.ContractWeeks, GachaContractWeek{Week: current, Kinds: []string{}})
	}
	if contractWeek(book, previous) == nil {
		book.ContractWeeks = append(book.ContractWeeks, GachaContractWeek{Week: previous, Kinds: []string{}})
	}
}

func completeContractCredit(book *GachaDispatchState, signed *GachaSignedClause) {
	if signed.RuleVersion != gachaDispatchContractVersion || signed.CreditSettled {
		return
	}
	credit := 10 + 3*contractAP(signed)
	if week := contractWeek(book, signed.Week); week != nil && !slices.Contains(week.Kinds, signed.ID) {
		week.Kinds = append(week.Kinds, signed.ID)
		if len(week.Kinds) == 3 {
			credit += 20
		}
	}
	book.Credit = min(gachaMaxResource, book.Credit+credit)
	signed.CreditSettled = true
}

func expireContractCredit(book *GachaDispatchState, signed *GachaSignedClause) {
	if signed == nil || signed.RuleVersion != gachaDispatchContractVersion || signed.CreditSettled {
		return
	}
	if signed.Rule == nil {
		return
	}
	if signed.Progress == signed.Rule.Target {
		completeContractCredit(book, signed)
		return
	}
	floor := gachaDispatch.ContractsV2.CreditThresholds[contractCreditLevel(book.Credit)-1]
	book.Credit = max(floor, book.Credit-5)
	signed.CreditSettled = true
}

func claimContractReward(state *GachaGameState, signed *GachaSignedClause, out *GachaActionResult) error {
	reward := maps.Clone(signedDispatchRule(signed).Reward)
	fragments := 0
	week := contractWeek(state.Dispatch, signed.Week)
	if signed.RuleVersion == gachaDispatchContractVersion {
		ap := contractAP(signed)
		for id, n := range signed.Rule.Reward {
			if id == "gem_ticket" || id == "chip_ticket" {
				if week != nil {
					fragments = min(ap, max(0, gachaDispatch.ContractsV2.FragmentCap-week.Fragments))
					if fragments > 0 {
						reward[id+"_fragment"] = fragments
					}
				}
			} else {
				reward[id] = n + (n*ap*signed.MaterialPercent+99)/100
			}
		}
		if signed.ID == "choir" && signed.Affinity {
			reward["training_ink"]++
		}
	}
	if err := grantGachaDispatch(state, reward, out); err != nil {
		return err
	}
	if fragments > 0 {
		week.Fragments += fragments
	}
	signed.Claimed = true
	if signed.Order != nil {
		if state.Dispatch.Letters == nil {
			state.Dispatch.Letters = map[string]int{}
		}
		id, limit := signed.Order.GirlID, gachaDispatch.ContractsV2.Orders.Letters
		if state.Dispatch.Letters[id] < limit {
			state.Dispatch.Letters[id]++
			out.Drops = append(out.Drops, fmt.Sprintf("%s的委托信函 %d/%d", gachaGirl(id).Name, state.Dispatch.Letters[id], limit))
		}
	}
	return nil
}

func exchangeContractFragments(state *GachaGameState, ticket string, out *GachaActionResult) error {
	id := ticket + "_fragment"
	if state.Mats[id] < 5 {
		return ErrGachaFunds
	}
	if state.Mats[ticket] >= gachaMaxResource {
		return ErrGachaCapacity
	}
	state.Mats[id] -= 5
	state.Mats[ticket]++
	out.Drops = append(out.Drops, fmt.Sprintf("%s ×1（券碎片 −5）", gachaItems.Items[ticket].Name))
	return nil
}

func validateContractState(book *GachaDispatchState, signed *GachaSignedClause) bool {
	if !validContractOrder(signed.Order) || signed.Order != nil && (signed.RuleVersion != gachaDispatchContractVersion || signed.Leader != signed.Order.GirlID || signed.ID != signed.Order.Rule.ID) {
		return false
	}
	if signed.RuleVersion < 1 || signed.RuleVersion > gachaDispatchContractVersion {
		return false
	}
	if signed.RuleVersion != gachaDispatchContractVersion {
		return len(signed.Terms) == 0 && signed.Revision == 0
	}
	if signed.Revision < 1 || signed.Revision > 2 || !validGachaWeek(signed.Week) || signed.MaterialPercent < 0 || signed.MaterialPercent > 100 || len(signed.Terms) > 2 {
		return false
	}
	choice := signed.ID
	for _, term := range signed.Terms {
		if term.AP < 1 || term.AP > 2 || term.Passed < 0 || term.Passed > signed.Progress {
			return false
		}
		choice += "+" + term.ID
	}
	_, _, err := contractTerms(choice)
	return err == nil
}

func claimContractTriple(state *GachaGameState, weekID, ticket string, out *GachaActionResult) error {
	week := contractWeek(state.Dispatch, weekID)
	if week == nil || len(week.Kinds) != 3 || week.TripleClaimed {
		return ErrGachaCultivationLocked
	}
	if err := grantGachaDispatch(state, map[string]int{ticket + "_fragment": 5}, out); err != nil {
		return err
	}
	week.TripleClaimed = true
	state.Dispatch.TripleTitle = true
	out.Drops = append(out.Drops, "三联单已入账 · 获得称号：三色巡夜人")
	return nil
}

func validContractWeeks(book *GachaDispatchState) bool {
	if len(book.ContractWeeks) > 2 {
		return false
	}
	seen := map[string]bool{}
	for _, week := range book.ContractWeeks {
		if !validGachaWeek(week.Week) || seen[week.Week] || week.Fragments < 0 || week.Fragments > 10 || len(week.Kinds) > 3 || week.TripleClaimed && len(week.Kinds) != 3 {
			return false
		}
		seen[week.Week] = true
		for i, kind := range week.Kinds {
			if dispatchClause(kind) == nil || slices.Contains(week.Kinds[:i], kind) {
				return false
			}
		}
	}
	return true
}
