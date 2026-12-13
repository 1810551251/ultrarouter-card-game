package model

import (
	"fmt"
	"slices"
)

type GachaSecondaryAwakening struct {
	Rank   int    `json:"rank"`
	Branch string `json:"branch"`
}

var gachaSecondaryCosts = [3]int{120, 180, 300}

func isSecondaryAction(action string) bool {
	return slices.Contains([]string{"secondary_train", "secondary_branch", "secondary_select"}, action)
}

func validSecondary(id string, own *GachaOwnedGirl) bool {
	if own.Secondary == nil {
		return !own.UseSecondary
	}
	return gachaCardOwned(own) && own.Awakening == 3 && own.Secondary.Rank >= 1 && own.Secondary.Rank <= 3 && own.Secondary.Branch != own.Branch && validGachaBranch(id, own.Secondary.Branch)
}

func selectedAwakening(own *GachaOwnedGirl) (int, string) {
	if own.UseSecondary && own.Secondary != nil {
		return own.Secondary.Rank, own.Secondary.Branch
	}
	return own.Awakening, own.Branch
}

func validateSecondaryIntent(in GachaActionIntent) error {
	if !isSecondaryAction(in.Action) || in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Count == nil || in.ItemID != nil || in.Squad != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	if in.Action == "secondary_select" {
		if in.Choice != nil || in.Enabled == nil || *in.Count < 1 || *in.Count > 4 {
			return ErrGachaIntent
		}
	} else if in.Enabled != nil || in.Choice == nil || !validGachaBranch(*in.GirlID, *in.Choice) || *in.Count < 0 || *in.Count > 3 {
		return ErrGachaIntent
	}
	return nil
}

func applySecondaryAction(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateSecondaryIntent(in); err != nil {
		return err
	}
	id := *in.GirlID
	own := s.Girls[id]
	if !gachaCardOwned(own) || own.Awakening != 3 || !validSecondary(id, own) || s.Progression == nil {
		return ErrGachaAwakening
	}
	rank := 0
	if own.Secondary != nil {
		rank = own.Secondary.Rank
	}
	switch in.Action {
	case "secondary_select":
		if rank == 0 || s.TeamOn != *in.Count || !slices.Contains(s.Squad, id) {
			return ErrGachaTeam
		}
		own.UseSecondary = *in.Enabled
		if s.AwakeningPresets[s.TeamOn-1] == nil {
			s.AwakeningPresets[s.TeamOn-1] = map[string]bool{}
		}
		s.AwakeningPresets[s.TeamOn-1][id] = *in.Enabled
		out.Drops = append(out.Drops, "本编队的主修／副修选择已保存；已开局战斗保持原快照")
	case "secondary_train":
		if rank != *in.Count || rank >= 3 || *in.Choice == own.Branch || rank > 0 && own.Secondary.Branch != *in.Choice {
			return ErrGachaAwakening
		}
		cost := gachaSecondaryCosts[rank]
		if s.Progression.Marks < cost {
			return ErrGachaFunds
		}
		s.Progression.Marks -= cost
		own.Secondary = &GachaSecondaryAwakening{Rank: rank + 1, Branch: *in.Choice}
		out.Drops = append(out.Drops, fmt.Sprintf("副修升至%d阶，契约印 -%d", rank+1, cost))
	case "secondary_branch":
		if rank == 0 || rank != *in.Count {
			return ErrGachaAwakening
		}
		if own.Secondary.Branch == *in.Choice {
			return nil
		}
		const cost = 250 * gachaGoldUnit
		if s.Gold < cost {
			return ErrGachaFunds
		}
		// With two legal branches a route change swaps branch names, never ranks.
		if own.Branch == *in.Choice {
			own.Branch = own.Secondary.Branch
		}
		own.Secondary.Branch = *in.Choice
		s.Gold -= cost
		out.Drops = append(out.Drops, fmt.Sprintf("副修路线已改选；主副修阶位保留，金币 -%d", cost))
	}
	return nil
}

func restoreSecondaryPreset(s *GachaGameState) {
	if s.TeamOn < 1 || s.TeamOn > 4 {
		return
	}
	for _, id := range s.Squad {
		own := s.Girls[id]
		if own == nil {
			continue
		}
		if selected, ok := s.AwakeningPresets[s.TeamOn-1][id]; ok {
			own.UseSecondary = selected && own.Secondary != nil
		}
	}
}
