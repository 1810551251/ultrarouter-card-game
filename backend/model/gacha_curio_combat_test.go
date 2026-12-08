package model

import (
	"math/rand/v2"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestCurioTeamThresholdsUseEachGateAndDistinctArchive(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.Girls = map[string]*GachaOwnedGirl{}
	s.Squad = []string{"c01", "c02", "c03"}
	for n, id := range s.Squad {
		i := curioTestItem(t, []string{"07", "14", "20"}[n], []string{"galaxy", "stellar", "blue"}[n])
		s.Girls[id] = &GachaOwnedGirl{Star: 1, Curio: i.id()}
	}
	b := curioTeamBonus(s)
	require.InDelta(t, 1.2*2.4*1.25, b["regen"], 1e-9)
	require.Zero(t, b["forest_shield"], "third piece below purple cannot enable mechanics")
	i := curioTestItem(t, "20", "stellar")
	s.Girls["c03"].Curio = i.id()
	b = curioTeamBonus(s)
	require.Equal(t, 6.0, b["forest_shield"])
	for _, id := range s.Squad {
		s.Girls[id].Curio = curioTestItem(t, "07", "stellar").id()
	}
	b = curioTeamBonus(s)
	require.InDelta(t, 1.2*2.4, b["regen"], 1e-9, "duplicates count toward gates but cannot complete the archive")
}
func TestCurioNumericCapsAndWhiteHasNoPercentOrAwakening(t *testing.T) {
	i := curioTestItem(t, "01", "white")
	flat, bonus := curioBonuses(i)
	require.Positive(t, flat["def"])
	require.Empty(t, bonus)
	require.False(t, curioAwake(i))
	bonus = gachaGemBonus{"atk": 999, "hp": 999, "def": 999, "cr": 999, "spd": 999, "leech": 999, "reduction": 999}
	curioCap(bonus)
	require.Equal(t, gachaGemBonus{"atk": 45, "hp": 45, "def": 45, "cr": 20, "spd": 60, "leech": 30, "reduction": 45}, bonus)
}
func TestCurioFreshModuleDoesNotGrantDefaultStats(t *testing.T) {
	i := gachaCurio{Template: "06", Quality: "galaxy", Level: 150, Rank: 1}
	require.NoError(t, curioFillModules(&i))
	require.Equal(t, []string{"_", "_"}, i.Modules)
	require.Equal(t, 1, i.Pending)
	_, ok := parseGachaCurio(i.id())
	require.True(t, ok)
	_, bonus := curioBonuses(i)
	require.Len(t, bonus, 2)
	s := newGachaState(time.Unix(1, 0))
	id, key, slot, choice := "c01", i.id(), 1, i.Candidates[0]
	s.Girls[id].Curio = key
	require.NoError(t, applyGachaCurioAction(s, GachaActionIntent{Action: "curio_choose", GirlID: &id, ItemID: &key, Count: &slot, Choice: &choice}, &GachaActionResult{}))
	next, ok := parseGachaCurio(s.Girls[id].Curio)
	require.True(t, ok)
	require.Equal(t, 2, next.Pending)
	require.Equal(t, choice, next.Modules[0])
	require.Equal(t, "_", next.Modules[1])
}
func curioCombatFixture(t *testing.T, template, quality string) (*gachaCombat, *gachaCombatUnit, *gachaCombatUnit) {
	t.Helper()
	item := curioTestItem(t, template, quality)
	item.Open = gachaCurios.Templates[template].Seal == "wax"
	item.Level = 150
	u := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a0", Alive: true, HP: 1000}, Side: "ally", MaxHP: 1000, Atk: 100, Def: 20, Level: 1}}
	v := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: "e0", Alive: true, HP: 1000, Rage: 50}, Side: "enemy", MaxHP: 1000, Atk: 100, Def: 20, Level: 1}}
	team := &gachaCurioTeam{Bonus: gachaGemBonus{}}
	applyGachaCurioCombat(u, &GachaOwnedGirl{Curio: item.id()}, gachaGemBonus{}, team)
	b := &gachaCombat{allies: []*gachaCombatUnit{u}, waves: [][]*gachaCombatUnit{{v}}, rounds: 1, formula: gachaCatalog.Formula, rng: rand.New(rand.NewPCG(9, 12)), report: &GachaBattleReport{}}
	return b, u, v
}
func TestCurioBlackWaxAndRescueAreBoundedAcrossSources(t *testing.T) {
	b, u, _ := curioCombatFixture(t, "10", "galaxy")
	u.curio.Item.Open = false
	u.HP = 0
	require.False(t, b.curioLethal(u))
	u.curio.Item.Open = true
	require.True(t, b.curioLethal(u))
	require.True(t, u.Alive)
	require.LessOrEqual(t, u.HP, 400)
	require.True(t, u.gem.Rescued)
	u.HP = 0
	b.rounds++
	require.False(t, b.curioLethal(u))
	require.False(t, b.gemLethal(u))
	require.False(t, b.joineryLethal(u))
}
func TestCurioBorrowNeverExceedsAvailableRageOrFifteenPerRound(t *testing.T) {
	b, u, _ := curioCombatFixture(t, "08", "apocalypse")
	friend := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a1", Alive: true, HP: 1000, Rage: 50}, Side: "ally", MaxHP: 1000}}
	b.allies = append(b.allies, friend)
	b.curioEffect(u, GachaCurioEffect{Kind: "borrow"}, 100)
	b.curioEffect(u, GachaCurioEffect{Kind: "borrow"}, 100)
	require.Equal(t, 15, u.Rage)
	require.Equal(t, 35, friend.Rage)
	b.rounds++
	friend.Rage = 2
	b.curioEffect(u, GachaCurioEffect{Kind: "borrow"}, 100)
	require.Equal(t, 17, u.Rage)
	require.Zero(t, friend.Rage)
}
func TestCurioRepeatDoesNotRecursivelyTriggerAndHonorsCharges(t *testing.T) {
	b, u, v := curioCombatFixture(t, "03", "galaxy")
	for n := 1; n <= 5; n++ {
		b.rounds = n
		b.curioTrigger(u, "skill")
	}
	require.Equal(t, 3, u.curio.Uses[0])
	require.False(t, b.curioDerived)
	require.Less(t, v.HP, 1000)
	require.Len(t, b.report.Events, 5)
	for n, e := range b.report.Events {
		require.Equal(t, n+1, e.Seq)
		require.NotEmpty(t, e.Units)
	}
}
func TestCurioFrozenDefenseKeepsChoicesAndDoesNotAliasTrainingOrEquipment(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.Squad = []string{"c01"}
	s.CurioResonance = "purple"
	s.GemProtectionActive = true
	own := s.Girls["c01"]
	own.Curio = curioTestItem(t, "06", "purple").id()
	own.Chips = []string{"edge_1"}
	own.Training = &GachaCardTraining{Skills: map[string]int{"normal": 3}, Effort: map[string]int{"hp": 5}}
	frozen := adventureDefense(s)
	own.Chips[0] = "aegis_1"
	own.Training.Skills["normal"] = 7
	s.CurioResonance = "red"
	s.GemProtectionActive = false
	restored := frozen.state()
	require.Equal(t, "purple", restored.CurioResonance)
	require.True(t, restored.GemProtectionActive)
	require.Equal(t, "edge_1", restored.Girls["c01"].Chips[0])
	require.Equal(t, 3, restored.Girls["c01"].Training.Skills["normal"])
	require.Equal(t, own.Curio, restored.Girls["c01"].Curio)
}

func TestCurioCleanseSharesAllOrdinaryAilmentsAndClearsPoisonLayers(t *testing.T) {
	combat, owner, _ := curioCombatFixture(t, "20", "stellar")
	owner.Dot, owner.DotT, owner.PoisonLayers = 20, 2, 3
	owner.SilenceT = 2
	owner.DefBreak, owner.DefBreakT = 10, 2
	owner.gemState().Burns = []gachaGemBurn{{Damage: 20, Until: 3, TickEnd: true}, {Damage: 30, Until: 4}}
	cleanse := func() { combat.curioEffect(owner, GachaCurioEffect{Kind: "cleanse"}, 1) }
	cleanse()
	require.Zero(t, owner.Dot)
	require.Zero(t, owner.DotT)
	require.Zero(t, owner.PoisonLayers)
	require.Equal(t, 2, owner.SilenceT)
	cleanse()
	require.Zero(t, owner.SilenceT)
	require.Equal(t, 10, owner.DefBreak)
	cleanse()
	require.Zero(t, owner.DefBreak)
	require.Zero(t, owner.DefBreakT)
	cleanse()
	require.Len(t, owner.gem.Burns, 1)
	cleanse()
	require.Empty(t, owner.gem.Burns)
}
