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
