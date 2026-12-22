package model

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func roleNodeTestState(ids ...string) *GachaGameState {
	state := battleTestState(ids, 60, 12)
	for id, card := range state.Girls {
		card.Awakening, card.Branch = 3, GachaAwakeningBranches(id)[0].ID
		card.Shards = 990
	}
	return state
}

func roleNodeTestIntent(id, path, node string, point int) GachaActionIntent {
	return GachaActionIntent{RequestID: uuid.NewString(), Action: "talent", GirlID: &id, ItemID: &path, Choice: &node, Count: &point}
}

func roleNodeTestRejected(test *testing.T, state *GachaGameState, intent GachaActionIntent, expected error) {
	test.Helper()
	before := gemTestJSON(test, state.Girls[*intent.GirlID])
	require.NoError(test, ValidateGachaAction(intent))
	result := &GachaActionResult{}
	require.ErrorIs(test, applyGachaRoleAwakening(state, intent, result), expected)
	require.Empty(test, result.Drops)
	require.JSONEq(test, before, gemTestJSON(test, state.Girls[*intent.GirlID]))
}

func TestGachaRoleAwakeningPaysForEveryNodeAndRefundsOnce(test *testing.T) {
	rules := gachaCultivation.RoleAwakening
	require.True(test, rules.valid())
	costs := []int{10, 15, 20, 25, 30}
	nexuses := []int{30, 60, 90, 100, 110}
	owners := map[string]string{}
	for _, girl := range gachaCatalog.Girls {
		branches := rules.Cards[girl.ID]
		require.Len(test, branches, 2, girl.ID)
		for _, branch := range branches {
			require.NoError(test, ValidateGachaAction(roleNodeTestIntent(girl.ID, branch.Path, "core", 1)), girl.ID)
			if owners[branch.Path] == "" {
				owners[branch.Path] = girl.ID
			}
		}
	}
	require.Len(test, owners, len(rules.Paths))
	for path, id := range owners {
		test.Run(path, func(test *testing.T) {
			state := roleNodeTestState(id)
			card := state.Girls[id]
			balances := gachaCardBalances(state, id)
			branch := rules.branch(id, path)
			expected := make([]int, 15)
			points, spent := 0, 0
			bonus := gachaRoleBonus{}
			for layer, cost := range costs {
				for _, offset := range []int{1, 0, 1, 0, 1, 0, 2} {
					if offset == 2 {
						cost = nexuses[layer]
					}
					node := rules.Layers[layer].Nodes[offset]
					intent := roleNodeTestIntent(id, path, node, points+1)
					require.NoError(test, ValidateGachaAction(intent))
					require.Equal(test, cost, rules.nextCost(card))
					before := beginGachaCardSpend(state, intent)
					result := &GachaActionResult{}
					require.NoError(test, applyGachaRoleAwakening(state, intent, result))
					require.NoError(test, before.record(state, intent))
					require.Len(test, result.Drops, 1)
					require.Contains(test, result.Drops[0], branch.Name)
					points++
					spent += cost
					for stat, gain := range rules.Paths[path].Nodes[node].Effects {
						bonus[stat] += gain
					}
					expected[3*layer+offset]++
					require.Equal(test, path, card.Talent)
					require.Equal(test, expected, card.TalentNodes)
					require.Equal(test, points, card.awakeningPoints())
					require.Equal(test, 990-spent, card.Shards)
					require.True(test, validGachaCultivationState(card))
					require.Equal(test, bonus, state.roleAwakeningBonus(0))
					combat := rules.battle(id, card)
					if points < 7 {
						require.Nil(test, combat)
					} else {
						require.Equal(test, points/7, combat["tier"])
						require.Equal(test, path, combat["path"])
						require.Equal(test, points == 35, combat["secondary"] != "")
					}
				}
			}
			require.Equal(test, 35, points)
			require.Zero(test, card.Shards)
			require.Zero(test, rules.nextCost(card))
			require.NotNil(test, card.Investment)
			require.Equal(test, map[string]int{"shard:" + id: 990}, card.Investment.Paid)
			roleNodeTestRejected(test, state, roleNodeTestIntent(id, path, "nexus", 35), ErrGachaTalentPath)
			require.NoError(test, resetGachaCard(state, gachaGirl(id), card, &GachaActionResult{}, false))
			require.Empty(test, card.Talent)
			require.Empty(test, card.TalentNodes)
			require.Empty(test, state.roleAwakeningBonus(0))
			require.Equal(test, balances, gachaCardBalances(state, id))
			require.ErrorIs(test, resetGachaCard(state, gachaGirl(id), card, &GachaActionResult{}, false), ErrGachaCultivationLocked)
			require.Equal(test, 990, card.Shards)
		})
	}
}

func TestGachaRoleAwakeningRequiresCurrentLayerAndPaidPath(test *testing.T) {
	state := roleNodeTestState("c01", "c06")
	card := state.Girls["c01"]
	first := roleNodeTestIntent("c01", "nova", "art", 1)
	delete(state.Girls, "c01")
	roleNodeTestRejected(test, state, first, ErrGachaTalentLocked)
	state.Girls["c01"] = card
	card.Star, card.Talent = 11, "power"
	require.True(test, validGachaCultivationState(card))
	require.Zero(test, gachaCultivation.RoleAwakening.nextCost(card))
	roleNodeTestRejected(test, state, first, ErrGachaTalentLocked)
	card.Star, card.Shards = 12, 0
	require.Empty(test, state.roleAwakeningBonus(0))
	roleNodeTestRejected(test, state, first, ErrGachaFunds)
	card.Shards = 104
	foreign := roleNodeTestIntent("c01", "pierce", "core", 1)
	require.ErrorIs(test, applyGachaRoleAwakening(state, foreign, &GachaActionResult{}), ErrGachaIntent)
	require.Equal(test, "power", card.Talent)
	require.Empty(test, card.TalentNodes)
	require.NoError(test, applyGachaRoleAwakening(state, first, &GachaActionResult{}))
	require.Equal(test, "nova", card.Talent)
	require.Equal(test, gachaRoleBonus{"cd": 6, "spd": 100}, state.roleAwakeningBonus(0))
	roleNodeTestRejected(test, state, first, ErrGachaTalentPath)
	roleNodeTestRejected(test, state, roleNodeTestIntent("c01", "ember", "core", 2), ErrGachaTalentPath)
	roleNodeTestRejected(test, state, roleNodeTestIntent("c01", "nova", "nexus", 2), ErrGachaTalentPath)
	for i, node := range []string{"art", "art", "core", "core", "core", "nexus"} {
		if i == 2 {
			roleNodeTestRejected(test, state, roleNodeTestIntent("c01", "nova", "art", 4), ErrGachaTalentPath)
		}
		if node == "nexus" {
			roleNodeTestRejected(test, state, roleNodeTestIntent("c01", "nova", "crest", 8), ErrGachaTalentPath)
		}
		intent := roleNodeTestIntent("c01", "nova", node, i+2)
		require.NoError(test, ValidateGachaAction(intent))
		require.NoError(test, applyGachaRoleAwakening(state, intent, &GachaActionResult{}))
	}
	secondLayer := roleNodeTestIntent("c01", "nova", "crest", 8)
	require.Equal(test, 14, card.Shards)
	roleNodeTestRejected(test, state, secondLayer, ErrGachaFunds)
	card.Shards++
	require.NoError(test, applyGachaRoleAwakening(state, secondLayer, &GachaActionResult{}))
	require.Equal(test, []int{3, 3, 1, 0, 1, 0}, card.TalentNodes[:6])
	require.Equal(test, gachaRoleBonus{"atk": 2600, "cd": 18, "spd": 300, "cr": 5}, state.roleAwakeningBonus(0))
	require.Zero(test, card.Shards)
	require.Equal(test, 990, state.Girls["c06"].Shards)
}

func TestGachaRoleAwakeningRingPaymentAndRouteReset(t *testing.T) {
	state := roleNodeTestState("c01")
	card := state.Girls["c01"]
	pay := func(node string) {
		t.Helper()
		intent := roleNodeTestIntent("c01", "nova", node, card.awakeningPoints()+1)
		require.NoError(t, ValidateGachaAction(intent))
		before := beginGachaCardSpend(state, intent)
		require.NoError(t, applyGachaRoleAwakening(state, intent, &GachaActionResult{}))
		require.NoError(t, before.record(state, intent))
	}
	card.Shards = 89
	roleNodeTestRejected(t, state, roleNodeTestIntent("c01", "nova", "ring", 1), ErrGachaFunds)
	pay("core")
	roleNodeTestRejected(t, state, roleNodeTestIntent("c01", "nova", "ring", 2), ErrGachaFunds)
	roleNodeTestRejected(t, state, roleNodeTestIntent("c01", "ember", "ring", 2), ErrGachaTalentPath)
	card.Shards = 980
	for i, spent := range []int{90, 240, 450, 700, 990} {
		pay("ring")
		require.Equal(t, (i+1)*7, card.awakeningPoints())
		require.Equal(t, 990-spent, card.Shards)
		require.Equal(t, spent, card.Investment.Paid["shard:c01"])
	}
	require.Equal(t, map[string]any{"path": "nova", "tier": 5, "secondary": "ember"}, gachaCultivation.RoleAwakening.battle("c01", card))
	require.NoError(t, resetGachaCard(state, gachaGirl("c01"), card, &GachaActionResult{}, false))
	require.Equal(t, 990, card.Shards)
	card.Star = 12
	require.NoError(t, applyGachaRoleAwakening(state, roleNodeTestIntent("c01", "ember", "ring", 1), &GachaActionResult{}))
	require.Equal(t, "ember", card.Talent)
	require.Equal(t, 900, card.Shards)
}

func TestGachaRoleAwakeningConvertsLiveLegacySpendOnce(t *testing.T) {
	rules := gachaCultivation.RoleAwakening
	for _, tc := range []struct {
		name                  string
		ranks                 []int
		spent, refund, points int
	}{
		{"incomplete_nexus", []int{5, 3, 0}, 80, 20, 6},
		{"next_ring", []int{5, 5, 5}, 150, 0, 11},
		{"complete", slices.Repeat([]int{5}, 30), 9900, 8910, 35},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := roleNodeTestState("c01")
			card := state.Girls["c01"]
			card.Talent, card.TalentNodes = "nova", make([]int, 30)
			copy(card.TalentNodes, tc.ranks)
			card.Shards = 7
			const starSpend = 700
			card.Investment = &GachaCardInvestment{Paid: map[string]int{"shard:c01": tc.spent + starSpend}}
			require.True(t, rules.validCard(card))
			require.Nil(t, rules.battle("c01", card))
			doc, err := encodeGachaCipherDocument(state)
			require.NoError(t, err)
			live := &GachaGameState{}
			require.NoError(t, decodeGachaCipherDocument(doc, live))
			card = live.Girls["c01"]
			require.Len(t, card.TalentNodes, 15)
			require.True(t, rules.validCard(card))
			require.Equal(t, "nova", card.Talent)
			require.Equal(t, tc.points, card.awakeningPoints())
			require.NoError(t, migrateGachaRoleAwakening(live))
			require.Equal(t, 7+tc.refund, card.Shards)
			require.Equal(t, starSpend+tc.spent-tc.refund, card.Investment.Paid["shard:c01"])
			require.NoError(t, resetGachaCard(live, gachaGirl("c01"), card, &GachaActionResult{}, false))
			require.Equal(t, 7+starSpend+tc.spent, card.Shards)
		})
	}
	state := roleNodeTestState("c01")
	card := state.Girls["c01"]
	card.Talent, card.TalentNodes = "nova", slices.Repeat([]int{5}, 30)
	card.Investment = &GachaCardInvestment{Paid: map[string]int{"shard:c01": 9899}}
	require.ErrorIs(t, migrateGachaRoleAwakening(state), ErrGachaRunState)
	card.Investment.Paid["shard:c01"]++
	card.Shards = gachaMaxResource
	require.ErrorIs(t, migrateGachaRoleAwakening(state), ErrGachaCapacity)
	require.Len(t, card.TalentNodes, 30)
	require.Equal(t, 9900, card.Investment.Paid["shard:c01"])
}

func TestGachaRoleAwakeningRejectsInvalidRequestsAndSaves(test *testing.T) {
	for _, intent := range []GachaActionIntent{
		roleNodeTestIntent("c01", "unknown", "core", 1), roleNodeTestIntent("c01", "nova", "crown", 1),
		roleNodeTestIntent("c01", "nova", "spark", 16), roleNodeTestIntent("c01", "nova", "art", 0),
		roleNodeTestIntent("c01", "nova", "ring", 36), roleNodeTestIntent("c01", "power", "core", 1),
		roleNodeTestIntent("c01", "pierce", "core", 1), roleNodeTestIntent("c04", "nova", "core", 1),
	} {
		require.ErrorIs(test, ValidateGachaAction(intent), ErrGachaIntent)
	}
	for _, mutate := range []func(*GachaActionIntent){
		func(intent *GachaActionIntent) { intent.GirlID = nil },
		func(intent *GachaActionIntent) { intent.ItemID = nil },
		func(intent *GachaActionIntent) { intent.Choice = nil },
		func(intent *GachaActionIntent) { intent.Count = nil },
		func(intent *GachaActionIntent) { intent.Squad = &[]string{"c01"} },
		func(intent *GachaActionIntent) { intent.Materials = map[string]int{"shard:c06": 1} },
	} {
		intent := roleNodeTestIntent("c01", "nova", "core", 1)
		mutate(&intent)
		require.ErrorIs(test, ValidateGachaAction(intent), ErrGachaIntent)
	}
	for _, mutate := range []func(*GachaOwnedGirl){
		func(card *GachaOwnedGirl) { card.Star = 11 },
		func(card *GachaOwnedGirl) { card.Talent = "" },
		func(card *GachaOwnedGirl) { card.Talent = "unknown" },
		func(card *GachaOwnedGirl) { card.Talent = "power" },
		func(card *GachaOwnedGirl) { card.TalentNodes = nil },
		func(card *GachaOwnedGirl) { card.TalentNodes = card.TalentNodes[:14] },
		func(card *GachaOwnedGirl) { card.TalentNodes = append(card.TalentNodes, 0) },
		func(card *GachaOwnedGirl) { card.TalentNodes[0] = 0 },
		func(card *GachaOwnedGirl) { card.TalentNodes[0] = -1 },
		func(card *GachaOwnedGirl) { card.TalentNodes[0] = 4 },
		func(card *GachaOwnedGirl) { card.TalentNodes[2] = 1 },
		func(card *GachaOwnedGirl) { card.TalentNodes[0], card.TalentNodes[1], card.TalentNodes[2] = 3, 3, 2 },
		func(card *GachaOwnedGirl) { card.TalentNodes[3] = 1 },
		func(card *GachaOwnedGirl) { card.TalentNodes[14] = 1 },
	} {
		state := roleNodeTestState("c01")
		card := state.Girls["c01"]
		card.Talent, card.TalentNodes = "nova", make([]int, 15)
		card.TalentNodes[0] = 1
		mutate(card)
		require.False(test, validGachaCultivationState(card))
		_, err := GachaSquadPower(state)
		require.ErrorIs(test, err, ErrGachaRunState)
	}
	state := roleNodeTestState("c01")
	card := state.Girls["c01"]
	state.TeamOn, state.Teams = 1, [][]string{state.Squad, {}, {}, {}}
	card.Talent, card.TalentNodes = "nova", make([]int, 15)
	card.TalentNodes[0] = 1
	require.NoError(test, validateGachaBuildState(state))
	card.Talent = "pierce"
	require.ErrorIs(test, validateGachaBuildState(state), ErrGachaRunState)
	_, err := GachaSquadPower(state)
	require.ErrorIs(test, err, ErrGachaRunState)
}

func TestGachaRoleAwakeningOnlyRaisesOwnerStats(test *testing.T) {
	rules := gachaCultivation.RoleAwakening
	for _, id := range []string{"c01", "c04", "c07", "c09", "c11", "c13", "c05", "c10", "c20", "c03", "xs033", "xs051"} {
		path := rules.Cards[id][0].Path
		test.Run(path, func(test *testing.T) {
			self := gachaRoleBonus{}
			for _, node := range rules.Paths[path].Nodes {
				for stat, gain := range node.Effects {
					require.Contains(test, []string{"hp", "atk", "def", "spd", "cr", "cd", "ehr", "res"}, stat)
					self[stat] += rules.NodeMax * gain
				}
			}
			if path == "nova" {
				require.Equal(test, gachaRoleBonus{"atk": 11100, "cd": 78, "spd": 1800, "hp": 3600, "cr": 30, "def": 3000}, self)
			}
			for _, source := range []int{0, 3} {
				state := roleNodeTestState(id, "c02", "c08", "c06")
				state.Squad[0], state.Squad[source] = state.Squad[source], state.Squad[0]
				base, err := gachaSquadUnits(state, "ally", "a")
				require.NoError(test, err)
				power, err := GachaSquadPower(state)
				require.NoError(test, err)
				card := state.Girls[state.Squad[source]]
				card.Talent, card.TalentNodes = path, slices.Repeat([]int{3, 3, 1}, 5)
				boosted, err := GachaSquadPower(state)
				require.NoError(test, err)
				require.Greater(test, boosted, power)
				require.Equal(test, self, state.roleAwakeningBonus(source))
				flat := state.collection().flat
				for _, side := range []string{"ally", "enemy"} {
					units, err := gachaSquadUnits(state, side, side[:1])
					require.NoError(test, err)
					require.Len(test, units, len(state.Squad))
					for slot, unit := range units {
						if slot != source {
							require.Empty(test, state.roleAwakeningBonus(slot))
						}
						roleNodeTestPanel(test, base[slot], unit, flat, state.roleAwakeningBonus(slot))
					}
				}
			}
		})
	}
}

func roleNodeTestPanel(test *testing.T, before, unit *gachaCombatUnit, flat GachaStats, bonus gachaRoleBonus) {
	test.Helper()
	checkRatio := func(stat string, old, current, fixed int) {
		test.Helper()
		growth := 1.2 // 35 paid points and five completed rings
		if stat == "spd" || bonus == nil {
			growth = 1
		}
		if bonus[stat] == 0 && growth == 1 {
			require.Equal(test, old, current, stat)
			return
		}
		require.InDelta(test, float64(old-fixed)*(1+float64(bonus[stat])/10000)*growth, current-fixed, 2.0, stat)
	}
	checkRatio("hp", before.MaxHP, unit.MaxHP, flat.HP)
	checkRatio("atk", before.Atk, unit.Atk, flat.Atk)
	checkRatio("atk", before.SpAtk, unit.SpAtk, flat.Atk)
	checkRatio("def", before.Def, unit.Def, flat.Def)
	checkRatio("def", before.SpDef, unit.SpDef, flat.Def)
	checkRatio("spd", before.Spd, unit.Spd, 0)
	require.Equal(test, min(100, before.CR+bonus["cr"]), unit.CR)
	require.Equal(test, before.CD+bonus["cd"], unit.CD)
	require.Equal(test, min(100, before.EHR+bonus["ehr"]), unit.EHR)
	require.Equal(test, min(100, before.Res+bonus["res"]), unit.Res)
}
