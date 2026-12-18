const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const rules=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_gold_draw.json','utf8'));
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture(t){
  const dom=new JSDOM('<body data-page="page-gacha"><div id="root"></div></body>');t.after(()=>dom.window.close());
  const {window}=dom,document=window.document,root=document.getElementById('root'),timers=new Map(),intervals=new Map();let next=0;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.setTimeout=fn=>{timers.set(++next,fn);return next;};window.clearTimeout=id=>timers.delete(id);
  window.setInterval=fn=>{intervals.set(++next,fn);return next;};window.clearInterval=id=>intervals.delete(id);
  window.matchMedia=()=>({matches:false});
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  const save={gold:15000,daily:{date:'2026-12-06',gold_draws:0},gold_draw_history:[]},pool={id:'gold'},calls=[];
  const store={sessionEpoch:1,authUserId:10,ready:()=>true,profile:{gold_draw:structuredClone(rules)},serverNow:()=>Date.UTC(2026,11,6,3),mutate:async(action,fields)=>{calls.push({action,fields});return null;},refresh:async()=>({})};
  const ctx=vm.createContext({window,document,Store:store,SAVE:save,drawPoolState:()=>pool,renderGacha:()=>api.renderGoldDraw(root),renderTopbar:()=>{},esc:String,showPendingAction:()=>calls.push('pending')});
  const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/gold-draw.js','utf8')+'\n;({renderGoldDraw,drawGold,currentGoldLottery,finishGoldReveal,selectGoldView,stopGoldDrawView,updateGoldClock,syncGoldDraw,openGoldRules,openGoldReward,closeGoldDialog})',ctx);
  api.renderGoldDraw(root);
  return {api,store,save,root,document,pool,calls,timers,intervals,window};
}
function receipt(fields={}) {return {request_id:'accepted',day:'2026-12-06',ordinal:1,cost:5000,prize:1000,net:-4000,balance:11000,...fields};}
test('draw waits for the server, prevents double submits and reveals the authoritative receipt',async t=>{
  const f=fixture(t);let resolve;f.store.mutate=async(action,fields)=>{f.calls.push({action,fields});return new Promise(done=>resolve=done);};
  const first=f.api.drawGold();await f.api.drawGold();assert.equal(f.calls.length,1);assert.equal(f.api.currentGoldLottery().phase,'submitting');assert.equal(f.save.gold,15000);assert.equal(f.timers.size,0);
  assert.deepEqual(plain(f.calls[0]),{action:'gold_draw',fields:{choice:'2026-12-06',count:1,item_id:rules.version}});
  resolve({gold_draw:receipt()});await first;assert.equal(f.api.currentGoldLottery().phase,'spinning');assert.equal(f.save.gold,15000,'presentation must never change client balances');
  assert.equal(f.timers.size,1);f.api.finishGoldReveal();assert.equal(f.timers.size,0);assert.match(f.document.querySelector('dialog').textContent,/-4,000/);assert.match(f.document.querySelector('dialog').textContent,/11,000/);
  f.api.finishGoldReveal();assert.equal(f.document.querySelectorAll('dialog').length,1);
});
test('an uncertain result retries the original pending request even with depleted funds and attempts',async t=>{
  const f=fixture(t);f.save.gold=0;f.save.daily.gold_draws=3;f.store.pendingAction={body:{action:'gold_draw',request_id:'keep-this-key'}};
  f.store.retryPendingAction=async()=>{f.calls.push(f.store.pendingAction.body);return {gold_draw:receipt()};};
  f.api.renderGoldDraw(f.root);assert.equal(f.root.querySelector('[data-gold-draw]').disabled,false);await f.api.drawGold();assert.equal(f.calls[0].request_id,'keep-this-key');assert.equal(f.calls.length,1);
});
test('failed and malformed outcomes never run reward animation or fabricate a prize',async t=>{
  const f=fixture(t);await f.api.drawGold();assert.equal(f.timers.size,0);assert.equal(f.document.querySelector('dialog'),null);
  f.store.mutate=async()=>({gold_draw:{prize:50000}});await f.api.drawGold();assert.equal(f.api.currentGoldLottery().phase,'idle');assert.equal(f.document.querySelector('dialog'),null);
  f.store.mutate=async()=>{throw Error('network');};await f.api.drawGold();assert.equal(f.api.currentGoldLottery().busy,false);assert.match(f.root.textContent,/连接暂时中断/);
});
test('leaving while a request is in flight suppresses delayed animation and reentry unlocks controls',async t=>{
  const f=fixture(t);let resolve;f.store.mutate=()=>new Promise(done=>resolve=done);const promise=f.api.drawGold();f.api.stopGoldDrawView();f.api.renderGoldDraw(f.root);
  resolve({gold_draw:receipt()});await promise;assert.equal(f.timers.size,0);assert.equal(f.document.querySelector('dialog'),null);assert.equal(f.root.querySelector('[data-gold-draw]').disabled,false);
});
test('leaving during animation clears timers/dialog and changing accounts cannot show the old result',async t=>{
  const f=fixture(t);f.store.mutate=async()=>({gold_draw:receipt()});await f.api.drawGold();f.api.stopGoldDrawView();assert.equal(f.timers.size,0);assert.equal(f.intervals.size,0);f.api.finishGoldReveal();assert.equal(f.document.querySelector('dialog'),null);
  f.api.renderGoldDraw(f.root);let resolve;f.store.mutate=()=>new Promise(done=>resolve=done);const pending=f.api.drawGold();f.store.sessionEpoch++;f.store.authUserId++;f.api.renderGoldDraw(f.root);resolve({gold_draw:receipt()});await pending;
  assert.equal(f.api.currentGoldLottery().receipt,null);assert.equal(f.document.querySelector('dialog'),null);
});
test('reduced motion opens the result immediately with no animation timeout',async t=>{
  const f=fixture(t);f.window.matchMedia=()=>({matches:true});f.store.mutate=async()=>({gold_draw:receipt({prize:100000,net:95000,balance:110000})});await f.api.drawGold();assert.equal(f.timers.size,0);assert.match(f.document.querySelector('dialog').textContent,/95,000/);
});
test('Wednesday draw forecasts include the rebate and result shows the credited amount', async t=>{
  const f=fixture(t);
  f.save.daily.date='2026-12-09'; f.save.festival={day:2};
  f.store.serverNow=()=>Date.UTC(2026,11,9,2);
  f.window.matchMedia=()=>({matches:true});
  f.api.openGoldRules();
  assert.match(f.document.querySelector('dialog tbody tr').textContent,/-1,500/);
  f.api.closeGoldDialog();
  f.store.mutate=async()=>({gold_draw:receipt({day:f.save.daily.date,rebate:2500,net:-1500,balance:13500})});
  await f.api.drawGold();
  assert.match(f.document.querySelector('dialog').textContent,/消耗有礼\+2,500.*-1,500.*13,500/);
});
test('midnight refreshes server state once and never resets attempts locally',async t=>{
  const f=fixture(t);f.save.daily.gold_draws=3;f.store.serverNow=()=>Date.UTC(2026,11,6,16);let resolve,refreshes=0;
  f.store.refresh=()=>{refreshes++;return new Promise(done=>resolve=done);};f.api.updateGoldClock();f.api.updateGoldClock();assert.equal(refreshes,1);assert.equal(f.save.daily.gold_draws,3);assert.equal(f.intervals.size,1);
  resolve(null);await new Promise(done=>setImmediate(done));f.api.updateGoldClock();assert.equal(refreshes,1,'failed automatic refresh does not hammer the server');assert.equal(f.save.daily.gold_draws,3);assert.equal(f.intervals.size,1);
  f.store.refresh=async()=>{refreshes++;f.save.daily={date:'2026-12-07',gold_draws:0};return {};};await f.api.syncGoldDraw();assert.equal(refreshes,2);assert.equal(f.save.daily.gold_draws,0);assert.equal(f.intervals.size,1);
});
test('stale-day draw synchronizes without charging; unrelated pending intents are preserved',async t=>{
  const f=fixture(t);f.store.serverNow=()=>Date.UTC(2026,11,6,16);let refreshes=0;f.store.refresh=async()=>{refreshes++;return null;};await f.api.drawGold();assert.equal(f.calls.length,0);assert.equal(refreshes,1);
  f.store.pendingAction={body:{action:'purchase',request_id:'other'}};await f.api.drawGold();assert.deepEqual(f.calls,['pending']);assert.equal(f.store.pendingAction.body.request_id,'other');
});
test('probabilities, reward details and last thirty records use supplied configuration and receipts',t=>{
  const f=fixture(t);f.store.profile.gold_draw.prizes[0].weight=39;f.save.gold_draw_history=Array.from({length:30},(_,i)=>receipt({request_id:String(i),net:-4000}));f.api.renderGoldDraw(f.root);
  f.api.selectGoldView('rewards');assert.equal(f.root.querySelectorAll('.gl-reward').length,7);assert.match(f.root.querySelector('.gl-reward').title,/39%/);f.api.openGoldReward(0);assert.match(f.document.querySelector('dialog').textContent,/39%/);f.api.closeGoldDialog();
  f.api.selectGoldView('history');assert.equal(f.root.querySelector('.gl-panel:last-child').querySelectorAll('li').length,30);f.api.openGoldRules();assert.equal(f.document.querySelectorAll('dialog tbody tr').length,7);
});
test('generated assets are present and all ten exports retain generation provenance',()=>{
  const manifest=JSON.parse(fs.readFileSync('assets/ui/gold-lottery/manifest.json','utf8'));assert.equal(manifest.exports.length,10);assert.equal(manifest.visual_inspection,false);
  for(const entry of manifest.exports)assert.ok(fs.statSync(`assets/ui/gold-lottery/${entry.file}`).size>500);
});
