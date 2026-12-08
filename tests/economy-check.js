const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { game, market, sampleWeek, simulate, simulateWorld, weeklyGoldBudget, adventureDay, captainPlan, generator,
  staminaSchedule, targetedMaterialPlan, auditAdvancedSources, breakthroughFarming, captainProgression } = require('../scripts/simulate-economy');
const cultivation = require('../backend/model/catalogs/gacha_cultivation.json');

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

test('higher IV gold and per-lock solvent costs are reflected in the level-40 budget and activity tradeoffs', () => {
  const { full, noArena, noCaravan, noGuild, noExpedition, noFestival, holdSeat, staminaFirst, noSupplyPacks, treasureSquad, cooperativeGuild, maxTokenStamina, noAdventure, partialAdventure } = simulate(512);
  assert(full.goldCoverage[1] >= 75 && full.goldCoverage[1] <= 85, String(full.goldCoverage));
  assert(full.tokenCoverage[1] >= 110 && full.tokenCoverage[1] <= 120, String(full.tokenCoverage));
  assert.equal(full.solventPlanPerDay,[1,2,3,3].reduce((n,locks)=>n+cultivation.individual.solvent+locks*cultivation.individual.solvent_per_lock,0));
  assert.equal(full.budgetFeasiblePct, 0, 'four daily locked rolls at the requested price need more gold than the old plan earns');
  assert(noArena.tokenCoverage[1] < full.tokenCoverage[1] && noCaravan.goldCoverage[1] < full.goldCoverage[1]);
  assert(noGuild.tokenCoverage[1] < full.tokenCoverage[1] && noExpedition.expeditionCoinsPerDay === 0);
  assert(noFestival.ticketsPerWeek < full.ticketsPerWeek && holdSeat.arenaCoinsPerDay < full.arenaCoinsPerDay);
  assert(holdSeat.ticketsPerWeek > noArena.ticketsPerWeek, 'keeping a seat still earns its daily settlement');
  assert(full.packStaminaPerDay > 0 && noSupplyPacks.packStaminaPerDay === 0 && staminaFirst.packStaminaPerDay > full.packStaminaPerDay);
  assert(full.oreTicketsPerDay > 1 && full.guildTokensPerDay > market.guild.token_amount && noGuild.guildTokensPerDay === 0);
  assert(treasureSquad.goldPerDay > full.goldPerDay && cooperativeGuild.guildTokensPerDay > full.guildTokensPerDay);
  assert.equal(full.adventureTokensPerDay, 30);
  assert.equal(full.adventureShardsPerDay, 48);
  assert(full.adventureCoinsPerDay >= 895 && full.adventureCoinsPerDay <= 905);
  assert(full.adventureGoldPerDay >= 1495 && full.adventureGoldPerDay <= 1505);
  assert.equal(full.dailyPoints, 175);
  assert.equal(full.dailyChestTokens, 80);
  assert.equal(noAdventure.dailyPoints, 160);
  assert.equal(noAdventure.adventureCoinsPerDay, 0);
  assert.equal(partialAdventure.adventureTokensPerDay, 1);
  assert(partialAdventure.adventureCoinsPerDay > 0 && partialAdventure.adventureCoinsPerDay < full.adventureCoinsPerDay);
  assert.equal(full.tokenShopPurchasesPerDay,0);
  assert.equal(maxTokenStamina.tokenShopPurchasesPerDay,20);
  assert.equal(maxTokenStamina.tokenShopSpentPerDay,400);
  assert.equal(maxTokenStamina.tokenShopStaminaPerDay,600);
});

test('arena tickets add optional challenges while consuming coins and respecting restock limits', () => {
  const ticket = market.offers.find(item => item.id === 'arena_challenge_ticket');
  assert.equal(ticket.shop, 'arena');
  assert.equal(ticket.resource, 'arena_challenge_ticket');
  assert.equal(ticket.amount, 1);
  assert.equal(ticket.limit, 2);
  assert.equal(ticket.price, 40);
  assert(ticket.price > Math.max(market.challenge_win, market.challenge_loss),
    'even every win cannot buy back its own ticket');
  const normal = sampleWeek(47), extra = sampleWeek(47, {arenaTicketChallenges:2});
  assert.equal(normal.arenaTicketsUsed, 0);
  assert.equal(extra.arenaTicketsUsed, 14);
  assert.deepEqual(extra.arenaTicketsUsedByDay, Array(7).fill(2));
  assert.equal(extra.arenaTicketCoinsSpent, 14 * 40);
  assert(extra.arenaTicketRewards >= 14 * market.challenge_loss && extra.arenaTicketRewards <= 14 * market.challenge_win);
  assert(extra.arenaCoins - extra.arenaTicketCoinsSpent < normal.arenaCoins);
  assert.equal(extra.limitedTickets, normal.limitedTickets, 'extra challenges cannot mint world summon tickets');
  const max = sampleWeek(47, {arenaTicketChallenges:100});
  assert(max.arenaTicketsUsedByDay.every(count => count <= 6));
  assert.equal(sampleWeek(47, {challenges:false, arenaTicketChallenges:2}).arenaTicketsUsed, 0);
});

test('adventure grants and task tiers count only the activities in the plan', () => {
  const zero = adventureDay(generator(1), 0, 2), full = adventureDay(generator(1));
  assert.deepEqual(zero, {});
  assert.equal(full.token, 30);
  assert(full.gold >= 1440 && full.gold <= 1560);
  assert(full.adventure_coin >= 840 && full.adventure_coin <= 960);
  assert.equal(Object.entries(full).filter(([key]) => key.startsWith('shard:')).reduce((sum, [, count]) => sum + count, 0), 48);
  const all = sampleWeek(19), absent = sampleWeek(19, {adventureIslands:0});
  assert.equal(all.gold - absent.gold, all.adventureGold + 7 * 30, 'include the island grants and earned adventure task, without changing unrelated random rolls');
  assert.equal(all.tokens - absent.tokens, 7 * 30);
  const basic = captainPlan({challenges:false,festival:false,adventureIslands:0,skippedTasks:['relic']});
  assert.equal(basic.points, 120);
  assert.equal(basic.chest('token'), 40);
  const extra = captainPlan({challenges:false,festival:false,adventureIslands:1});
  assert.equal(extra.points, 145);
  assert.equal(extra.chest('token'), 58);
});

test('production 60–80 sweeps retain gold and token gaps while equipment remains farmable', { skip: !process.env.GACHA_VOYAGE_CATALOG }, () => {
  const voyage = JSON.parse(fs.readFileSync(process.env.GACHA_VOYAGE_CATALOG, 'utf8'));
  const scenarios = Object.fromEntries([60,65,70,75,80].map(level => [`level${level}`, {skill:level,voyageLevel:level,voyage}]));
  const results = simulate(128, {}, scenarios);
  for (const [name, result] of Object.entries(results)) {
    // The current plan includes five gold summons daily; gold has a larger gap
    // than tokens. Preserve separate bounded budgets rather than changing payouts.
    assert(result.goldCoverage[1] >= 55 && result.goldCoverage[1] <= 85, `${name}/gold: ${result.goldCoverage}`);
    assert(result.tokenCoverage[1] >= 70 && result.tokenCoverage[1] <= 95, `${name}/token: ${result.tokenCoverage}`);
    assert.equal(result.budgetFeasiblePct, 0, `${name} cannot fund the full plan even by buying gold with tokens`);
    // Arena-funded stamina may leave spare equipment materials. Their surplus
    // cannot pay the separate gold/token deficit, and can fund another roster.
    // Check useful recurring supply instead of requiring every resource to lack.
    for (const item of ['gear_plate', 'gear_thread']) {
      assert(result.materialPlanPerDay[item] > 0, `${name}/${item} has an actual equipment demand`);
      assert(Number.isFinite(result.materialCoverage[item]) && result.materialCoverage[item] >= 60,
        `${name}/${item} recurring supply ${result.materialCoverage[item]}`);
      assert(Object.entries(result.voyageRunsPerDay).some(([id, runs]) => {
        const point = voyage.stages[id];
        return runs > 0 && point.kind === 'story' && !point.daily_limit &&
          point.captain_min <= Number(name.slice(5)) &&
          point.sweep_prize.some(prize => prize.item === item && prize.amount > 0);
      }), `${name}/${item} needs an unlocked unlimited ordinary source in the played plan`);
    }
    assert.equal(result.dailyPoints,175);
    assert.equal(result.adventureTokensPerDay,30);
    assert(result.staminaUnspentPerDay >= 0 && result.staminaUnspentPerDay < 5);
    for (const [id, runs] of Object.entries(result.voyageRunsPerDay)) if (voyage.stages[id].daily_limit) assert(runs <= voyage.stages[id].daily_limit, id);
  }
});

test('90–150 budgets use valid equipment costs and count every actual sweep without exceeding caps', { skip: !process.env.GACHA_VOYAGE_CATALOG }, () => {
  const voyage = JSON.parse(fs.readFileSync(process.env.GACHA_VOYAGE_CATALOG, 'utf8'));
  const levels = [90,110,130,150];
  const results = simulate(64, {}, Object.fromEntries(levels.map(level => [`level${level}`, {skill:level,voyageLevel:level,voyage}])));
  for (const [name, result] of Object.entries(results)) {
    assert(result.materialPlanPerDay.gear_plate > 0, name);
    assert(Number.isFinite(result.materialCoverage.gear_plate), name);
    assert(result.goldCoverage.every(Number.isFinite), name);
    assert(result.tokenCoverage.every(Number.isFinite), name);
    assert(result.captainXPPerDay > result.staminaSpentPerDay, name);
    assert(result.staminaUnspentPerDay >= 0 && result.staminaUnspentPerDay < 5, name);
    const consumed = Object.entries(result.voyageRunsPerDay).reduce((sum, [id, runs]) => {
      const point = voyage.stages[id];
      if (point.daily_limit) assert(runs <= point.daily_limit, `${name}/${id}`);
      return sum + runs * point.cost;
    }, 0);
    assert(consumed <= result.staminaSpentPerDay + 1, `${name} exported sweeps cannot spend more than the full activity budget`);
  }
});

test('five colored breakthroughs have reachable ordinary sources and six-card farming leaves a daily choice', { skip: !process.env.GACHA_VOYAGE_CATALOG }, () => {
  const voyage = JSON.parse(fs.readFileSync(process.env.GACHA_VOYAGE_CATALOG, 'utf8'));
  const result = breakthroughFarming(voyage);
  assert.deepEqual(result.tiers.map(tier => tier.level), [70,90,110,130,150]);
  assert.deepEqual(result.tiers.map(tier => tier.color), ['blue','purple','gold','orange','red']);
  assert.equal(result.cards, 6);
  assert.equal(result.sourceAudit.materials, 20);
  assert.equal(result.sourceAudit.prerequisitesAcyclic, true);
  assert.equal(result.schedule.total, 384);
  assert.equal(result.reserve.resources, 177);
  assert(result.budgets.routine.usable < result.budgets.focus.usable);
  assert.deepEqual(result.tiers.map(tier => tier.milestones[0].repeatableOnly.stamina), [900,1200,1500,1800,2100]);
  assert.deepEqual(result.tiers.map(tier => tier.baseCost.gold), [21960,25200,28440,31680,34920]);
  for (const tier of result.tiers) {
    assert.equal(Object.keys(tier.demand).length, 4);
    for (const milestone of tier.milestones) {
      const ordinary = milestone.repeatableOnly, withChests = milestone.withCurrentChapterChests;
      assert(ordinary.stamina >= withChests.stamina);
      assert(withChests.stamina > 0, 'one chapter must not pay for all six cards');
      assert(ordinary.days.routine.completedDay > 1, `tier ${tier.level} is not a zero-to-six daily giveaway`);
      assert(ordinary.days.routine.completedDay >= ordinary.days.focus.completedDay);
      assert.equal(ordinary.routes.length, 3, 'the shared core/sigil route is charged once');
      for (const id of Object.keys(tier.demand)) {
        assert.equal(tier.demand[id], tier.perCard[id] * 6);
        assert.equal(withChests.balance[id], withChests.earned[id] + withChests.credits[id] - tier.demand[id]);
        assert(withChests.balance[id] >= 0);
      }
      for (const route of ordinary.routes) assert(route.level <= milestone.level, `${route.id} cannot come from a future chapter`);
    }
    if (tier.milestones.length > 1) assert(tier.milestones[1].repeatableOnly.stamina < tier.milestones[0].repeatableOnly.stamina);
  }
  const noBlue = structuredClone(voyage);
  for (const point of Object.values(noBlue.stages)) point.sweep_prize = point.sweep_prize?.filter(prize => prize.item !== 'break_blue_core');
  assert.throws(() => targetedMaterialPlan(noBlue, 70, {break_blue_core:72}), /No unlocked repeatable source/);
  assert.throws(() => auditAdvancedSources(noBlue), /not available at its own level gate/);
  const cycle = structuredClone(voyage);
  cycle.stages.v7s1.requires = ['v7s1'];
  assert.throws(() => auditAdvancedSources(cycle), /prerequisite cycle/);
  cycle.stages.v7s1.requires = ['v23s1'];
  assert.throws(() => auditAdvancedSources(cycle), /unavailable prerequisite/);
});

test('captain progression retains published costs across level 75 and actual consumed stamina', () => {
  const schedule = staminaSchedule(), report = captainProgression();
  assert.equal(schedule.natural, 264);
  assert.equal(schedule.meals, 90);
  assert.equal(schedule.dailyPack, 30);
  assert.equal(report.taskXP, 160);
  assert.equal(report.baselineXPPerDay, 544);
  assert.equal(report.multiplierFromLevel, 75);
  assert.equal(report.multiplier, 1);
  assert.equal(report.intervals.find(interval => interval.from === 70).xp, 3700);
  assert.equal(report.intervals.find(interval => interval.from === 75).xp, 3950);
  assert.equal(report.intervals.at(-1).to, 150);
  assert.equal(report.totals.find(total => total.from === 75).xp, 85500);
  assert.equal(report.totals.find(total => total.from === 70).xp, 89200);
  const normal = sampleWeek(37), bought = sampleWeek(37, {tokenStamina:true});
  for (const week of [normal, bought]) {
    assert.equal(week.staminaSpent, 7 * schedule.total + week.packStamina + week.tokenShopStamina - week.staminaUnspent);
    assert.equal(week.captainXP, week.staminaSpent + 7 * report.taskXP);
  }
});

test('world cohorts require 51 points before applying the top-20 ranking rewards', () => {
  const unranked = simulateWorld(24, 21), lowScore = simulateWorld(24, 1);
  const below = simulateWorld(41, 1), eligible = simulateWorld(42, 21);
  const twentieth = simulateWorld(42, 20), winner = simulateWorld(45, 1);
  assert.equal(lowScore.meanShards, unranked.meanShards, 'a projected first place cannot award rank shards below 51 points');
  assert.equal(lowScore.rankShards, 0);
  assert.equal(below.pulls, 49);
  assert.equal(below.rankEligible, false);
  assert.equal(below.rankShards, 0);
  assert.equal(eligible.pulls, 54, 'claiming the 50-point personal chest adds four pulls');
  assert.equal(eligible.rankEligible, true);
  assert.equal(eligible.rankMinPoints, 51);
  assert(Math.abs(twentieth.meanShards - eligible.meanShards - twentieth.rankShards) < 1e-9);
  assert.equal(twentieth.rankShards, 6);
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
