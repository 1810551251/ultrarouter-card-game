const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const read=p=>fs.readFileSync(p,'utf8');
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(){
  const profile=Object.fromEntries(['cultivation','equipment','artifact_grades','training','items','gold_draw'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
  const save={girls:{c01:{star:6,level:60,sockets:1,gems:['ruby~red!3.1.6']},c06:{star:1,level:1}},squad:['c01','c06'],mats:{gem_xp_1:10,gem_xp_2:2},gem_inventory:{'ruby~red':3},chip_inventory:{},gold:15000,daily:{date:'2026-12-05',gold_draws:0},captain:{level:60}};
  const dom=new JSDOM('<div id="root"></div>'),calls=[];
  const store={profile,sessionEpoch:1,ready:()=>true,mutate:async(action,fields)=>{calls.push({action,fields});return {drops:['ok']};}};
  const ctx=vm.createContext({Store:store,save,document:dom.window.document,window:dom.window,esc:String,console,toast:()=>{},renderGacha:()=>{}});
  const api=vm.runInContext(['data','ui','training','atelier','workshop','reform','gold-draw'].map(n=>read(scriptPath(n))).join('\n;')+'\n;SAVE=save;toast=()=>{};renderGacha=()=>{};({artifactIdentity,artifactProgressKey,artifactPrices,artifactReformReadout,artifactFeedSelection,artifactRankSelection,artifactRankPicker,validArtifactRankMaterials,artifactFeedOptions,workshopSlotInfo,modeSquadPanel,swapModeSquad,selectModeSquadSlot,setModeSquadCard,autofillAdventureFormation,resetAdventureFormation,drawGold,renderGoldDraw,finalStats,powerOf,powerDetailsPanel})',ctx);
  return {api,save,store,document:dom.window.document,calls};
}
test('adventure formation shows front, back and reserves and never resubmits a fallen replacement',async()=>{
  const {api,save,document,calls}=fixture();
  save.girls.c08={star:3,level:20};save.daily.adventure={round:1,crew:{c06:{hp:0,max_hp:100}}};
  document.body.innerHTML=api.modeSquadPanel('adventure');
  assert.equal(document.querySelectorAll('.adv-slots .adv-slot').length,6);
  assert.equal(document.querySelectorAll('[data-zone="front"]').length,3);
  assert.ok(document.querySelector('[data-mode-reserve="c08"]'));
  api.selectModeSquadSlot('adventure',1);await api.setModeSquadCard('adventure','c08');
  assert.deepEqual(plain(calls.at(-1)),{action:'mode_squad',fields:{choice:'adventure',squad:['c01','c08']}});
  assert.deepEqual(save.squad,['c01','c06'],'server response is required to change the stored formation');
  const count=calls.length;await api.setModeSquadCard('adventure','c06');await api.resetAdventureFormation();
  assert.equal(calls.length,count);
});
test('adventure autofill removes fallen members, keeps living order and fills from owned reserves',async()=>{
  const {api,save,calls}=fixture();
  save.girls.c08={star:3,level:20};save.daily.adventure={round:1,crew:{c06:{hp:0,max_hp:100}}};
  await api.autofillAdventureFormation();
  assert.deepEqual(plain(calls[0]),{action:'mode_squad',fields:{choice:'adventure',squad:['c01','c08']}});
});
test('artifact XP keys preserve exact quality, level, rank and residual XP',()=>{
  const {api}=fixture();
  for(const key of ['ruby','ruby@6','ruby~red!3.1.6','edge_1~blue!150.60','ruby!1.60.1']){
    const item=api.artifactIdentity(key);assert.ok(item,key);assert.equal(api.artifactProgressKey(item),key);
  }
  for(const key of ['ruby!1.1.40','ruby!150.1.1','ruby!151.1','ruby!1.61','ruby!1.1.01'])assert.equal(api.artifactIdentity(key),null,key);
  const rank=api.artifactPrices('gems',api.artifactIdentity('ruby~red!3.3.6')).rank;
  assert.deepEqual(plain(rank),{'ruby~red':2},'4th rank consumes two exact unevolved duplicates');
});
test('feed selection carries stone type and bounded quantity as an intent',()=>{
  const {api,document}=fixture();document.body.innerHTML='<select data-artifact-stone><option selected value="gem_xp_2">中级</option></select><input data-artifact-count value="2">';
  assert.deepEqual(plain(api.artifactFeedSelection('gems')),{'gem_xp_2':2});
  document.querySelector('input').value='-1';assert.deepEqual(plain(api.artifactFeedSelection('gems')),{});
  document.querySelector('input').value='1';assert.deepEqual(plain(api.artifactFeedSelection('chips')),{});
});
test('feed panel selects an owned higher-tier stone when the basic stone is empty',()=>{
  const {api,save,document}=fixture();save.mats.gem_xp_1=0;
  const view={id:'c01',tab:'gems',slot:1};
  document.body.innerHTML=api.artifactReformReadout(view,api.workshopSlotInfo(view));
  assert.equal(document.querySelector('[data-artifact-stone]').value,'gem_xp_2');
  assert.deepEqual(plain(api.artifactFeedSelection('gems')),{'gem_xp_2':1});
});
test('chip materials accept other chip series for XP and trained matching copies for rank',()=>{
  const {api,save,document}=fixture();
  const target=api.artifactIdentity('edge_1~red!20.3.6'),trained='edge_1~red!150.60';
  save.chip_inventory={[trained]:2,'tempo_2!40.20.7':1,'edge_2~red':99,'edge_1~gold':99};
  assert.deepEqual(plain(api.validArtifactRankMaterials('chips',target,2,{[trained]:2})),{[trained]:2});
  assert.equal(api.artifactRankSelection('chips',target,2),null,'available materials are not automatically selected');
  document.body.innerHTML=api.artifactRankPicker('chips',target,2);
  assert.equal(document.querySelectorAll('input').length,0);assert.match(document.querySelector('[data-rank-open]').textContent,/点击选择升阶材料/);
  assert.equal(api.validArtifactRankMaterials('chips',target,2,{[trained]:1}),null);
  assert.equal(api.validArtifactRankMaterials('chips',target,2,{[trained]:3}),null);
  document.body.innerHTML='<select data-artifact-stone><option value="tempo_2!40.20.7">chip</option></select><input data-artifact-count value="1">';
  assert.deepEqual(plain(api.artifactFeedSelection('chips')),{'tempo_2!40.20.7':1});
  assert.deepEqual(plain(api.artifactFeedSelection('gems')),{});
  assert.ok(api.artifactFeedOptions('chips').find(o=>o.id==='tempo_2!40.20.7'&&o.xp>800));
});
test('activity formation changes do not mutate the main squad before server confirmation',async()=>{
  const {api,save,calls}=fixture();await api.swapModeSquad('adventure',0,1);
  assert.deepEqual(save.squad,['c01','c06']);assert.equal(save.mode_squads,undefined);
  assert.deepEqual(plain(calls),[{action:'mode_squad',fields:{choice:'adventure',squad:['c06','c01']}}]);
  assert.match(api.modeSquadPanel('adventure'),/data-mode-slot="5"/);
});
test('gold draw submits the day and next daily ordinal, never edits client gold',async()=>{
  const {api,save,calls,store}=fixture();await api.drawGold();
  assert.equal(save.gold,15000);assert.deepEqual(plain(calls),[{action:'gold_draw',fields:{choice:'2026-12-05',count:1,item_id:store.profile.gold_draw.version}}]);
});
test('gold draw renders server probabilities, gross/net receipts and insufficient-funds state',()=>{
  const {api,save,store,document}=fixture(), body=document.getElementById('root');
  save.gold_draw_history=[{day:'2026-12-05',ordinal:1,prize:1000,net:-4000,cost:5000}];
  api.renderGoldDraw(body);
  assert.equal(body.querySelectorAll('tbody tr').length,7);
  assert.match(body.textContent,/50,000/);assert.match(body.textContent,/7,150/);assert.match(body.textContent,/-4,000/);
  store.profile.gold_draw.prizes[0].weight=39;
  api.renderGoldDraw(body);assert.match(body.querySelector('tbody').textContent,/39%/);
  save.gold=4999;api.renderGoldDraw(body);assert.equal(body.querySelector('[data-gold-draw]').disabled,true);
  save.gold=15000;save.daily.gold_draws=3;api.renderGoldDraw(body);assert.equal(body.querySelector('[data-gold-draw]').disabled,true);
  delete store.profile.gold_draw;api.renderGoldDraw(body);assert.equal(body.querySelector('[data-gold-draw]'),null);
});
test('an uncertain gold draw recovers the original pending request',async()=>{
  const {api,store,calls}=fixture();let retried=0;
  store.pendingAction={body:{action:'gold_draw',request_id:'original-id'}};
  store.retryPendingAction=async()=>{retried++;return {drops:['original result']};};
  await api.drawGold();assert.equal(retried,1);assert.equal(calls.length,0);
});
test('role and squad panels use authoritative six-stat ratings without adding stars again',()=>{
  const {api,save}=fixture();
  const stats={hp:9000,atk:700,def:500,spAtk:950,spDef:630,spd:110,cr:30,cd:80,ehr:20,res:25};
  save.card_power={c01:{total:8000,offense:3000,survival:4000,initiative:500,utility:500,stats}};
  save.squad_power={c01:{stats:{...stats,atk:742}}};
  assert.equal(api.powerOf('c01'),8000);assert.deepEqual(plain(api.finalStats('c01')),stats);assert.equal(api.finalStats('c01',true).atk,742);
  save.girls.c01.star=12;save.girls.c01.awakening=5;assert.equal(api.powerOf('c01'),8000);
  assert.match(api.powerDetailsPanel('c01'),/特攻 950/);assert.match(api.powerDetailsPanel('c01'),/不再重复加分/);
});
