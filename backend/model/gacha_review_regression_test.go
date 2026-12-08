package model

import (
 "testing"
 "slices"
 "github.com/stretchr/testify/require"
)

func TestReviewRaritySourcesAndDungeonRewards(t *testing.T) {
 for _, id := range []string{"xs062", "xs063", "xs088", "xs089", "xs097"} {
  require.Equal(t,"B",gachaGirl(id).Rarity)
 }
 for _, rarity := range []string{"B","A","R","S","SR","SSR"} {
  require.Positive(t,gachaCatalog.Rarity[rarity].ShardToUnlock)
  require.NotEmpty(t,gachaCatalog.MatByRarity[rarity])
  require.Positive(t,gachaCatalog.MatStarCost[rarity])
  require.Positive(t,gachaCultivation.Shards.PerOre[rarity])
  require.Positive(t,gachaCardExchange.StoneYield[rarity])
 }
 for _, g := range gachaCatalog.Girls {
  if g.Rarity=="SR" || g.Rarity=="SSR" {
   require.False(t,gachaCardHasSource(&g,"summon") && gachaCardCanDropFromVoyage(&g),g.ID)
  }
 }
 for _, level := range []int{10,60,100} {
  pool:=gachaVoyageCardShardCandidates(&GachaVoyagePoint{CardShardRarities:voyageCardShardRarities(level)})
  require.NotEmpty(t,pool)
  require.True(t,slices.ContainsFunc(pool,func(g *GachaGirl)bool{return g.Rarity=="B"}))
  require.Equal(t,level>=60,slices.ContainsFunc(pool,func(g *GachaGirl)bool{return g.Rarity=="SR"}))
  require.Equal(t,level>=100,slices.ContainsFunc(pool,func(g *GachaGirl)bool{return g.Rarity=="SSR"}))
 }
}

func TestReviewCurioHigherQualityImprovesEachExistingLine(t *testing.T) {
 for _, rank:=range []int{1,15,30,45,60} {
  for _, level:=range []int{1,50,100,150} {
   previous:=gachaGemBonus{}
   for _, quality:=range []string{"purple","gold","orange","red","stellar","galaxy","apocalypse"} {
    item:=curioTestItem(t,"06",quality);item.Level=level;item.Rank=rank
    _,bonus:=curioBonuses(item)
    for _,key:=range gachaCurios.Templates["06"].Directed { if value:=previous[key]; value>0 { require.Greater(t,bonus[key],value,"%s %s level=%d rank=%d",quality,key,level,rank) } }
    previous=bonus
   }
  }
 }
}
