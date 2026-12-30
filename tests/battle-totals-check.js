const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {JSDOM} = require("jsdom");
const read = f => fs.readFileSync(f, "utf8");

test("both teams share a scale, keep exact labels and handle empty categories safely", t => {
  const dom = new JSDOM("<body></body>");
  t.after(() => dom.window.close());
  const {document} = dom.window;
  const ctx = {window:dom.window,document,esc:s=>String(s).replaceAll("<","&lt;")};
  const render = vm.runInNewContext(read("frontend/js/features/battle/battle.js")+";battleStatsMarkup",ctx);
  const report = {stats:{cards:[[{name:"<svg>",damage:200,taken:15,healing:1000,shielding:5}], [{name:"乙",damage:100,wave:2}]]}};
  document.body.innerHTML = render(report,true);
  assert.ok(document.querySelector("details").open);
  assert.equal(document.querySelector("svg"),null);
  assert.equal(document.querySelectorAll(".bt-line").length,10);
  assert.deepEqual([...document.querySelectorAll(".bt-damage b")].map(el=>el.style.width),["100%","50%"]);
  assert.equal(document.querySelector(".bt-healing output").textContent,"1,000");
  assert.equal(document.querySelector(".bt-absorbed b").style.width,"0%");
  assert.match(document.body.textContent,/第 2 波/);
  assert.equal(render({}),"");
  assert.doesNotMatch(read("index.html"),/battle-log|toggleBattleLog/);
});

test("rank percentage curves only accelerate the top grade after 15",()=>{
  for(const [kind,top,lower] of [["gems","stellar","red"],["chips-v4","origin","chaos"],["curios","apocalypse","galaxy"]]){
    const fn=vm.runInNewContext(read("frontend/js/features/progression/"+kind+".js")+";"+kind.split("-")[0]+"RankSteps",{window:{},document:{addEventListener(){}}});
    assert.deepEqual([15,16,19,20,25,60].map(rank=>fn({quality:top,rank})),[14,15.5,20,23.5,33,99.5]);
    assert.equal(fn({quality:lower,rank:60}),59);
  }
});
