package model

import (
	_ "embed"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_voyage_shards.json
var gachaVoyageShardsJSON []byte

// Stage IDs are explicit: adding/reordering cards must never move a shard source.
func configureVoyageShardDrops(book *GachaVoyageCatalog) {
	var rules struct {
		Version int `json:"version"`
		Stages  map[string]struct {
			GirlID string `json:"girl_id"`
			Amount int    `json:"amount"`
		} `json:"stages"`
	}
	if err := common.Unmarshal(gachaVoyageShardsJSON, &rules); err != nil || rules.Version != 1 || len(rules.Stages) == 0 {
		panic("invalid fixed voyage shard catalog")
	}
	for id, drop := range rules.Stages {
		point, girl := book.Stages[id], gachaGirl(drop.GirlID)
		if point == nil || !gachaCardCanDropFromVoyage(girl) || drop.Amount < 1 || drop.Amount > 3 {
			panic("invalid fixed voyage shard source: " + id)
		}
		point.CardShardDrops = []GachaVoyagePrize{{Item: "shard:" + girl.ID, Amount: drop.Amount}}
		// Fold the former boss shard and random bonus into the published fixed
		// amount; never award the old boss item a second time.
		prizes := make([]GachaVoyagePrize, 0, len(point.Prize))
		for _, prize := range point.Prize {
			if !strings.HasPrefix(prize.Item, "shard:") {
				prizes = append(prizes, prize)
			}
		}
		point.Prize = prizes
		point.ShardR, point.ShardSR, point.ShardSSR = 0, 0, 0
	}
	for _, chapter := range book.Chapters {
		for _, mode := range []string{"hard", "nightmare"} {
			for _, id := range chapter.Routes[mode] {
				if len(book.Stages[id].CardShardDrops) != 1 {
					panic("missing fixed voyage shard source: " + id)
				}
			}
		}
	}
}
