const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.join(root, 'backend/model', file), 'utf8');
const game = JSON.parse(read('gacha_catalog.json')), training = JSON.parse(read('gacha_training.json'));
const voyage = read('gacha_voyage.go'), captain = JSON.parse(read('gacha_captain.json')), market = JSON.parse(read('gacha_market.json'));
const offers = Object.fromEntries(market.offers.map(offer => [offer.id, offer]));
function captures(source, pattern) {
  const found = source.match(pattern);
  assert(found, `Source no longer matches ${pattern}; review the economic rule`);
  return found.slice(1).map(Number);
}
const {amount:packAmount,price:packPrice,limit:slotLimit} = offers.stamina_supply;
const shopLimit = 3*slotLimit;
const [staminaCap] = captures(read('gacha_game.go'), /Stamina: \d+, StaminaMax: (\d+)/);
const meals = captain.supplies.map(meal => meal.stamina);
assert.equal(meals.length, 3);
const [hardLimit] = captures(voyage, /if tier == 1 \{\s*point.DailyLimit = (\d+)/);
const [resourceLimit] = captures(voyage, /Kind: "resources"[^\n]+?DailyLimit: (\d+)/);
const [tierCost] = captures(voyage, /Cost: base.Cost \+ tier\*(\d+)/);
const [baseGold, chapterStep, tierStep] = captures(voyage, /"gold", (\d+) \+ (\d+)\*number \+ (\d+)\*tier/);
const [capBonus] = captures(read('gacha_game.go'), /report.GoldBonus > (0\.\d+)/);
const round1 = value => Math.round(value * 10) / 10;
const stages = game.STAGES.map(stage => ({ id:stage.id, cost:stage.cost, range:stage.gold, buffable:true, limit:null }));
const legacyStory = game.STAGES.filter(stage => /^s\d+$/.test(stage.id));
for (let chapter = 1; chapter <= legacyStory.length / 3; chapter++) {
  for (const [tier, mode] of ['s','h','n'].entries()) {
    const gold = baseGold + chapter * chapterStep + tier * tierStep;
    for (let node = 1; node <= [5,3,2][tier]; node++) stages.push({id:`v${chapter}${mode}${node}`,
      cost:legacyStory[chapter * 3 - 1].cost + tier * tierCost, range:[gold,gold], buffable:false, limit:tier === 1 ? hardLimit : null});
  }
}
for (const match of voyage.matchAll(/\{"(res_\w+)", "[^"]+", "[^"]+", "[^"]+", "[^"]*", "[^"]+", (\d+), \d+, \d+, \d+, (\[\]GachaVoyagePrize\{[^\n]+)/g)) {
  const gold = Number(match[3].match(/\{"gold", (\d+)\}/)?.[1] || 0);
  stages.push({id:match[1], cost:Number(match[2]), range:[gold,gold], buffable:false, limit:resourceLimit});
}
assert.equal(stages.filter(stage => stage.id.startsWith('res_')).length, 6);
const stageIndex = Object.fromEntries(stages.map(stage => [stage.id,stage]));
const mealsTotal = meals.reduce((sum, amount) => sum + amount, 0);
const taskEnergy = captain.chests.reduce((sum, chest) => sum + (chest.resources.stamina_pack_30 || 0)*market.packs.stamina_pack_30,0);
const natural = gaps => gaps.reduce((sum, hours) => sum + Math.min(staminaCap, Math.floor(hours * 60 / game.STAMINA_REGEN_MIN)), 0);
const policies = [
  {id:'entry',name:'首关：三次上线，不买体力',purchases:0,three:true,first:true,proc:0,win:0.90},
  {id:'noShop',name:'解锁全图，不买体力',purchases:0,proc:0.5,win:0.97},
  {id:'oneWindow',name:'只买一个时段的体力',purchases:slotLimit,proc:0.5,win:0.97},
  {id:'plain',name:'商店买满，无金币技能',purchases:shopLimit,proc:0,win:0.97},
  {id:'regular',name:'商店买满，半数胜场触发金币技能',purchases:shopLimit,proc:0.5,win:0.97},
  {id:'treasure',name:'商店买满，每场胜利且触发加成',purchases:shopLimit,proc:1,win:1},
  {id:'paid',name:'另付代币刷新三次，全胜全加成',purchases:shopLimit+slotLimit*3,refreshes:3,proc:1,win:1},
  {id:'saved900',name:'买满另领以往积存的 900 体力',purchases:shopLimit,bank:900,proc:1,win:1},
  {id:'saved1800',name:'买满另领以往积存的 1,800 体力',purchases:shopLimit,bank:1800,proc:1,win:1},
];
function valueOf(stage, policy, ceiling) {
  const [low, high] = stage.range, bonus = stage.buffable ? capBonus : 0;
  if (ceiling) return Math.round(high * (1 + (policy.proc > 0 ? bonus : 0)));
  let subtotal = 0;
  for (let gold = low; gold <= high; gold++) subtotal += gold * (1 - policy.proc) + Math.round(gold * (1 + bonus)) * policy.proc;
  return subtotal / (high - low + 1) * (stage.id === 'res_caravan' ? 1 : policy.win);
}
function plan(energy, policy, ceiling = false) {
  const eligible = stages.filter(stage => stage.range[1] > 0 && (!policy.first || stage.id === 's1'));
  let previous = new Float64Array(energy + 1);
  const choices = [];
  for (const stage of eligible) {
    const rate = valueOf(stage, policy, ceiling), next = previous.slice(), used = new Uint16Array(energy + 1);
    for (let budget = stage.cost; budget <= energy; budget++) {
      if (stage.limit === null) {
        const candidate = next[budget - stage.cost] + rate;
        if (candidate > next[budget] + 1e-8) { next[budget] = candidate; used[budget] = used[budget - stage.cost] + 1; }
      } else for (let count = 1; count <= stage.limit && count * stage.cost <= budget; count++) {
        const candidate = previous[budget - count * stage.cost] + count * rate;
        if (candidate > next[budget] + 1e-8) { next[budget] = candidate; used[budget] = count; }
      }
    }
    choices.push(used); previous = next;
  }
  let budget = energy;
  const runs = {};
  for (let index = eligible.length - 1; index >= 0; index--) {
    const stage = eligible[index], count = choices[index][budget];
    if (count) { runs[stage.id] = count; budget -= count * stage.cost; }
  }
  return {value:previous[energy], runs, unspent:budget};
}
function randomFor(seed) {
  let value = seed >>> 0;
  return () => { value += 0x6D2B79F5; let bits = Math.imul(value ^ value >>> 15, 1 | value); bits ^= bits + Math.imul(bits ^ bits >>> 7, 61 | bits); return ((bits ^ bits >>> 14) >>> 0) / 4294967296; };
}
const between = (random, low, high) => low + Math.floor(random() * (high - low + 1));
function trainingBasket(rules) {
  const skill = rules.skill_pool, breakthrough = rules.break_cost;
  const price = (base, step, quadratic, index) => base + step*index + quadratic*index*index;
  const skillEach = price(skill.upgrade_gold_base, skill.upgrade_gold_step, skill.upgrade_gold_quadratic || 0, 50);
  const effortEach = price(rules.effort_gold_base || 0, rules.effort_gold_step || 0, rules.effort_gold_quadratic || 0, 4);
  const weeklyBreaks = [10,11,12].map(index => price(breakthrough.gold_base || 0, breakthrough.gold_step || 0, breakthrough.gold_quadratic || 0, index));
  const week = 7*(8*skillEach + 10*effortEach) + weeklyBreaks.reduce((sum, cost) => sum + cost, 0);
  return {skillEach, effortEach, weeklyBreaks, week, daily:round1(week / 7)};
}
function simulate() {
  const samples = 2048, basket = trainingBasket(training);
  const baseTraining = JSON.parse(require('node:child_process').execFileSync('git',['show','8877d515dcb59b481709a266d25ea9e156a57213:backend/model/gacha_training.json'],{cwd:root, encoding:'utf8'}));
  const routes = policies.map(policy => {
    const regen = natural(policy.three ? [12,5,7] : [8,4,5,7]);
    const chest = policy.first ? 0 : taskEnergy;
    const energy = regen + mealsTotal + chest + policy.purchases*packAmount + (policy.bank || 0);
    const best = plan(energy, policy), maximum = plan(energy, policy, true);
    const rolls = Object.entries(best.runs).map(([id,count]) => [stageIndex[id],count]);
    const days = [], weeks = [];
    for (let sample = 0; sample < samples; sample++) {
      const random = randomFor(Math.imul(sample + 1, 0x9E3779B1)); let week = 0;
      for (let day = 0; day < 7; day++) {
        let gold = 0;
        for (const [stage, count] of rolls) for (let turn = 0; turn < count; turn++) {
          const won = stage.id === 'res_caravan' || random() < policy.win;
          if (won) gold += Math.round(between(random, ...stage.range) * (stage.buffable && random() < policy.proc ? 1 + capBonus : 1));
        }
        assert(gold <= maximum.value); days.push(gold); week += gold;
      }
      weeks.push(week);
    }
    days.sort((left,right) => left - right);
    const percentile = point => days[Math.floor((days.length-1)*point)];
    const mean = round1(days.reduce((total, amount) => total + amount, 0) / days.length);
    assert(Math.abs(mean - best.value) < Math.max(50, best.value*0.005), 'Sample must match analytical mean');
    return {id:policy.id,name:policy.name,win:policy.win,proc:policy.proc,purchases:policy.purchases,tokenCost:policy.purchases*packPrice+(policy.refreshes || 0)*market.refresh_price,
      regen,meals:mealsTotal,chest,stored:policy.bank || 0,energy,expected:round1(best.value),mean,p05:percentile(0.05),median:percentile(0.5),p95:percentile(0.95),
      ceiling:maximum.value,runs:best.runs,remainder:best.unspent,capRuns:maximum.runs,
      fundedWeeksPct:policy.bank ? null : round1(100*weeks.filter(week => week >= basket.week).length/samples)};
  });
  const normal = routes.find(row => row.id === 'regular'), max = routes.find(row => row.id === 'treasure');
  const previous = trainingBasket(baseTraining);
  assert.equal(max.energy, 288 + 90 + 30 + 18*30);
  assert.equal(normal.tokenCost, 648);
  for (const route of routes) for (const schedule of [route.runs, route.capRuns]) {
    for (const [id, count] of Object.entries(schedule)) assert(stageIndex[id].limit === null || count <= stageIndex[id].limit);
    assert(Object.entries(schedule).reduce((total, [id,count]) => total + stageIndex[id].cost * count, 0) <= route.energy);
  }
  assert(previous.daily < normal.mean / 5 && routes.find(row => row.id === 'saved900').mean > 200000);
  const participation = simulateParticipation(samples, basket);
  return {seed:'0x9e3779b1',seedsPerRoute:samples,daysPerSeed:7,scenarioDays:routes.length*7*samples,stagesChecked:stages.length,
    packAmount,packPrice,slotLimit,shopLimit,refreshPrice:market.refresh_price,battleTokenCap:null,capBonus,previous,basket,routes,participation};
}

function simulateParticipation(samples, basket) {
  const resourceStages = stages.filter(stage => stage.id.startsWith('res_'));
  const goldStage = stageIndex.s12;
  const iv = JSON.parse(read('gacha_cultivation.json')).individual;
  const weeklyTokenPlan = 7*(iv.lock_tokens[1]+iv.lock_tokens[2]+8), weeklyGoldPlan = basket.week+7*2*iv.gold;
  const policies = {full:{},noArena:{rank:0,challenges:0},noDungeons:{dungeons:false},noExpedition:{expedition:false},noFestival:{festival:false},topThree:{rank:3},noRankSeat:{rank:0},noPacks:{packs:false}};
  const output = {};
  for (const [key, settings] of Object.entries(policies)) {
    const policy = {rank:50,challenges:5,dungeons:true,expedition:true,festival:true,packs:true,...settings};
    const rank = policy.rank && market.ladder_rewards.find(row => !row.max_rank || policy.rank <= row.max_rank);
    const activeTasks = captain.tasks.filter(task => !(task.id === 'festival' && !policy.festival || task.id === 'ladder' && !policy.challenges));
    const points = activeTasks.reduce((total,task) => total+task.points,0);
    const chests = captain.chests.filter(chest => chest.points <= points);
    const chestAmount = id => chests.reduce((total,chest) => total+(chest.resources[id] || 0),0);
    let goldSum = 0, bought = 0, walletSum = 0, weekPaid = 0, bothPaid = 0, weeklyTickets = 0, bookCoins = 0, expeditionCoins = 0, arenaCoins = 0, bonusStamina = 0;
    for (let sample = 0; sample < samples; sample++) {
      const random = randomFor(Math.imul(sample+1,0x9e3779b1));
      let wallet = 0, weekGold = 0, arena = 0, dungeon = 0, expedition = 0, floor = 1, carry = 0;
      for (let day = 0; day < 7; day++) {
        let energy = natural([8,4,5,7])+mealsTotal+chestAmount('stamina_pack_30')*market.packs.stamina_pack_30+carry;
        wallet += (rank?.token || 0)+chestAmount('token');
        weeklyTickets += (rank?.limited_ticket || 0)+chestAmount('limited_ticket');
        weekGold += activeTasks.reduce((sum,task) => sum+task.gold,0);
        if (day < 3) { energy -= 10; weekGold += 80; }
        if (day === 6) { energy -= 20+14*2; weekGold += 250+500+1500; }
        let reward = rank?.arena_coin || 0;
        for (let challenge = 0; challenge < policy.challenges; challenge++) reward += random() < 0.6 ? market.challenge_win : market.challenge_loss;
        arenaCoins += reward; arena += reward;
        if (policy.dungeons) for (const [index, stage] of resourceStages.entries()) {
          energy -= stage.limit*stage.cost; weekGold += stage.limit*stage.range[0]; wallet += stage.limit*stage.cost;
          dungeon += stage.limit*market.dungeon_coins[index]; bookCoins += stage.limit*market.dungeon_coins[index];
        }
        if (policy.expedition) for (let attempt = 0; attempt < (day < 3 ? 2 : 1) && floor <= 10; attempt++) {
          const cost = 12+floor;
          energy -= cost;
          if (random() < 0.97) {
            weekGold += Math.ceil(between(random,40+15*floor,60+15*floor)*1.25);
            wallet += Math.min(Math.floor(cost/2),Math.ceil(between(random,Math.floor(cost/3),Math.floor(cost/2))*1.25));
            const coin = market.expedition_base+floor*market.expedition_per_floor;
            expeditionCoins += coin; expedition += coin; floor++;
          }
        }
        const buyItem = (balance, id, limit) => {
          const offer = offers[id], count = Math.min(limit,Math.floor(balance/offer.price));
          const stamina = (market.packs[offer.resource] || 0)*offer.amount*count;
          energy += stamina; bonusStamina += stamina;
          return balance-count*offer.price;
        };
        if (policy.packs) {
          arena = buyItem(arena,'arena_effort',1); dungeon = buyItem(dungeon,'dungeon_wash',1);
          arena = buyItem(arena,'arena_pack_60',3); dungeon = buyItem(dungeon,'dungeon_pack',3);
          expedition = buyItem(expedition,'expedition_pack',3);
        }
        let purchases = 0;
        for (let slot = 0; slot < 3; slot++) {
          const available = Math.floor(energy/(3-slot));
          let budget = available; energy -= available;
          const sweep = () => {
            while (budget >= goldStage.cost) {
              budget -= goldStage.cost;
              if (random() < 0.97) {
                weekGold += Math.round(between(random,...goldStage.range)*(random()<0.5?1+capBonus:1));
                wallet += between(random,Math.floor(goldStage.cost/3),Math.floor(goldStage.cost/2));
              }
            }
          };
          sweep();
          for (let index = 0; index < slotLimit && wallet >= packPrice; index++) {
            wallet -= packPrice; purchases++; budget += packAmount; sweep();
          }
          energy += budget;
        }
        assert(energy >= 0 && wallet >= 0 && purchases <= shopLimit);
        bought += purchases; carry = energy;
      }
      if (policy.festival) weeklyTickets += 3;
      goldSum += weekGold; weekPaid += +(weekGold >= weeklyGoldPlan); bothPaid += +(weekGold >= weeklyGoldPlan && wallet >= weeklyTokenPlan); walletSum += wallet;
    }
    const perDay = amount => round1(amount/(samples*7));
    output[key] = {points,goldDaily:perDay(goldSum),packsBoughtDaily:perDay(bought),remainingWeekTokens:round1(walletSum/samples),planFundedWeeksPct:round1(100*weekPaid/samples),bothFundedWeeksPct:round1(100*bothPaid/samples),ticketsWeekly:round1(weeklyTickets/samples),shopStaminaDaily:perDay(bonusStamina),arenaCoinsDaily:perDay(arenaCoins),dungeonCoinsDaily:perDay(bookCoins),expeditionCoinsWeekly:round1(expeditionCoins/samples)};
  }
  assert(Number.isSafeInteger(weeklyGoldPlan) && weeklyTokenPlan > 0);
  return {scenarioDays:samples*7*Object.keys(policies).length,weeklyGoldPlan,weeklyTokenPlan,routes:output};
}
function chart(result) {
  const width = 780, rows = result.routes;
  const scale = 410 / (Math.ceil(Math.max(...rows.map(row => row.p95))/50000)*50000), left = 258;
  const money = value => Math.round(value).toLocaleString('en-US');
  const title = '日副本金币：平均值与培养预算';
  const bars = rows.map((row,index) => {
    const top = 76 + 38*index, length = Math.round(row.mean*scale);
    return `<g><text x="12" y="${top+14}">${row.name}</text><rect x="${left}" y="${top}" width="${length}" height="18" fill="${row.stored ? '#90633c' : '#27677a'}"/><text x="${left+length+5}" y="${top+14}">${money(row.mean)}</text></g>`;
  });
  const mark = left+Math.round(result.basket.daily*scale), height = 87+38*rows.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${title}</title><rect width="100%" height="100%" fill="#fcfaf5"/><g font-family="system-ui,sans-serif" fill="#20333b" font-size="12"><text x="12" y="25" font-size="19">${title}</text><text x="12" y="50">虚线：培养清单 ${money(result.basket.daily)} / 日；棕色为另花往日存货，并非可持续日收入。</text>${bars.join('')}<path d="M${mark} 65 V${height-12}" stroke="#b94434" stroke-width="2" stroke-dasharray="4 4"/></g></svg>\n`;
}
const result = simulate();
const files = {'results.json':JSON.stringify(result,null,2)+'\n','income-vs-cost.svg':chart(result)};
if (process.argv.includes('--write')) for (const [file,data] of Object.entries(files)) fs.writeFileSync(path.join(__dirname,file),data);
else if (process.argv.includes('--check')) for (const [file,data] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(__dirname,file),'utf8').replaceAll('\r\n','\n'),data,file);
else process.stdout.write(files['results.json']);
