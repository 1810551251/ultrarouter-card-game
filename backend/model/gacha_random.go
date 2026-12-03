package model

import (
	crand "crypto/rand"
	"math"
	"math/big"
)

func gachaRandom(n int) (int, error) {
	if n <= 0 {
		return 0, ErrGachaIntent
	}
	value, err := crand.Int(crand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0, err
	}
	return int(value.Int64()), nil
}
func gachaRandomRange(bounds [2]int) (int, error) {
	if bounds[0] < 0 || bounds[1] < bounds[0] || bounds[1] > gachaMaxResource {
		return 0, ErrGachaIntent
	}
	n, err := gachaRandom(bounds[1] - bounds[0] + 1)
	return bounds[0] + n, err
}
func gachaChance(rate float64) (bool, error) {
	if math.IsNaN(rate) || math.IsInf(rate, 0) || rate < 0 || rate > 1 {
		return false, ErrGachaIntent
	}
	n, err := gachaRandom(1_000_000)
	return float64(n) < rate*1_000_000, err
}
