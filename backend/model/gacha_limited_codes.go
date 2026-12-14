package model

import (
	_ "embed"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type GachaLimitedStock struct {
	ID      string `gorm:"type:varchar(64);primaryKey"`
	Claimed int    `gorm:"not null;default:0"`
}

type gachaLimitedCode struct {
	gachaGiftCode
	Stock     int  `json:"stock"`
	ExactGold bool `json:"exact_gold,omitempty"`
}

var ErrGachaSoldOut = errors.New("limited gift sold out")

//go:embed catalogs/gacha_limited_codes.json
var gachaLimitedJSON []byte

var gachaLimitedCodes = loadGachaLimitedCodes(gachaLimitedJSON)

func loadGachaLimitedCodes(data []byte) map[string]gachaLimitedCode {
	var codes []gachaLimitedCode
	if err := common.Unmarshal(data, &codes); err != nil {
		panic(err)
	}
	index := map[string]gachaLimitedCode{}
	reserved, ids := map[string]bool{}, map[string]bool{}
	for _, gift := range gachaGiftCodes {
		reserved[strings.ToUpper(gift.Code)] = true
	}
	validID := regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	for _, gift := range codes {
		code := strings.ToUpper(strings.TrimSpace(gift.Code))
		_, startErr := time.Parse(time.DateOnly, gift.Starts)
		_, endErr := time.Parse(time.DateOnly, gift.Ends)
		if !validID.MatchString(gift.ID) || ids[gift.ID] || gift.Daily || code == "" || len(code) > 40 || reserved[code] || strings.HasPrefix(code, strings.ToUpper(gachaSealedGiftPrefix)) || strings.HasPrefix(code, strings.ToUpper(gachaLegacyGiftPrefix)) || startErr != nil || endErr != nil || gift.Starts > gift.Ends || gift.Stock < 1 || gift.Stock > gachaMaxResource || len(gift.Resources) == 0 {
			panic("invalid limited gift catalog")
		}
		if !gift.ExactGold {
			scaleGachaGold(gift.Resources)
		}
		for id, amount := range gift.Resources {
			if _, ok := gachaMailResource(&GachaGameState{}, id); !ok || amount < 1 || amount > gachaResourceLimit(id) {
				panic("invalid limited gift reward")
			}
		}
		reserved[code], ids[gift.ID], index[code] = true, true, gift
	}
	return index
}

func redeemGachaMail(tx *gorm.DB, state *GachaGameState, userID int, intent GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if intent.Action == "redeem_code" {
		if gift, ok := gachaLimitedCodes[strings.ToUpper(strings.TrimSpace(*intent.ItemID))]; ok {
			return applyGachaLimitedCode(tx, state, gift, out, now)
		}
	}
	return applyGachaMail(state, userID, intent, out, now)
}

func applyGachaLimitedCode(tx *gorm.DB, state *GachaGameState, gift gachaLimitedCode, out *GachaActionResult, now time.Time) error {
	if err := syncGachaMailbox(state); err != nil {
		return err
	}
	day, marker := gachaDay(now), "limited:"+gift.ID
	if day < gift.Starts || day > gift.Ends || state.Mailbox.Redeemed[marker] {
		return ErrGachaRedeemCode
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GachaLimitedStock{ID: gift.ID}).Error; err != nil {
		return err
	}
	// 全服抢红包：抢到最后一份、到账和账号领取记录在同一事务中提交。
	update := tx.Model(&GachaLimitedStock{}).Where("id = ? AND claimed < ?", gift.ID, gift.Stock).UpdateColumn("claimed", gorm.Expr("claimed + 1"))
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return ErrGachaSoldOut
	}
	if err := grantGachaDirectResources(state, gift.Resources, out, now); err != nil {
		return err
	}
	state.Mailbox.Redeemed[marker] = true
	return nil
}
