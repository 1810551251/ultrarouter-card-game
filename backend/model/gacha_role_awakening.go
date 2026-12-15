package model

import (
	_ "embed"
	"fmt"
	"slices"

	"github.com/QuantumNous/new-api/common"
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
	Name        string   `json:"name"`
	Shards      int      `json:"shards"`
	NexusShards int      `json:"nexus_shards"`
	Nodes       []string `json:"nodes"`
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

// Locked opponents retain the original thirty-node stat table. Their snapshots
// contain neither balances nor an investment ledger and must never be repriced.
//
//go:embed catalogs/gacha_role_awakening_legacy.json
var gachaLegacyAwakeningJSON []byte

var gachaLegacyAwakening = func() GachaRoleAwakeningRules {
	var rules GachaRoleAwakeningRules
	if common.Unmarshal(gachaLegacyAwakeningJSON, &rules) != nil || rules.NodeMax != 5 || len(rules.Layers) != 10 || len(rules.Paths) != 12 {
		panic("invalid legacy role awakening rules")
	}
	return rules
}()

func (rules GachaRoleAwakeningRules) valid() bool {
	if rules.UnlockStar != 12 || rules.NodeMax != 3 || len(rules.Layers) != 5 || len(rules.Paths) != 12 || len(rules.Cards) != len(gachaCatalog.Girls) {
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
	previous, total := 0, 0
	for _, layer := range rules.Layers {
		if layer.Name == "" || layer.Shards <= previous || layer.Shards > 30 || layer.NexusShards < 1 || layer.NexusShards > 110 || len(layer.Nodes) != gachaNodesPerLayer || layer.Nodes[2] != "nexus" {
			return false
		}
		for index, key := range layer.Nodes[:2] {
			if key == "ring" || key == "nexus" || slices.Contains(layer.Nodes[:index], key) {
				return false
			}
			for _, path := range rules.Paths {
				if path.Nodes[key].Name == "" {
					return false
				}
			}
		}
		total += 2*rules.NodeMax*layer.Shards + layer.NexusShards
		previous = layer.Shards
	}
	for _, path := range rules.Paths {
		if path.Name == "" || path.Style == "" || len(path.Nodes) != 2*len(rules.Layers) {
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
	return total == 990
}

func (rules GachaRoleAwakeningRules) validCard(own *GachaOwnedGirl) bool {
	if len(own.TalentNodes) == 0 {
		return own.Talent == "" || own.Star >= 3 && slices.Contains([]string{"power", "guardian", "swift", "siphon", "blight", "oracle"}, own.Talent)
	}
	legacy := len(own.TalentNodes) == len(gachaLegacyAwakening.Layers)*gachaNodesPerLayer
	if legacy {
		rules = gachaLegacyAwakening
	}
	if own.Star < rules.UnlockStar || rules.Paths[own.Talent].Name == "" || len(own.TalentNodes) != len(rules.Layers)*gachaNodesPerLayer {
		return false
	}
	open := true
	for i := 0; i < len(own.TalentNodes); i += gachaNodesPerLayer {
		ranks := own.TalentNodes[i : i+gachaNodesPerLayer]
		if slices.Min(ranks) < 0 || slices.Max(ranks) > rules.NodeMax || !open && slices.Max(ranks) > 0 {
			return false
		}
		if legacy {
			open = slices.Min(ranks) == rules.NodeMax
		} else {
			if ranks[2] > 1 || ranks[2] == 1 && (ranks[0] < rules.NodeMax || ranks[1] < rules.NodeMax) {
				return false
			}
			open = ranks[2] == 1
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
	return points / (2*rules.NodeMax + 1)
}

func (rules GachaRoleAwakeningRules) nextCost(own *GachaOwnedGirl) int {
	if !gachaCardOwned(own) || own.Star < rules.UnlockStar {
		return 0
	}
	points := own.awakeningPoints()
	layer := rules.layerIndex(points)
	if layer >= len(rules.Layers) {
		return 0
	}
	if rules.layerIndex(points+1) > layer {
		return rules.Layers[layer].NexusShards
	}
	return rules.Layers[layer].Shards
}

func (rules GachaRoleAwakeningRules) tier(own *GachaOwnedGirl) int {
	if own == nil || own.Star < rules.UnlockStar || len(own.TalentNodes) != len(rules.Layers)*gachaNodesPerLayer {
		return 0
	}
	return rules.layerIndex(own.awakeningPoints())
}

func (rules GachaRoleAwakeningRules) battle(id string, own *GachaOwnedGirl) map[string]any {
	tier := rules.tier(own)
	if tier == 0 {
		return nil
	}
	secondary := ""
	if tier == len(rules.Layers) {
		for _, route := range rules.Cards[id] {
			if route.Path != own.Talent {
				secondary = route.Path
			}
		}
	}
	return map[string]any{"path": own.Talent, "tier": tier, "secondary": secondary}
}

// Only live account cards are converted. The old node count identifies the
// historical price schedule, so a saved five-ring card cannot refund twice.
func migrateGachaRoleAwakening(state *GachaGameState) error {
	rules := gachaCultivation.RoleAwakening
	for id, own := range state.Girls {
		if own == nil || len(own.TalentNodes) != len(gachaLegacyAwakening.Layers)*gachaNodesPerLayer {
			continue
		}
		if !rules.validCard(own) || rules.branch(id, own.Talent).Name == "" || own.Investment == nil {
			return ErrGachaRunState
		}
		spent := 0
		for i, rank := range own.TalentNodes {
			spent += rank * gachaLegacyAwakening.Layers[i/gachaNodesPerLayer].Shards
		}
		key := "shard:" + id
		if own.Investment.Paid[key] < spent || own.Investment.Paid[key] > gachaMaxResource || own.Shards < 0 {
			return ErrGachaRunState
		}
		// Preserve the locked route and buy complete ranks in order. Return any
		// remainder now, retaining star-up payments in the rebirth ledger.
		nodes := make([]int, len(rules.Layers)*gachaNodesPerLayer)
		refund := spent
		for i, layer := range rules.Layers {
			levels := min(2*rules.NodeMax, refund/layer.Shards)
			start := i * gachaNodesPerLayer
			nodes[start], nodes[start+1] = (levels+1)/2, levels/2
			refund -= levels * layer.Shards
			if levels < 2*rules.NodeMax || refund < layer.NexusShards {
				break
			}
			nodes[start+2] = 1
			refund -= layer.NexusShards
		}
		if own.Shards > gachaMaxResource-refund {
			return ErrGachaCapacity
		}
		own.Shards += refund
		own.Investment.Paid[key] -= refund
		own.TalentNodes = nodes
	}
	return nil
}

func (rules GachaRoleAwakeningRules) validateIntent(intent GachaActionIntent) error {
	if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.ItemID == nil || intent.Choice == nil || intent.Count == nil || *intent.Count < 1 ||
		intent.Squad != nil || intent.Enabled != nil || intent.Config != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil {
		return ErrGachaIntent
	}
	layer := rules.layerIndex(*intent.Count - 1)
	if layer >= len(rules.Layers) || rules.branch(*intent.GirlID, *intent.ItemID).Name == "" || *intent.Choice != "ring" && !slices.Contains(rules.Layers[layer].Nodes, *intent.Choice) {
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
	if !rules.validCard(own) || len(own.TalentNodes) == len(gachaLegacyAwakening.Layers)*gachaNodesPerLayer {
		return ErrGachaRunState
	}
	points := own.awakeningPoints()
	if *intent.Count != points+1 || points > 0 && own.Talent != *intent.ItemID {
		return ErrGachaTalentPath
	}
	layerIndex := rules.layerIndex(points)
	layer := rules.Layers[layerIndex]
	nodes := slices.Clone(own.TalentNodes)
	if points == 0 {
		nodes = make([]int, len(rules.Layers)*gachaNodesPerLayer)
	}
	start := layerIndex * gachaNodesPerLayer
	ranks := nodes[start : start+gachaNodesPerLayer]
	remaining := 2*rules.NodeMax - ranks[0] - ranks[1]
	cost := layer.NexusShards
	label := layer.Name + " · 星枢突破"
	switch *intent.Choice {
	case "ring":
		cost += remaining * layer.Shards
		ranks[0], ranks[1], ranks[2] = rules.NodeMax, rules.NodeMax, 1
	case "nexus":
		if remaining != 0 {
			return ErrGachaTalentPath
		}
		ranks[2] = 1
	default:
		offset := slices.Index(layer.Nodes, *intent.Choice)
		if ranks[offset] == rules.NodeMax {
			return ErrGachaTalentPath
		}
		ranks[offset]++
		cost = layer.Shards
		node := rules.Paths[*intent.ItemID].Nodes[*intent.Choice]
		label = fmt.Sprintf("%s Lv.%d", node.Name, ranks[offset])
	}
	if own.Shards < cost {
		return ErrGachaFunds
	}
	own.Shards -= cost
	own.Talent, own.TalentNodes = *intent.ItemID, nodes
	branch := rules.branch(*intent.GirlID, own.Talent)
	result.Drops = append(result.Drops, fmt.Sprintf("%s · %s，消耗本卡碎片 ×%d", branch.Name, label, cost))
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
	if state.usesPreviousTalent(id) || own == nil || own.Star < rules.UnlockStar {
		return nil
	}
	if len(own.TalentNodes) == len(gachaLegacyAwakening.Layers)*gachaNodesPerLayer {
		rules = gachaLegacyAwakening
	}
	if len(own.TalentNodes) != len(rules.Layers)*gachaNodesPerLayer {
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
