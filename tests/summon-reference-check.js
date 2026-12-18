const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
function fixture(t){
 const dom=new JSDOM(read('index.html'),{url:'https://game.test/',runScripts:'outside-only',pretendToBeVisual:true});t.after(()=>dom.window.close());
 const w=dom.window;w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
 w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(p=>!p.endsWith('/main.js')).map(read).join('\n;\n')+`\nwindow.summonTest={Store,GIRLS,doGacha,renderGacha,selectDrawPool,drawAstralPool,selectAstralRateQuality,openAstralCatalogItem,openAstralRates,retryGameAction,openArtifactDraw,drawPoolState,astralState,get save(){return SAVE},set save(s){SAVE=s}};requireGame=()=>Store.ready();renderTopbar=()=>{};toast=()=>{};playCardSummonAnimation=async()=>true;nav=()=>renderGacha();`);
 const a=w.summonTest; a.Store.profile=Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','gold_draw'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
 a.Store.ready=()=>true;a.Store.sessionEpoch=1;a.Store.authUserId=7;a.Store.serverNow=()=>Date.UTC(2026,11,7,4);
 a.save={gold:10000,token:10000,stamina:100,staminaMax:120,pity:2,totalPull:22,girls:{c01:{star:1,level:1,gems:[],chips:[]}},squad:['c01'],mats:{curio_ticket:20,gem_ticket:20,chip_ticket:200,forge_ore:100},progression:{permits:20},daily:{date:'2026-12-07',artifact_free:{gem_ticket:true,chip_ticket:true}},history:[],curio_inventory:{},gem_inventory:{},chip_inventory:{}};
 w.document.body.dataset.page='page-gacha';let calls=[],pending=[];a.Store.mutate=(action,body)=>{calls.push([action,JSON.parse(JSON.stringify(body))]);return new Promise(resolve=>pending.push(resolve));};a.renderGacha();return{a,w,d:w.document,calls,pending};
}
test('curio catalog is random across twenty items and quality buttons open inspectable previews',t=>{
 const {a,d}=fixture(t);assert.equal(d.querySelectorAll('[data-draw-pool].pool-tab-card').length,6);a.selectDrawPool('curios');
 assert.equal(d.querySelectorAll('[data-curio-board],[data-payment]').length,0);a.openAstralRates();assert.equal(d.querySelectorAll('#modal-box .rules-catalog article').length,20);
 const before=d.querySelector('[data-astral-item="01"]').textContent;a.selectAstralRateQuality('red');assert.equal(d.querySelector('[data-astral-quality="red"]').getAttribute('aria-pressed'),'true');assert.notEqual(d.querySelector('[data-astral-item="01"]').textContent,before);
 a.openAstralCatalogItem('01');assert.match(d.querySelector('#modal-box').textContent,/品质预览/);assert.ok(d.querySelector('#modal-box .art-hero-card'));assert.equal(d.querySelector('.summon-free'),null);assert.doesNotMatch(d.querySelector('#artifact-draw').textContent,/星砂/);
});
test('a removed curio catalog returns to the standard pool and clears unavailable controls',t=>{
 const {a,d}=fixture(t);a.selectDrawPool('curios');delete a.Store.profile.curios;a.renderGacha();assert.equal(a.drawPoolState().id,'heroes');assert.equal(d.querySelectorAll('[data-curio-board]').length,0);assert.equal(d.querySelector('[data-draw-pool="heroes"]').getAttribute('aria-pressed'),'true');
});
test('curio draw submits automatic payment and random pool once; never mutates local inventory and preserves receipts across pools',async t=>{
 const {a,d,calls,pending}=fixture(t);a.selectDrawPool('curios');a.save.mats.curio_ticket=9;const before=JSON.stringify(a.save);
 const draw=a.drawAstralPool(10,'token');await a.drawAstralPool(10,'token');assert.deepEqual(calls,[['curio_draw',{count:10,choice:'all',item_id:'auto'}]]);assert.equal(JSON.stringify(a.save),before);assert.equal(d.querySelector('[data-astral-draw="10"]').disabled,true);a.selectDrawPool('heroes');assert.equal(a.drawPoolState().id,'curios');
 pending.shift()({drops:['青绿·奇物','奇物强化石 ×1'],artifact_loot:[{item_id:'c2:11:green:1:1:0::0:::0',quantity:1}]});await draw;assert.match(d.querySelector('#artifact-results').textContent,/强化石/);assert.equal(JSON.stringify(a.save),before);a.selectDrawPool('gems');a.selectDrawPool('curios');assert.equal(a.drawPoolState().loot.length,1);assert.match(d.querySelector('#artifact-results').textContent,/强化石/);
});
test('insufficient resources, rejected requests and stale account responses award nothing',async t=>{
 const {a,d,calls,pending}=fixture(t);a.selectDrawPool('curios');a.save.mats.curio_ticket=0;a.save.token=0;await a.drawAstralPool(1,'ticket');assert.equal(calls.length,0);a.save.mats.curio_ticket=2;const first=a.drawAstralPool(1,'ticket');pending.shift()(null);await first;assert.equal(a.drawPoolState().loot.length,0);assert.equal(d.querySelector('[data-astral-draw="1"]').disabled,false);
 const stale=a.drawAstralPool(1,'ticket');a.Store.sessionEpoch++;a.renderGacha();pending.shift()({drops:['stale'],artifact_loot:[{item_id:'curio_ticket',quantity:10}]});await stale;assert.equal(a.drawPoolState().id,'heroes');a.selectDrawPool('curios');assert.equal(a.drawPoolState().loot.length,0);assert.doesNotMatch(d.querySelector('#artifact-results').textContent,/stale/);
});
test('curio receipt arriving after a programmatic pool change stays with its original pool',async t=>{
 const {a,pending}=fixture(t);a.selectDrawPool('curios');const draw=a.drawAstralPool(1,'ticket');a.drawPoolState().id='gems';a.drawPoolState().loot=[];a.renderGacha();pending.shift()({drops:['curio receipt'],artifact_loot:[{item_id:'curio_ticket',quantity:1}]});await draw;assert.equal(a.drawPoolState().loot.length,0);a.selectDrawPool('curios');assert.equal(a.drawPoolState().loot.length,1);
});
test('paid gem and chip batches remain available with free draws, quote one currency and submit server auto intents',async t=>{
 const {a,d,calls,pending}=fixture(t);
 for(const pool of ['gems','chips']){
  a.selectDrawPool(pool);a.save.daily.artifact_free[pool==='gems'?'gem_ticket':'chip_ticket']=false;a.save.mats[pool==='gems'?'gem_ticket':'chip_ticket']=9;a.renderGacha();
  const button=d.querySelector('[data-astral-draw="10"]');assert.equal(button.disabled,false);assert.match(button.textContent,/800\s*代币/);assert.equal(d.querySelector('[data-artifact-payment="free"]').disabled,false);
  const before=JSON.stringify(a.save),draw=a.drawAstralPool(10);assert.deepEqual(calls.at(-1),pool==='gems'?['draw_gems',{count:10,choice:'auto'}]:['chip4_draw',{item_id:'2026-12-07',choice:'all:auto',count:10}]);pending.shift()({drops:[]});await draw;assert.equal(JSON.stringify(a.save),before);assert.equal(d.querySelector('[data-artifact-payment="free"]').disabled,false);
  a.save.mats[pool==='gems'?'gem_ticket':'chip_ticket']=10;a.renderGacha();assert.match(d.querySelector('[data-astral-draw="10"]').textContent,/10\s*(宝石券|芯片券)/);
 }
 a.selectDrawPool('gems');const free=a.drawAstralPool(1,'free');assert.deepEqual(calls.at(-1),['draw_gems',{count:1,choice:'free',item_id:'2026-12-07'}]);pending.shift()({drops:[]});await free;
});

test('retrying an uncertain curio intent restores its accepted receipt without another draw or a balance check',async t=>{
 const {a,d,calls}=fixture(t);a.selectDrawPool('curios');a.save.mats.curio_ticket=0;
 a.Store.pendingAction={body:{action:'curio_draw',count:1,choice:'main',item_id:'ticket',request_id:'original-id'}};
 let retries=0;a.Store.retryPendingAction=async()=>{retries++;a.Store.pendingAction=null;return {drops:['已确认奇物'],artifact_loot:[{item_id:'curio_ticket',quantity:1}]};};
 await a.retryGameAction();assert.equal(retries,1);assert.equal(calls.length,0);assert.equal(a.drawPoolState().loot.length,1);assert.match(d.querySelector('#artifact-results').textContent,/已获得/);
});
test('opening a pool from a workshop preserves that pool receipt and its return destination',t=>{
 const {a}=fixture(t);a.selectDrawPool('gems');a.drawPoolState().loot=[{item_id:'gem_ticket',quantity:2}];a.selectDrawPool('curios');a.openArtifactDraw('gems');assert.equal(a.drawPoolState().loot.length,1);a.selectDrawPool('curios');a.selectDrawPool('gems');assert.equal(a.drawPoolState().loot[0].quantity,2);
});
test('gold-only ten uses no permits, has a separate rate table and shares the draw lock',async t=>{
 const {a,w,d,calls,pending}=fixture(t),button=d.querySelector('#btn-gacha-gold');
 a.save.progression.permits=0;a.save.gold=9999;a.renderGacha();assert.equal(button.disabled,true);
 a.save.gold=10000;a.renderGacha();assert.equal(button.disabled,false);assert.equal(d.querySelector('#btn-gacha-10').disabled,true);
 assert.match(button.textContent,/免券.*最高 S/);assert.match(button.title,/B 55% · A 38% · R 5% · S 2%/);
 assert.deepEqual(JSON.parse(read('backend/model/catalogs/gacha_catalog.json')).GACHA.goldRates,{B:55,A:38,R:5,S:2});
 w.openGachaRatesModal();assert.match(d.querySelector('#modal-box').textContent,/金币十连.*R 5% · S 2%.*不出 SR 和 SSR/);
 await a.doGacha(1,'gold');assert.equal(calls.length,0);
 const pull=a.doGacha(10,'gold');await a.doGacha(10);assert.equal(button.disabled,true);
 assert.deepEqual(calls,[['gacha',{count:10,choice:'gold'}]]);
 const girl=a.GIRLS.find(g=>g.rarity==='B');
 pending.shift()({results:Array.from({length:10},()=>({girl_id:girl.id,dup:true,shards:girl.dupGain}))});await pull;
 assert.equal(d.querySelectorAll('#gacha-result .r-B').length,10);assert.equal(button.disabled,false);
});

test('standard summons render every preserved rarity and safely ignore an unknown receipt card',async t=>{
 const {a,d,calls,pending}=fixture(t);
 const rules=JSON.parse(read('backend/model/catalogs/gacha_catalog.json')).GACHA;
 assert.equal(rules.cost1,1000);assert.equal(rules.cost10,10000);
 assert.equal(d.querySelector('#btn-gacha-1 .sub').textContent,'1 招募券 + 1000 金币');
 assert.equal(d.querySelector('#btn-gacha-10 .sub').textContent,'10 招募券 + 1万 金币');
 a.save.progression.permits=9;a.renderGacha();assert.equal(d.getElementById('btn-gacha-10').disabled,true);
 a.save.progression.permits=10;
 a.save.gold=rules.cost1-1;
 a.renderGacha();assert.equal(d.getElementById('btn-gacha-1').disabled,true);
 a.save.gold++;
 a.renderGacha();assert.equal(d.getElementById('btn-gacha-1').disabled,false);
 a.save.gold=rules.cost10-1;
 a.renderGacha();assert.equal(d.getElementById('btn-gacha-10').disabled,true);
 a.save.gold++;
 a.renderGacha();assert.equal(d.getElementById('btn-gacha-10').disabled,false);
 const cards=['B','A','R','S','SR','SSR'].map(r=>a.GIRLS.find(g=>g.rarity===r));
 assert.ok(cards.every(Boolean));const before=JSON.stringify(a.save);
 const draw=a.doGacha(10);await a.doGacha(10);assert.deepEqual(calls,[['gacha',{count:10}]]);
 pending.shift()({results:[...cards.map(g=>({girl_id:g.id,is_new:false,dup:true,shards:g.dupGain})),{girl_id:'unknown-card'}]});await draw;
 assert.equal(d.querySelectorAll('#gacha-result .card').length,6);
 assert.doesNotMatch(d.querySelector('#gacha-result').textContent,/undefined|NaN/);
 assert.equal(JSON.stringify(a.save),before);assert.equal(d.getElementById('btn-gacha-10').disabled,false);
});
