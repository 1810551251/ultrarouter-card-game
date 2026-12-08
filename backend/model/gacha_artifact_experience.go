package model

import "strconv"

// Retired stones retain their post-rebalance XP as medium/high stones. Plan
// both inventories before writing, and delete retired IDs so loading is idempotent.
func migrateGachaExperienceStones(s *GachaGameState) error {
	grants := map[string]int{}
	retired := []string{}
	for _, kind := range []struct {
		prefix string
		values []int
		stones map[string]int
	}{
		{"gem_xp_", []int{5000, 20000, 100000}, gachaGems.Stones},
		{"chip_xp_", []int{5000, 20000, 100000, 500000}, gachaChips.Stones},
	} {
		xp := int64(0)
		for tier, value := range kind.values {
			key := kind.prefix + strconv.Itoa(tier+4)
			n, exists := s.Mats[key]
			if !exists {
				continue
			}
			if n < 0 || n > gachaMaxResource {
				return ErrGachaRunState
			}
			xp += int64(n) * int64(value/5)
			retired = append(retired, key)
		}
		for _, tier := range []string{"3", "2"} {
			key := kind.prefix + tier
			value := int64(kind.stones[key])
			n := xp / value
			xp %= value
			if n == 0 {
				continue
			}
			if s.Mats[key] < 0 || s.Mats[key] > gachaMaxResource {
				return ErrGachaRunState
			}
			if n > int64(gachaMaxResource-s.Mats[key]) {
				return ErrGachaCapacity
			}
			grants[key] = int(n)
		}
	}
	for key, n := range grants {
		s.Mats[key] += n
	}
	for _, key := range retired {
		delete(s.Mats, key)
	}
	return nil
}
