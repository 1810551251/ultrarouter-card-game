package model_test

import (
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Called from the existing real SQLite/MySQL/PostgreSQL matrix.
func runGachaExchangeDailyMatrix(t *testing.T) {
	t.Run("exchange_daily100_concurrent_boundary_and_midnight_replay", func(t *testing.T) {
		now := time.Date(2026, 11, 30, 23, 59, 59, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaUser(t)
		quota := 300*model.GachaArenaQuotaPerE + 123
		require.NoError(t, model.DB.Model(&user).Update("quota", quota).Error)
		before := gachaState(t, user.Id, now)
		require.Zero(t, before.Daily.TokenExchanged, "old saves without the new JSON field start at zero")
		profile, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 100, profile.TokenExchange.DailyLimit)
		require.Equal(t, 100, profile.TokenExchange.Remaining)
		require.Equal(t, now.Add(time.Second).UnixMilli(), profile.TokenExchange.ResetsAt)
		command := func(count int) model.GachaActionIntent {
			return model.GachaActionIntent{Action: "token_exchange", Count: &count, RequestID: uuid.NewString()}
		}
		first, err := model.ApplyGachaAction(user.Id, command(99), now)
		require.NoError(t, err)
		require.Equal(t, 99, first.Save.Daily.TokenExchanged)
		require.Equal(t, 1, first.Exchange.DailyRemaining)
		intents := []model.GachaActionIntent{command(1), command(1)}
		replies := make([]*model.GachaActionResult, 2)
		errs := make([]error, 2)
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Go(func() { replies[i], errs[i] = model.ApplyGachaAction(user.Id, intents[i], now) })
		}
		wg.Wait()
		winner := 0
		if errs[0] != nil {
			winner = 1
		}
		require.NoError(t, errs[winner])
		require.ErrorIs(t, errs[1-winner], model.ErrGachaExchangeLimit)
		full := replies[winner]
		require.Equal(t, 100, full.Save.Daily.TokenExchanged)
		require.Zero(t, full.Exchange.DailyRemaining)
		require.Equal(t, before.Token+100, full.Save.Token)
		var wallet model.User
		require.NoError(t, model.DB.First(&wallet, user.Id).Error)
		require.Equal(t, quota-100*model.GachaArenaQuotaPerE, wallet.Quota)
		var receipts int64
		require.NoError(t, model.DB.Model(&model.GachaAction{}).Where("user_id = ? AND request_id IN ?", user.Id, []string{intents[0].RequestID, intents[1].RequestID}).Count(&receipts).Error)
		require.EqualValues(t, 1, receipts)
		profile, err = model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 100, profile.TokenExchange.Used)
		require.Zero(t, profile.TokenExchange.Remaining)
		replay, err := model.ApplyGachaAction(user.Id, intents[winner], now)
		require.NoError(t, err)
		require.Equal(t, full, replay)
		_, err = model.ApplyGachaAction(user.Id, command(1), now)
		require.ErrorIs(t, err, model.ErrGachaExchangeLimit)
		tomorrow := now.Add(time.Second)
		replay, err = model.ApplyGachaAction(user.Id, intents[winner], tomorrow)
		require.NoError(t, err)
		require.Equal(t, full, replay, "an old receipt cannot consume the new day's budget")
		profile, err = model.GetGachaProfile(user.Id, tomorrow)
		require.NoError(t, err)
		require.Zero(t, profile.TokenExchange.Used)
		require.Equal(t, 100, profile.TokenExchange.Remaining)
		require.Equal(t, quota-100*model.GachaArenaQuotaPerE, profile.Quota)
		renewed, err := model.ApplyGachaAction(user.Id, command(100), tomorrow)
		require.NoError(t, err)
		require.Equal(t, 100, renewed.Save.Daily.TokenExchanged)
		require.Equal(t, before.Token+200, renewed.Save.Token)
		require.Equal(t, "2026-12-01", renewed.Exchange.Day)
		require.Equal(t, quota-200*model.GachaArenaQuotaPerE, renewed.Exchange.WalletQuota)
		other := gachaUser(t)
		require.NoError(t, model.DB.Model(&other).Update("quota", model.GachaArenaQuotaPerE).Error)
		independent, err := model.ApplyGachaAction(other.Id, command(1), tomorrow)
		require.NoError(t, err)
		require.Equal(t, 99, independent.Exchange.DailyRemaining)
	})
}
