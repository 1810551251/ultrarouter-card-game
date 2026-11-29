const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../..");
const baseline = "8877d515dcb59b481709a266d25ea9e156a57213";
const mode = process.argv[2] || "--check";
assert.ok(["--check", "--write"].includes(mode), "use --check or --write");

function source(file, revision) {
  const text = revision ? execFileSync("git", ["show", `${revision}:${file}`], {cwd: root, encoding: "utf8"}) : fs.readFileSync(path.join(root, file), "utf8");
  return text.replace(/\r\n/g, "\n");
}
function digest(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}
function frontend(revision) {
  const rules = JSON.parse(source("backend/model/gacha_dispatch.json", revision));
  const desk = source("js/dispatch.js", revision);
  const api = vm.runInNewContext([
    source("js/data.js", revision), source("js/ui.js", revision), desk,
    `({
      roster: GIRLS.map(({id, elem}) => [id, elem]),
      status: typeof dispatchLineupStatus === 'function' ? dispatchLineupStatus : undefined,
      page(clause, leader, squad, progress, claimed) {
        SAVE = {squad};
        return dispatchContractPage({id: leader}, rules, {id: clause, leader, progress, claimed});
      }
    })`,
  ].join("\n;\n"), {rules, document: {addEventListener() {}}, window: {addEventListener() {}}, Store: {sessionEpoch: 1, profile: {items: JSON.parse(source("backend/model/gacha_items.json", revision))}}});
  return {...api, rules, dispatchSHA256: digest(desk)};
}

const before = frontend(baseline), after = frontend();
const roster = JSON.parse(source("backend/model/gacha_catalog.json")).GIRLS.map(({id, elem}) => [id, elem]);
assert.equal(JSON.stringify(before.roster), JSON.stringify(roster));
assert.equal(JSON.stringify(after.roster), JSON.stringify(roster));
assert.deepEqual(after.rules.contracts, before.rules.contracts);
assert.equal(typeof after.status, "function");
const cards = new Map(roster), heroes = Array.from(cards.keys()).sort();
const clauses = after.rules.contracts;
assert.deepEqual(clauses.map(({id}) => id).sort(), ["breach", "choir", "courier"]);
const codes = ["ready", "leader", "size", "elements"];
const counts = () => Object.fromEntries(codes.map(code => [code, 0]));
const summary = {
  boundary: "Deterministic checks of UI eligibility and markup, not player frequencies, battles, persisted progress or payouts.",
  baseline, baseline_dispatch_sha256_lf: before.dispatchSHA256, current_dispatch_sha256_lf: after.dispatchSHA256,
  roster_id_element_sha256: digest(JSON.stringify(roster)), heroes: heroes.length, squad_limit: 4,
  selection: "All subsets of 1–4 heroes and every possible first slot; canonical order thereafter. For each, sign with the first hero, the second when present, and one absent hero. Also test all 28 signatures on an empty squad.",
  formations: 1, signed_formations: 0, status_checks: 0,
  statuses: Object.fromEntries(clauses.map(({id}) => [id, counts()])),
  squad_sizes: Array.from({length: 5}, (_, size) => ({size, signed_formations: 0, status_checks: 0})),
  rendered: {selection: "One witness per clause, actual first hero, squad size, signature relation and expected code, rendered by the actual contract page on both revisions.", paired_pages: 0, blocked_pairs: 0, baseline_specific_warnings: 0, current_specific_warnings: 0, separate_claim_state_pairs: 0},
};
const probes = new Set();
function oracle(clause, leader, squad, kinds) {
  if (!squad.length || leader !== squad[0]) return "leader";
  if (clause === "courier" && squad.length >= 3) return "size";
  if (clause === "choir" && kinds < 3) return "elements";
  return "ready";
}
function pageStatus(html) {
  return /data-dispatch-lineup="([^"]+)"/.exec(html)?.[1] || null;
}
function claimButton(html) {
  const button = html.match(/<button\b[^>]*data-desk-action="dispatch_contract_claim"[^>]*>([^<]*)<\/button>/);
  assert.ok(button, "signed page includes a claim button");
  return {enabled: !/\sdisabled(?:\s|>)/.test(button[0]), label: button[1]};
}
function inspect(squad, leader, relation, kinds) {
  summary.signed_formations++;
  summary.squad_sizes[squad.length].signed_formations++;
  for (const {id} of clauses) {
    const expected = oracle(id, leader, squad, kinds), actual = after.status(id, leader, squad);
    assert.equal(actual.code, expected);
    summary.status_checks++;
    summary.squad_sizes[squad.length].status_checks++;
    summary.statuses[id][actual.code]++;
    const key = [id, squad[0] || leader, squad.length, relation, expected].join(":");
    if (probes.has(key)) continue;
    probes.add(key);
    const prior = before.page(id, leader, squad, 0, false), current = after.page(id, leader, squad, 0, false);
    const oldCode = pageStatus(prior), newCode = pageStatus(current);
    assert.equal(oldCode, null);
    assert.equal(newCode, expected);
    assert.ok(actual.text && current.includes(actual.text));
    assert.equal(claimButton(prior).enabled, false);
    assert.equal(claimButton(current).enabled, false);
    summary.rendered.paired_pages++;
    if (expected !== "ready") {
      summary.rendered.blocked_pairs++;
      summary.rendered.baseline_specific_warnings += Number(oldCode === expected);
      summary.rendered.current_specific_warnings += Number(newCode === expected);
    }
  }
}
function visit(members, next) {
  if (members.length) {
    const kinds = new Set(members.map(id => cards.get(id))).size;
    const reserve = heroes.find(id => !members.includes(id));
    for (const first of members) {
      const squad = [first, ...members.filter(id => id !== first)];
      summary.formations++;
      inspect(squad, first, "first", kinds);
      if (squad.length >= 2) inspect(squad, squad[1], "other_slot", kinds);
      inspect(squad, reserve, "off_team", kinds);
    }
  }
  if (members.length === summary.squad_limit) return;
  for (let index = next; index < heroes.length; index++) visit([...members, heroes[index]], index + 1);
}
for (const hero of heroes) inspect([], hero, "empty", 0);
visit([], 0);
for (const {id, target} of clauses) {
  for (const [progress, claimed, expected] of [[target - 1, false, false], [target, false, true], [target, true, false]]) {
    for (const page of [before, after]) {
      const button = claimButton(page.page(id, heroes[0], [heroes[0]], progress, claimed));
      assert.equal(button.enabled, expected);
      assert.equal(button.label, claimed ? "已领取" : "交付战报领奖");
    }
    summary.rendered.separate_claim_state_pairs++;
  }
}

function chart(data) {
  const palette = {ready: "#137459", leader: "#365b97", size: "#b45515", elements: "#8b4788"};
  const labels = {ready: "编队符合", leader: "领队不符", size: "人数超限", elements: "元素不足"};
  const number = value => value.toLocaleString("en-US");
  const legend = codes.map((code, index) => `<rect x="${32 + index * 177}" y="97" width="15" height="15" fill="${palette[code]}"/><text x="${54 + index * 177}" y="110">${labels[code]}</text>`).join("\n");
  const rows = clauses.map(({id, name}, index) => {
    const outcome = data.statuses[id], total = Object.values(outcome).reduce((sum, value) => sum + value, 0);
    const top = 147 + index * 69;
    let offset = 136;
    const segments = codes.map(code => {
      const width = 655 * outcome[code] / total;
      const part = `<rect x="${offset.toFixed(3)}" y="${top - 15}" width="${width.toFixed(3)}" height="18" fill="${palette[code]}"><title>${name}：${labels[code]} ${number(outcome[code])}</title></rect>`;
      offset += width;
      return part;
    }).join("");
    return `<text x="32" y="${top}">${name}</text>${segments}<text x="136" y="${top + 24}" font-size="14">${codes.filter(code => outcome[code]).map(code => `${labels[code]} ${number(outcome[code])}`).join("　·　")}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 830 439" role="img" aria-labelledby="title desc">
<title id="title">限期委托：玩家编队资格矩阵</title><desc id="desc">三个条款各自的编队符合、领队不符、超员或元素不足的测试数量。这是规则覆盖，不是玩家的胜率或完成率。</desc>
<rect width="830" height="439" rx="16" fill="#f3f6fa"/><g font-family="system-ui,sans-serif" font-size="16" fill="#17293b">
<text x="32" y="40" font-size="26" font-weight="700">限期委托 · 编队资格矩阵</text>
<text x="32" y="73">${data.heroes} 位伙伴 × 3 项条款 · ${number(data.signed_formations)} 个签约编队组合 · ${number(data.status_checks)} 次正式函数校验</text>
${legend}\n${rows}
<path d="M32 328H798" stroke="#c2cbd5"/><text x="32" y="362" font-weight="700">不合格页面的具体提示：修前 ${data.rendered.baseline_specific_warnings}/${number(data.rendered.blocked_pairs)}　→　修后 ${number(data.rendered.current_specific_warnings)}/${number(data.rendered.blocked_pairs)}</text>
<text x="32" y="394" font-size="14">页面数字来自按原因分层、逐例对照的两版渲染；修前已有静态条款说明。</text>
<text x="32" y="417" font-size="14">只表示界面能否解释当前编队，不代表真实玩家分布、胜场、积分或奖励到账。</text></g></svg>\n`;
}
for (const [file, content] of [["lineup-matrix.json", JSON.stringify(summary, null, 2) + "\n"], ["lineup-matrix.svg", chart(summary)]]) {
  const destination = path.join(__dirname, file);
  if (mode === "--write") fs.writeFileSync(destination, content);
  else assert.equal(fs.readFileSync(destination, "utf8").replace(/\r\n/g, "\n"), content, `${file} differs; rerun with --write`);
}
console.log(JSON.stringify({formations: summary.formations, signed_formations: summary.signed_formations, status_checks: summary.status_checks, ...summary.rendered}, null, 2));
