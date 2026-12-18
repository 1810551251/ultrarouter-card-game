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

// Existing passes are permanent. Reserve both keys so unrelated gifts cannot grant one.
const gachaStarPassID = "star_pass_unique"
const gachaStarPassMarker = "limited:" + gachaStarPassID

var ErrGachaSoldOut = errors.New("limited gift sold out")

//go:embed catalogs/gacha_limited_codes.json
var gachaLimitedJSON []byte

var gachaLimitedCodes = loadGachaLimitedCodes(gachaLimitedJSON)

func HasStarPass(state *GachaGameState) bool {
	return state != nil && state.Mailbox != nil && state.Mailbox.Redeemed[gachaStarPassMarker]
}

func validGachaLimitedCode(code string) bool {
	return code != "" && len(code) <= 40 && !strings.HasPrefix(code, gachaSealedGiftPrefix) && !strings.HasPrefix(code, gachaLegacyGiftPrefix)
}

func loadGachaLimitedCodes(data []byte) map[string]gachaLimitedCode {
	var codes []gachaLimitedCode
	if err := common.Unmarshal(data, &codes); err != nil {
		panic(err)
	}
	index := map[string]gachaLimitedCode{}
	reserved, ids := map[string]bool{}, map[string]bool{gachaStarPassID: true}
	for _, gift := range gachaGiftCodes {
		if gift.ID == gachaStarPassMarker {
			panic("reserved gift receipt ID")
		}
		reserved[strings.ToUpper(gift.Code)] = true
	}
	validID := regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	for _, gift := range codes {
		code := strings.ToUpper(strings.TrimSpace(gift.Code))
		_, startErr := time.Parse(time.DateOnly, gift.Starts)
		_, endErr := time.Parse(time.DateOnly, gift.Ends)
		if !validID.MatchString(gift.ID) || ids[gift.ID] || gift.Daily || !validGachaLimitedCode(code) || reserved[code] || startErr != nil || endErr != nil || gift.Starts > gift.Ends || gift.Stock < 1 || gift.Stock > gachaMaxResource || len(gift.Resources) == 0 {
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
		code := strings.ToUpper(strings.TrimSpace(*intent.ItemID))
		if gift, ok := gachaLimitedCodes[code]; ok {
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
	if err := claimGachaLimitedStock(tx, gift.ID, gift.Stock); err != nil {
		return err
	}
	if err := grantGachaDirectResources(state, gift.Resources, out, now); err != nil {
		return err
	}
	state.Mailbox.Redeemed[marker] = true
	return nil
}

func claimGachaLimitedStock(tx *gorm.DB, id string, limit int) error {
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GachaLimitedStock{ID: id}).Error; err != nil {
		return err
	}
	update := tx.Model(&GachaLimitedStock{}).Where("id = ? AND claimed < ?", id, limit).UpdateColumn("claimed", gorm.Expr("claimed + 1"))
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return ErrGachaSoldOut
	}
	return nil
}
