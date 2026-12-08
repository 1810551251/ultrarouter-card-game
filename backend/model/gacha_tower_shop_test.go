package model

import (
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestTowerShardDrawWithoutReplacementAndErrors(t *testing.T) {
	first, err := drawTowerShopShards(func(int) (int, error) { return 0, nil })
	if err != nil || len(first) != 4 {
		t.Fatal(first, err)
	}
	last, err := drawTowerShopShards(func(n int) (int, error) { return n - 1, nil })
	if err != nil || slices.Equal(first, last) {
		t.Fatal("random choice did not change the shelf", last, err)
	}
	for i, id := range first {
		if slices.Contains(first[:i], id) || bountyShardSource(gachaGirl(id)) == "" {
			t.Fatal("duplicate or restricted hero", id)
		}
	}
	failure := errors.New("random unavailable")
	if _, err := drawTowerShopShards(func(int) (int, error) { return 0, failure }); !errors.Is(err, failure) {
		t.Fatal(err)
	}
	for _, value := range []int{-1, 100000} {
		if _, err := drawTowerShopShards(func(int) (int, error) { return value, nil }); err != ErrGachaRunState {
			t.Fatal("invalid random index accepted", err)
		}
	}
}

func TestTowerShardShelfPersistsAndRejectsForgedOrExpiredOffers(t *testing.T) {
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, gameZone)
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	first := slices.Clone(s.Tower.ShopShards)
	for i := 0; i < 8; i++ {
		if err := syncGachaTower(s, now.Add(time.Duration(i)*time.Hour)); err != nil || !slices.Equal(first, s.Tower.ShopShards) {
			t.Fatal("same-week load rerolled shelf", err)
		}
	}
	count, round := 1, fmt.Sprint(s.Tower.Round)
	offers := towerShopOffers(s.Tower)
	offer := offers[len(gachaTowerRules.Offers)]
	intent := GachaActionIntent{Action: "tower_shop", ItemID: &offer.ID, Count: &count, Choice: &round}
	s.Mats["trial_coin"] = offer.Price * offer.Limit
	for i := 0; i < offer.Limit; i++ {
		if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != nil {
			t.Fatal(err)
		}
	}
	if s.Mats["trial_coin"] != 0 || s.Tower.Bought[offer.ID] != offer.Limit {
		t.Fatal("wrong debit/limit")
	}
	if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != ErrGachaShopLimit {
		t.Fatal(err)
	}
	forged := "tower_shard:" + s.Tower.ShopWeek + ":xs039"
	intent.ItemID = &forged
	if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != ErrGachaIntent {
		t.Fatal("forged offer accepted", err)
	}
	intent.ItemID = &offer.ID
	if err := applyTowerState(s, intent, &GachaActionResult{}, now.AddDate(0, 0, 7)); err != ErrGachaIntent {
		t.Fatal("expired offer accepted", err)
	}
	if len(s.Tower.ShopShards) != 4 || len(s.Tower.Bought) != 0 {
		t.Fatal("week rollover failed")
	}
}

func TestTowerShardUpgradeKeepsMaterialLimitsAndFailedPurchaseAssets(t *testing.T) {
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, gameZone)
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	s.Tower.ShopShards = nil
	s.Tower.Bought["tower_curio_orange"] = 1
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	if s.Tower.Bought["tower_curio_orange"] != 1 {
		t.Fatal("upgrade reset existing purchase limit")
	}
	offer := towerShopOffers(s.Tower)[len(gachaTowerRules.Offers)]
	id := strings.TrimPrefix(offer.Resource, "shard:")
	count, round := 1, fmt.Sprint(s.Tower.Round)
	intent := GachaActionIntent{Action: "tower_shop", ItemID: &offer.ID, Count: &count, Choice: &round}
	s.Mats["trial_coin"] = offer.Price - 1
	before := s.Mats["trial_coin"]
	if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != ErrGachaFunds {
		t.Fatal(err)
	}
	if s.Mats["trial_coin"] != before || s.Tower.Bought[offer.ID] != 0 {
		t.Fatal("failed purchase spent assets")
	}
	s.Mats["trial_coin"] = offer.Price
	if s.Girls[id] == nil {
		s.Girls[id] = &GachaOwnedGirl{}
	}
	s.Girls[id].Shards = gachaMaxResource
	beforeState := *s.Girls[id]
	if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != ErrGachaCapacity {
		t.Fatal(err)
	}
	if s.Mats["trial_coin"] != offer.Price || s.Tower.Bought[offer.ID] != 0 || !reflect.DeepEqual(beforeState, *s.Girls[id]) {
		t.Fatal("capacity failure changed assets")
	}
}
