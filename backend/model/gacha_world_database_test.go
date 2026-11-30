package model_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func runGachaWorldMatrix(t *testing.T) {
	t.Run("world_new_edition_single_hero_and_doubled_prizes_persist", func(t *testing.T) {
		now := time.Date(2030, 1, 7, 0, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Mats["limited_ticket"] = 10
		seedGachaState(t, user.Id, state)
		view, err := model.GetGachaWorld(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 2, view.Edition)
		require.Equal(t, "xs039", view.Hero)
		require.Equal(t, []string{"xs039"}, view.Rotation)
		require.Equal(t, 18, view.ShardPercent)
		require.Equal(t, 80, view.Tiers[0].Shards)
		require.Equal(t, []model.GachaWorldCardOdds{{Rarity: "SSR", BasisPoints: 10}, {Rarity: "SR", BasisPoints: 1190}, {Rarity: "R", BasisPoints: 7000}}, view.CardOdds)
		count := 10
		draw := model.GachaActionIntent{Action: "world_pull", ItemID: &view.SeasonKey, Count: &count, RequestID: uuid.NewString()}
		result, err := model.ApplyGachaAction(user.Id, draw, now)
		require.NoError(t, err)
		require.Len(t, result.Drops, 10)
		view, err = model.GetGachaWorld(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 2, view.Me.Edition)
		require.Equal(t, 10, view.Me.Points)
		before := 0
		if own := result.Save.Girls["xs039"]; own != nil {
			before = own.Shards
			require.Zero(t, own.Star)
		}
		count = 8
		claim := model.GachaActionIntent{Action: "world_chest", ItemID: &view.SeasonKey, Count: &count, RequestID: uuid.NewString()}
		chest, err := model.ApplyGachaAction(user.Id, claim, now)
		require.NoError(t, err)
		require.Equal(t, before+6, chest.Save.Girls["xs039"].Shards)
		require.Equal(t, 2, chest.Save.Mats["limited_ticket"])
		replay, err := model.ApplyGachaAction(user.Id, claim, now)
		require.NoError(t, err)
		require.Equal(t, chest, replay)
		next := now.AddDate(0, 0, 7)
		rolled, err := model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Equal(t, "xs039", rolled.Hero)
		require.Len(t, rolled.Unclaimed, 1)
		require.Equal(t, 80, rolled.Unclaimed[0].PrizeShards)
		rank := model.GachaActionIntent{Action: "world_rank", ItemID: &view.SeasonKey, RequestID: uuid.NewString()}
		paid, err := model.ApplyGachaAction(user.Id, rank, next)
		require.NoError(t, err)
		require.Equal(t, before+6+80, paid.Save.Girls["xs039"].Shards)
		require.Zero(t, paid.Save.Girls["xs039"].Star)
		replay, err = model.ApplyGachaAction(user.Id, rank, next)
		require.NoError(t, err)
		require.Equal(t, paid, replay)
	})

	t.Run("xs039_synthesis_persists_five_stars_and_immutable_battle", func(t *testing.T) {
		now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Girls["xs039"] = &model.GachaOwnedGirl{Shards: 80}
		seedGachaState(t, user.Id, state)
		id := "xs039"
		intent := model.GachaActionIntent{Action: "shard_unlock", GirlID: &id, RequestID: uuid.NewString()}
		first, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, 5, first.Save.Girls[id].Star)
		require.Zero(t, first.Save.Girls[id].Shards)
		replay, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, first, replay)
		intent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, intent, now)
		require.Error(t, err)
		require.Equal(t, 5, gachaState(t, user.Id, now).Girls[id].Star)
		team := []string{id}
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "squad", Squad: &team, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		run, err := model.StartGachaRun(user.Id, "s1", uuid.NewString(), now)
		require.NoError(t, err)
		require.NotNil(t, run.Result.Allies[0].Joinery)
		profile, err := model.GetGachaProfile(user.Id, now.Add(time.Second))
		require.NoError(t, err)
		require.NotNil(t, profile.ActiveRun)
		require.Equal(t, run.Result, profile.ActiveRun.Result, "database reload must retain pulses, positions and every event")
		require.Equal(t, team, profile.Save.Squad, "battle swaps cannot edit account formation")
		doneAt := time.UnixMilli(run.ReadyAt).Add(time.Second)
		finished, err := model.FinishGachaRun(user.Id, run.ID, false, doneAt)
		require.NoError(t, err)
		again, err := model.FinishGachaRun(user.Id, run.ID, false, doneAt)
		require.NoError(t, err)
		require.Equal(t, finished, again)
		require.Equal(t, 5, gachaState(t, user.Id, doneAt).Girls[id].Star)
	})
	t.Run("world_ticket_replay_week_close_top20_and_permanent_prizes", func(t *testing.T) {
		zone := time.FixedZone("Beijing", 8*3600)
		monday := time.Date(2028, 1, 3, 0, 0, 0, 0, zone)
		closeAt, next := monday.AddDate(0, 0, 5), monday.AddDate(0, 0, 7)
		user := gachaUser(t)
		state := gachaState(t, user.Id, monday)
		state.Token, state.Gold, state.Progression.Permits = 5000, 5000, 5000
		seedGachaState(t, user.Id, state)
		tables := []any{&model.GachaWorldEntry{}, &model.GachaWorldSeason{}}
		require.NoError(t, model.DB.Migrator().DropTable(tables...))
		require.NoError(t, model.DB.AutoMigrate(tables...))
		recorder := &gachaSchemaRecorder{}
		require.NoError(t, model.DB.Session(&gorm.Session{Logger: recorder}).AutoMigrate(tables...))
		require.Empty(t, recorder.ddl)
		view, err := model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.True(t, view.Open)
		require.Empty(t, view.Board)
		require.Equal(t, monday.Format("2006-01-02"), view.SeasonKey)
		pinned := view.GachaWorldSeason
		pinned.Hero, pinned.Edition = "c03", 1
		if pinned.Hero == view.Hero {
			pinned.Hero = "c15"
		}
		require.NoError(t, model.DB.Create(&pinned).Error)
		view, err = model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.Equal(t, pinned.Hero, view.Hero)
		command := func(action string, count int) model.GachaActionIntent {
			intent := model.GachaActionIntent{Action: action, RequestID: uuid.NewString(), ItemID: &view.SeasonKey}
			if count != 0 {
				intent.Count = &count
			}
			return intent
		}
		draw := command("world_pull", 10)
		_, err = model.ApplyGachaAction(user.Id, draw, monday)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		state.Mats["limited_ticket"] = 10
		seedGachaState(t, user.Id, state)
		callback := "world-rollback-" + uuid.NewString()
		failure := errors.New("isolated receipt failure")
		require.NoError(t, model.DB.Callback().Create().Before("gorm:create").Register(callback, func(tx *gorm.DB) {
			if action, ok := tx.Statement.Dest.(*model.GachaAction); ok && action.RequestID == draw.RequestID {
				tx.AddError(failure)
			}
		}))
		_, err = model.ApplyGachaAction(user.Id, draw, monday)
		require.NoError(t, model.DB.Callback().Create().Remove(callback))
		require.ErrorIs(t, err, failure)
		require.Equal(t, 10, gachaState(t, user.Id, monday).Mats["limited_ticket"])
		empty, err := model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.Empty(t, empty.Board)
		type attempt struct {
			out *model.GachaActionResult
			err error
		}
		start, replies := make(chan struct{}), make(chan attempt, 2)
		for range 2 {
			go func() {
				<-start
				out, err := model.ApplyGachaAction(user.Id, draw, monday)
				replies <- attempt{out, err}
			}()
		}
		close(start)
		first, second := <-replies, <-replies
		require.NoError(t, first.err)
		require.NoError(t, second.err)
		require.Equal(t, first.out, second.out)
		result := first.out
		require.Len(t, result.Drops, 10)
		require.Zero(t, result.Save.Mats["limited_ticket"])
		require.Equal(t, 5000, result.Save.Token)
		require.Equal(t, 5000, result.Save.Gold)
		require.Equal(t, 5000, result.Save.Progression.Permits)
		retry, err := model.ApplyGachaAction(user.Id, draw, monday)
		require.NoError(t, err)
		require.Equal(t, result, retry)
		reused := command("world_pull", 1)
		reused.RequestID = draw.RequestID
		_, err = model.ApplyGachaAction(user.Id, reused, monday)
		require.ErrorIs(t, err, model.ErrGachaReplay)
		low := 0
		for index := range 20 {
			rival := gachaUser(t)
			points := 1
			if index < 2 {
				points = 20 - index
			}
			row := model.GachaWorldEntry{SeasonKey: view.SeasonKey, UserID: rival.Id, Hero: view.Hero, Name: fmt.Sprintf("航海员 %02d", index), Points: points, ReachedAt: monday.UnixMilli()}
			require.NoError(t, model.DB.Create(&row).Error)
			low = rival.Id
		}
		live, err := model.GetGachaWorld(user.Id, closeAt.Add(-time.Minute))
		require.NoError(t, err)
		require.Len(t, live.Board, 20)
		require.True(t, live.Board[2].Self)
		require.Equal(t, pinned.Hero, live.Hero)
		require.Equal(t, pinned.Edition, live.Edition)
		require.Equal(t, 10, live.Me.Points)
		_, err = model.ApplyGachaAction(user.Id, command("world_rank", 0), closeAt.Add(-time.Minute))
		require.ErrorIs(t, err, model.ErrGachaWorldReward)
		continued, err := model.ApplyGachaAction(user.Id, draw, closeAt)
		require.NoError(t, err)
		require.Equal(t, result, continued)
		_, err = model.ApplyGachaAction(user.Id, command("world_pull", 1), closeAt)
		require.ErrorIs(t, err, model.ErrGachaWorldClosed)
		closed, err := model.GetGachaWorld(user.Id, closeAt)
		require.NoError(t, err)
		require.False(t, closed.Open)
		require.True(t, closed.Settled)
		require.Equal(t, 3, closed.Me.FinalRank)
		require.Equal(t, 15, closed.Me.PrizeShards)
		require.NoError(t, model.SettleGachaWorld(context.Background(), closeAt))
		_, err = model.ApplyGachaAction(low, command("world_rank", 0), closeAt)
		require.ErrorIs(t, err, model.ErrGachaWorldReward)
		rolled, err := model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Len(t, rolled.Unclaimed, 1)
		require.NotEqual(t, view.SeasonKey, rolled.SeasonKey)
		require.Empty(t, rolled.Board)
		require.Equal(t, closed.Board, rolled.PreviousBoard)
		var before int
		if own := result.Save.Girls[view.Hero]; own != nil {
			before = own.Shards
		}
		for _, claim := range []model.GachaActionIntent{command("world_chest", 3), command("world_chest", 8), command("world_rank", 0)} {
			paid, err := model.ApplyGachaAction(user.Id, claim, next)
			require.NoError(t, err)
			again, err := model.ApplyGachaAction(user.Id, claim, next)
			require.NoError(t, err)
			require.Equal(t, paid, again)
			claim.RequestID = uuid.NewString()
			_, err = model.ApplyGachaAction(user.Id, claim, next)
			require.ErrorIs(t, err, model.ErrGachaWorldReward)
		}
		state = gachaState(t, user.Id, next)
		require.Equal(t, before+2+3+15, state.Girls[view.Hero].Shards)
		require.Equal(t, 1, state.Mats["limited_ticket"])
		rolled, err = model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Empty(t, rolled.Unclaimed)
		_, err = model.ApplyGachaAction(user.Id, command("world_pull", 1), next)
		require.ErrorIs(t, err, model.ErrGachaWorldClosed)
	})
}
