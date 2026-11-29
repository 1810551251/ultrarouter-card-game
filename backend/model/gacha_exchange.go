package model

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

const GachaTokenExchangeDailyLimit = 100

var ErrGachaWalletFunds = errors.New("insufficient wallet balance for token exchange")
var ErrGachaExchangeUnavailable = errors.New("token exchange requires immediate wallet billing")
var ErrGachaExchangeLimit = errors.New("daily token exchange limit reached")

func gachaTokenExchangeRules(state *GachaGameState, now time.Time) GachaTokenExchangeRules {
	used := 0
	if state.Daily.Date == gachaDay(now) {
		used = state.Daily.TokenExchanged
	}
	return GachaTokenExchangeRules{Enabled: !common.BatchUpdateEnabled, QuotaPerToken: GachaArenaQuotaPerE, MaxCount: gachaMaxResource, DailyLimit: GachaTokenExchangeDailyLimit, Used: used, Remaining: max(0, GachaTokenExchangeDailyLimit-used), ResetsAt: time.Date(now.In(gameZone).Year(), now.In(gameZone).Month(), now.In(gameZone).Day()+1, 0, 0, 0, 0, gameZone).UnixMilli()}
}

type GachaTokenExchangeRules struct {
	DailyLimit    int   `json:"daily_limit"`
	Used          int   `json:"used"`
	Remaining     int   `json:"remaining"`
	ResetsAt      int64 `json:"resets_at"`
	Enabled       bool  `json:"enabled"`
	QuotaPerToken int   `json:"quota_per_token"`
	MaxCount      int   `json:"max_count"`
}

type GachaTokenExchangeReceipt struct {
	DailyUsed      int    `json:"daily_used"`
	DailyRemaining int    `json:"daily_remaining"`
	Day            string `json:"day"`
	Count          int    `json:"count"`
	CostQuota      int    `json:"cost_quota"`
	WalletQuota    int    `json:"wallet_quota"`
}

func exchangeGachaTokens(tx *gorm.DB, userID int, state *GachaGameState, count int, now time.Time) (*GachaTokenExchangeReceipt, error) {
	if common.BatchUpdateEnabled {
		return nil, ErrGachaExchangeUnavailable
	}
	if count < 1 || count > GachaTokenExchangeDailyLimit {
		return nil, ErrGachaIntent
	}
	if state.Daily.Date != gachaDay(now) || state.Daily.TokenExchanged < 0 || state.Daily.TokenExchanged > GachaTokenExchangeDailyLimit {
		return nil, ErrGachaRunState
	}
	if count > GachaTokenExchangeDailyLimit-state.Daily.TokenExchanged {
		return nil, ErrGachaExchangeLimit
	}
	if state.Token > gachaMaxResource-count {
		return nil, ErrGachaCapacity
	}
	cost, err := common.WalletQuotaFromDecimalStrict(decimal.NewFromInt(int64(count)).Mul(decimal.NewFromInt(GachaArenaQuotaPerE)))
	if err != nil {
		return nil, ErrGachaIntent
	}
	// The conditional SQL debit shares the wallet row with relay reservations and
	// PvP escrow. The caller commits the debit, tokens and replay receipt together.
	r := tx.Model(&User{}).Where("id = ? AND status = ? AND quota >= ? AND quota <= ?", userID, common.UserStatusEnabled, cost, common.MaxWalletQuota).
		Update("quota", gorm.Expr("quota - ?", cost))
	if r.Error != nil {
		return nil, r.Error
	}
	if r.RowsAffected != 1 {
		return nil, ErrGachaWalletFunds
	}
	var wallet User
	if err := lockForUpdate(tx).Select("quota").First(&wallet, userID).Error; err != nil {
		return nil, err
	}
	state.Token += count
	state.Daily.TokenExchanged += count
	return &GachaTokenExchangeReceipt{Count: count, CostQuota: cost, WalletQuota: wallet.Quota, DailyUsed: state.Daily.TokenExchanged, DailyRemaining: GachaTokenExchangeDailyLimit - state.Daily.TokenExchanged, Day: state.Daily.Date}, nil
}
