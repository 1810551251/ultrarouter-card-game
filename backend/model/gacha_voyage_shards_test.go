package model

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGachaFixedVoyageShards(t *testing.T) {
	covered := map[string]bool{}
	for id, point := range gachaVoyage.Stages {
		if len(point.CardShardDrops) == 0 {
			continue
		}
		t.Run(id, func(t *testing.T) {
			require.Len(t, point.CardShardDrops, 1)
			drop := point.CardShardDrops[0]
			girl, whole := voyageCardPrize(drop.Item)
			require.False(t, whole)
			require.True(t, gachaCardCanDropFromVoyage(girl))
			covered[girl.ID] = true
			require.Zero(t, point.ShardR+point.ShardSR+point.ShardSSR)
			for _, prize := range point.Prize {
				require.NotEqual(t, drop.Item, prize.Item)
			}
			state := newGachaState(time.Now())
			before, valid := gachaIssuedResource(state, drop.Item)
			require.True(t, valid)
			for _, count := range []int{1, 3, 1} {
				drops, err := awardGachaVoyageCardShards(state, point, count)
				require.NoError(t, err)
				require.Equal(t, []string{fmt.Sprintf("%s碎片 ×%d", girl.Name, drop.Amount*count)}, drops)
				before += drop.Amount * count
				actual, _ := gachaIssuedResource(state, drop.Item)
				require.Equal(t, before, actual)
			}
		})
	}
	for _, girl := range gachaCatalog.Girls {
		if gachaCardCanDropFromVoyage(&girl) {
			require.True(t, covered[girl.ID], girl.ID)
		}
	}
}

func TestGachaFixedVoyageShardFailureDoesNotGrant(t *testing.T) {
	point := gachaVoyage.Stages["v1h1"]
	state := newGachaState(time.Now())
	drop := point.CardShardDrops[0]
	for _, count := range []int{-1, 0, 4} {
		before, _ := gachaIssuedResource(state, drop.Item)
		_, err := awardGachaVoyageCardShards(state, point, count)
		require.Error(t, err)
		after, _ := gachaIssuedResource(state, drop.Item)
		require.Equal(t, before, after)
	}
	setGachaMailResource(state, drop.Item, gachaMaxResource-1)
	_, err := awardGachaVoyageCardShards(state, point, 3)
	require.ErrorIs(t, err, ErrGachaCapacity)
	actual, _ := gachaIssuedResource(state, drop.Item)
	require.Equal(t, gachaMaxResource-1, actual)
	for _, girl := range []string{"xs040", "xs030"} {
		_, err = awardGachaVoyageCardShards(state, &GachaVoyagePoint{CardShardDrops: []GachaVoyagePrize{{Item: "shard:" + girl, Amount: 1}}}, 1)
		require.ErrorIs(t, err, ErrGachaCardSource)
	}
	result := &GachaFinishResult{Win: false}
	require.NoError(t, settleGachaVoyagePoint(state, point, &GachaRunSnapshot{}, &GachaBattleReport{Win: false}, result))
	require.Empty(t, result.Drops)
}
