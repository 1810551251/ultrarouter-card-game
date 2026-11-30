package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

var ErrGachaWalletFunds = errors.New("insufficient wallet balance for token exchange")
var ErrGachaExchangeUnavailable = errors.New("token exchange requires immediate wallet billing")

func gachaTokenExchangeRules() GachaTokenExchangeRules {
	return GachaTokenExchangeRules{Enabled: !common.BatchUpdateEnabled, QuotaPerToken: GachaArenaQuotaPerE, MaxCount: gachaMaxResource}
}

type GachaTokenExchangeRules struct {
	Enabled       bool `json:"enabled"`
	QuotaPerToken int  `json:"quota_per_token"`
	MaxCount      int  `json:"max_count"`
}

type GachaTokenExchangeReceipt struct {
	Count       int `json:"count"`
	CostQuota   int `json:"cost_quota"`
	WalletQuota int `json:"wallet_quota"`
}

func exchangeGachaTokens(tx *gorm.DB, userID int, state *GachaGameState, count int) (*GachaTokenExchangeReceipt, error) {
	if common.BatchUpdateEnabled {
		return nil, ErrGachaExchangeUnavailable
	}
	if count < 1 || count > gachaMaxResource {
		return nil, ErrGachaIntent
	}
	if state.Token < 0 || state.Token > gachaMaxResource-count {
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
	return &GachaTokenExchangeReceipt{Count: count, CostQuota: cost, WalletQuota: wallet.Quota}, nil
}
