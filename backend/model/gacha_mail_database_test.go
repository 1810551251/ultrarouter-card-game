package model_test

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func testGachaMailDatabase(t *testing.T, _ time.Time) {
	const maxResource = 1_000_000_000
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
	command := func(action, item string) model.GachaActionIntent {
		intent := model.GachaActionIntent{Action: action, RequestID: uuid.NewString()}
		if item != "" {
			intent.ItemID = &item
		}
		return intent
	}
	t.Run("claim_all_capacity_rollback_and_retry", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now)
		// A pre-upgrade automatic daily attachment remains claimable; new daily
		// tasks are collected immediately through captain_task instead.
		before.Mailbox.Messages = append(before.Mailbox.Messages, &model.GachaMailMessage{ID: "daily:2026-11-27:rollcall", Title: "旧版港口点名", Sender: "星霜港航务署", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 50}, CaptainXP: 40})
		before.Daily.CaptainLog.Claimed["rollcall"] = true
		seedGachaState(t, owner.Id, before)
		rollcall := requireGachaTestMail(t, before, "daily:2026-11-27:rollcall")
		require.Positive(t, rollcall.CaptainXP)
		before.Mailbox.Messages = append(before.Mailbox.Messages,
			&model.GachaMailMessage{ID: "mail:test-first", Title: "测试邮件一", Sender: "测试", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 300, "stamina": 30, "field_notes": 2}},
			&model.GachaMailMessage{ID: "mail:test-second", Title: "测试邮件二", Sender: "测试", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 100, "training_ink": 2, "gear_rivet": 5}})
		seedGachaState(t, owner.Id, before)
		state := gachaState(t, owner.Id, now)
		require.Len(t, state.Mailbox.Messages, 3)
		gold := 400 + rollcall.Resources["gold"]
		state.Gold = 1_000_000_000 - gold + 1
		seedGachaState(t, owner.Id, state)
		all := command("mail_all", "")
		_, err := model.ApplyGachaAction(owner.Id, all, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.Equal(t, state.Gold, unpaid.Gold)
		assert.Equal(t, state.Stamina, unpaid.Stamina)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, state.Captain, unpaid.Captain)
		assert.Equal(t, state.Mailbox, unpaid.Mailbox)
		unpaid.Gold--
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, all, now)
		require.NoError(t, err)
		assert.Equal(t, 1_000_000_000, paid.Save.Gold)
		assert.Equal(t, before.Stamina+30, paid.Save.Stamina)
		for id, amount := range map[string]int{"field_notes": 2, "training_ink": 2, "gear_rivet": 5} {
			assert.Equal(t, before.Mats[id]+amount, paid.Save.Mats[id], id)
		}
		assert.Equal(t, &model.GachaCaptain{Level: 2, XP: 10}, paid.Save.Captain, "40 stored captain XP crosses the current 30-XP first level")
		for _, message := range paid.Save.Mailbox.Messages {
			assert.True(t, message.Claimed)
			assert.True(t, message.Read)
		}
		again, err := model.ApplyGachaAction(owner.Id, all, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, again)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_all", ""), now)
		require.ErrorIs(t, err, model.ErrGachaMailUnavailable)
	})
	t.Run("star_chest_capacity_rolls_back_claim_until_resources_fit", func(t *testing.T) {
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		state.Gold, state.Mats["training_manual"] = maxResource, maxResource
		state.Cleared["s1"], state.Cleared["s5"], state.Cleared["s2"] = true, true, true
		state.Stars["s1"], state.Stars["s5"], state.Stars["s2"] = 3, 3, 2
		seedGachaState(t, owner.Id, state)
		const chestID = "c1-story-1"
		open := command("voyage_chest", chestID)
		_, err := model.ApplyGachaAction(owner.Id, open, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.False(t, unpaid.VoyageClaims[chestID])
		assert.Equal(t, state.Gold, unpaid.Gold)
		assert.Equal(t, state.Mats, unpaid.Mats)
		unpaid.Gold -= 150
		seedGachaState(t, owner.Id, unpaid)
		_, err = model.ApplyGachaAction(owner.Id, open, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid = gachaState(t, owner.Id, now)
		assert.False(t, unpaid.VoyageClaims[chestID])
		assert.Equal(t, maxResource-150, unpaid.Gold)
		assert.Equal(t, maxResource, unpaid.Mats["training_manual"])
		unpaid.Mats["training_manual"] -= 5
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, open, now)
		require.NoError(t, err)
		assert.True(t, paid.Save.VoyageClaims[chestID])
		assert.Equal(t, maxResource, paid.Save.Gold)
		assert.Equal(t, maxResource, paid.Save.Mats["training_manual"])
		again, err := model.ApplyGachaAction(owner.Id, open, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, again)
		_, err = model.ApplyGachaAction(owner.Id, command("voyage_chest", chestID), now)
		require.ErrorIs(t, err, model.ErrGachaVoyageChest)
	})
	t.Run("sweep_capacity_failure_preserves_stamina_and_daily_attempts", func(t *testing.T) {
		const stage = "res_manifest"
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		state.Cleared["s1"], state.Cleared[stage], state.Stars[stage] = true, true, 3
		state.Captain.Level, state.Mats["field_notes"] = 60, maxResource
		seedGachaState(t, owner.Id, state)
		sweep := sweepCommand(stage, "2026-11-27", 3)
		sent, err := model.ApplyGachaAction(owner.Id, sweep, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.Equal(t, state.Stamina, unpaid.Stamina)
		assert.Equal(t, state.Captain, unpaid.Captain)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, state.Daily.VoyageAttempts, unpaid.Daily.VoyageAttempts)
		unpaid.Mats["field_notes"] -= 6
		seedGachaState(t, owner.Id, unpaid)
		sent, err = model.ApplyGachaAction(owner.Id, sweep, now)
		require.NoError(t, err)
		assert.Equal(t, state.Stamina-18, sent.Save.Stamina)
		assert.Equal(t, state.Captain.XP+18, sent.Save.Captain.XP)
		assert.Equal(t, 3, sent.Save.Daily.VoyageAttempts[stage])
		assert.Equal(t, maxResource, sent.Save.Mats["field_notes"])
		assert.Equal(t, state.Mats["training_manual"]+3, sent.Save.Mats["training_manual"])
		again, err := model.ApplyGachaAction(owner.Id, sweep, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, sent, again)
		unpaid = gachaState(t, owner.Id, now)
		assert.Equal(t, sent.Save.Stamina, unpaid.Stamina)
		assert.Equal(t, sent.Save.Captain, unpaid.Captain)
		assert.Equal(t, sent.Save.Daily.VoyageAttempts, unpaid.Daily.VoyageAttempts)
		var battles int64
		require.NoError(t, model.DB.Model(&model.GachaRun{}).Where("user_id = ?", owner.Id).Count(&battles).Error)
		assert.Zero(t, battles)
	})
	t.Run("winning_resource_battle_capacity_is_atomic_and_finish_retries_once", func(t *testing.T) {
		const stage = "res_manifest"
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		strongGachaState(state)
		state.Cleared["s1"], state.Mats["field_notes"] = true, maxResource
		seedGachaState(t, owner.Id, state)
		run, err := model.StartGachaRun(owner.Id, stage, uuid.NewString(), now)
		require.NoError(t, err)
		require.True(t, run.Result.Win)
		assert.Equal(t, state.Stamina-6, run.Save.Stamina)
		assert.Equal(t, state.Captain.XP+6, run.Save.Captain.XP)
		finishAt := time.UnixMilli(run.ReadyAt + 1)
		out, err := model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, finishAt)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, run.Save.Stamina, unpaid.Stamina)
		assert.Equal(t, run.Save.Captain, unpaid.Captain)
		var record model.GachaRun
		require.NoError(t, model.DB.First(&record, "id = ?", run.ID).Error)
		assert.Equal(t, "running", record.Status)
		unpaid.Mats["field_notes"] -= 2
		seedGachaState(t, owner.Id, unpaid)
		out, err = model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.NoError(t, err)
		require.True(t, out.Win)
		assert.True(t, out.Save.Cleared[stage])
		assert.Equal(t, run.Save.Stamina, out.Save.Stamina)
		assert.Equal(t, run.Save.Captain, out.Save.Captain)
		assert.Equal(t, maxResource, out.Save.Mats["field_notes"])
		assert.Equal(t, state.Mats["training_manual"]+1, out.Save.Mats["training_manual"])
		assert.Zero(t, out.Quota)
		assert.Equal(t, owner.Quota, out.WalletQuota)
		again, err := model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.NoError(t, err)
		assertGachaWireEqual(t, out, again)
		unpaid = gachaState(t, owner.Id, finishAt)
		assert.Equal(t, out.Save.Mats, unpaid.Mats)
		assert.Equal(t, out.Save.Mailbox, unpaid.Mailbox)
	})
	t.Run("receiving_earned_shards_preserves_them_until_manual_synthesis", func(t *testing.T) {
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		cardID := "c23"
		require.Nil(t, state.Girls[cardID])
		state.Girls[cardID] = &model.GachaOwnedGirl{Shards: 49, Gems: make([]string, 3)}
		week := &state.Progression.Weeks[0]
		week.Completed, week.Activities, week.Rules.ShardsPerWeek = 5, []string{"training", "wish"}, 2
		seedGachaState(t, owner.Id, state)
		weekly := command("weekly_claim", week.Week)
		weekly.GirlID = &cardID
		sent, err := model.ApplyGachaAction(owner.Id, weekly, now)
		require.NoError(t, err)
		before := sent.Save.Girls[cardID]
		assert.Zero(t, before.Star)
		assert.Zero(t, before.Level)
		assert.Equal(t, 51, before.Shards)
		again, err := model.ApplyGachaAction(owner.Id, weekly, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, sent, again)
		weekly.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(owner.Id, weekly, now)
		require.Error(t, err)
		assert.Equal(t, before, gachaState(t, owner.Id, now).Girls[cardID])
		combine := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "shard_unlock", GirlID: &cardID}
		out, err := model.ApplyGachaAction(owner.Id, combine, now)
		require.NoError(t, err)
		assert.Equal(t, 2, out.Save.Girls[cardID].Star)
		assert.Equal(t, 1, out.Save.Girls[cardID].Level)
		assert.Equal(t, 1, out.Save.Girls[cardID].Shards)
	})
}
