package model_test

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func guildWarTestEnroll(t *testing.T, n int, at time.Time) ([]int, string) {
	t.Helper()
	users := []int{}
	edition := at.Format("2006-01-02")
	ids := []string{"c01", "c08"}
	for i := 0; i < n; i++ {
		user := gachaUser(t)
		s := gachaState(t, user.Id, at)
		for _, id := range ids {
			s.Girls[id] = &model.GachaOwnedGirl{Star: 5, Level: 1}
		}
		s.Squad = ids
		seedGachaState(t, user.Id, s)
		_, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_create", ItemID: ptrTo(fmt.Sprintf("测试舰队%d", user.Id))}, at)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(0), Squad: &ids}, at)
		require.NoError(t, err)
		users = append(users, user.Id)
	}
	return users, edition
}
func finishGuildWarTest(t *testing.T, edition string, now time.Time) model.GachaGuildWarEdition {
	t.Helper()
	for tick := 0; tick < 512; tick++ {
		require.NoError(t, model.SettleGachaGuildWars(context.Background(), now))
		var e model.GachaGuildWarEdition
		require.NoError(t, model.DB.First(&e, "id = ?", edition).Error)
		if e.Status == "settled" {
			return e
		}
	}
	t.Fatal("guild war did not finish within its wave bound")
	return model.GachaGuildWarEdition{}
}

// The caller supplies a real SQLite/MySQL/PostgreSQL database, never a mock.
func runGachaGuildWarMatrix(t *testing.T, now time.Time) {
	local := now.In(time.FixedZone("CST", 8*3600)).AddDate(0, 0, 120)
	base := time.Date(local.Year(), local.Month(), local.Day(), 19, 0, 0, 0, local.Location())
	for base.Weekday() != time.Monday {
		base = base.AddDate(0, 0, 1)
	}
	t.Run("guildwar_pagination_and_saved_health", func(t *testing.T) {
		at := base.AddDate(0, 0, 7*120)
		user := gachaUser(t)
		edition := at.Format("2006-01-02")
		for n := 0; n < 53; n++ {
			start := at.AddDate(0, 0, -7*n)
			e := model.GachaGuildWarEdition{ID: start.Format("2006-01-02"), StartAt: start.UnixMilli(), EndAt: start.AddDate(0, 0, 7).UnixMilli(), Status: "settled", Version: "pagination-fixture", Groups: model.GachaDocument("[]"), Hourly: model.GachaDocument("{}")}
			require.NoError(t, model.DB.Create(&e).Error)
		}
		for n := 0; n < 28; n++ {
			r := model.GachaGuildWarRank{Edition: edition, Code: fmt.Sprintf("page-%02d", n), Name: "分页测试", Rank: n + 1}
			require.NoError(t, model.DB.Create(&r).Error)
			m := model.GachaGuildWarMatch{Edition: edition, Round: 1, Slot: n, LeftCode: r.Code, RightCode: "other", Status: "played", Checkpoint: model.GachaDocument("{}")}
			require.NoError(t, model.DB.Create(&m).Error)
			b := model.GachaGuildWarBout{Edition: edition, Round: 1, Slot: 0, Wave: n + 1, Pair: 0, Report: model.GachaDocument("{}"), Health: model.GachaDocument(`[{"c01":{"hp":10,"max_hp":100}},{"c02":{"hp":20,"max_hp":200}}]`)}
			require.NoError(t, model.DB.Create(&b).Error)
		}
		view, err := model.GetGachaGuildWar(user.Id, edition, at.Add(time.Hour), model.GachaGuildWarQuery{History: 3, Board: 2, Matches: 2})
		require.NoError(t, err)
		require.GreaterOrEqual(t, view.Pages["history"].Total, int64(53))
		require.Len(t, view.Board, 3)
		require.Equal(t, 26, view.Board[0].Rank)
		require.Len(t, view.Matches, 3)
		require.Equal(t, 25, view.Matches[0].Slot)
		require.False(t, view.Pages["matches"].More)
		r, err := model.GetGachaGuildWarReport(user.Id, edition, 1, 0, at.Add(time.Hour), 2)
		require.NoError(t, err)
		require.Len(t, r.Bouts, 3)
		require.Equal(t, 26, r.Bouts[0].Wave)
		require.Equal(t, 10, r.Bouts[0].EndHealth[0][0].HP)
		require.Empty(t, r.Bouts[0].Report)
		replay, err := model.GetGachaGuildWarReplay(user.Id, edition, 1, 0, 25, 0, at.Add(time.Hour))
		require.NoError(t, err)
		require.NotNil(t, replay.GuildWar.Next)
		require.Equal(t, 26, replay.GuildWar.Next.Wave, "continuation crosses list-page boundaries")
		last, err := model.GetGachaGuildWarReplay(user.Id, edition, 1, 0, 28, 0, at.Add(time.Hour))
		require.NoError(t, err)
		require.Nil(t, last.GuildWar.Next)
		view, err = model.GetGachaGuildWar(user.Id, edition, at.Add(time.Hour), model.GachaGuildWarQuery{Filter: "mine"})
		require.NoError(t, err)
		require.Empty(t, view.Matches)
		_, err = model.GetGachaGuildWar(user.Id, edition, at, model.GachaGuildWarQuery{Board: -1})
		require.ErrorIs(t, err, model.ErrGachaIntent)
	})
	for index, n := range []int{0, 1, 2, 3, 5, 8} {
		t.Run(fmt.Sprintf("guildwar_unique_ranks_%d", n), func(t *testing.T) {
			at := base.AddDate(0, 0, 7*index)
			users, edition := guildWarTestEnroll(t, max(n, 1), at)
			if n == 0 {
				_, err := model.ApplyGachaAction(users[0], model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(1)}, at)
				require.NoError(t, err)
			}
			e := finishGuildWarTest(t, edition, at.Add(time.Hour))
			require.Equal(t, n, e.Guilds)
			var board []model.GachaGuildWarRank
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("rank_position ASC").Find(&board).Error)
			require.Len(t, board, n)
			for i, r := range board {
				require.Equal(t, i+1, r.Rank)
				require.Equal(t, r.Rank, r.Low)
				require.Equal(t, r.Rank, r.High)
				require.Equal(t, 1, r.Members)
			}
			var islands []model.GachaGuildWarIsland
			require.NoError(t, model.DB.Where("edition = ?", edition).Find(&islands).Error)
			require.Len(t, islands, n)
			for _, island := range islands {
				require.Equal(t, int64(168*time.Hour/time.Millisecond), island.EndAt-island.StartAt)
				if n == 1 {
					require.Equal(t, 3*island.Denominator, island.Numerator)
				}
				if island.Rank == 1 {
					view, err := model.GetGachaGuildWar(island.UserID, edition, at.Add(25*time.Hour))
					require.NoError(t, err)
					require.NotEmpty(t, view.Islands)
					require.Equal(t, map[string]int{"gold": 20_000 * testGoldUnit, "gem_xp_1": 20, "chip_xp_1": 20, "curio_xp_1": 20}, view.Islands[0].Available)
				}
			}
			var reports []model.GachaGuildWarBout
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("round ASC, slot ASC, wave ASC, pair ASC").Find(&reports).Error)
			if n > 1 {
				require.NotEmpty(t, reports)
				outsider := gachaUser(t)
				b := reports[0]
				replay, err := model.GetGachaGuildWarReplay(outsider.Id, edition, b.Round, b.Slot, b.Wave, b.Pair, at.Add(time.Hour))
				require.NoError(t, err)
				require.NotEmpty(t, replay.Report.Events)
			}
			for range 2 {
				require.NoError(t, model.SettleGachaGuildWars(context.Background(), at.Add(2*time.Hour)))
			}
			var again []model.GachaGuildWarBout
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("round ASC, slot ASC, wave ASC, pair ASC").Find(&again).Error)
			require.Equal(t, reports, again, "completed reports are immutable across worker restarts")
			var count int64
			require.NoError(t, model.DB.Model(&model.GachaGuildWarIsland{}).Where("edition = ?", edition).Count(&count).Error)
			require.Equal(t, int64(n), count)
		})
	}
	t.Run("guildwar_deadline_membership_claim_and_capacity", func(t *testing.T) {
		at := base.AddDate(0, 0, 7*7)
		users, edition := guildWarTestEnroll(t, 2, at)
		uid := users[0]
		start := at.Add(time.Hour)
		// An old UUID may replay after cancellation, but cannot re-enroll.
		cancel := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(1)}
		_, err := model.ApplyGachaAction(uid, cancel, at)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(uid, cancel, at)
		require.NoError(t, err)
		ids := []string{"c01", "c08"}
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(1), Squad: &ids}, at)
		require.ErrorIs(t, err, model.ErrGachaGuildWar)
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(2), Squad: &ids}, start.Add(-time.Millisecond))
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(3)}, start)
		require.ErrorIs(t, err, model.ErrGachaGuildWar)
		// A leave at the boundary freezes the original roster first.
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_leave"}, start)
		require.NoError(t, err)
		finishGuildWarTest(t, edition, start)
		view, err := model.GetGachaGuildWar(uid, edition, start.Add(time.Hour))
		require.NoError(t, err)
		require.Nil(t, view.Guild)
		require.NotEmpty(t, view.Islands)
		require.NotEmpty(t, view.MyGuildCode)
		claim := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_claim", Choice: &edition, Count: ptrTo(1)}
		s := gachaState(t, uid, start.Add(time.Hour))
		s.Gold = 1_000_000_000_000_000
		seedGachaState(t, uid, s)
		_, err = model.ApplyGachaAction(uid, claim, start.Add(time.Hour))
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		var island model.GachaGuildWarIsland
		require.NoError(t, model.DB.First(&island, "edition = ? AND user_id = ?", edition, uid).Error)
		require.Equal(t, 1, island.Version)
		require.Equal(t, "{}", string(island.Claimed))
		s.Gold = 0
		seedGachaState(t, uid, s)
		var wg sync.WaitGroup
		accepted := make(chan model.GachaActionIntent, 2)
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				in := claim
				in.RequestID = uuid.NewString()
				if _, err := model.ApplyGachaAction(uid, in, start.Add(time.Hour)); err == nil {
					accepted <- in
				}
			}()
		}
		wg.Wait()
		close(accepted)
		require.Len(t, accepted, 1)
		in := <-accepted
		before := gachaState(t, uid, start.Add(time.Hour))
		_, err = model.ApplyGachaAction(uid, in, start.Add(time.Hour))
		require.NoError(t, err)
		after := gachaState(t, uid, start.Add(time.Hour))
		require.Equal(t, before.Gold, after.Gold)
		view, err = model.GetGachaGuildWar(uid, edition, start.Add(200*time.Hour))
		require.NoError(t, err)
		require.NotEmpty(t, view.Islands, "expired balances remain claimable without guild membership")
	})
}
