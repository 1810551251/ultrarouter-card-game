const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "../../..");
const catalog = require(path.join(root, "backend/model/gacha_catalog.json"));
const resources = [
  ["res_manifest", 12, 1, 2, "plant", "", 8], ["res_forge", 22, 2, 2, "fire", "fury", 13],
  ["res_ink", 30, 1, 3, "water", "barrier", 20], ["res_caravan", 38, 2, 3, "time", "silence", 27],
  ["res_mine", 48, 2, 2, "dark", "venom", 34], ["res_salvage", 60, 2, 3, "star", "reflection", 42],
];
const regions = [["plant", "regrowth"], ["fire", "fury"], ["water", "barrier"], ["star", "reflection"]];
const rotations = [["fire", "fury"], ["plant", "regrowth"], ["water", "barrier"], ["star", "reflection"], ["dark", "venom"], ["time", "silence"]];
const trialMechanic = {tank: "reflection", heal: "venom", support: "silence", sdps: "barrier", adps: "regrowth"};
const dualMechanics = ["barrier", "regrowth", "reflection", "silence", "venom", "fury"];
const encounters = [];
function add(key, band, normalLevel, stage, variant = key) {
  encounters.push({key, band, normalLevel, variant, waves: 1, enemyCount: 2, starRound: 12, ...stage});
}
for (const [index, stage] of catalog.STAGES.entries()) {
  const band = stage.relicTier === 2 ? "apex_rift" : stage.relicTier === 1 ? "rift" : "story_original";
  const normalLevel = index < 12 ? [3, 7, 12, 18, 26, 32, 37, 42, 47, 52, 58, 64][index] : index < 18 ? 46 + (index - 12) * 2 : 70 + (index - 18) * 3;
  add(stage.id, band, normalLevel, stage);
}
for (const [chapterIndex, [enemyElem, mechanic]] of regions.entries()) {
  const base = catalog.STAGES[chapterIndex * 3 + 2];
  for (const [tier, [mode, count, band]] of [["s", 5, "story_chart"], ["h", 3, "hard_chart"], ["n", 2, "nightmare_chart"]].entries()) {
    for (let node = 0; node < count; node++) {
      const hasBoss = node === count - 1;
      add(`v${chapterIndex + 1}${mode}${node + 1}`, band, 14 + chapterIndex * 15 + node * 2 + tier * 10,
        {enemyLv: base.enemyLv + 2 * node + tier * 12, enemyElem, waves: 1 + tier, enemyCount: 2 + Math.floor(chapterIndex / 2), starRound: 6 + tier * 2, hasBoss, mechanic: tier || hasBoss ? mechanic : ""});
    }
  }
}
for (const [index, [key, enemyLv, waves, enemyCount, enemyElem, mechanic, normalLevel]] of resources.entries()) {
  add(key, "resources", normalLevel, {enemyLv, waves, enemyCount, enemyElem, mechanic, starRound: 6 + waves, hasBoss: index >= 4});
}
assert.equal(encounters.length, 70);
for (let tier = 1; tier <= 3; tier++) add(`training:${tier}`, "training", [3, 24, 40][tier - 1], {enemyLv: 1});
for (const girl of catalog.GIRLS) {
  for (let rank = 1; rank <= 3; rank++) add(`awakening:${rank}`, "awakening", 30 + rank * 10, {
    enemyLv: 20 + rank * 10, hpScale: 1 + rank * .25, enemyElem: girl.elem, mandatory: girl.id, rank,
    mechanic: rank < 2 ? "" : trialMechanic[girl.role], enemyCount: rank < 2 ? 2 : 3, atkScale: rank < 2 ? 1 : 1.1,
    waves: rank === 3 ? 2 : 1, starRound: rank === 3 ? 18 : 12, enemyRes: rank === 3 ? 15 : 0,
  }, `awakening:${girl.id}:${rank}`);
}
for (const [offset, [element, mechanic]] of rotations.entries()) {
  const week = `2026-W${String(offset + 1).padStart(2, "0")}`;
  const sum = Array.from(week).reduce((total, char) => total + char.charCodeAt(0), 0);
  for (const phase of [1, 2]) add(`dual_trial:${phase}`, "dual_trial", 47, {
    phase, week, enemyLv: 62, enemyElem: element, mechanic: dualMechanics[(sum + (phase - 1) * 2) % 6], hpScale: phase === 1 ? 2.2 : 3, atkScale: 1.3, enemyRes: 20,
    waves: phase === 1 ? 2 : 1, enemyCount: phase === 1 ? 3 : 2, hasBoss: phase === 2,
  }, `dual_trial:${phase}:${week}`);
  for (let floor = 1; floor <= 10; floor++) {
    const hasBoss = floor % 5 === 0;
    if (offset && !hasBoss) continue;
    add(`expedition:${floor}`, "expedition", 8 + floor * 2, {enemyLv: 10 + floor * 3, enemyCount: hasBoss ? 1 : 2 + Math.floor(floor / 4),
      hasBoss, bossElem: hasBoss ? element : "", bossHpM: hasBoss ? 1 + floor * .12 : 1, bossAtkM: hasBoss ? 1 + floor * .04 : 1, starRound: 4 + floor,
    }, hasBoss ? `expedition:${floor}:${week}` : `expedition:${floor}`);
  }
  add("weekly_boss", "weekly_boss", 42, {week, enemyLv: 42, hasBoss: true, enemyCount: 1, bossElem: element, bossHpM: 2.2, bossAtkM: 1.15, mechanic}, `weekly_boss:${week}`);
}
assert.equal(new Set(encounters.map(stage => stage.key)).size, 89);
function applyDifficulty(stage, table) {
  if (!table) return stage;
  const tier = table.tiers[table.stages[stage.key]], overrides = table.encounters?.[stage.key] || {};
  assert.ok(tier, `missing difficulty for ${stage.key}`);
  return {...stage, enemyLv: overrides.level || stage.enemyLv, enemyElem: stage.enemyElem || overrides.element, mechanic: stage.mechanic || overrides.mechanic,
    hpScale: Math.max(1, stage.hpScale || 1) * tier.hp / 100, atkScale: Math.max(1, stage.atkScale || 1) * tier.atk / 100, defScale: Math.max(1, stage.defScale || 1) * tier.def / 100};
}
module.exports = {catalog, root, encounters, applyDifficulty};
