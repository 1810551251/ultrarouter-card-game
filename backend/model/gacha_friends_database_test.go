package model_test

import (
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Called inside the existing SQLite/MySQL/PostgreSQL fresh/upgrade matrix.
func runGachaFriendsMatrix(t *testing.T, _ time.Time) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.FixedZone("CST", 8*60*60))
	action := func(t *testing.T, userID int, in model.GachaActionIntent) *model.GachaActionResult {
		t.Helper()
		in.RequestID = uuid.NewString()
		out, err := model.ApplyGachaAction(userID, in, now)
		require.NoError(t, err)
		return out
	}
	t.Run("friends_concurrent_reciprocal_requests_and_receipts", func(t *testing.T) {
		a, b := gachaVeteran(t, now), gachaVeteran(t, now)
		gachaState(t, a.Id, now)
		gachaState(t, b.Id, now)
		type accepted struct {
			id int
			in model.GachaActionIntent
		}
		success := make(chan accepted, 2)
		var group sync.WaitGroup
		for _, pair := range [][2]int{{a.Id, b.Id}, {b.Id, a.Id}} {
			group.Add(1)
			go func(ids [2]int) {
				defer group.Done()
				peer := ids[1]
				in := model.GachaActionIntent{Action: "friend_request", RequestID: uuid.NewString(), OpponentID: &peer}
				if _, err := model.ApplyGachaAction(ids[0], in, now); err == nil {
					success <- accepted{ids[0], in}
				}
			}(pair)
		}
		group.Wait()
		close(success)
		require.Len(t, success, 1)
		request := <-success
		first, err := model.ApplyGachaAction(request.id, request.in, now)
		require.NoError(t, err)
		again, err := model.ApplyGachaAction(request.id, request.in, now)
		require.NoError(t, err)
		require.Equal(t, first, again)
		_, err = model.ApplyGachaAction(request.id, model.GachaActionIntent{Action: "friend_accept", RequestID: uuid.NewString(), OpponentID: request.in.OpponentID}, now)
		require.ErrorIs(t, err, model.ErrGachaCultivationLocked)
		action(t, *request.in.OpponentID, model.GachaActionIntent{Action: "friend_accept", OpponentID: &request.id})
		view, err := model.GetGachaFriends(a.Id, now)
		require.NoError(t, err)
		require.Len(t, view.Entries, 1)
		require.True(t, view.Entries[0].Accepted)
	})
	t.Run("borrow_start_freezes_source_and_grants_one_lender_receipt", func(t *testing.T) {
		borrower, lender := gachaVeteran(t, now), gachaVeteran(t, now)
		s := gachaState(t, borrower.Id, now)
		s.ModeSquads = map[string][]string{"voyage": {"c01"}}
		seedGachaState(t, borrower.Id, s)
		gachaState(t, lender.Id, now)
		action(t, borrower.Id, model.GachaActionIntent{Action: "friend_request", OpponentID: &lender.Id})
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_accept", OpponentID: &borrower.Id})
		girl, day := "c12", s.Daily.Date
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_support", GirlID: &girl})
		action(t, borrower.Id, model.GachaActionIntent{Action: "friend_borrow", OpponentID: &lender.Id, GirlID: &girl, ItemID: &day})
		choice := "courier"
		action(t, borrower.Id, model.GachaActionIntent{Action: "contract_sign", GirlID: &girl, ItemID: &day, Choice: &choice})
		requestID := uuid.NewString()
		run, err := model.StartGachaRun(borrower.Id, "s1", requestID, now)
		require.NoError(t, err)
		replay, err := model.StartGachaRun(borrower.Id, "s1", requestID, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, run, replay)
		require.NotNil(t, run.Save.Friends.Lease)
		require.Equal(t, girl, run.Result.Allies[0].GirlID)
		frozen := run.Result.Allies[0]
		var usage model.GachaAssistDay
		require.NoError(t, model.DB.Where("day = ? AND user_id = ?", day, borrower.Id).First(&usage).Error)
		require.True(t, usage.Used)
		var mailCount int64
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("user_id = ?", lender.Id).Count(&mailCount).Error)
		require.EqualValues(t, 1, mailCount)
		// Deletion and a new support choice cannot mutate the issued lease.
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_remove", OpponentID: &borrower.Id})
		other := "c01"
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_support", GirlID: &other})
		finishAt := time.UnixMilli(run.ReadyAt).Add(time.Second)
		_, err = model.FinishGachaRun(borrower.Id, run.ID, true, finishAt)
		require.NoError(t, err)
		next, err := model.StartGachaRun(borrower.Id, "s1", uuid.NewString(), finishAt.Add(time.Minute))
		require.NoError(t, err)
		require.Equal(t, frozen, next.Result.Allies[0])
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("user_id = ?", lender.Id).Count(&mailCount).Error)
		require.EqualValues(t, 1, mailCount)
	})
	t.Run("dual_friend_award_uses_frozen_circle_and_settles_once", func(t *testing.T) {
		a, b := gachaVeteran(t, now), gachaVeteran(t, now)
		gachaState(t, a.Id, now)
		gachaState(t, b.Id, now)
		circle, err := common.Marshal([]int{a.Id, b.Id})
		require.NoError(t, err)
		week := "2026-W48"
		rows := []model.GachaDualScore{
			{Week: week, Tier: "gold", UserID: a.Id, Rounds: 10, Score: 90, Circle: model.GachaDocument(circle)},
			{Week: week, Tier: "gold", UserID: b.Id, Rounds: 12, Score: 80, Circle: model.GachaDocument(circle)},
		}
		require.NoError(t, model.DB.Create(&rows).Error)
		// No current relationship is needed for previously frozen eligibility.
		first, err := model.GetGachaDualFriends(a.Id, "previous", now)
		require.NoError(t, err)
		require.True(t, first.Save.Friends.Frame)
		require.Len(t, first.Rows, 1, "the display still respects current friendship privacy")
		second, err := model.GetGachaDualFriends(a.Id, "previous", now)
		require.NoError(t, err)
		require.Equal(t, first.Save.Gold, second.Save.Gold)
		require.Equal(t, first.Save.Mats, second.Save.Mats)
		var stored model.GachaDualScore
		require.NoError(t, model.DB.Where("week = ? AND tier = ? AND user_id = ?", week, "gold", a.Id).First(&stored).Error)
		require.True(t, stored.Settled)
		require.True(t, stored.Awarded)
	})
	t.Run("concurrent_borrowers_share_the_fifth_lender_reward", func(t *testing.T) {
		lender := gachaVeteran(t, now)
		gachaState(t, lender.Id, now)
		girl, day, clause := "c12", "2026-12-06", "courier"
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_support", GirlID: &girl})
		borrowers := []int{}
		for range 3 {
			borrower := gachaVeteran(t, now)
			state := gachaState(t, borrower.Id, now)
			state.ModeSquads = map[string][]string{"voyage": {"c01"}}
			seedGachaState(t, borrower.Id, state)
			action(t, borrower.Id, model.GachaActionIntent{Action: "friend_request", OpponentID: &lender.Id})
			action(t, lender.Id, model.GachaActionIntent{Action: "friend_accept", OpponentID: &borrower.Id})
			action(t, borrower.Id, model.GachaActionIntent{Action: "friend_borrow", OpponentID: &lender.Id, GirlID: &girl, ItemID: &day})
			action(t, borrower.Id, model.GachaActionIntent{Action: "contract_sign", GirlID: &girl, ItemID: &day, Choice: &clause})
			borrowers = append(borrowers, borrower.Id)
		}
		require.NoError(t, model.DB.Create(&model.GachaAssistDay{Day: day, UserID: lender.Id, Paid: 4}).Error)
		type startResult struct {
			userID    int
			requestID string
			run       *model.GachaRunResult
			err       error
		}
		results := make(chan startResult, len(borrowers))
		start := make(chan struct{})
		var group sync.WaitGroup
		for _, userID := range borrowers {
			group.Add(1)
			go func(userID int) {
				defer group.Done()
				<-start
				requestID := uuid.NewString()
				run, err := model.StartGachaRun(userID, "s1", requestID, now)
				results <- startResult{userID: userID, requestID: requestID, run: run, err: err}
			}(userID)
		}
		close(start)
		group.Wait()
		close(results)
		for result := range results {
			require.NoError(t, result.err)
			require.NotNil(t, result.run.Save.Friends.Lease)
			replay, err := model.StartGachaRun(result.userID, "s1", result.requestID, now)
			require.NoError(t, err)
			requireGachaWireEqual(t, result.run, replay)
			var usage model.GachaAssistDay
			require.NoError(t, model.DB.Where("day = ? AND user_id = ?", day, result.userID).First(&usage).Error)
			require.True(t, usage.Used)
		}
		var usage model.GachaAssistDay
		require.NoError(t, model.DB.Where("day = ? AND user_id = ?", day, lender.Id).First(&usage).Error)
		require.Equal(t, 5, usage.Paid)
		var receipts []model.GachaCompetitionMail
		require.NoError(t, model.DB.Where("user_id = ?", lender.Id).Find(&receipts).Error)
		require.Len(t, receipts, 1)
		var resources map[string]int
		require.NoError(t, common.Unmarshal([]byte(receipts[0].Resources), &resources))
		require.Equal(t, map[string]int{"gold": 200 * testGoldUnit}, resources)
	})
	t.Run("failed_borrow_start_rolls_back_quota_and_lender_reward", func(t *testing.T) {
		borrower, lender := gachaVeteran(t, now), gachaVeteran(t, now)
		state := gachaState(t, borrower.Id, now)
		state.ModeSquads = map[string][]string{"voyage": {"c01"}}
		state.Stamina, state.StaminaTs = 0, now.UnixMilli()
		seedGachaState(t, borrower.Id, state)
		gachaState(t, lender.Id, now)
		girl, day, clause := "c12", state.Daily.Date, "courier"
		action(t, borrower.Id, model.GachaActionIntent{Action: "friend_request", OpponentID: &lender.Id})
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_accept", OpponentID: &borrower.Id})
		action(t, lender.Id, model.GachaActionIntent{Action: "friend_support", GirlID: &girl})
		action(t, borrower.Id, model.GachaActionIntent{Action: "friend_borrow", OpponentID: &lender.Id, GirlID: &girl, ItemID: &day})
		action(t, borrower.Id, model.GachaActionIntent{Action: "contract_sign", GirlID: &girl, ItemID: &day, Choice: &clause})
		requestID := uuid.NewString()
		_, err := model.StartGachaRun(borrower.Id, "s1", requestID, now)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		var count int64
		require.NoError(t, model.DB.Model(&model.GachaAssistDay{}).Where("day = ? AND user_id IN ?", day, []int{borrower.Id, lender.Id}).Count(&count).Error)
		require.Zero(t, count)
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("user_id = ?", lender.Id).Count(&count).Error)
		require.Zero(t, count)
		state = gachaState(t, borrower.Id, now)
		require.Nil(t, state.Friends.Lease)
		require.NotNil(t, state.Friends.Borrower)
		state.Stamina = state.StaminaMax
		seedGachaState(t, borrower.Id, state)
		run, err := model.StartGachaRun(borrower.Id, "s1", requestID, now)
		require.NoError(t, err)
		require.NotNil(t, run.Save.Friends.Lease)
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("user_id = ?", lender.Id).Count(&count).Error)
		require.EqualValues(t, 1, count)
	})
}
