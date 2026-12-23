package model_test

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func refinementIntent(action, girl, key string, slot int) model.GachaActionIntent {
	intent := cultivationIntent(action, girl)
	intent.Count, intent.ItemID = &slot, &key
	if action == "gem_refine" || action == "gem_level" {
		intent.Materials = map[string]int{"gem_xp_1": 1}
	}
	if action == "chip_refine" || action == "chip_level" {
		intent.Materials = map[string]int{"chip_xp_1": 1}
	}
	return intent
}

func TestGachaRefinementCanonicalIntent(t *testing.T) {
	for _, sample := range []struct{ action, base string }{{"gem_refine", "ruby"}, {"chip_refine", "edge_1"}} {
		for _, suffix := range []string{"", "@1", "@12"} {
			require.NoError(t, model.ValidateGachaAction(refinementIntent(sample.action, "c01", sample.base+suffix, 1)))
		}
		for _, suffix := range []string{"@", "@0", "@13", "@01", "@+1", "@-1", "@1@1", "@ 1"} {
			assert.ErrorIs(t, model.ValidateGachaAction(refinementIntent(sample.action, "c01", sample.base+suffix, 1)), model.ErrGachaIntent)
		}
		bad := refinementIntent(sample.action, "c01", sample.base, 1)
		enabled, count, choice, squad := true, 1, "ruby", []string{"c01"}
		for _, alter := range []func(*model.GachaActionIntent){func(intent *model.GachaActionIntent) { intent.Enabled = &enabled }, func(intent *model.GachaActionIntent) { intent.Choice = &choice }, func(intent *model.GachaActionIntent) { intent.StakeE = &count }, func(intent *model.GachaActionIntent) { intent.OpponentID = &count }, func(intent *model.GachaActionIntent) { intent.QueueID = &choice }, func(intent *model.GachaActionIntent) { intent.RoomID = &choice }, func(intent *model.GachaActionIntent) { intent.Squad = &squad }, func(intent *model.GachaActionIntent) { intent.Config = &model.GachaProgressionConfig{} }, func(intent *model.GachaActionIntent) { intent.GirlID = nil }, func(intent *model.GachaActionIntent) { intent.ItemID = nil }, func(intent *model.GachaActionIntent) { intent.Count = nil }} {
			forged := bad
			alter(&forged)
			assert.ErrorIs(t, model.ValidateGachaAction(forged), model.ErrGachaIntent)
		}
	}
	assert.ErrorIs(t, model.ValidateGachaAction(refinementIntent("chip_refine", "c01", "edge_1@1", 2)), model.ErrGachaIntent)
}

func TestGachaEquippedRefinementStatsAndTriggeredEffects(t *testing.T) {
	own := &model.GachaOwnedGirl{Star: 1, Level: 1, Sockets: 2, Gems: []string{"jade", "jade"}}
	state := &model.GachaGameState{Girls: map[string]*model.GachaOwnedGirl{"c01": own}, Squad: []string{"c01"}}
	units := func() (model.GachaBattleUnit, model.GachaBattleUnit) {
		pve, err := model.SimulateGachaCombat(state, model.GachaStage{Waves: 1, EnemyCount: 1, EnemyLv: 1, StarRound: 5})
		require.NoError(t, err)
		arena, err := model.SimulateGachaArena(state, state)
		require.NoError(t, err)
		assert.Equal(t, pve.Allies[0].MaxHP, arena.Allies[0].MaxHP)
		return pve.Allies[0], arena.Waves[0][0]
	}
	base, _ := units()
	own.Gems = []string{"jade@6", "jade@12"}
	first, other := units()
	for _, unit := range []model.GachaBattleUnit{first, other} {
		// Legacy item keys retain blue quality: level growth now receives its 200% quality factor.
		assert.Greater(t, unit.MaxHP, base.MaxHP+12*(6+12)*200/100)
		assert.Zero(t, unit.Shield)
	}
	own.Chips = []string{"tempo_1@12"}
	changed, _ := units()
	// Default purple tempo chips retain their base 22 HP and use 280% level growth, rounded down once.
	assert.Greater(t, changed.MaxHP, first.MaxHP+22+12*7*280/100)
	assert.Equal(t, first.Rage, changed.Rage)
	state.GemInventory = map[string]int{"jade@12": 100}
	state.ChipInventory = map[string]int{"tempo_1@12": 100}
	same, _ := units()
	assert.Equal(t, changed, same)
}

func runGachaRefinementMatrix(t *testing.T, now time.Time) {
	for _, fixture := range []struct{ kind, base, mat string }{{"gem", "g2:ruby:blue:blaze:1:1:0::0", "gem_xp_1"}, {"chip", "edge_1", "chip_xp_1"}} {
        t.Run(fixture.kind+"_refine_replay_transfer_and_exact_item", func(t *testing.T) {
            user := gachaVeteran(t, now)
            state := gachaState(t, user.Id, now)
            first, second := "c01", "c08"
            slots := func(s *model.GachaGameState, id string) []string { if fixture.kind == "gem" { return s.Girls[id].Gems }; return s.Girls[id].Chips }
            inventory := func(s *model.GachaGameState) map[string]int { if fixture.kind == "gem" { return s.GemInventory }; return s.ChipInventory }
            state.Girls[first].Sockets, state.Girls[second].Sockets = 1, 1
            inventory(state)[fixture.base] = 2
            state.Mats[fixture.mat], state.Mats["forge_ore"] = 2, 2
            seedGachaState(t, user.Id, state)
            act := func(command, girl, key string) (*model.GachaActionResult, error) {
                in := refinementIntent(fixture.kind+"_"+command, girl, key, 1)
                if command == "remove" { in.ItemID = nil }
                return model.ApplyGachaAction(user.Id, in, now)
            }
            _, err := act("equip", first, fixture.base)
            require.NoError(t, err)
            feedAction := "chip_refine"
            if fixture.kind == "gem" { feedAction = "gem2_feed" }
            feed := func(key string) model.GachaActionIntent {
                return model.GachaActionIntent{RequestID: uuid.NewString(), Action: feedAction, GirlID: &first, ItemID: &key, Count: ptrTo(1), Materials: map[string]int{fixture.mat: 1}}
            }
            in := feed(fixture.base)
            out, err := model.ApplyGachaAction(user.Id, in, now)
            require.NoError(t, err)
            trained := "edge_1!1.1.20"
            twice := "edge_1@1"
            if fixture.kind == "gem" { trained = "g2:ruby:blue:blaze:1:1:20::0"; twice = "g2:ruby:blue:blaze:1:1:40::0" }
            require.Equal(t, trained, slots(out.Save, first)[0])
            require.Equal(t, 1, inventory(out.Save)[fixture.base])
            require.Equal(t, 1, out.Save.Mats[fixture.mat])
            require.Equal(t, 2, out.Save.Mats["forge_ore"])
            replay, err := model.ApplyGachaAction(user.Id, in, now)
            require.NoError(t, err)
            requireGachaWireEqual(t, out, replay)
            _, err = model.ApplyGachaAction(user.Id, feed(fixture.base), now)
            require.ErrorIs(t, err, model.ErrGachaCultivationLocked)
            _, err = act("equip", second, trained)
            require.ErrorIs(t, err, model.ErrGachaFunds)
            out, err = act("equip", first, fixture.base)
            require.NoError(t, err)
            require.Equal(t, 1, inventory(out.Save)[trained])
            require.Zero(t, inventory(out.Save)[fixture.base])
            out, err = act("equip", second, trained)
            require.NoError(t, err)
            require.Zero(t, inventory(out.Save)[trained])
            next := feed(trained); next.GirlID = &second
            out, err = model.ApplyGachaAction(user.Id, next, now)
            require.NoError(t, err)
            require.Equal(t, twice, slots(out.Save, second)[0])
            require.Zero(t, out.Save.Mats[fixture.mat])
            exhausted := feed(twice); exhausted.GirlID = &second
            _, err = model.ApplyGachaAction(user.Id, exhausted, now)
            require.ErrorIs(t, err, model.ErrGachaFunds)
            out, err = act("remove", second, "")
            require.NoError(t, err)
            require.Equal(t, 1, inventory(out.Save)[twice])
            require.Equal(t, fixture.base, slots(out.Save, first)[0])
            require.Empty(t, slots(out.Save, second)[0])
        })
    }
	t.Run("gear_overlimit_requires_both_materials_and_each_star_cost_once", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		id := "c01"
		own := state.Girls[id]
		own.Star, own.Level, own.Awakening, own.Branch = 12, 60, 3, model.GachaAwakeningBranches(id)[0].ID
		own.Equipment = map[string]model.GachaEquipmentPiece{"head": {Level: 30, Star: 12}}
		state.Mats["stellar_core"], state.Mats["route_badge"] = 4, 59
		seedGachaState(t, user.Id, state)
		_, err := model.ApplyGachaAction(user.Id, equipmentIntent("gear_star", id, "head"), now)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		state = gachaState(t, user.Id, now)
		assert.Equal(t, 4, state.Mats["stellar_core"])
		state.Mats["stellar_core"] = 17
		seedGachaState(t, user.Id, state)
		for index, left := range [][2]int{{12, 59}, {6, 59}, {0, 59}} {
			intent := equipmentIntent("gear_star", id, "head")
			out, err := model.ApplyGachaAction(user.Id, intent, now)
			require.NoError(t, err)
			assert.Equal(t, 13+index, out.Save.Girls[id].Equipment["head"].Star)
			assert.Equal(t, left, [2]int{out.Save.Mats["stellar_core"], out.Save.Mats["route_badge"]})
			again, err := model.ApplyGachaAction(user.Id, intent, now)
			require.NoError(t, err)
			assert.Equal(t, out.Revision, again.Revision)
		}
		_, err = model.ApplyGachaAction(user.Id, equipmentIntent("gear_star", id, "head"), now)
		require.ErrorIs(t, err, model.ErrGachaCultivationLocked)
	})
}
