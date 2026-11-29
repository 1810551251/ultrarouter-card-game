const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {root, catalog, encounters, applyDifficulty} = require("./encounters.cjs");
const {strategies, pick, development, crew, waves, fight} = require("./duel.cjs");

const table = require(path.join(root, "backend/model/gacha_difficulty.json"));
const mode = process.argv[2] || "--check";
assert.ok(["--check", "--write", "--check-sources"].includes(mode), "use --check, --check-sources or --write");
assert.deepEqual(new Set(Object.keys(table.stages)), new Set(encounters.map(stage => stage.key)));
const checkpoints = new Set(["s1", "s6", "s12", "v2h3", "v4n2", "r1", "n1", "n6", "res_caravan", "res_mine", "res_salvage", "training:3", "expedition:10", "weekly_boss", "dual_trial:1", "dual_trial:2"]);
const policyNames = Object.keys(strategies), profiles = ["low", "normal", "high"];
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const seed = (variant, ordinal) => Number.parseInt(hash(`issue6-v1/${variant}/${ordinal}`).slice(0, 8), 16) || 1;
const row = () => [0, 0, 0, 0, 0];
function record(values, outcome) {
  values[0]++; values[1] += +outcome.win; values[2] += +(outcome.stars === 3); values[3] += outcome.round; values[4] += outcome.surviving;
}
function rows() {return {before: row(), after: row()};}
const summary = {model: "Fixed-seed single-threaded JS action-level approximation, not Go/host or player telemetry.",
  catalog_combat_sha256: hash(JSON.stringify([catalog.GIRLS, catalog.STAGES, catalog.ENEMY_TPL, catalog.GROWTH, catalog.FORMULA])),
  difficulty_sha256: hash(JSON.stringify(table)),
  source_sha256_lf: Object.fromEntries(["gacha_game_battle.go", "gacha_voyage.go", "gacha_progression.go", "gacha_modes.go", "gacha_difficulty.go", "gacha_cultivation.json", "gacha_training.json"].map(name => [name, hash(fs.readFileSync(path.join(root, "backend/model", name), "utf8").replace(/\r\n/g, "\n"))])),
  cases: encounters.length, difficulty_keys: Object.keys(table.stages).length, ordinary_stage_ids: 70,
  sample_weights: "6 paired seeds on selected checkpoints; 1 on other variants; fixed SHA-256(stage variant, ordinal) seeds, never best-of selection. Separate 24 starter pairs and tuning probes.",
  checkpoint_keys: [...checkpoints], metrics: ["fights", "wins", "three_stars", "rounds_sum_including_losses", "survivors_sum"],
  main_fights: 0, main_actions: 0, added_probes: 0, route_fights: 0, by_stage: {}, by_band: {}, same_seed_strategy: {}, dual_both_wins: {}, starter_s1: rows(), tuning: {}, route_metrics: ["seeds", "reached_target_without_a_retry", "finished_route_without_a_retry", "target_isolated_wins", "target_isolated_three_stars"], farm_access: {}};
if (mode === "--check-sources") {
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, "results.json"), "utf8"));
  for (const key of ["catalog_combat_sha256", "difficulty_sha256", "source_sha256_lf", "cases", "difficulty_keys"]) assert.deepEqual(saved[key], summary[key], key);
  console.log(`Verified source fingerprints and ${summary.difficulty_keys} difficulty keys; no combat simulations executed.`);
  return;
}
const pairedDual = new Map();
function strengthPair(stage, policy, encounter) {
  if (stage.phase !== 2) return pick(encounter, policy);
  const first = encounters.find(option => option.phase === 1 && option.week === stage.week);
  const locked = pick(applyDifficulty(first, table), policy), reserve = pick(encounter, policy, locked);
  assert.ok(!locked.some(id => reserve.includes(id)));
  return reserve;
}
for (const original of encounters) {
  const current = applyDifficulty(original, table), times = checkpoints.has(original.key) ? 6 : 1;
  const variants = {before: original, after: current}, enemies = {before: waves(original), after: waves(current)};
  const stageRows = summary.by_stage[original.key] ||= {band: original.band, variants: 0, nominal_level: original.normalLevel, low: rows(), normal: rows(), high: rows(), normal_team: {}};
  stageRows.variants++;
  const group = summary.by_band[original.band] ||= {};
  for (const profile of profiles) {
    const plan = development(original, profile), tracker = {};
    const groupRows = group[profile] ||= {};
    for (const policy of policyNames) {
      const team = strengthPair(original, policy, current), players = crew(team, plan, original);
      const byPolicy = groupRows[policy] ||= rows();
      const equalTeam = profile === "normal" ? stageRows.normal_team[policy] ||= rows() : null;
      for (let ordinal = 0; ordinal < times; ordinal++) {
        for (const [label, encounter] of Object.entries(variants)) {
          const outcome = fight(players, enemies[label], encounter, seed(original.variant, ordinal));
          assert.ok(Number.isFinite(outcome.round) && outcome.round >= 1 && outcome.round <= 60);
          record(stageRows[profile][label], outcome);
          record(byPolicy[label], outcome);
          if (equalTeam) record(equalTeam[label], outcome);
          summary.main_fights++; summary.main_actions += outcome.actions;
          if (original.phase) {
            const run = `${original.week}/${profile}/${policy}/${ordinal}/${label}`;
            if (original.phase === 1) pairedDual.set(run, outcome.win);
            else {
              assert.ok(pairedDual.has(run));
              const route = (summary.dual_both_wins[profile] ||= {}), result = (route[policy] ||= {before: [0, 0], after: [0, 0]})[label];
              result[0]++; result[1] += Number(pairedDual.get(run) && outcome.win); pairedDual.delete(run);
            }
          }
          if (profile !== "normal") continue;
          const key = label + ordinal;
          if (policy === "attack") {tracker[key] = outcome; continue;}
          const base = tracker[key], byBand = summary.same_seed_strategy[original.band] ||= {};
          const contrast = (byBand[policy] ||= {before: [0, 0, 0, 0, 0], after: [0, 0, 0, 0, 0]})[label];
          contrast[0]++; contrast[1] += +(!base.win && outcome.win); contrast[2] += +(base.win && !outcome.win);
          contrast[3] += +(base.stars !== 3 && outcome.stars === 3); contrast[4] += +(base.stars === 3 && outcome.stars !== 3);
        }
      }
    }
  }
}
assert.equal(pairedDual.size, 0);
const first = encounters.find(stage => stage.key === "s1"), starters = ["c08", "c06", "c01", "c12"];
const fresh = crew(starters, {level: 1, star: 1, skill: 0}, first, starters);
for (let ordinal = 0; ordinal < 24; ordinal++) {
  for (const [label, stage] of Object.entries({before: first, after: applyDifficulty(first, table)})) {
    record(summary.starter_s1[label], fight(fresh, waves(stage), stage, seed("fresh_s1", ordinal)));
    summary.added_probes++;
  }
}
assert.deepEqual(summary.starter_s1.before, summary.starter_s1.after, "do not silently raise the starter gate");
for (const [target, choices] of Object.entries({weekly_boss: [6, 9], res_mine: [5, 6, 7]})) {
  const probes = encounters.filter(stage => stage.key === target);
  const output = summary.tuning[target] = {};
  for (const tier of choices) {
    const forced = {...table, stages: {...table.stages, [target]: tier}}, result = output[tier] = {};
    for (const original of probes) {
      const current = applyDifficulty(original, forced), foes = waves(current);
      for (const profile of profiles) for (const policy of policyNames) {
        const entry = result[profile] ||= row(), team = crew(pick(current, policy), development(original, profile), original);
        for (let ordinal = 0; ordinal < 4; ordinal++) {record(entry, fight(team, foes, current, seed(original.variant, ordinal))); summary.added_probes++;}
      }
    }
  }
}
const pathTo = [], entryPoints = new Map();
for (let chapter = 0; chapter < 4; chapter++) {
  for (const point of catalog.STAGES.slice(3 * chapter, 3 * chapter + 3)) {
    pathTo.push(point.id);
    entryPoints.set(point.id, [...pathTo]);
  }
  for (let station = 1; station <= 5; station++) pathTo.push(`v${chapter + 1}s${station}`);
}
for (const [target, gate] of Object.entries({s12: "s12", res_caravan: "s4"})) {
  const route = [...entryPoints.get(gate)];
  if (target !== gate) route.push(target);
  const original = encounters.find(stage => stage.key === target);
  const stats = summary.farm_access[target] = {route, by_profile: {}};
  for (const profile of profiles) {
    const plan = development(original, profile), entry = stats.by_profile[profile] = {plan, teams: {}};
    for (const policy of policyNames) {
      const cases = route.map(id => {
        const stage = applyDifficulty(encounters.find(candidate => candidate.key === id), table);
        return {stage, allies: crew(pick(stage, policy), plan, stage), foes: waves(stage)};
      });
      const tally = entry.teams[policy] = [0, 0, 0, 0, 0];
      for (let ordinal = 0; ordinal < 24; ordinal++) {
        tally[0]++;
        let reached = true;
        for (const test of cases) {
          if (!reached && test.stage.key !== target) continue;
          const outcome = fight(test.allies, test.foes, test.stage, seed(`access:${target}:${test.stage.key}`, ordinal));
          summary.route_fights++;
          if (test.stage.key === target) {
            tally[1] += +reached; tally[2] += +(reached && outcome.win); tally[3] += +outcome.win; tally[4] += +(outcome.stars === 3);
          } else reached = reached && outcome.win;
        }
      }
    }
  }
}
function svg() {
  const ids = ["s1", "s12", "res_caravan", "res_mine", "res_salvage", "v4n2", "n1", "expedition:10", "weekly_boss"];
  const labels = ["初始主线", "主线终关", "金币护运", "星锻井", "打捞湾", "第四章梦魇终关", "火系噩梦裂隙", "远征第十层", "轮换周首领"];
  const paint = (value, baseline, x, y) => {
    const width = 120, percent = Math.round(value[1] / value[0] * 100), old = baseline[1] / baseline[0];
    return `<rect x="${x}" y="${y}" width="${width}" height="12" rx="3" fill="#dbe4ec"/><rect x="${x}" y="${y}" width="${(width * value[1] / value[0]).toFixed(2)}" height="12" rx="3" fill="#14735d"/><path d="M${(x + width * old).toFixed(2)} ${y - 3}v19" stroke="#98551b" stroke-width="2"/><text x="${x + width + 8}" y="${y + 12}" font-size="15">${percent}%</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 850 486" role="img" aria-labelledby="title description"><title id="title">行动级抽样：同一关卡在不同练度的通过率</title><desc id="description">每行汇总四种同稀有度阵容。绿条为新难度，棕线为原难度。不是线上胜率。</desc><rect width="850" height="486" rx="16" fill="#f4f7f9"/><g font-family="system-ui,sans-serif" fill="#182a3a" font-size="16">
<text x="30" y="40" font-size="25" font-weight="700">攻略难度 · 同种子动作级对照</text><text x="30" y="70">绿条：新难度的样本通关率　棕线：未加档原值　每行合并四种阵容</text>
<text x="180" y="109">低练</text><text x="392" y="109">同档</text><text x="604" y="109">成型</text>
${ids.map((id, index) => {const y = 137 + index * 33; return `<text x="30" y="${y + 12}">${labels[index]}</text>` + profiles.map((profile, position) => {const data = summary.by_stage[id][profile]; return paint(data.after, data.before, 180 + position * 212, y);}).join("");}).join("\n")}
<text x="30" y="454" font-size="14">覆盖 ${summary.difficulty_keys} 个规则键、${summary.cases} 个场景变体；比例不是实际账号、数据库或 Go 引擎的实测胜率。</text></g></svg>\n`;
}
const simplify = JSON.stringify(summary).replace(/,"(by_stage|by_band|same_seed_strategy|dual_both_wins|starter_s1|tuning|farm_access)":/g, ',\n"$1":').replace(/},"([^"]+)":\{"band":/g, '},\n"$1":{"band":') + "\n";
for (const [file, content] of [["results.json", simplify], ["difficulty.svg", svg()]]) {
  const destination = path.join(__dirname, file);
  if (mode === "--write") fs.writeFileSync(destination, content);
  else assert.ok(fs.readFileSync(destination, "utf8").replace(/\r\n/g, "\n") === content, `${file} differs; review rule changes and rerun with --write`);
}
console.log(JSON.stringify({keys: summary.difficulty_keys, stage_variants: summary.cases, main_fights: summary.main_fights, actions: summary.main_actions, separate_probes: summary.added_probes, route_fights: summary.route_fights, starter_s1: summary.starter_s1, tuning: summary.tuning}));
