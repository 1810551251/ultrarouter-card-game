const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const rules = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'backend', 'model', 'catalogs', `gacha_${name}.json`), 'utf8'));
const game = rules('catalog'), training = rules('training'), captain = rules('captain'), market = rules('market');
const cultivation = rules('cultivation'), festival = rules('festival'), adventure = rules('adventure'), payouts = game.ACTIVITY_PAYOUTS;
const worldBook = rules('world'), world = worldBook.editions[worldBook.edition];
const equipment = rules('equipment');
const stages = Object.fromEntries(game.STAGES.map(stage => [stage.id, stage]));
const offers = Object.fromEntries(market.offers.map(item => [item.id, item]));
const offer = id => offers[id];
const profiles = {
  full: {}, holdSeat: { challenges: false }, noArena: { challenges: false, rank: 0 },
  noCaravan: { caravan: false }, noFestival: { festival: false }, noGuild: { guild: false },
  noExpedition: { expedition: false }, topThree: { rank: 3, skill: 47, locks: [1, 2, 3, 4] },
  noSupplyPacks: { packs: false }, staminaFirst: { gearShopping: false },
  twoExtraArena: { arenaTicketChallenges: 2 },
  treasureSquad: { goldBonus: 0.30 }, cooperativeGuild: { collective: true },
  maxTokenStamina: { tokenStamina: true, farm: 'n1' },
  noAdventure: { adventureIslands: 0 }, partialAdventure: { adventureIslands: 6, adventureRounds: 1 },
  basicDaily: { skippedTasks: ['ladder', 'festival', 'adventure', 'relic'], adventureIslands: 0, challenges: false, festival: false },
  level60: { skill: 60 }, level70: { skill: 70 }, level80: { skill: 80 },
};

function generator(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// Shared reward data is consumed by the server and this model. First-clear
// chapter chests are deliberately excluded from repeatable daily income.
function adventureDay(random, islands = 15, rounds = 2) {
  if (!Number.isInteger(islands) || islands < 0 || islands > 15 || !Number.isInteger(rounds) || rounds < 1 || rounds > 2) throw new Error('Invalid adventure plan');
  const rewards = {}, r = adventure.rewards;
  const add = (id, count) => { rewards[id] = (rewards[id] || 0) + count; };
  for (let round = 0; round < rounds; round++) for (let island = 1; island <= islands; island++) {
    const roll = Math.floor(random() * r.random_range);
    add('adventure_coin', r.coin_base + r.coin_per_island * island + roll);
    add('gold', r.gold_base + r.gold_per_island * island + roll);
    add('token', Math.floor((island - 1) / r.token_every));
    const material = adventure.materials[Math.floor(random() * adventure.materials.length)];
    add(material, 1 + Math.floor((island - 1) / (material === 'field_notes' ? r.book_every : r.material_every)));
    const milestone = adventure.shards[island];
    if (milestone) add(`shard:${milestone.cards[Math.floor(random() * milestone.cards.length)]}`, milestone.amount);
  }
  return rewards;
}

function captainPlan(policy) {
  const tasks = captain.tasks.filter(task => !policy.skippedTasks?.includes(task.id) && !(task.id === 'ladder' && !policy.challenges || task.id === 'festival' && !policy.festival || task.id === 'adventure' && !policy.adventureIslands));
  const points = tasks.reduce((total, task) => total + task.points, 0);
  const chests = captain.chests.filter(chest => chest.points <= points).map(chest => chest.resources);
  const chest = key => chests.reduce((sum, resources) => sum + (resources[key] || 0), 0);
  return { tasks, points, chest };
}

function staminaSchedule(chestPacks = 1) {
  const loginMinutes = [12 * 60, 5 * 60, 7 * 60], cap = 120;
  const natural = loginMinutes.reduce((sum, minutes) => sum + Math.min(cap, Math.floor(minutes / game.STAMINA_REGEN_MIN)), 0);
  const meals = captain.supplies.reduce((sum, meal) => sum + meal.stamina, 0);
  const dailyPack = chestPacks * market.packs.stamina_pack_30;
  return { loginMinutes, cap, natural, meals, dailyPack, total: natural + meals + dailyPack };
}

function sampleWeek(seed, options = {}, prices = {}) {
  const policy = { challenges: true, rank: 50, festival: true, caravan: true, expedition: true, guild: true,
    skill: 40, locks: [1, 2, 3, 3], packs: true, gearShopping: true, goldBonus: 0, collective: false, adventureIslands: 15, adventureRounds: 2, ...options };
  const random = generator(seed), adventureRandom = generator(seed ^ 0x51ad7e), arenaTicketRandom = generator(seed ^ 0x71c4e7), roll = ([low, high]) => low + Math.floor(random() * (high - low + 1));
  const rank = policy.rank && market.ladder_rewards.find(tier => !tier.max_rank || policy.rank <= tier.max_rank);
  const { tasks: taskReward, points, chest } = captainPlan(policy);
  const dailyStamina = staminaSchedule(chest('stamina_pack_30')).total;
  const output = { gold: 0, tokens: 0, goldPlan: 0, tokenPlan: 0, limitedTickets: 0, arenaCoins: 0, expeditionCoins: 0, dungeonCoins: 0,
    stamps: 0, guildTokens: 0, packStamina: 0, oreTickets: 0, paidDraws: 0,
    dailyPoints: points, dailyChestTokens: chest('token'), adventureCoins: 0, adventureGold: 0, adventureTokens: 0, adventureShards: 0, adventureMaterials: {},
    tokenShopPurchasesByDay: [], tokenShopStamina: 0, tokenShopSpent: 0,
    arenaTicketCoinsSpent: 0, arenaTicketRewards: 0, arenaTicketsUsed: 0, arenaTicketsUsedByDay: [],
    materials: {}, materialPlan: {}, voyageRuns: {}, staminaUnspent: 0, solventPlan: 0, solventShortage: 0 };
  const material = (id, amount) => { if (id !== 'gold' && id !== 'token') output.materials[id] = (output.materials[id] || 0) + amount; };
  const activeSkill = policy.voyage ? policy.skill - 3 + roll([-2, 2]) : policy.skill + roll([-2, 2]);
  let nextFloor = 1, doubles = 1, ore = 0, guildCoins = 0, solvent = 0, boughtLens = false, boughtLog = false;
  const wallets = { arena: 0, dungeon: 0, expedition: 0 };
  const tickets = { gem_ticket: 0, chip_ticket: 0 };
  for (let day = 0; day < 7; day++) {
    const earned = { gold: taskReward.reduce((sum, task) => sum + task.gold, 0), tokens: chest('token') + (rank?.token || 0) };
    for (const rewards of [rank?.materials || {}, ...captain.chests.filter(c => c.points <= points).map(c => c.resources)]) for (const [id, amount] of Object.entries(rewards)) material(id, amount);
    const islands = adventureDay(adventureRandom, policy.adventureIslands, policy.adventureRounds);
    earned.gold += islands.gold || 0;
    earned.tokens += islands.token || 0;
    ore += (islands.forge_ore || 0) + chest('forge_ore');
    output.adventureCoins += islands.adventure_coin || 0;
    output.adventureGold += islands.gold || 0;
    output.adventureTokens += islands.token || 0;
    for (const [id, amount] of Object.entries(islands)) {
      material(id, amount);
      if (id.startsWith('shard:')) output.adventureShards += amount;
      else if (adventure.materials.includes(id)) output.adventureMaterials[id] = (output.adventureMaterials[id] || 0) + amount;
    }
    const usedStock = {};
    const buy = (id, quantity) => {
      const item = offer(id), used = usedStock[id] || 0;
      const count = Math.min(quantity, 3 * item.limit - used, Math.floor(wallets[item.shop] / item.price));
      wallets[item.shop] -= count * item.price;
      usedStock[id] = used + count;
      material(item.resource, count * item.amount);
      return count * item.amount;
    };
    output.limitedTickets += chest('limited_ticket') + (rank?.limited_ticket || 0);
    let arenaToday = rank?.arena_coin || 0;
    if (policy.challenges) for (let fight = 0; fight < 5; fight++) arenaToday += random() < 0.55 ? market.challenge_win : market.challenge_loss;
    output.arenaCoins += arenaToday;
    wallets.arena += arenaToday;
    let extraChallenges = 0;
    if (policy.challenges && policy.arenaTicketChallenges > 0) {
      const ticket = offer('arena_challenge_ticket');
      // Three free restock windows per planned day. Paid refreshes are not
      // assumed, and a ticket is bought only after the five free challenges.
      for (let extra = 0; extra < Math.min(3 * ticket.limit, Math.floor(policy.arenaTicketChallenges)); extra++) {
        if (buy(ticket.id, 1) !== 1) break;
        material(ticket.resource, -1);
        const reward = arenaTicketRandom() < 0.55 ? market.challenge_win : market.challenge_loss;
        output.arenaTicketCoinsSpent += ticket.price;
        output.arenaTicketRewards += reward;
        output.arenaCoins += reward;
        wallets.arena += reward;
        extraChallenges++;
      }
    }
    output.arenaTicketsUsed += extraChallenges;
    output.arenaTicketsUsedByDay.push(extraChallenges);
    let energy = dailyStamina;
    let tokenPurchases = 0;
    if (policy.tokenStamina) {
      const supply = offer('stamina_supply');
      tokenPurchases = Math.min(market.token_daily_limit, Math.max(0, Math.floor(policy.tokenStaminaPerDay ?? market.token_daily_limit)));
      // Purchases are spread between runs so each immediate refill fits the stamina cap.
      energy += tokenPurchases * supply.amount;
      output.tokenPlan += tokenPurchases * supply.price;
      output.tokenShopStamina += tokenPurchases * supply.amount;
      output.tokenShopSpent += tokenPurchases * supply.price;
    }
    output.tokenShopPurchasesByDay.push(tokenPurchases);
    if (policy.guild) {
      energy -= 20;
      const guild = market.guild;
      guildCoins += guild.checkin + guild.sortie + guild.training + guild.contribution + 2 * guild.raid + (policy.challenges ? guild.arena : 0);
      material('training_ink', 2 * guild.raid_ink);
      output.goldPlan += 45; // Daily timber contribution pays the production recipe.
      if (policy.collective) {
        if (day === 2) { guildCoins += 150; material('training_ink', 20); material('training_manual', 6); }
        if (day === 4) { guildCoins += 250; ore += 20; material('forge_ore', 20); material('break_seal', 4); }
        if (day === 6) {
          guildCoins += 400; earned.gold += 100 + 180 + 300; ore += 2 + 4 + 8;
          material('forge_ore', 14); material('expedition_atlas', 8); material('weapon_core', 3);
        }
      }
      const units = Math.min(3 * guild.token_limit, Math.floor(guildCoins / guild.token_price));
      guildCoins -= units * guild.token_price;
      earned.tokens += units * guild.token_amount;
      output.guildTokens += units * guild.token_amount;
    }
    const voyageToday = {};
    for (const [index, price] of market.dungeon_stamina.entries()) {
      if (index === 3 && !policy.caravan) continue;
      energy -= 3 * price;
      output.dungeonCoins += market.dungeon_coins[index] * 3;
      wallets.dungeon += market.dungeon_coins[index] * 3;
      if (index === 3) earned.gold += 3 * payouts.caravan_gold;
      if (policy.voyage) {
        const point = policy.voyage.stages[policy.voyage.resources[index]];
        if (!point || point.cost !== price || point.daily_limit !== 3) throw new Error('Resource dungeon rules changed');
        for (const prize of point.sweep_prize) material(prize.item, 3 * prize.amount);
        output.voyageRuns[point.id] = (output.voyageRuns[point.id] || 0) + 3;
        voyageToday[point.id] = 3;
      }
    }
    if (policy.expedition) {
      const floors = day < 3 ? 2 : 1;
      for (let battle = 0; battle < floors; battle++, nextFloor++) {
        energy -= 12 + nextFloor;
        earned.gold += Math.ceil((roll(payouts.expedition_gold) + nextFloor * payouts.expedition_gold_step) * 1.25);
        const multiplier = doubles > 0 ? 2 : 1;
        if (multiplier === 2) doubles--;
        earned.tokens += multiplier * Math.ceil((roll(payouts.expedition_tokens) + nextFloor * payouts.expedition_token_step) * 1.25);
        const expeditionCoins = market.expedition_base + nextFloor * market.expedition_per_floor;
        output.expeditionCoins += expeditionCoins;
        wallets.expedition += expeditionCoins;
      }
    }
    if (day === 4) { energy -= 20; earned.gold += payouts.boss_gold; }
    if (day >= 5) { energy -= 14; if (day === 6) earned.gold += payouts.dual_gold; }
    const events = policy.festival ? festival.slice(2*day, 2*day+2) : [];
    const previousStamps = output.stamps;
    output.stamps += events.length;
    const prizes = events.map(event => event.reward);
    for (const [mark, award] of Object.entries(payouts.festival_album)) if (previousStamps < +mark && +mark <= output.stamps) prizes.push(award);
    for (const award of prizes) {
      for (const [id, amount] of Object.entries(award)) material(id, amount);
      output.limitedTickets += award.limited_ticket || 0;
      ore += award.forge_ore || 0;
      solvent += award.iv_solvent || 0;
      for (const key of Object.keys(tickets)) tickets[key] += award[key] || 0;
    }
    ore += 3 * 7;
    solvent += 3;
    const solventDemand = policy.locks.reduce((total,locks)=>total+cultivation.individual.solvent+locks*(cultivation.individual.solvent_per_lock||0),0);
    if (solvent < solventDemand) solvent += buy('dungeon_wash', Math.ceil((solventDemand - solvent) / offer('dungeon_wash').amount));
    output.solventPlan += solventDemand;
    output.solventShortage += Math.max(0,solventDemand-solvent);
    solvent = Math.max(0,solvent-solventDemand);
    if (policy.gearShopping) {
      buy('arena_effort', 1);
      buy('arena_stone_green', 1);
      if (!boughtLens) boughtLens = buy('arena_lens', 1) > 0;
      buy('dungeon_book', 1);
      if (!boughtLog) boughtLog = buy('expedition_log', 1) > 0;
      if (day === 0 || day === 4) buy('expedition_stone', 1);
    }
    tickets.gem_ticket += buy('dungeon_ticket', 1);
    if (policy.packs) for (const id of ['arena_pack_120', 'arena_pack_60', 'arena_pack_30', 'dungeon_pack', 'expedition_pack']) {
      if (policy.gearShopping && (offer(id).shop === 'arena' && !boughtLens || offer(id).shop === 'expedition' && !boughtLog)) continue;
      const extra = buy(id, Infinity) * market.packs[offer(id).resource];
      energy += extra;
      output.packStamina += extra;
    }
    if (policy.voyage) {
      const chapter = policy.voyage.chapters.find(chapter => policy.voyage.stages[chapter.routes.story[0]].captain_min === policy.voyageLevel);
      if (!chapter) throw new Error(`Missing voyage chapter ${policy.voyageLevel}`);
      const sweep = id => {
        const point = policy.voyage.stages[id];
        if (!point.sweep_prize?.length || energy < point.cost) return false;
        const dailyUsed = voyageToday[id] || 0;
        if (point.daily_limit && dailyUsed >= point.daily_limit) throw new Error('Daily sweep cap exceeded');
        energy -= point.cost;
        voyageToday[id] = dailyUsed + 1;
        output.voyageRuns[id] = (output.voyageRuns[id] || 0) + 1;
        for (const { item, amount } of point.sweep_prize) {
          if (item === 'gold') earned.gold += amount;
          else if (item === 'token') earned.tokens += amount;
          else material(item, amount);
          if (item === 'forge_ore') ore += amount;
        }
        return true;
      };
      // Reserve one manual rift for the relic task. The remaining activity
      // stamina is shared by capped shards and targeted, fixed-reward sweeps.
      energy -= stages.r1.cost;
      earned.gold += Math.round(roll(stages.r1.gold) * (1 + policy.goldBonus));
      earned.tokens += roll(stages.r1.tokenRange);
      for (const dropRules of [training.drops.rift, training.experience.drops.rift, equipment.drops.rift]) for (const [id, amount] of Object.entries(dropRules)) material(id, amount);
      const riftOre = 1 + Math.floor(stages.r1.cost / 6);
      ore += riftOre; material('forge_ore', riftOre); material(stages.r1.matKey, roll(stages.r1.mat));
      tickets.chip_ticket++;
      for (const mode of ['hard', 'nightmare']) for (let count = 0; count < 3; count++) sweep(chapter.routes[mode].at(-1));
      const targets = [0, 0, 0, 1, 1];
      let node = 0;
      while (sweep(chapter.routes.story[targets[node++ % targets.length]])) {}
    } else for (const farm of [stages[policy.farm || 'r1'], stages.s1]) {
      const attempts = Math.floor(energy / farm.cost);
      energy %= farm.cost;
      for (let attempt = 0; attempt < attempts; attempt++) {
        const boost = doubles > 0 && (!policy.expedition || nextFloor > 10);
        if (boost) doubles--;
        if (random() >= 0.97) continue;
        earned.gold += Math.round(roll(farm.gold) * (1 + policy.goldBonus));
        earned.tokens += roll(farm.tokenRange) * (boost ? 2 : 1);
        if (random() < 0.08) doubles++;
        ore += 1 + Math.floor(farm.cost / 6);
        if (farm.relicTier > 0) tickets.chip_ticket++;
        else if (farm.hasBoss) tickets.gem_ticket++;
      }
    }
    output.staminaUnspent += energy;
    let paidDraws = 0;
    for (const key of Object.keys(tickets)) {
      tickets[key] += 3 + chest(key);
      const fromOre = Math.min(Math.max(0, 9 - tickets[key]), Math.floor(ore / cultivation.artifacts.ticket_ore));
      ore -= fromOre * cultivation.artifacts.ticket_ore;
      tickets[key] += fromOre;
      output.oreTickets += fromOre;
      output.materialPlan.forge_ore = (output.materialPlan.forge_ore || 0) + fromOre * cultivation.artifacts.ticket_ore;
      const used = Math.min(9, tickets[key]); tickets[key] -= used;
      paidDraws += 9 - used;
    }
    output.paidDraws += paidDraws;
    const lockPrices = prices.lockTokens || cultivation.individual.lock_tokens;
    output.tokenPlan += paidDraws * cultivation.artifacts.draw_token + policy.locks.reduce((sum, locks) => sum + lockPrices[locks], 0);
    // High-level players start at the same gold-grade breakthrough state as the
    // combat fixture. The older level-40 comparison retains its original plan.
    const completedBreaks = (policy.voyage ? training.grades.slice(0, 4).reduce((sum, grade) => sum + grade.max_plus + 1, 0) : 5) + day / 3;
    const breakSteps = day % 3 === 0 ? (prices.breakGold ?? training.break_cost.gold_base) + training.break_cost.gold_step * completedBreaks : 0;
    const skillGold = 5 * (training.skill_pool.upgrade_gold_base + activeSkill * (prices.skillStep ?? training.skill_pool.upgrade_gold_step));
    output.goldPlan += skillGold + 10 * ((prices.effortGold ?? training.effort_gold_base) + 2 * training.effort_gold_step) + breakSteps + policy.locks.length * cultivation.individual.gold + 5 * game.GACHA.cost1;
    if (policy.voyage) {
      const addDemand = (id, amount) => { output.materialPlan[id] = (output.materialPlan[id] || 0) + amount; };
      // A six-card roster rotates five equipment levels and five skill levels
      // per day. Main equipment starts at +18/+19 in this near-trained cohort.
      const gearLevel = 18 + Math.floor((policy.voyageLevel - 60) / 10);
      addDemand('gear_plate', equipment.level_costs[gearLevel] * 3);
      addDemand('gear_thread', equipment.level_costs[gearLevel] * 2);
      addDemand('effort_stone', 10 * training.effort_stages[2].ink);
      addDemand('iv_solvent', solventDemand);
      if (day % 3 === 0) {
        addDemand('training_ink', training.break_cost.ink_base + training.break_cost.ink_step * completedBreaks + completedBreaks * (completedBreaks + 1) / 2);
        addDemand('break_seal', Math.floor((completedBreaks + 1) / training.break_cost.seal_interval));
      }
    }
    output.gold += earned.gold;
    output.tokens += earned.tokens;
  }
  output.staminaSpent = dailyStamina * 7 + output.packStamina + output.tokenShopStamina - output.staminaUnspent;
  output.captainXP = output.staminaSpent + 7 * taskReward.reduce((sum, task) => sum + task.xp, 0);
  return output;
}

function simulateWorld(tickets, rank, players = 8192) {
  const random = generator(41082), rankMinPoints = worldBook.rank_min_points;
  let pulls = 0, chestShards = 0;
  for (let remaining = tickets; remaining > 0; remaining--) {
    pulls++;
    const chest = world.chests.find(chest => chest.points === pulls);
    if (chest) { chestShards += chest.shards; remaining += chest.tickets; }
  }
  const rankEligible = pulls >= rankMinPoints;
  const prize = rankEligible && rank > 0 && world.tiers.find(tier => rank <= tier.through)?.shards || 0;
  let total = 0, composed = 0;
  for (let player = 0; player < players; player++) {
    let shards = chestShards + prize;
    for (let roll = 0; roll < pulls; roll++) if (random() * 100 < world.shard_percent) shards++;
    total += shards;
    if (shards >= game.RARITY.SSR.shardToUnlock) composed++;
  }
  return { tickets, rank, pulls, rankMinPoints, rankEligible, totalDraws: pulls * players, rankShards: prize, meanShards: +(total / players).toFixed(2), summonPct: +(100 * composed / players).toFixed(1) };
}

// This is an aggregate weekly budget, not proof that every purchase is affordable
// at its proposed time. Remaining gold purchases share the daily token-store cap.
function weeklyGoldBudget(week, goldSaved = 0, tokensSaved = 0) {
  const goldBox = offer('gold');
  const boxes = Math.max(0, Math.ceil((week.goldPlan - goldSaved - week.gold) / goldBox.amount));
  const slots = week.tokenShopPurchasesByDay.reduce((total, used) => total + Math.max(0, market.token_daily_limit - used), 0);
  const cost = boxes * goldBox.price;
  return { boxes, slots, cost, feasible: boxes <= slots && week.tokens >= week.tokenPlan - tokensSaved + cost };
}

function simulate(players = 2048, prices = {}, scenarios = profiles) {
  const results = {};
  for (const [name, policy] of Object.entries(scenarios)) {
    const weeks = Array.from({ length: players }, (_, index) => sampleWeek(Math.imul(2654435761, index + 1), policy, prices));
    const mean = key => Math.round(weeks.reduce((sum, week) => sum + week[key], 0) / players / 7 * 10) / 10;
    const quantiles = (income, demand) => {
      const values = weeks.map(week => 100 * week[income] / week[demand]).sort((left, right) => left - right);
      return [0.1, 0.5, 0.9].map(quantile => Number(values[Math.floor((players-1) * quantile)].toFixed(1)));
    };
    const feasiblePct = (goldSaved, tokensSaved) => +(100 * weeks.filter(week => weeklyGoldBudget(week, goldSaved, tokensSaved).feasible).length / players).toFixed(1);
    results[name] = { goldPerDay: mean('gold'), goldPlan: mean('goldPlan'), goldCoverage: quantiles('gold', 'goldPlan'),
      tokensPerDay: mean('tokens'), tokenPlan: mean('tokenPlan'), tokenCoverage: quantiles('tokens', 'tokenPlan'),
      solventPlanPerDay: mean('solventPlan'), solventShortagePerDay: mean('solventShortage'),
      budgetFeasiblePct: feasiblePct(0, 0), onePolishDeferredPct: feasiblePct(cultivation.individual.gold, (prices.lockTokens || cultivation.individual.lock_tokens)[Math.max(...(policy.locks || [1, 2, 3, 3]))]), ticketsPerWeek: weeks[0].limitedTickets,
      arenaCoinsPerDay: mean('arenaCoins'), dungeonCoinsPerDay: mean('dungeonCoins'), expeditionCoinsPerDay: mean('expeditionCoins'),
      arenaTicketsUsedPerDay: mean('arenaTicketsUsed'), arenaTicketCoinsSpentPerDay: mean('arenaTicketCoinsSpent'),
      arenaTicketRewardsPerDay: mean('arenaTicketRewards'),
      arenaCoinsAfterTicketsPerDay: +(mean('arenaCoins') - mean('arenaTicketCoinsSpent')).toFixed(1),
      guildTokensPerDay: mean('guildTokens'), packStaminaPerDay: mean('packStamina'), oreTicketsPerDay: mean('oreTickets'), paidItemDrawsPerDay: mean('paidDraws'),
      tokenShopPurchasesPerDay: weeks[0].tokenShopPurchasesByDay.reduce((sum, used) => sum + used, 0) / 7,
      tokenShopStaminaPerDay: mean('tokenShopStamina'), tokenShopSpentPerDay: mean('tokenShopSpent'),
      staminaSpentPerDay: mean('staminaSpent'), captainXPPerDay: mean('captainXP'),
      dailyPoints: weeks[0].dailyPoints, dailyChestTokens: weeks[0].dailyChestTokens,
      adventureCoinsPerDay: mean('adventureCoins'), adventureGoldPerDay: mean('adventureGold'), adventureTokensPerDay: mean('adventureTokens'), adventureShardsPerDay: mean('adventureShards'),
      adventureMaterialsPerDay: Object.fromEntries(adventure.materials.map(id => [id, +(weeks.reduce((sum, week) => sum + (week.adventureMaterials[id] || 0), 0) / players / 7).toFixed(2)])) };
    if (policy.voyage) {
      const materialKeys = [...new Set(weeks.flatMap(week => Object.keys(week.materials)))].sort();
      const demandKeys = [...new Set(weeks.flatMap(week => Object.keys(week.materialPlan)))].sort();
      results[name].materialsPerDay = Object.fromEntries(materialKeys.map(id => [id, +(weeks.reduce((sum, week) => sum + (week.materials[id] || 0), 0) / players / 7).toFixed(2)]));
      results[name].materialPlanPerDay = Object.fromEntries(demandKeys.map(id => [id, +(weeks.reduce((sum, week) => sum + (week.materialPlan[id] || 0), 0) / players / 7).toFixed(2)]));
      results[name].materialCoverage = Object.fromEntries(Object.entries(results[name].materialPlanPerDay).map(([id, amount]) => [id, +(100 * (results[name].materialsPerDay[id] || 0) / amount).toFixed(1)]));
      results[name].bookXPPerDay = Math.round(training.experience.materials.reduce((sum, book) => sum + book.xp * (results[name].materialsPerDay[book.id] || 0), 0));
      const runKeys = [...new Set(weeks.flatMap(week => Object.keys(week.voyageRuns)))].sort();
      results[name].voyageRunsPerDay = Object.fromEntries(runKeys.map(id => [id, +(weeks.reduce((sum, week) => sum + (week.voyageRuns[id] || 0), 0) / players / 7).toFixed(2)]));
      results[name].staminaUnspentPerDay = mean('staminaUnspent');
    }
  }
  return results;
}

// Use only the Go-exported sweep payload. A new chapter's full three-star
// unlock is a precondition; this calculation does not claim to prove combat.
function targetedMaterialPlan(voyage, level, demand, credits = {}) {
  const materialIds = Object.keys(demand).sort();
  const candidates = voyage.chapters.flatMap(chapter => chapter.routes.story.map(id => voyage.stages[id]))
    .filter(point => point.captain_min <= level && point.sweep_prize?.some(prize => materialIds.includes(prize.item)));
  const earned = {}, chosen = [];
  for (const id of materialIds) {
    if (!Number.isSafeInteger(demand[id]) || demand[id] <= 0 || !Number.isSafeInteger(credits[id] || 0) || (credits[id] || 0) < 0) throw new Error(`Invalid material budget: ${id}`);
    const missing = Math.max(0, demand[id] - (credits[id] || 0) - (earned[id] || 0));
    if (!missing) continue;
    const routes = candidates.filter(point => point.sweep_prize.some(prize => prize.item === id));
    const amount = point => point.sweep_prize.filter(prize => prize.item === id).reduce((sum, prize) => sum + prize.amount, 0);
    routes.sort((left, right) => amount(right) / right.cost - amount(left) / left.cost || right.captain_min - left.captain_min || left.id.localeCompare(right.id));
    const point = routes[0];
    if (!point) throw new Error(`No unlocked repeatable source for ${id} at captain ${level}`);
    if (point.kind !== 'story' || point.cost !== 5 || point.daily_limit) throw new Error(`Unexpected ordinary material route: ${point.id}`);
    const runs = Math.ceil(missing / amount(point)), drops = {};
    for (const prize of point.sweep_prize) {
      if (!Number.isSafeInteger(prize.amount) || prize.amount <= 0) throw new Error(`Invalid exported prize: ${point.id}/${prize.item}`);
      drops[prize.item] = (drops[prize.item] || 0) + prize.amount * runs;
      earned[prize.item] = (earned[prize.item] || 0) + prize.amount * runs;
    }
    chosen.push({ id: point.id, name: point.name, level: point.captain_min, runs, cost: point.cost, stamina: runs * point.cost, drops });
  }
  const balance = Object.fromEntries(materialIds.map(id => [id, (credits[id] || 0) + (earned[id] || 0) - demand[id]]));
  if (Object.values(balance).some(amount => amount < 0)) throw new Error('Targeted material plan did not cover its demand');
  return { demand, credits, routes: chosen, runs: chosen.reduce((sum, point) => sum + point.runs, 0),
    stamina: chosen.reduce((sum, point) => sum + point.stamina, 0), earned, balance };
}

function auditAdvancedSources(voyage) {
  const required = Object.fromEntries(training.break_materials.flatMap(tier =>
    Object.keys(tier.materials).map(id => [id, { gate: tier.level, stages: [] }])));
  const storyIds = voyage.chapters.flatMap(chapter => chapter.routes.story);
  const checkPrerequisites = (id, captainLevel, visiting = new Set(), done = new Set()) => {
    if (visiting.has(id)) throw new Error(`Ordinary material route contains a prerequisite cycle: ${id}`);
    if (done.has(id)) return;
    const point = voyage.stages[id];
    if (!point || point.kind !== 'story' || (point.captain_min || 0) > captainLevel) throw new Error(`Ordinary material route has an unavailable prerequisite: ${id}`);
    visiting.add(id);
    for (const previous of new Set([...(point.requires || []), point.unlockStage, point.chapter_gate].filter(Boolean))) checkPrerequisites(previous, captainLevel, visiting, done);
    visiting.delete(id);
    done.add(id);
  };
  for (const id of storyIds) {
    const point = voyage.stages[id];
    const materials = point.sweep_prize?.filter(prize => required[prize.item]) || [];
    if (!materials.length) continue;
    if (point.cost !== 5 || point.daily_limit) throw new Error(`Advanced source is not an unlimited ordinary stage: ${id}`);
    checkPrerequisites(id, point.captain_min);
    for (const prize of materials) required[prize.item].stages.push({ id, level: point.captain_min, amount: prize.amount });
  }
  for (const [id, source] of Object.entries(required)) {
    if (!source.stages.length || Math.min(...source.stages.map(point => point.level)) !== source.gate) throw new Error(`Advanced material is not available at its own level gate: ${id}`);
    source.levels = [...new Set(source.stages.map(point => point.level))].sort((a, b) => a - b);
  }
  return { materials: Object.keys(required).length, allOrdinarySourcesUnlimited: true, prerequisitesAcyclic: true, sources: required };
}

function breakthroughFarming(voyage, cards = 6) {
  if (!Number.isSafeInteger(cards) || cards < 1) throw new Error('Invalid breakthrough roster size');
  const schedule = staminaSchedule(), resourceStamina = voyage.resources.reduce((sum, id) => {
    const point = voyage.stages[id];
    if (!point || point.daily_limit !== 3) throw new Error(`Invalid resource export: ${id}`);
    return sum + point.cost * point.daily_limit;
  }, 0);
  const reserve = { resources: resourceStamina, guild: 20, rift: stages.r1.cost, cappedShards: 3 * (10 + 12) };
  const routineStamina = schedule.total - Object.values(reserve).reduce((sum, amount) => sum + amount, 0);
  if (routineStamina < 5) throw new Error('Routine leaves no material farming stamina');
  const budgets = {
    focus: { stamina: schedule.total, usable: Math.floor(schedule.total / 5) * 5 },
    routine: { stamina: routineStamina, usable: Math.floor(routineStamina / 5) * 5 },
  };
  const duration = plan => ({ ...plan, days: Object.fromEntries(Object.entries(budgets).map(([name, budget]) =>
    [name, { fractional: +(plan.stamina / budget.usable).toFixed(2), completedDay: Math.ceil(plan.stamina / budget.usable) }])) });
  const chapters = voyage.chapters.map(chapter => ({ chapter, level: voyage.stages[chapter.routes.story[0]].captain_min }));
  const tiers = training.break_materials.map((tier, index) => {
    const ids = Object.keys(tier.materials);
    if (ids.length !== 4 || ids.some(id => !id.startsWith(`break_${tier.color}_`))) throw new Error(`Invalid colored tier: ${tier.level}`);
    const demand = Object.fromEntries(Object.entries(tier.materials).map(([id, count]) => [id, count * cards]));
    const colorChapters = chapters.filter(entry => entry.level >= tier.level && entry.level < (training.break_materials[index + 1]?.level || Infinity));
    if (!colorChapters.length || colorChapters[0].level !== tier.level) throw new Error(`Missing breakthrough gate chapter ${tier.level}`);
    const milestones = [colorChapters[0]];
    if (colorChapters.at(-1).level !== tier.level) milestones.push(colorChapters.at(-1));
    const gradeIndex = training.grades.findIndex(grade => grade.plus_levels.includes(tier.level));
    if (gradeIndex < 0) throw new Error(`Missing breakthrough progression gate ${tier.level}`);
    const completed = training.grades.slice(0, gradeIndex).reduce((sum, grade) => sum + grade.max_plus + 1, 0)
      + training.grades[gradeIndex].plus_levels.indexOf(tier.level);
    const baseCost = {
      gold: (training.break_cost.gold_base + training.break_cost.gold_step * completed) * cards,
      training_ink: (training.break_cost.ink_base + training.break_cost.ink_step * completed + completed * (completed + 1) / 2) * cards,
      break_seal: Math.floor((completed + 1) / training.break_cost.seal_interval) * cards,
    };
    return { level: tier.level, color: tier.color, perCard: tier.materials, cards, demand, baseCost,
      milestones: milestones.map(({ chapter, level }) => {
        const credits = {};
        for (const chest of chapter.chests.story) for (const prize of chest.prize) {
          if (ids.includes(prize.item)) credits[prize.item] = (credits[prize.item] || 0) + prize.amount;
        }
        if (ids.some(id => !(credits[id] > 0))) throw new Error(`Chapter ${chapter.id} lacks a colored material chest prize`);
        return { level, chapter: chapter.id, name: chapter.name,
          repeatableOnly: duration(targetedMaterialPlan(voyage, level, demand)),
          withCurrentChapterChests: duration(targetedMaterialPlan(voyage, level, demand, credits)) };
      }) };
  });
  return { cards, schedule, reserve, budgets, sourceAudit: auditAdvancedSources(voyage),
    scope: 'Targeted ordinary sweeps for four colored materials. All listed stages already cleared at three stars; clear difficulty, character XP, ink/seals/gold and prior breakthroughs are separate requirements. Only the current chapter story chests are credited once. No purchased stamina, shop packs, expedition or limited events are included. Routine reserves all six resource dungeons three times, guild stamina, one rift and each capped shard route three times. The focus scenario reallocates those activities to material farming.',
    tiers };
}

function captainProgression(lateVoyageResults = {}) {
  const schedule = staminaSchedule(), taskXP = captain.tasks.reduce((sum, task) => sum + task.xp, 0);
  const dailyXP = schedule.total + taskXP;
  const intervals = [];
  for (let from = 70; from < game.GROWTH.maxLevel; from += 5) {
    const to = Math.min(from + 5, game.GROWTH.maxLevel);
    let xp = 0;
    for (let level = from; level < to; level++) xp += (captain.xp_base + level * captain.xp_step) * (level >= captain.xp_multiplier_level ? captain.xp_multiplier : 1);
    const activeXP = lateVoyageResults[`level${from}`]?.captainXPPerDay;
    intervals.push({ from, to, xp, baselineDays: +(xp / dailyXP).toFixed(2),
      activePlanXPPerDay: activeXP, activePlanDays: activeXP ? +(xp / activeXP).toFixed(2) : undefined });
  }
  const summarize = from => {
    const selected = intervals.filter(interval => interval.from >= from);
    const xp = selected.reduce((sum, interval) => sum + interval.xp, 0), days = xp / dailyXP;
    return { from, to: game.GROWTH.maxLevel, xp, baselineDays: +days.toFixed(2), baselineYears365: +(days / 365).toFixed(2) };
  };
  return { multiplierFromLevel: captain.xp_multiplier_level, multiplier: captain.xp_multiplier, schedule, taskXP, baselineXPPerDay: dailyXP,
    scope: 'Level-up cost, not earned XP, is multiplied from the configured level. Baseline spends all captured stamina and completes all tasks; active-plan days also include separately earned shop packs. No initial saved XP, paid stamina, timed bonus or level-up refill is assumed. Fractional days are planning estimates, not measured player retention.',
    intervals, totals: [summarize(70), summarize(captain.xp_multiplier_level)] };
}

if (require.main === module) {
  const countArg = process.argv.indexOf('--players'), players = countArg < 0 ? 2048 : Number(process.argv[countArg + 1]);
  if (!Number.isInteger(players) || players < 1 || players > 100000) throw new Error('Invalid player count');
  const results = simulate(players);
  const voyageArg = process.argv.indexOf('--voyage'), voyage = voyageArg < 0 ? null : JSON.parse(fs.readFileSync(process.argv[voyageArg + 1], 'utf8'));
  const levels = Array.from({ length: Math.floor((game.GROWTH.maxLevel - 60) / 5) + 1 }, (_, index) => 60 + 5 * index);
  const lateVoyageResults = voyage ? simulate(players, {}, Object.fromEntries(levels.map(level => [`level${level}`, { skill: level, voyageLevel: level, voyage }]))) : undefined;
  const worldResults = [[results.full.ticketsPerWeek, 21], [results.full.ticketsPerWeek, 20], [results.topThree.ticketsPerWeek, 2], [sampleWeek(0, { rank: 1 }).limitedTickets, 1]].map(([tickets, rank]) => simulateWorld(tickets, rank));
  const firstPass = process.argv.includes('--compare') ? simulate(2048, { skillStep: 22, effortGold: 85, breakGold: 360, lockTokens: [0, 12, 36, 84, 168, 300] }, { full: {} }).full : undefined;
  const inputs = ['catalog','training','captain','market','cultivation','festival','world','equipment','adventure'].map(name => `backend/model/catalogs/gacha_${name}.json`);
  inputs.push('scripts/simulate-economy.js');
  const sourceHashes = Object.fromEntries(inputs.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', file))).digest('hex')]));
  if (voyage) sourceHashes['exported-voyage-catalog.json'] = crypto.createHash('sha256').update(fs.readFileSync(process.argv[voyageArg + 1])).digest('hex');
  console.log(JSON.stringify({ playersPerPolicy: players, days: 7,
    budgetScope: 'Aggregate weekly resources, 3 daily logins, all available resource dungeons, 2 completed adventure routes, no first-clear chests. Task claims are a planned completion scenario; adventure tasks are absent without island clears. Gold and tokens are separate budgets, adventure coins remain in their own wallet. Token stamina refills share 20 purchases with gold. This does not verify purchase-time liquidity or combat clear rates.',
    sourceHashes, firstPass, results, lateVoyageResults, breakthroughFarming: voyage ? breakthroughFarming(voyage) : undefined,
    captainProgression: captainProgression(lateVoyageResults), worldResults }, null, 2));
}
module.exports = { game, market, offer, sampleWeek, simulate, simulateWorld, weeklyGoldBudget, stages, adventureDay, captainPlan, generator,
  staminaSchedule, targetedMaterialPlan, auditAdvancedSources, breakthroughFarming, captainProgression };
