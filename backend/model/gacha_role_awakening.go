package model

import (
	"fmt"
	"slices"
)

type GachaRoleAwakeningRules struct {
	UnlockStar int                                   `json:"unlock_star"`
	NodeMax    int                                   `json:"node_max"`
	Layers     []GachaRoleAwakeningLayer             `json:"layers"`
	Paths      map[string]GachaRoleAwakeningPath     `json:"paths"`
	Cards      map[string][]GachaRoleAwakeningBranch `json:"cards"`
}

type GachaRoleAwakeningBranch struct {
	Path  string `json:"path"`
	Skill string `json:"skill"`
	Name  string `json:"name"`
}

type GachaRoleAwakeningLayer struct {
	Name   string   `json:"name"`
	Shards int      `json:"shards"`
	Nodes  []string `json:"nodes"`
}

type GachaRoleAwakeningPath struct {
	Name  string                            `json:"name"`
	Style string                            `json:"style"`
	Nodes map[string]GachaRoleAwakeningNode `json:"nodes"`
}

type GachaRoleAwakeningNode struct {
	Name    string         `json:"name"`
	Effects map[string]int `json:"effects"`
}

const gachaNodesPerLayer = 3

func (rules GachaRoleAwakeningRules) valid() bool {
	if rules.UnlockStar != 12 || rules.NodeMax != 5 || len(rules.Layers) != 10 || len(rules.Cards) != len(gachaCatalog.Girls) {
		return false
	}
	for _, girl := range gachaCatalog.Girls {
		branches := rules.Cards[girl.ID]
		if len(branches) != 2 || branches[0].Path == branches[1].Path || branches[0].Name == branches[1].Name {
			return false
		}
		for _, branch := range branches {
			if rules.Paths[branch.Path].Name == "" || branch.Name == "" || branch.Skill != "skill" && branch.Skill != "ultimate" {
				return false
			}
		}
	}
	previous := 0
	for _, layer := range rules.Layers {
		if layer.Name == "" || layer.Shards <= previous || layer.Shards > gachaMaxResource || len(layer.Nodes) != gachaNodesPerLayer {
			return false
		}
		for index, key := range layer.Nodes {
			if slices.Contains(layer.Nodes[:index], key) {
				return false
			}
			for _, path := range rules.Paths {
				if path.Nodes[key].Name == "" {
					return false
				}
			}
		}
		previous = layer.Shards
	}
	for _, path := range rules.Paths {
		if path.Name == "" || path.Style == "" || len(path.Nodes) != 6 {
			return false
		}
		for _, node := range path.Nodes {
			if len(node.Effects) == 0 {
				return false
			}
			for stat, value := range node.Effects {
				switch stat {
				case "hp", "atk", "def", "spd", "cr", "cd", "ehr", "res":
				default:
					return false
				}
				if value <= 0 || value > 10000 {
					return false
				}
			}
		}
	}
	return true
}

func (rules GachaRoleAwakeningRules) validCard(own *GachaOwnedGirl) bool {
	if len(own.TalentNodes) == 0 {
		return own.Talent == "" || own.Star >= 3 && slices.Contains([]string{"power", "guardian", "swift", "siphon", "blight", "oracle"}, own.Talent)
	}
	if own.Star < rules.UnlockStar || rules.Paths[own.Talent].Name == "" || len(own.TalentNodes) != len(rules.Layers)*gachaNodesPerLayer {
		return false
	}
	open := true
	for index, rank := range own.TalentNodes {
		if rank < 0 || rank > rules.NodeMax || !open && rank != 0 {
			return false
		}
		if (index+1)%gachaNodesPerLayer == 0 {
			open = open && slices.Min(own.TalentNodes[index+1-gachaNodesPerLayer:index+1]) == rules.NodeMax
		}
	}
	return own.awakeningPoints() > 0
}

func (rules GachaRoleAwakeningRules) branch(id, path string) GachaRoleAwakeningBranch {
	for _, branch := range rules.Cards[id] {
		if branch.Path == path {
			return branch
		}
	}
	return GachaRoleAwakeningBranch{}
}

func (own *GachaOwnedGirl) awakeningPoints() int {
	points := 0
	for _, rank := range own.TalentNodes {
		points += rank
	}
	return points
}

func (rules GachaRoleAwakeningRules) layerIndex(points int) int {
	return points / (gachaNodesPerLayer * rules.NodeMax)
}

func (rules GachaRoleAwakeningRules) nextCost(own *GachaOwnedGirl) int {
	if !gachaCardOwned(own) || own.Star < rules.UnlockStar {
		return 0
	}
	layer := rules.layerIndex(own.awakeningPoints())
	if layer >= len(rules.Layers) {
		return 0
	}
	return rules.Layers[layer].Shards
}

func (rules GachaRoleAwakeningRules) validateIntent(intent GachaActionIntent) error {
	if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.ItemID == nil || intent.Choice == nil || intent.Count == nil || *intent.Count < 1 ||
		intent.Squad != nil || intent.Enabled != nil || intent.Config != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil {
		return ErrGachaIntent
	}
	layer := rules.layerIndex(*intent.Count - 1)
	if layer >= len(rules.Layers) || rules.branch(*intent.GirlID, *intent.ItemID).Name == "" || !slices.Contains(rules.Layers[layer].Nodes, *intent.Choice) {
		return ErrGachaIntent
	}
	return nil
}

func applyGachaRoleAwakening(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult) error {
	rules := gachaCultivation.RoleAwakening
	if err := rules.validateIntent(intent); err != nil {
		return err
	}
	own := state.Girls[*intent.GirlID]
	if !gachaCardOwned(own) || own.Star < rules.UnlockStar {
		return ErrGachaTalentLocked
	}
	if !rules.validCard(own) {
		return ErrGachaRunState
	}
	points := own.awakeningPoints()
	if *intent.Count != points+1 || points > 0 && own.Talent != *intent.ItemID {
		return ErrGachaTalentPath
	}
	layerIndex := rules.layerIndex(points)
	layer := rules.Layers[layerIndex]
	index := layerIndex*gachaNodesPerLayer + slices.Index(layer.Nodes, *intent.Choice)
	if points > 0 && own.TalentNodes[index] >= rules.NodeMax {
		return ErrGachaTalentPath
	}
	if own.Shards < layer.Shards {
		return ErrGachaFunds
	}
	if points == 0 {
		own.TalentNodes = make([]int, len(rules.Layers)*gachaNodesPerLayer)
		own.Talent = *intent.ItemID
	}
	own.Shards -= layer.Shards
	own.TalentNodes[index]++
	path := rules.Paths[own.Talent]
	branch := rules.branch(*intent.GirlID, own.Talent)
	result.Drops = append(result.Drops, fmt.Sprintf("%s · %s Lv.%d，消耗本卡碎片 ×%d", branch.Name, path.Nodes[*intent.Choice].Name, own.TalentNodes[index], layer.Shards))
	return nil
}

type gachaRoleBonus map[string]int

func (state *GachaGameState) usesPreviousTalent(id string) bool {
	return state.previousTalent && state.roleSubstitute != id
}

func (state *GachaGameState) roleAwakeningBonus(slot int) gachaRoleBonus {
	id := state.Squad[slot]
	own := state.Girls[id]
	rules := gachaCultivation.RoleAwakening
	if state.usesPreviousTalent(id) || own == nil || own.Star < rules.UnlockStar || len(own.TalentNodes) != len(rules.Layers)*gachaNodesPerLayer {
		return nil
	}
	bonus := gachaRoleBonus{}
	path := rules.Paths[own.Talent]
	for index, rank := range own.TalentNodes {
		if rank == 0 {
			continue
		}
		key := rules.Layers[index/gachaNodesPerLayer].Nodes[index%gachaNodesPerLayer]
		for stat, value := range path.Nodes[key].Effects {
			bonus[stat] += value * rank
		}
	}
	return bonus
}

func (bonus gachaRoleBonus) ratio(stat string) float64 {
	return float64(bonus[stat]) / 10000
}
