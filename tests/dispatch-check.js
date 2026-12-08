const { scriptPath } = require("./helpers/game-source.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {JSDOM} = require("jsdom");
const read = name => fs.readFileSync(path.join(__dirname,"..",name),"utf8");
const catalog = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));

function previewDesk(context) {
  const env=desk(context), {view,state,bureau,rules,room}=env;
  Object.assign(state,{cleared:{s1:true},stars:{s1:3},mode_squads:{voyage:['c01']}});
  bureau.contract={id:'courier',leader:'c01',progress:0,rule_version:3,revision:1,rule:rules.contracts[0],terms:[{id:'a4',name:'独行',passed:0}]};
  view.Store.profile.voyage={stages:{s1:{id:'s1',name:'主线试算',kind:'story',sweep_prize:[{item:'gold',amount:1}]},r1:{id:'r1',name:'裂隙试算',kind:'rift',relicTier:1,sweep_prize:[]},locked:{id:'locked',name:'未解锁关卡',kind:'story',unlockStage:'s99'}}};
  room('contract');return env;
}

function previewResponse(env) {
  return {contract_preview:{stage:'s1',stage_name:'主线试算',day:env.day,revision:1,squad:['c01'],squad_source:'mode_squads.voyage',sweep:false,samples:12,base:{passed:6,low:.25,high:.75},terms:{a4:{passed:6,low:.25,high:.75}},issues:[{code:'MEMBER_FALLEN',text:'须全员存活',count:6}]}};
}

test('exclusive orders bind the server commissioner, preserve the daily limit and send a dated revision',async context=>{
  const env=desk(context), {view,state,bureau,rules,calls,find,room,day}=env;
  state.dispatch.credit=450;state.girls.c12={star:1,level:1};
  bureau.order={revision:1,girl_id:'c12',element:'water',role:'heal',rule:{...rules.contracts[0],name:'专属委托',reward:{field_notes:3,gear_plate:6}}};
  room('contract');view.dispatchToggleTerm('courier','a1');
  await view.dispatchAction('contract_exclusive_sign');
  assert.deepEqual(calls.at(-1),['contract_exclusive_sign',{item_id:day,count:1,choice:'courier+a1'}]);
  assert.equal(Object.hasOwn(calls.at(-1)[1],'girl_id'),false);
  assert.equal(bureau.contract,undefined);
  bureau.contract={id:'courier',leader:'c12',progress:0,rule:rules.contracts[0],rule_version:3,revision:1,order:bureau.order};
  view.paintWorkshop();assert.equal(find('[data-desk-action="contract_exclusive_sign"]').disabled,true);
  assert.equal(find('[data-desk-action="contract_order_reroll"]').disabled,true);
  const n=calls.length;await view.dispatchAction('contract_exclusive_sign');assert.equal(calls.length,n);
});

test('exclusive reroll switches between funded gold and weekly free choices and locks the second attempt',async context=>{
  const {view,state,bureau,rules,calls,find,room,day}=desk(context);
  state.dispatch.credit=450;state.girls.c12={star:1,level:1};state.gold=599;
  bureau.order={revision:1,girl_id:'c12',element:'water',role:'heal',rule:rules.contracts[0]};
  room('contract');assert.equal(find('[data-desk-action="contract_order_reroll"]').disabled,true);
  state.gold=600;view.paintWorkshop();await view.dispatchAction('contract_order_reroll');
  assert.deepEqual(calls.at(-1),['contract_order_reroll',{item_id:day,count:1,choice:'gold'}]);
  state.dispatch.credit=700;state.gold=0;view.paintWorkshop();await view.dispatchAction('contract_order_reroll');
  assert.deepEqual(calls.at(-1),['contract_order_reroll',{item_id:day,count:1,choice:'free'}]);
  state.dispatch.free_order_week=state.dispatch.mosaic.week;view.paintWorkshop();
  assert.equal(find('[data-desk-action="contract_order_reroll"]').disabled,true);
  bureau.order.revision=2;state.gold=600;view.paintWorkshop();
  assert.equal(find('[data-desk-action="contract_order_reroll"]').disabled,true);
});

test('letters require three pages and a one-time server claim without local shard grants',async context=>{
  const {view,state,calls,find,room,day}=desk(context);
  state.dispatch.letters={c01:2};room('contract');assert.equal(find('[data-desk-action="contract_letter_claim"]').disabled,true);
  state.dispatch.letters.c01=3;view.paintWorkshop();await view.dispatchAction('contract_letter_claim','c01');
  assert.deepEqual(calls.at(-1),['contract_letter_claim',{item_id:day,choice:'c01'}]);
  assert.equal(state.girls.c01.shards,undefined);
  state.dispatch.letter_claimed={c01:true};view.paintWorkshop();assert.equal(find('[data-desk-action="contract_letter_claim"]').disabled,true);
});

test('an untouched base contract can resign to the exclusive order once with all add-ons cleared',async context=>{
  const {view,state,bureau,rules,calls,find,room,day}=desk(context);
  state.dispatch.credit=450;state.girls.c12={star:1,level:1};
  bureau.order={revision:2,girl_id:'c12',element:'water',role:'heal',rule:rules.contracts[0]};
  bureau.contract={id:'choir',leader:'c01',progress:0,rule_version:3,revision:1,started:false,rule:rules.contracts[2]};
  room('contract');await view.dispatchAction('contract_exclusive_sign');
  assert.deepEqual(calls.at(-1),['contract_exclusive_sign',{item_id:day,count:2,choice:'courier'}]);
  bureau.contract.started=true;view.paintWorkshop();assert.equal(find('[data-desk-action="contract_exclusive_sign"]').disabled,true);
});

test('contract diagnostics show missing functions and branch reasons from the server',async context=>{
  const env=previewDesk(context), {view,find}=env, response=previewResponse(env);
  response.contract_preview.diagnosis={needs:[{id:'cleanse',name:'净化',covered:false,reason:'本关有毒雾'}],suggestions:[{girl_id:'c01',name:'守护',rank:2,needs:['净化']}]};
  view.Store.mutate=async()=>response;await view.dispatchContractPreview();
  assert.match(find('[data-contract-preview-result]').textContent,/净化 · 当前队伍缺少：本关有毒雾/);
  assert.match(find('[data-contract-preview-result]').textContent,/守护 2阶：可补充净化/);
  assert.match(find('[data-contract-preview-result]').textContent,/建议不代表已解锁/);
});

test('free contract preview uses only stage, date, signed revision and mode and displays server estimates',async context=>{
  const env=previewDesk(context), {view,state,bureau,find,calls}=env;
  assert.equal(find('[data-contract-preview-stage]').options.length,2);
  view.Store.mutate=async (action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return previewResponse(env);};
  const before=JSON.stringify(state);
  await view.dispatchContractPreview();
  assert.deepEqual(calls,[['contract_preview',{item_id:'s1',choice:env.day,count:1,enabled:false}]]);
  assert.equal(JSON.stringify(state),before);
  assert.match(find('[data-contract-preview-result]').textContent,/6\/12.*25%～75%/);
  assert.match(find('[data-contract-preview-result]').textContent,/95%.*不保证/);
  assert.equal(find('[data-contract-issue]').dataset.contractIssue,'MEMBER_FALLEN');
  assert.equal(find('[data-desk-action="contract_resign"]').disabled,false);
  state.girls.c01.level++;
  view.paintWorkshop();assert.equal(find('[data-contract-preview-result]'),null);
  bureau.contract.progress=2;view.paintWorkshop();assert.equal(find('[data-contract-preview-start]'),null);
});

test('contract preview disables unsupported sweeps and never allows the client to supply a lineup',async context=>{
  const {view,find,calls}=previewDesk(context);
  view.dispatchPreviewPick('stage','r1');
  assert.equal(find('[data-contract-preview-mode] option[value="sweep"]').disabled,true);
  view.dispatchPreviewPick('mode','sweep');
  assert.equal(find('[data-contract-preview-start]').disabled,true);
  await view.dispatchContractPreview();assert.equal(calls.length,0);
  view.dispatchPreviewPick('mode','manual');await view.dispatchContractPreview();
  assert.equal(calls[0][1].item_id,'r1');assert.equal(calls[0][1].enabled,false);
  assert.equal(Object.hasOwn(calls[0][1],'squad'),false);
});

test('contract preview blocks duplicate clicks and ignores stale account or date responses',async context=>{
  const env=previewDesk(context), {view,state,find,calls}=env;
  let resolve;
  view.Store.mutate=(action,fields)=>{calls.push([action,fields]);return new Promise(done=>{resolve=done;});};
  const pending=view.dispatchContractPreview();await view.dispatchContractPreview();
  assert.equal(calls.length,1);assert.equal(find('[data-contract-preview-start]').disabled,true);
  state.daily.date='2026-11-27';resolve(previewResponse(env));await pending;
  assert.equal(find('[data-contract-preview-result]'),null);
  const next=view.dispatchContractPreview();view.Store.sessionEpoch++;resolve(previewResponse(env));await next;
  view.openWorkshop('c01','dispatch');view.setDispatchRoom('contract');assert.equal(find('[data-contract-preview-result]'),null);
  assert.equal(find('[data-contract-preview-start]').disabled,false);
});

test('contract preview exposes entry failures without inventing a zero percent result',async context=>{
  const env=previewDesk(context), {view,find}=env;
  const response=previewResponse(env);response.contract_preview.samples=0;
  response.contract_preview.issues=[{code:'STAGE_TYPE_MISMATCH',text:'须挑战主线 <script>bad()</script>'}];
  view.Store.mutate=async()=>response;await view.dispatchContractPreview();
  assert.match(find('[data-contract-preview-result]').textContent,/尚未进行模拟/);
  assert.doesNotMatch(find('[data-contract-preview-result]').textContent,/估计通过率/);
  assert.equal(find('[data-contract-preview-result] script'),null);
});

function desk(context) {
  const dom = new JSDOM(read("index.html"),{runScripts:"outside-only"}); context.after(() => dom.window.close());
  dom.window.eval(["config","store","data","ui","progression","atelier","voyage","dispatch","workshop"].map(name => read(scriptPath(name))).join("\n;\n") + `\nfunction requireGame(){return Store.ready()}\nwindow.deskTest={Store,openWorkshop,paintWorkshop,setDispatchRoom,dispatchAction,dispatchClockPick,dispatchInk,dispatchPick,dispatchEvidenceBag,dispatchToggleTerm,dispatchContractPreview,dispatchPreviewPick,setup(value){SAVE=value}};`);
  const view = dom.window.deskTest, document = dom.window.document, rules = catalog("dispatch"), day = "2026-11-26";
  const bureau = {clock:{hints:[{a:"moon",op:"next",b:"ash"},{a:"tide",op:"notfirst"}],guesses:[],solved:false},route:{tiles:"cache fog spring vault spring beacon fog cache spring beacon vault spring".split(" "),track:[],status:"open",light:5,cargo:0},mirror:{roster:rules.mirrors[0].pool,scene:0,attempts:0,won:false}};
  const state = {girls:{c01:{level:12,star:2}},squad:["c01"],mats:{},gold:50,dispatch:{relics:{},mosaic:{week:"2026-W48",cleared:0,marks:[0,4,8]}},daily:{date:day,dispatch:bureau},casebook:{evidence:{ember:1,echo:3},endings:{silent_bell:{revealed:1}}}};
  view.Store.profile = {dispatch:rules,cases:catalog("cases"),items:catalog("items"),cultivation:catalog("cultivation"),equipment:catalog("equipment")}; view.Store.ready = () => true; view.setup(state);
  const calls = []; view.Store.mutate = async (action,fields) => {calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  view.openWorkshop("c01","dispatch"); const find = selector => document.querySelector(selector), room = name => view.setDispatchRoom(name);
  return {view,state,rules,bureau,calls,find,room,day,document};
}

test('borrowed leaders expire by contract and do not leak into a new signing day',context=>{
  const {view,state,bureau,rules,room,document,day}=desk(context);
  state.mode_squads={voyage:['c01']};
  bureau.contract={id:'courier',leader:'c12',progress:0,claimed:false,revision:1,rule:rules.contracts[0]};
  state.friends={lease:{girl_id:'c12',friend_id:2,contract_day:day,revision:1}};
  room('contract');assert.match(document.body.textContent,/当前编队符合出战条件/);
  state.friends.lease.contract_day='2026-11-25';view.paintWorkshop();
  assert.match(document.body.textContent,/请将签约角色放在航线编队第一位/);
  state.friends={borrow:{girl_id:'c12',friend_id:2,day:'2026-11-25'}};view.paintWorkshop();
  assert.match(document.body.textContent,/请将签约角色放在航线编队第一位/);
});

test('midnight signing uses the server-issued day while other desks use the calendar day',async context=>{
  const {view,state,calls,room,day}=desk(context);
  state.dispatch.signing_day='2026-11-25';room('contract');
  await view.dispatchAction('contract_sign','courier');
  assert.equal(calls.at(-1)[1].item_id,'2026-11-25');
  room('clock');view.dispatchClockPick('ash');view.dispatchClockPick('moon');view.dispatchClockPick('tide');
  await view.dispatchAction('clock_align');assert.equal(calls.at(-1)[1].item_id,day);
});

test("seven actual desks share an authoritative profile; old hosts do not advertise them", context => {
  const {view,room,find,document} = desk(context);
  assert.equal(document.querySelectorAll("[data-dispatch-tab]").length,7);
  for (const name of ["clock","route","mosaic","mirror","contract","relic"]) {room(name);assert.equal(find("#dispatch-panel").dataset.deskRoom,name);assert.ok(find("#dispatch-panel .dp-sheet button"));}
  assert.match(view.dispatchEvidenceBag(),/苍蓝|藍|蓝/);delete view.Store.profile.dispatch;view.openWorkshop("c01","overview");assert.equal(find('[data-workshop-tab="dispatch"]'),null);
});
test("contract notices only promise sweep reports advertised by the host", context => {
  const {view,rules,room,find} = desk(context);
  room("contract");
  assert.match(find(".dp-sheet .dp-note").textContent,/主线由服务器逐场核验/);
  delete rules.sweep_reports;
  view.paintWorkshop();
  assert.match(find(".dp-sheet .dp-note").textContent,/请手动出战/);
});
test("the cabinet needs the right ending AND its evidence; ownership is not activation", async context => {
  const {view,state,calls,find} = desk(context), button = type => find(`[data-desk-action="relic_${type}"]`);
  assert.equal(button("bind").disabled,false);assert.equal(button("wear").disabled,true);assert.match(find(".dp-trade").textContent,/28.*10%/);
  await view.dispatchAction("relic_bind","bell");assert.deepEqual(calls,[["relic_bind",{item_id:"bell"}]]);assert.equal(state.casebook.evidence.echo,3);
  state.casebook.endings.silent_bell={filed:2};view.paintWorkshop();assert.equal(button("bind").disabled,true);
  state.dispatch.relics.bell=true;view.paintWorkshop();await view.dispatchAction("relic_wear","bell");assert.deepEqual(calls.at(-1),["relic_wear",{item_id:"bell"}]);assert.equal(button("store").disabled,true);
  state.dispatch.active="bell";view.paintWorkshop();await view.dispatchAction("relic_store");assert.deepEqual(calls.at(-1),["relic_store",{}]);
});
test("clock accepts editable ordered symbols, posts only a dated attempt, and locks repeated answers", async context => {
  const {view,bureau,calls,find,room,day} = desk(context);room("clock");assert.match(find(".dp-clues").textContent,/弦月紧贴在灰烬之后/);
  await view.dispatchAction("clock_align");assert.equal(calls.length,0);view.dispatchClockPick("moon");view.dispatchClockPick("undo");for (const key of ["ash","moon","tide"]) view.dispatchClockPick(key);
  await view.dispatchAction("clock_align");assert.deepEqual(calls,[["clock_align",{item_id:day,count:1,choice:"ash-moon-tide"}]]);assert.equal(bureau.clock.guesses.length,0);
  bureau.clock.guesses.push("ash-moon-tide");view.paintWorkshop();assert.equal(find('[data-desk-action="clock_align"]').disabled,true);bureau.clock.guesses.push("tide-moon-ash");view.paintWorkshop();assert.match(find(".dp-sheet").textContent,/今日齿轮已锁/);
});
test("a signed commission disables alternatives, binds the selected leader, and exposes progress before claim", async context => {
  const {view,bureau,calls,find,room,day} = desk(context);room("contract");await view.dispatchAction("contract_sign","courier");assert.deepEqual(calls.at(-1),["contract_sign",{item_id:day,girl_id:"c01",choice:"courier"}]);
  bureau.contract={id:"courier",leader:"c01",progress:1,claimed:false};view.paintWorkshop();assert.equal(find('[data-desk-key="choir"]').disabled,true);assert.equal(find('[data-desk-action="dispatch_contract_claim"]').disabled,true);bureau.contract.progress=2;view.paintWorkshop();await view.dispatchAction("dispatch_contract_claim");assert.deepEqual(calls.at(-1),["dispatch_contract_claim",{item_id:day}]);assert.equal(bureau.contract.claimed,false);
});
test("fog trail shows but disables unreachable lanes, does not locally award cargo, and can bank instead", async context => {
  const {view,bureau,calls,find,room,day} = desk(context);room("route");assert.equal(find('[data-route-cell="0"]').disabled,false);await view.dispatchAction("route_step","left");assert.deepEqual(calls.at(-1),["route_step",{item_id:day,count:1,choice:"left"}]);assert.equal(bureau.route.track.length,0);
  Object.assign(bureau.route,{track:[0],light:3,cargo:3});view.paintWorkshop();assert.equal(find('[data-route-cell="5"]').disabled,true);assert.equal(find('[data-route-cell="4"]').disabled,false);await view.dispatchAction("route_bank");assert.deepEqual(calls.at(-1),["route_bank",{item_id:day,count:1}]);
  bureau.route.status="banked";view.paintWorkshop();assert.equal(find('[data-desk-action="route_bank"]').disabled,true);
});
test("star-map inks are reversibly painted and submit only the three-by-three layout and expected page", async context => {
  const {view,state,calls,find,room} = desk(context);room("mosaic");view.dispatchInk(0);view.dispatchInk(0);assert.equal(find('[data-mosaic-cell="0"]').dataset.ink,"");
  for (const [ink,cells] of [["a",[0,1,3]],["b",[2,5,8]],["c",[4,6,7]]]) {view.dispatchInk(ink);cells.forEach(pos => view.dispatchInk(pos));}
  await view.dispatchAction("mosaic_place");assert.deepEqual(calls.at(-1),["mosaic_place",{item_id:"2026-W48",count:1,choice:"aab-acb-ccb"}]);assert.equal(state.dispatch.mosaic.cleared,0);
  state.dispatch.mosaic.cleared=3;view.paintWorkshop();assert.match(find(".dp-sheet").textContent,/三幅星图已收入/);assert.equal(find("[data-mosaic-cell]"),null);
});
test("loaners swap seats, use independent tactics, reveal the authoritative log, and never change the player squad", async context => {
  const {view,state,bureau,rules,calls,find,room,day} = desk(context);room("mirror");const pair = rules.mirrors[0].pool.slice(0,2).reverse();
  view.dispatchPick("first",pair[0]);view.dispatchPick("tactic","spark");await view.dispatchAction("mirror_trial");assert.deepEqual(calls.at(-1),["mirror_trial",{item_id:day,count:1,squad:pair,choice:"spark"}]);assert.deepEqual(state.squad,["c01"]);
  Object.assign(bureau.mirror,{attempts:1,won:true,last:{squad:pair,choice:"spark",win:true,alive:2,rounds:5,casts:3,notes:["第 2 波 · 第 4 回合 · 怒气技"]}});view.paintWorkshop();assert.match(find("[data-mirror-log]").textContent,/胜利.*5 回合.*3 次我方施技/);assert.equal(find('[data-desk-action="mirror_trial"]').disabled,true);
});
test("commission preview follows the voyage squad and can claim the previous contract separately",async context=>{
  const {view,state,bureau,calls,find,room}=desk(context);
  bureau.contract={id:'courier',leader:'c01',progress:0,claimed:false};
  state.squad=['c08','c12','c01'];state.mode_squads={voyage:['c01']};
  state.dispatch.previous_date='2026-11-25';
  state.dispatch.previous_contract={id:'courier',leader:'c01',progress:2,claimed:false};
  room('contract');
  assert.equal(find('[data-dispatch-lineup]').dataset.dispatchLineup,'ready');
  assert.match(find('[data-dispatch-lineup]').textContent,/航线独立队/);
  await view.dispatchAction('dispatch_contract_claim','2026-11-25');
  assert.deepEqual(calls.at(-1),['dispatch_contract_claim',{item_id:'2026-11-25'}]);
  assert.equal(bureau.contract.progress,0);
  state.mode_squads.voyage=['c08'];view.paintWorkshop();
  assert.equal(find('[data-dispatch-lineup]').dataset.dispatchLineup,'LEADER_NOT_FIRST');
});

test("contract add-ons obey credit slots, conflicts and server order without posting rewards",async context=>{
  const {view,state,room,find,calls,day}=desk(context);room('contract');
  view.dispatchToggleTerm('courier','a4');
  assert.equal(find('[data-contract-term="courier:a4"]').checked,true);
  assert.equal(find('[data-contract-term="courier:a1"]').disabled,true);
  view.dispatchToggleTerm('courier','a1');
  await view.dispatchAction('contract_sign','courier');
  assert.deepEqual(calls.at(-1),['contract_sign',{item_id:day,girl_id:'c01',choice:'courier+a4'}]);
  state.dispatch.credit=250;view.paintWorkshop();view.dispatchToggleTerm('courier','a1');
  await view.dispatchAction('contract_sign','courier');
  assert.deepEqual(calls.at(-1),['contract_sign',{item_id:day,girl_id:'c01',choice:'courier+a1+a4'}]);
  view.dispatchToggleTerm('courier','a1');
  assert.equal(find('[data-contract-term="courier:a2"]').disabled,true);
  assert.equal(state.daily.dispatch.contract,undefined);
});

test("only an unstarted new contract may be re-signed and frozen rules remain visible",async context=>{
  const {view,bureau,rules,calls,find,room,day}=desk(context);
  bureau.contract={id:'courier',leader:'c01',progress:0,claimed:false,rule_version:3,revision:1,rule:{...rules.contracts[0],target:5,reward:{gear_plate:9}},terms:[]};
  room('contract');
  assert.match(find('.dp-clauses').textContent,/0\/5/);
  assert.match(find('.dp-clauses').textContent,/×9/);
  await view.dispatchAction('contract_resign','breach');
  assert.deepEqual(calls.at(-1),['contract_resign',{item_id:day,girl_id:'c01',choice:'breach',count:1}]);
  bureau.contract.started=true;view.paintWorkshop();
  assert.equal(find('[data-desk-action="contract_resign"]'),null);
  const n=calls.length;await view.dispatchAction('contract_resign','breach');assert.equal(calls.length,n);
  bureau.contract.started=false;bureau.contract.revision=2;view.paintWorkshop();
  assert.equal(find('[data-desk-action="contract_resign"]'),null);
});

test("affinity uses the signed contract and fragments and triple claims use separate server intents",async context=>{
  const {view,state,bureau,rules,calls,find,room,day}=desk(context);
  state.mode_squads={voyage:['c01','c08','c12']};
  bureau.contract={id:'courier',leader:'c01',progress:0,affinity:true,rule_version:3,revision:1,started:true,rule:rules.contracts[0],terms:[]};
  state.dispatch.contract_weeks=[{week:'2026-W48',kinds:['courier','breach','choir'],fragments:10,triple_claimed:false}];
  state.mats.gem_ticket_fragment=5;
  room('contract');assert.equal(find('[data-dispatch-lineup]').dataset.dispatchLineup,'ready');
  await view.dispatchAction('contract_fragment_exchange','gem_ticket');
  assert.deepEqual(calls.at(-1),['contract_fragment_exchange',{item_id:day,choice:'gem_ticket'}]);
  assert.equal(state.mats.gem_ticket_fragment,5);
  await view.dispatchAction('contract_triple_claim','2026-W48:chip_ticket');
  assert.deepEqual(calls.at(-1),['contract_triple_claim',{item_id:'2026-W48',choice:'chip_ticket'}]);
  state.dispatch.contract_weeks[0].triple_claimed=true;view.paintWorkshop();
  assert.equal(find('[data-desk-action="contract_triple_claim"]').disabled,true);
  bureau.contract.affinity=false;view.paintWorkshop();assert.equal(find('[data-dispatch-lineup]').dataset.dispatchLineup,'OVER_SIZE');
});
