const assert = require("node:assert/strict");
const path = require("node:path");
const {catalog, root} = require("./encounters.cjs");
const cultivation = require(path.join(root, "backend/model/gacha_cultivation.json"));
const training = require(path.join(root, "backend/model/gacha_training.json")).skill_pool;
const {FORMULA: formula, GROWTH: growth, ENEMY_TPL: enemies} = catalog;
const cards = new Map(catalog.GIRLS.map(girl => [girl.id, girl]));
const strengths = {fire: "plant", plant: "water", water: "fire", star: "dark", dark: "time", time: "star"};
const affinity = (attacker, defender) => strengths[attacker] === defender && defender ? 1.2 : strengths[defender] === attacker && attacker ? .8 : 1;
const strategies = {
  attack: ["c04", "c11", "c19", "c23", "c27", "c10", "c05", "c25"],
  counter: ["c04", "c11", "c19", "c23", "c27", "c10", "c05", "c25"],
  control: ["c15", "c14", "c05", "c10", "c09", "c25", "c18", "c11"],
  sustain: ["c28", "c24", "c11", "c19", "c07", "c13", "c10", "c23"],
};
function pick(stage, policy, exclude = []) {
  const needed = {SSR: 1, SR: 3, R: 0}, choice = [];
  if (stage.mandatory) {
    const card = cards.get(stage.mandatory);
    if (card.rarity === "R") {needed.R++; needed.SR--;}
    choice.push(card.id); needed[card.rarity]--;
  }
  const order = [...new Set([...strategies[policy], ...cards.keys()])];
  if (policy === "counter") {
    const element = stage.bossElem || stage.enemyElem || "";
    order.sort((first, second) => affinity(cards.get(second).elem, element) - affinity(cards.get(first).elem, element));
  }
  for (const id of order) {
    const grade = cards.get(id).rarity;
    if (needed[grade] > 0 && !exclude.includes(id) && !choice.includes(id)) {choice.push(id); needed[grade]--;}
  }
  assert.equal(choice.length, 4);
  return choice;
}
function development(stage, profile) {
  let level = profile === "low" ? Math.max(1, Math.floor(stage.normalLevel * .44)) : profile === "high" ? Math.min(150, stage.normalLevel + Math.max(12, Math.round(stage.normalLevel * .35))) : stage.normalLevel;
  if (stage.phase) level = Math.max(40, level);
  const star = profile === "low" ? 1 : profile === "high" ? 5 + Math.floor(level / 27) : 3 + Math.floor(level / 28);
  return {level, star: Math.max(stage.phase ? 3 : 1, star), skill: profile === "low" ? 0 : Math.floor(level * (profile === "high" ? .8 : .45))};
}
const actualStar = (card, plan) => Math.max(catalog.RARITY[card.rarity].baseStar, plan.star);
function battleSkill(card, rank) {
  const skill = {...card.skills.skill};
  if (rank > 0) {
    if (card.role === "adps" || card.role === "sdps") {
      skill.target = "enemy"; skill.hits = 1;
      if (card.role === "adps") skill.mult *= 1.6;
      skill.ignoreDefPct = Math.min(70, Math.max(skill.ignoreDefPct || 0, 20 + rank * 8));
    } else if (card.role === "tank") {
      skill.target = "team"; skill.taunt = true; skill.shieldMult = Math.max(1.2, skill.shieldMult || 0) * (1 + rank * .1); skill.cleanse = rank >= 2 ? 1 : 0;
    } else if (card.role === "heal") {
      if (skill.target === "ally") skill.healMult *= .7;
      skill.target = "team"; skill.cleanse = rank >= 2 ? 2 : 1;
    } else {
      skill.target = "team"; skill.extraTurn = false; skill.teamAtkUp = 20 + rank * 5; skill.buffTurns = 2; skill.rageGain = 8 + rank * 4; skill.shieldMult = Math.max(.5, (skill.shieldMult || 0) * .6);
    }
  }
  return skill;
}
const state = () => ({rage: 0, hp: 0, shield: 0, skillBoost: 0, healBoost: 1, bonusRage: 0, refund: 0, leech: 0, counter: 0, dot: 0, dotT: 0, stunT: 0, taunt: 0, slow: 0, slowT: 0, atkUp: 0, atkUpT: 0, defUp: 0, defUpT: 0, defBreak: 0, defBreakT: 0, extra: false});
function crew(formation, plan, stage, owned = Array.from(cards.keys())) {
  const roster = formation.map(id => cards.get(id));
  const flat = {hp: 0, atk: 0, def: 0};
  for (const id of owned) {const stat = cultivation.weapons[id].stat; if (stat in flat) flat[stat] += cultivation.codex_flat[stat];}
  return roster.map(card => {
    const mandatory = card.id === stage.mandatory;
    const level = mandatory ? Math.max(30 + stage.rank * 10, plan.level) : plan.level;
    const star = Math.max(actualStar(card, plan), mandatory ? stage.rank + 2 : 0);
    const bond = {hp: 0, atk: 0, def: 0};
    for (const group of cultivation.crews) {
      if (!group.members.includes(card.id) || !group.members.every(id => owned.includes(id))) continue;
      const advanced = group.members.every(id => (formation.includes(id) ? actualStar(cards.get(id), plan) : catalog.RARITY[cards.get(id).rarity].baseStar) >= cultivation.bond_star);
      bond[group.stat] = Math.min(cultivation.bond_cap, bond[group.stat] + (advanced ? group.advanced || cultivation.bond_advanced : group.base || cultivation.bond_base));
    }
    const scale = key => card.base[key] * (1 + growth.levelStatGrow[key] * (level - 1)) * (1 + growth.starStatGrow[key] * (star - 1));
    const bonus = (key, mult) => Math.round(scale(key) * mult * (1 + bond[key] / 100) + flat[key]);
    const maxHp = bonus("hp", roster.filter(girl => girl.role === card.role).length >= 3 ? 1.07 : 1);
    const skill = battleSkill(card, mandatory ? stage.rank - 1 : 0);
    for (const key of ["mult", "healMult", "shieldMult"]) if (skill[key]) skill[key] *= 1 + plan.skill * training.rage_bps / 10000;
    const unit = {...state(), card, skill, level, maxHp, hp: maxHp, elem: card.elem,
      atk: bonus("atk", roster.filter(girl => girl.elem === card.elem).length >= 2 ? 1.06 : 1), def: bonus("def", new Set(roster.map(girl => girl.elem)).size === 4 ? 1.05 : 1),
      spd: Math.round(scale("spd")), cr: card.base.cr, cd: card.base.cd, res: card.base.res, ehr: card.base.ehr,
      normal: card.skills.normal.mult * (1 + plan.skill * training.normal_bps / 10000), bonusRage: Math.floor(plan.skill / training.normal_rage_every), refund: Math.floor(plan.skill / training.cast_refund_every)};
    for (const {star: gate, effect, value} of cultivation.milestones[card.role]) if (star >= gate) {
      if (effect === "rage") unit.rage += value;
      if (effect === "rage_gain") unit.bonusRage += value;
      if (effect === "shield") unit.shield += Math.floor(unit.maxHp * value / 100);
      if (effect === "skill") unit.skillBoost += value / 100;
      if (effect === "heal") unit.healBoost += value / 100;
      if (effect === "counter") unit.counter += value / 100;
      if (effect === "leech") unit.leech += value / 100;
    }
    return unit;
  });
}
function waves(stage) {
  return Array.from({length: stage.waves}, (_, wave) => {
    const boss = stage.hasBoss && wave === stage.waves - 1;
    return Array.from({length: boss ? 1 : stage.enemyCount}, (_, index) => {
      const foe = enemies[boss ? enemies.length - 1 : (wave * stage.enemyCount + index) % 3], level = stage.enemyLv;
      const maxHp = Math.round(260 * (1 + level * .1) * foe.hpM * (stage.bossHpM || 1) * Math.max(1, stage.hpScale || 1));
      return {...state(), level, maxHp, hp: maxHp, atk: Math.round(55 * (1 + level * .08) * foe.atkM * (stage.bossAtkM || 1) * Math.max(1, stage.atkScale || 1)),
        def: Math.round(15 * (1 + level * .06) * foe.defM * Math.max(1, stage.defScale || 1)), elem: (boss && stage.bossElem) || stage.enemyElem || foe.elem,
        spd: foe.spd, res: stage.enemyRes || 0, cr: 5, cd: 130, shield: stage.mechanic === "barrier" ? Math.round(maxHp * .35) : 0};
    });
  });
}
function randomStream(seed) {
  let value = seed >>> 0;
  return () => {value ^= value << 13; value ^= value >>> 17; value ^= value << 5; return (value >>> 0) / 4294967296;};
}
const effective = unit => unit.atk * (1 + unit.atkUp / 100);
const alive = unit => unit.hp > 0;
function fight(saved, originals, stage, seed) {
  const allies = saved.map(unit => ({...unit})), opponents = originals.map(wave => wave.map(unit => ({...unit})));
  const random = randomStream(seed), mechanic = stage.mechanic;
  let round = 0, actions = 0, casts = 0, stuns = 0, heals = 0;
  const damage = (source, target, mult, ignore = 0) => {
    const defense = target.def * (1 + target.defUp / 100) * (1 - target.defBreak / 100) * (1 - ignore / 100);
    const reduction = 1 - defense / (defense + formula.defK + formula.defLv * source.level);
    const crit = random() * 100 < source.cr ? 1 + source.cd / 100 : 1;
    const bonus = allies.reduce((sum, ally) => sum + (alive(ally) ? ally.card.matBonus : 0), 0);
    const impact = Math.max(1, Math.round(effective(source) * mult * reduction * crit * (1 + bonus) * affinity(source.elem, target.elem)));
    const absorbed = Math.min(target.shield, impact), loss = Math.min(target.hp, impact - absorbed);
    target.shield -= absorbed; target.hp -= loss;
    if (alive(source) && source.leech) source.hp = Math.min(source.maxHp, source.hp + Math.floor(Math.round(loss * source.leech) / (source.dotT ? 2 : 1)));
    let counter = loss && alive(target) ? Math.round(target.def * target.counter) : 0;
    if (!target.card && mechanic === "reflection") counter += Math.round(loss * .12);
    source.hp = Math.max(0, source.hp - counter);
  };
  const support = (source, target, skill) => {
    if (skill.healMult) {
      const restored = Math.min(target.maxHp - target.hp, Math.floor(Math.round(effective(source) * skill.healMult * source.healBoost) / (target.dotT ? 2 : 1)));
      target.hp += restored; heals += restored;
    }
    if (skill.shieldMult) target.shield += Math.round(effective(source) * skill.shieldMult * source.healBoost);
    if (skill.teamAtkUp) {target.atkUp = skill.teamAtkUp; target.atkUpT = Math.max(1, skill.buffTurns || 0);}
    if (skill.rageGain) target.rage = Math.min(formula.rageMax, target.rage + skill.rageGain);
    const cleanses = Math.max(skill.cleanse || 0, source.card.id === "c13" ? 1 : 0);
    for (let index = 0; index < cleanses; index++) {
      if (target.dotT) target.dot = target.dotT = 0;
      else if (target.stunT) target.stunT = 0;
      else if (target.defBreakT) target.defBreak = target.defBreakT = 0;
      else if (target.slowT) target.slow = target.slowT = 0;
    }
  };
  const act = (unit, wave) => {
    if (unit.dotT > 0) {unit.hp = Math.max(0, unit.hp - unit.dot); if (--unit.dotT === 0) unit.dot = 0;}
    const foes = (unit.card ? wave : allies).filter(alive), team = (unit.card ? allies : wave).filter(alive);
    if (!alive(unit) || !foes.length) return;
    actions++;
    if (!unit.card) {
      if (mechanic === "fury") {unit.atkUp = Math.min(150, round * 12); unit.atkUpT = 2;}
      if (mechanic === "regrowth") unit.hp = Math.min(unit.maxHp, unit.hp + Math.floor(Math.round(unit.maxHp * .08) / (unit.dotT ? 4 : 1)));
      if (mechanic === "barrier" && round % 3 === 0) unit.shield = Math.min(unit.maxHp, unit.shield + Math.round(unit.maxHp * .12));
    }
    if (unit.stunT > 0) {unit.stunT--; stuns++; return;}
    const taunt = foes.find(foe => foe.taunt > 0);
    if (unit.card && unit.rage >= formula.rageMax) {
      unit.rage = unit.refund; casts++;
      const skill = unit.skill, mult = skill.mult * (1 + unit.skillBoost);
      if (skill.target === "allEnemies") {
        for (const foe of foes) {if (!alive(unit)) break; damage(unit, foe, mult, skill.ignoreDefPct); if (alive(foe) && skill.slow) {foe.slow = skill.slow; foe.slowT = Math.max(1, skill.slowTurns || 0);}}
      } else if (skill.target === "team" || skill.target === "self") {
        for (const target of skill.target === "self" ? [unit] : team) support(unit, target, skill);
        if (skill.taunt) unit.taunt = 2;
        if (skill.selfDefUp) {unit.defUp = skill.selfDefUp; unit.defUpT = 2;}
      } else if (skill.target === "ally") {
        const candidates = skill.extraTurn ? team.filter(ally => ally !== unit) : team;
        const target = candidates.length ? candidates.reduce((best, other) => (skill.extraTurn ? effective(other) > effective(best) : other.hp / other.maxHp < best.hp / best.maxHp) ? other : best) : null;
        if (target) {support(unit, target, skill); if (skill.extraTurn) target.extra = true;}
      } else {
        const target = taunt || foes.reduce((first, second) => second.hp < first.hp ? second : first);
        const hits = skill.hits || 1;
        for (let hit = 0; hit < hits && alive(unit) && alive(target); hit++) damage(unit, target, mult / hits, skill.ignoreDefPct);
        if (alive(target) && skill.defBreak) {target.defBreak = skill.defBreak; target.defBreakT = Math.max(1, skill.defBreakTurns || 0);}
        if (alive(target) && skill.stunChance && random() < skill.stunChance + (unit.ehr - target.res) / 200) target.stunT = Math.max(1, skill.stunTurns || 0);
      }
    } else {
      unit.rage = Math.min(formula.rageMax, unit.rage + formula.ragePerNormal + unit.bonusRage);
      const target = taunt || foes[Math.floor(random() * foes.length)];
      damage(unit, target, unit.card ? unit.normal : 1);
      if (!unit.card && alive(target)) {
        if (mechanic === "venom" && random() < Math.max(.1, .8 - target.res / 150)) {target.dot = Math.max(target.dot, Math.min(Math.round(target.maxHp * .02), Math.round(effective(unit) * .75)), 1); target.dotT = 2;}
        if (mechanic === "silence" && round % 2 === 0) target.rage = Math.max(0, target.rage - 15);
      }
      if (!unit.card) unit.rage = Math.min(formula.rageMax, unit.rage + 30);
    }
    for (const field of ["slow", "defBreak", "atkUp", "defUp"]) if (unit[field + "T"] && --unit[field + "T"] === 0) unit[field] = 0;
    if (unit.taunt > 0) unit.taunt--;
  };
  for (const wave of opponents) {
    while (wave.some(alive) && allies.some(alive) && round < 60) {
      round++;
      const order = [...allies, ...wave].filter(alive).sort((first, second) => second.spd * (100 - second.slow) - first.spd * (100 - first.slow));
      for (const unit of order) {
        if (!alive(unit)) continue;
        act(unit, wave);
        if (!wave.some(alive) || !allies.some(alive)) break;
        if (unit.extra) {unit.extra = false; act(unit, wave);}
      }
    }
    if (wave.some(alive) || !allies.some(alive)) break;
  }
  const surviving = allies.filter(alive).length, win = surviving > 0 && opponents.every(wave => !wave.some(alive));
  return {win, stars: win ? 1 + Number(surviving === allies.length) + Number(round <= stage.starRound) : 0, round, surviving, actions, casts, stuns, heals};
}
module.exports = {cards, strategies, pick, development, crew, waves, fight};
