const assert = require('node:assert/strict');
const test = require('node:test');
const { game, market, sampleWeek, simulate, simulateWorld, weeklyGoldBudget } = require('../scripts/simulate-economy');
const cultivation = require('../backend/model/gacha_cultivation.json');

test('main token stamina prices allow a high doubled roll to repay its cost within a shared daily cap', () => {
  const maxRate = Math.max(...game.STAGES.map(stage => stage.tokenRange[1] / stage.cost));
  const energy = offer => (offer.resource === 'stamina' ? 1 : market.packs[offer.resource] || 0) * offer.amount;
  const supplies = market.offers.filter(item => item.shop === 'token' && energy(item));
  assert(supplies.length);
  for (const item of supplies) {
    assert(energy(item) * maxRate < item.price, item.id);
    assert(energy(item) * maxRate * 2 > item.price, 'do not retain the old no-payback claim after restoring main prices');
  }
  assert.equal(market.token_daily_limit,20);
  const dungeonRate = Math.max(...market.dungeon_coins.map((coins, index) => coins / market.dungeon_stamina[index]));
  for (const item of market.offers.filter(item => item.shop === 'dungeon' && energy(item))) assert(energy(item) * dungeonRate < item.price, item.id);
  for (const item of market.offers) {
    assert(Number.isSafeInteger(item.limit) && item.limit > 0);
    assert(Number.isSafeInteger(item.price) && item.price > 0);
    assert(Number.isSafeInteger(item.amount) && item.amount > 0);
  }
});

test('the ranked midgame plan retains activity tradeoffs with the restored gold-purchase cost', () => {
  const { full, noArena, noCaravan, noGuild, noExpedition, noFestival, holdSeat, staminaFirst, noSupplyPacks, treasureSquad, cooperativeGuild, maxTokenStamina } = simulate(512);
  for (const coverage of [full.goldCoverage, full.tokenCoverage]) assert(coverage[1] >= 98 && coverage[1] <= 104, String(coverage));
  assert(full.budgetFeasiblePct > 0 && full.budgetFeasiblePct < 100);
  assert(noArena.tokenCoverage[1] < 75 && noCaravan.goldCoverage[1] < 80);
  assert(noGuild.tokenCoverage[1] < full.tokenCoverage[1] && noExpedition.expeditionCoinsPerDay === 0);
  assert(noFestival.ticketsPerWeek < full.ticketsPerWeek && holdSeat.arenaCoinsPerDay < full.arenaCoinsPerDay);
  assert(holdSeat.ticketsPerWeek > noArena.ticketsPerWeek, 'keeping a seat still earns its daily settlement');
  assert(full.packStaminaPerDay > 0 && noSupplyPacks.packStaminaPerDay === 0 && staminaFirst.packStaminaPerDay > full.packStaminaPerDay);
  assert(full.oreTicketsPerDay > 1 && full.guildTokensPerDay > market.guild.token_amount && noGuild.guildTokensPerDay === 0);
  assert(treasureSquad.goldPerDay > full.goldPerDay && cooperativeGuild.guildTokensPerDay > full.guildTokensPerDay);
  assert(full.budgetFeasiblePct < full.onePolishDeferredPct);
  assert.equal(full.tokenShopPurchasesPerDay,0);
  assert.equal(maxTokenStamina.tokenShopPurchasesPerDay,20);
  assert.equal(maxTokenStamina.tokenShopSpentPerDay,400);
  assert.equal(maxTokenStamina.tokenShopStaminaPerDay,600);
});

test('week-long shard cohorts reflect chest refunds and a sharp top-20 cutoff without gifting a whole SSR', () => {
  const unranked = simulateWorld(24, 21), twentieth = simulateWorld(24, 20), winner = simulateWorld(45, 1);
  assert.equal(twentieth.meanShards - unranked.meanShards, twentieth.rankShards);
  assert.equal(unranked.rankShards, 0);
  assert.equal(unranked.pulls, 28);
  assert.equal(unranked.summonPct, 0);
  assert.equal(winner.rankShards, 80);
  assert.equal(winner.summonPct, 100, 'the first-place reward funds one manual synthesis');
  assert(winner.rankShards > twentieth.rankShards * 5);
});

test('token stamina purchases use one shared daily cap instead of three stock windows', () => {
  const supply = market.offers.find(item => item.id === 'stamina_supply');
  const normal = sampleWeek(64, {farm:'n1'}), bought = sampleWeek(64, {farm:'n1', tokenStamina:true});
  assert(bought.gold > normal.gold);
  assert.deepEqual(bought.tokenShopPurchasesByDay,Array(7).fill(20));
  assert.equal(bought.tokenShopSpent,7 * market.token_daily_limit * supply.price);
  assert.equal(bought.tokenShopStamina,7 * market.token_daily_limit * supply.amount);
  assert.equal(bought.tokenPlan - normal.tokenPlan - (bought.paidDraws - normal.paidDraws) * cultivation.artifacts.draw_token,bought.tokenShopSpent);
  assert.deepEqual(sampleWeek(64,{farm:'n1',tokenStamina:true,tokenStaminaPerDay:100}),bought,'extra restocks cannot add token-shop purchases');
});

test('gold top-ups cost 30 tokens per 150 gold and share purchases already spent on stamina', () => {
  const week={gold:0,goldPlan:150,tokens:10000,tokenPlan:2800,tokenShopPurchasesByDay:Array(7).fill(20)};
  assert.deepEqual(weeklyGoldBudget(week),{boxes:1,slots:0,cost:30,feasible:false});
  week.tokenShopPurchasesByDay[0]=19;
  assert.deepEqual(weeklyGoldBudget(week),{boxes:1,slots:1,cost:30,feasible:true});
  week.goldPlan=151;assert.equal(weeklyGoldBudget(week).feasible,false,'a second gold purchase needs a second remaining slot');
  assert.equal(weeklyGoldBudget(week).cost,60);
  week.goldPlan=150;week.tokens=2829;assert.equal(weeklyGoldBudget(week).feasible,false,'purchase slots do not replace the token cost');
  week.tokens=2830;assert.equal(weeklyGoldBudget(week).feasible,true);
});
