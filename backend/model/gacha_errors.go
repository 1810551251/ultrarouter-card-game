package model

import (
	"errors"
)

var (
	ErrGachaIntent     = errors.New("invalid game intent")
	ErrGachaFunds      = errors.New("not enough game resources")
	ErrGachaLocked     = errors.New("dungeon stage is locked")
	ErrGachaTeam       = errors.New("invalid owned team")
	ErrGachaTeamShared = errors.New("girl already fields in another preset team")
	ErrGachaNotReady   = errors.New("dungeon battle has not finished")
	ErrGachaReplay     = errors.New("request id was reused for a different intent")
	ErrGachaConcurrent = errors.New("game state changed concurrently; retry with the same request id")
)

const gachaMaxResource = 1_000_000_000
const gachaGoldUnit = 10_000
const gachaMaxGold = 1_000_000_000_000_000
const gachaGoldUnitVersion = 1

func gachaResourceLimit(id string) int {
	if id == "gold" {
		return gachaMaxGold
	}
	return gachaMaxResource
}

func scaleGachaGold(resources map[string]int) {
	if amount, ok := resources["gold"]; ok {
		if amount < 0 || amount > gachaMaxResource {
			panic("invalid gold rule")
		}
		resources["gold"] = amount * gachaGoldUnit
	}
}

func upgradeGachaGold(amount int) (int, error) {
	if amount < 0 || amount > gachaMaxResource {
		return 0, ErrGachaRunState
	}
	return amount * gachaGoldUnit, nil
}

func upgradeGachaResourceGold(resources map[string]int) error {
	if amount, exists := resources["gold"]; exists {
		gold, err := upgradeGachaGold(amount)
		if err != nil {
			return err
		}
		resources["gold"] = gold
	}
	return nil
}
