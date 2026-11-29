const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(__dirname, '../../../backend/model/gacha_modes.go'), 'utf8').replace(/\s+/g, '');
for (const rule of [
  'ifguild.Week!=week{guild.Week,guild.BossMaxHP,guild.BossHP,guild.TotalDamage=week,gachaGuildBossMaxHP,gachaGuildBossMaxHP,0guild.BossEdition=1',
  'ifguild.BossEdition!=1||guild.BossMaxHP<=0||!validGachaWeek(guild.Week){return0,100}',
  'if3*guild.BossHP<=2*guild.BossMaxHP{phase=2}if3*guild.BossHP<=guild.BossMaxHP{phase=3}ifphase==1{returnphase,100}',
  'girl:=gachaGirl(squad[0])', 'gachaElementMultiplier(girl.Elem,weeklyBossElement(guild.Week));multiplier>1',
  'slices.ContainsFunc(squad,func(idstring)bool{girl:=gachaGirl(id)returngirl!=nil&&(girl.Role=="tank"||girl.Role=="heal")})',
  'ifstate.Daily.GuildAttacked||owner.Guild.BossHP<=0', 'state.Daily.GuildAttacked=true', 'owner.Guild.BossHP-=damage',
]) assert.ok(source.includes(rule), `正式公会规则已变更，请核对枚举：${rule}`);

function numbers(pattern) {
  const match = source.match(pattern);
  assert.ok(match, `无法识别正式公会规则：${pattern}`);
  return match.slice(1).map(Number);
}
const [maxHP] = numbers(/gachaGuildBossMaxHP=(\d+)/);
const [memberLimit] = numbers(/gachaGuildMemberLimit=(\d+)/);
const [lowRoll, highRoll] = numbers(/variance,err:=gachaRandomRange\(\[2\]int\{(\d+),(\d+)\}\)/);
const [minimum, maximum, factor, divisor, scale] = numbers(/damage:=min\(owner\.Guild\.BossHP,max\((\d+),min\((\d+),int\(int64\(power\)\*int64\(variance\)\*(\d+)\/(\d+)\)\*percent\/(\d+)\)\)\)/);
const [base, perPhase] = numbers(/percent:=(\d+)-(\d+)\*phase/);
const [leaderBonus] = numbers(/multiplier>1\{percent\+=(\d+)\*\(phase-1\)/);
const [supportBonus] = numbers(/girl\.Role=="heal"\)\}\)\{percent\+=(\d+)\*\(phase-1\)/);
const formations = [
  {key:'neither', leader:false, support:false}, {key:'support', leader:false, support:true},
  {key:'leader', leader:true, support:false}, {key:'both', leader:true, support:true},
];
const partySizes = [1, 2, 4, memberLimit];
const rolls = Array.from({length:highRoll - lowRoll + 1}, (_, index) => lowRoll + index);
const phaseAt = hp => 3 * hp <= maxHP ? 3 : 3 * hp <= 2 * maxHP ? 2 : 1;

function evaluate(power, formation, edition = 1) {
  const phases = [1, 2, 3].map(phase => {
    const percent = edition !== 1 || phase === 1 ? 100 : base - perPhase * phase + (phase - 1) * (Number(formation.leader) * leaderBonus + Number(formation.support) * supportBonus);
    const damage = rolls.map(roll => Math.max(minimum, Math.min(maximum, Math.floor(Math.floor(power * roll * factor / divisor) * percent / scale))));
    return {phase, percent, damage};
  });
  const hits = phases.map(row => [...new Set(row.damage)]);
  const memo = new Map([[0, [0, 0]]]);
  function from(hp) {
    if (memo.has(hp)) return memo.get(hp);
    let fastest = Infinity, slowest = 0;
    for (const damage of hits[phaseAt(hp) - 1]) {
      const [low, high] = from(Math.max(0, hp - damage));
      fastest = Math.min(fastest, low + 1);
      slowest = Math.max(slowest, high + 1);
    }
    const counts = [fastest, slowest];
    memo.set(hp, counts);
    return counts;
  }
  const attacks = from(maxHP);
  const days = Object.fromEntries(partySizes.map(size => [size, attacks.map(count => Math.ceil(count / size))]));
  return {power, formation:formation.key, phases, attacks, days};
}

const powers = [1000, 5000, 10000, 20000];
const scenarios = powers.flatMap(power => formations.map(formation => evaluate(power, formation)));
const legacy = powers.map(power => evaluate(power, formations[0], 0));
assert.deepEqual([phaseAt(16001), phaseAt(16000), phaseAt(8001), phaseAt(8000)], [1, 2, 2, 3]);
assert.deepEqual(scenarios.filter(row => row.power === 5000).map(row => row.phases.map(phase => phase.percent)), [[100,80,55],[100,85,65],[100,95,85],[100,100,95]]);
assert.ok(scenarios.filter(row => row.power === 1000).every(row => row.attacks[0] === 96 && row.attacks[1] === 96));
assert.deepEqual(legacy.at(-1).attacks, [8,8]);
const uniqueRollCases = scenarios.reduce((count, row) => count + row.phases.reduce((sum, phase) => sum + phase.damage.length, 0), 0);
assert.equal(uniqueRollCases, 1008);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({maxHP, rolls, uniqueRollCases, scenarios, legacy}, null, 2));
} else {
  const range = values => values[0] === values.at(-1) ? String(values[0]) : `${values[0]}–${values.at(-1)}`;
  console.log(`${uniqueRollCases} 单击条件；满血 ${maxHP}；天数超过 7 即本周无法按该路径击杀。`);
  console.log(['版本','战力','克制/辅助条件','阶段1/2/3单击','总击数',...partySizes.map(size => `${size}人天数`)].join('\t'));
  for (const [edition, rows] of [['现', scenarios], ['旧', legacy]]) {
    for (const row of rows) console.log([edition, row.power, row.formation, row.phases.map(phase => range(phase.damage)).join('/'), range(row.attacks), ...partySizes.map(size => range(row.days[size]))].join('\t'));
  }
}
