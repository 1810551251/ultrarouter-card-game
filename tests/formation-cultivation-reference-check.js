const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t) {
  // No resource loader: images and network requests are never loaded.
  const dom = new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://game.test/gacha/',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[],pending=[];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(p=>!p.endsWith('/main.js')).map(read).join('\n;\n')+`
    requireGame=()=>Store.ready(); renderTopbar=()=>{}; toast=()=>{};
    window.taskAPI={Store,GIRLS,codexCards,currentCodex,renderCodex,selectCodexHero,renderCodexDetail,
      renderSquad,autoBuildSquad,clearCurrentSquad,setSquadFilter,powerOf,switchTeam,
      openWorkshop,currentWorkshop,quickHeroUpgrade,openArtifactSubmodal,openQuickLoadoutSubmodal,
      openCarryPickerSubmodal,openSigilPicker,openSigilBagSubmodal,closeSubmodal,isSubmodalOpen,
      submodalDrawArtifact,submodalConvertTicket,selectWorkshopItem,equipInArtifactSubmodal,autoEquipHeroArtifacts,
      gemTemplate,gemKey,chipTemplate,chipKey,openFleetRanking,fleetRankMore,closeFleetRanking,
      get save(){return SAVE;},set save(v){SAVE=v;},get overlay(){return wsSubmodalState;}};
  `);
  const a=w.taskAPI;
  a.Store.profile=Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios'].map(key=>[key,JSON.parse(read(`backend/model/catalogs/gacha_${key}.json`))]));
  a.Store.profile.progression={rules:{awakening_costs:[80,120,200]},branches:{}};
  a.Store.ready=()=>true;a.Store.sessionEpoch=1;a.Store.authUserId=7;
  const ids=a.GIRLS.slice(0,10).map(g=>g.id);
  a.save={girls:Object.fromEntries(ids.map((id,i)=>[id,{star:5,level:10+i,exp:0,shards:0,sockets:2,gems:[],chips:[],training:{grade:i%7,plus:1}}])),squad:ids.slice(0,2),teams:[ids.slice(0,2),[ids[9]],[],[]],team_on:1,
    gold:100000,token:10000,stamina:100,staminaMax:120,captain:{level:100,xp:0},
    mats:Object.fromEntries(Object.keys(a.Store.profile.items.items).map(id=>[id,50])),sigils:{},
    gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},cleared:{},stars:{},daily:{date:'2026-12-07'},
    progression:{marks:400,days:[],weeks:[],trial_wins:{},dual:{}},
    card_power:Object.fromEntries(ids.map((id,i)=>[id,{total:(i+1)*1000,stats:{hp:1000,atk:100,def:100,spAtk:100,spDef:100,spd:100,cr:10,cd:150}}]))};
  a.Store.mutate=(action,fields)=>{calls.push([action,plain(fields)]);return new Promise(resolve=>pending.push(resolve));};
  d.body.dataset.page='page-squad';
  return {w,d,a,calls,pending,ids};
}

test('rebirth and dismantling preview the converted refund without rescaling or crediting it', t=>{
  const {a,w,d,ids,calls}=fixture(t),id=ids[0];
  a.Store.profile.market={card_exchange:{stone_yield:{[a.GIRLS[0].rarity]:10}}};
  Object.assign(a.save.girls[id],{star:12,talent:'nova',talent_nodes:[1,...Array(29).fill(0)],copies:1,
    investment:{paid:{gold:500,field_notes:2,['shard:'+id]:10}}});
  const before=plain(a.save);
  for(const mode of ['rebirth','owned']) {
    w.previewCardReset(id,mode);
    const preview=d.querySelector('#modal-box').textContent;
    assert.match(preview,/金币 ×500(?!\d)/);
    assert.match(preview,/角色觉醒的路线和节点将清空/);
    assert.ok(preview.includes(a.GIRLS[0].name+'碎片 ×10'));
    assert.ok(preview.includes(a.Store.profile.items.items.field_notes.name+' ×2'));
  }
  w.previewCardReset(id,'copy');
  assert.doesNotMatch(d.querySelector('#modal-box').textContent,/角色觉醒|返还培养资源/);
  assert.deepEqual(plain(a.save),before);
  assert.deepEqual(calls,[]);
});

test('reference squad filters combine; automatic lineup excludes other presets and waits for the server', async t=>{
  const {a,d,calls,pending,ids}=fixture(t),before=plain(a.save);
  a.renderSquad();
  a.setSquadFilter('query',a.GIRLS[0].name);
  assert.equal(d.querySelectorAll('#owned-list .card').length,1);
  a.setSquadFilter('role','no-match');
  assert.equal(d.querySelectorAll('#owned-list .card').length,0);
  a.setSquadFilter('query','');a.setSquadFilter('role','ALL');
  const promise=a.autoBuildSquad();await a.autoBuildSquad();await a.switchTeam(2);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'squad');
  const selected=calls[0][1].squad;
  assert.equal(selected.length,6);assert.equal(new Set(selected).size,6);
  assert.ok(!selected.includes(ids[9]));
  assert.deepEqual(selected,[ids[0],ids[1],ids[8],ids[7],ids[6],ids[5]]);
  assert.deepEqual(plain(a.save),before);
  assert.equal(d.querySelector('.team-quick-btns button').disabled,true);
  pending.shift()(null);await promise;
  assert.equal(d.querySelector('.team-quick-btns button').disabled,false);
  const retry=a.autoBuildSquad();a.save.squad=calls[1][1].squad;a.save.teams[0]=a.save.squad;pending.shift()({});await retry;
  assert.equal(d.querySelectorAll('#squad-slots .filled').length,6);
  const clear=a.clearCurrentSquad();assert.deepEqual(calls.at(-1),['squad',{squad:[]}]);
  pending.shift()(null);await clear;assert.equal(a.save.squad.length,6);
});

test('cultivation puts the active squad first, then sorts by power, rarity and stars within each group', t=>{
  const {a,d,w}=fixture(t);
  const ids=['c01','c02','c04','c05','c06','c08'];
  const powers=[1000,2000,4000,4000,4000,5000];
  a.save.girls=Object.fromEntries(ids.map((id,i)=>[id,{...a.save.girls[id],star:[5,5,4,7,5,5][i]}]));
  ids.forEach((id,i)=>{a.save.card_power[id].total=powers[i];});
  a.save.girls.c12={...a.save.girls.c06,star:8};
  a.save.card_power.c12={...a.save.card_power.c06};
  const before=plain(a.save);
  w.nav('page-cultivation');
  assert.deepEqual([...d.querySelectorAll('[data-workshop-hero]')].map(button=>button.dataset.workshopHero),
    ['c02','c01','c08','c04','c05','c12','c06']);
  assert.equal(a.currentWorkshop().id,'c02');
  w.cycleWorkshopHero(-1);
  assert.equal(a.currentWorkshop().id,'c06');
  assert.deepEqual(plain(a.save),before);
});

test('the cultivation page keeps the selected panel while switching, refreshing and removing cards',async t=>{
  const {a,d,w,calls,pending,ids}=fixture(t);
  a.save.skill_pool={points:a.Store.profile.training.skill_pool.capacity,tick_at:Date.now()};
  a.renderSquad();
  assert.equal(d.querySelector('#page-squad [onclick*="openWorkshop"],#page-squad .ts-gear'),null);
  d.querySelector(`#owned-list [data-id="${ids[2]}"]`).click();
  assert.deepEqual(calls[0],['squad',{squad:[ids[0],ids[1],ids[2]]}]);
  pending.shift()(null);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(d.querySelector('.in-other-team .quick-toggle').disabled,true);
  w.nav('page-cultivation');
  assert.ok(d.querySelector('#page-cultivation.active .hero-workshop'));
  const portraits=[...d.querySelectorAll('[data-workshop-hero]')];
  assert.equal(portraits.length,ids.length);
  assert.ok(portraits.every(button=>button.textContent==='' && button.querySelector('img') && button.getAttribute('aria-label')));
  const search=d.querySelector('.cultivation-search');
  search.value=a.GIRLS[1].name;w.filterCultivationRoster(search.value);
  assert.equal(d.querySelectorAll('[data-workshop-hero]:not([hidden])').length,1);
  w.selectWorkshopTab('skills');w.switchWorkshopHero(ids[1]);
  assert.ok(d.querySelector(`[data-training-sheet="${ids[1]}"] [data-skill-line]`));
  assert.equal(d.querySelector('.cultivation-search').value,search.value);
  const submit=w.actTraining('skill_point','normal');
  assert.deepEqual(calls.at(-1),['skill_point',{girl_id:ids[1],choice:'normal'}]);
  pending.shift()(null);await submit;
  assert.equal(d.querySelector('[data-skill-up="normal"]').disabled,false);
  w.selectWorkshopTab('effort');
  assert.ok(d.querySelector('[data-effort-budget]'));
  assert.equal(d.querySelector('[data-skill-line]'),null);
  a.save.girls[ids[1]].star=0;
  w.refreshCultivationViews(ids[1]);
  assert.equal(a.currentWorkshop().id,ids[0]);
  w.nav('page-squad');
  assert.equal(d.querySelector('#page-cultivation .hero-workshop'),null);
});

test('cultivation overlays preserve the parent; tab switching, selection and failed equip stay usable',async t=>{
  const {a,d,w,calls,pending,ids}=fixture(t),id=ids[0];
  a.openWorkshop(id,'gems');
  const key=a.gemKey(a.gemTemplate('ruby','blue'));a.save.gem_inventory[key]=2;
  a.openArtifactSubmodal(id,'gems',1,'equip');
  assert.equal(a.isSubmodalOpen(),true);
  assert.equal(d.querySelector('.hero-workshop').dataset.cultivationCard,id);
  a.selectWorkshopItem(key);
  assert.equal(a.currentWorkshop().item,key);
  const equip=a.equipInArtifactSubmodal(true);
  assert.deepEqual(calls.at(-1),['gem_equip',{girl_id:id,count:1,item_id:key}]);
  pending.shift()(null);await equip;
  assert.equal(a.isSubmodalOpen(),true,'failure must retain the picker');
  for(const mode of ['manage','draw','equip'])a.openArtifactSubmodal(id,'gems',1,mode);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(a.isSubmodalOpen(),false);
  assert.equal(d.querySelector('#modal-mask').classList.contains('hidden'),false);
  a.openQuickLoadoutSubmodal(id);assert.equal(d.querySelectorAll('.loadout-slot-card').length,15);
  a.openCarryPickerSubmodal(id);assert.ok(d.querySelector('.subm-sticky-top'));
  a.openSigilPicker(id);a.openSigilBagSubmodal(id);assert.ok(d.querySelector('.sigil-workshop'));
  assert.doesNotMatch(d.querySelector('#ws-submodal').textContent,/undefined|NaN|演示补/);
  a.save.sigils.s1={id:'s1',family:'ember',quality:3,affixes:{hp:3,atk:4}};
  a.save.progression.weeks=[{refinements_left:1}];
  const parent=d.querySelector('.hero-workshop');
  w.openSigilRefine('s1');
  assert.ok(d.querySelector('#ws-submodal #refine-type'));
  assert.equal(d.querySelector('.hero-workshop'),parent);
  d.getElementById('refine-slot').value='1';d.getElementById('refine-type').value='atk';
  const refine=w.confirmSigilRefine('s1');assert.equal(calls.at(-1)[0],'sigil_refine');
  pending.shift()(null);await refine;
  assert.ok(d.querySelector('#ws-submodal #refine-type'),'failed refinement keeps the form');
});

test('quick upgrades send exact material intent once; late responses cannot change a new session',async t=>{
  const {a,calls,pending,ids}=fixture(t);a.openWorkshop(ids[0],'upgrade');
  const before=plain(a.save),promise=a.quickHeroUpgrade(5);await a.quickHeroUpgrade(5);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'card_feed');
  assert.equal(calls[0][1].girl_id,ids[0]);assert.ok(Object.values(calls[0][1].materials).every(n=>Number.isInteger(n)&&n>0));
  assert.deepEqual(plain(a.save),before);a.Store.sessionEpoch++;pending.shift()({});await promise;
  assert.deepEqual(plain(a.save),before);
});

test('free and paid overlay summons follow server intent shapes and do not double-submit',async t=>{
  const {a,calls,pending,ids}=fixture(t);
  a.Store.serverNow=()=>Date.UTC(2026,11,7,4);
  a.openArtifactSubmodal(ids[0],'gems',1,'draw');
  const initial=a.submodalDrawArtifact('gems',10,'auto');await a.submodalDrawArtifact('gems',10,'auto');assert.deepEqual(calls,[['draw_gems',{count:10,choice:'auto'}]]);pending.shift()({artifact_loot:[]});await initial;assert.equal(a.save.daily.artifact_free?.gem_ticket,undefined);calls.length=0;
  const free=a.submodalDrawArtifact('gems',1,'free');await a.submodalDrawArtifact('gems',1,'free');
  assert.deepEqual(calls,[['draw_gems',{count:1,choice:'free',item_id:'2026-12-07'}]]);
  a.save.daily.artifact_free={gem_ticket:true};pending.shift()({artifact_loot:[]});await free;
  const paid=a.submodalDrawArtifact('gems',10,'ticket');
  assert.deepEqual(calls.at(-1),['draw_gems',{count:10,choice:'auto'}]);
  a.closeSubmodal();a.Store.sessionEpoch++;pending.shift()({artifact_loot:[]});await paid;
  assert.equal(a.isSubmodalOpen(),false);
});

test('successful quick upgrade redraws the confirmed level and re-enables the next upgrade',async t=>{
  const {a,d,pending,ids}=fixture(t);a.openWorkshop(ids[0],'upgrade');
  const operation=a.quickHeroUpgrade(1);
  a.save.girls[ids[0]].level=11;pending.shift()({});await operation;
  assert.match(d.querySelector('.xp-ledger').textContent,/Lv\.11/);
  assert.equal(d.querySelector('.xp-quick-btns button').disabled,false);
});

test('automatic socket filling consumes only confirmed inventory and stops on account changes',async t=>{
  const {a,calls,pending,ids}=fixture(t),id=ids[0],key=a.gemKey(a.gemTemplate('ruby','blue'));
  a.save.gem_inventory[key]=1;a.openWorkshop(id,'gems');
  const promise=a.autoEquipHeroArtifacts(id,'gems');await a.autoEquipHeroArtifacts(id,'gems');
  assert.equal(calls.length,1);
  a.save=plain(a.save);a.save.gem_inventory[key]=0;a.save.girls[id].gems=[key];
  pending.shift()({});await promise;assert.equal(calls.length,1,'second socket cannot consume exhausted stock');
  a.save.girls[id].gems=[];a.save.gem_inventory[key]=2;
  const late=a.autoEquipHeroArtifacts(id,'gems');a.Store.sessionEpoch++;pending.shift()({});await late;
  assert.equal(calls.length,2,'late response cannot fill another account');
});

test('all real atlas cards and every detail tab render without undefined or NaN',async t=>{
  const {a,d}=fixture(t);d.body.dataset.page='page-codex';a.renderCodex();
  assert.doesNotMatch(d.querySelector('#codex-grid').textContent,/undefined|NaN/);
  for(const girl of a.codexCards()){
    a.selectCodexHero(girl.id);
    for(const tab of ['skills','story','bonds','sources']){
      a.currentCodex().tab=tab;a.renderCodexDetail();
      assert.doesNotMatch(d.querySelector('#codex-detail').textContent,/undefined|NaN/,`${girl.id} ${tab}`);
      assert.ok(d.querySelector('.cx-hero'));assert.ok(d.querySelector('[data-codex-tab="skills"]'));
    }
    await new Promise(resolve=>setImmediate(resolve));
  }
});

test('homepage bounty uses the tournament list including tied ranks and ignores stale responses',async t=>{
  const {a,d}=fixture(t),reads=[];
  a.Store.api=async url=>{reads.push(url);return {day:{day:'2026-12-07'},board:[{rank:3,name:'甲',round:2,status:'eliminated',user_id:7},{rank:3,name:'乙',round:2,status:'eliminated',user_id:8}],me:{rank:3,name:'甲'}};};
  await a.openFleetRanking('arena');
  assert.match(reads[0],/bounty/);assert.equal(d.body.dataset.page,'page-squad');
  assert.deepEqual([...d.querySelectorAll('.rank-medal')].map(n=>n.textContent),['3','3']);
  assert.match(d.querySelector('.rank-standing').textContent,/第 3 名/);
  let resolve;a.Store.api=()=>new Promise(r=>resolve=r);
  const load=a.openFleetRanking('arena');a.Store.sessionEpoch++;resolve({day:{day:'old'},board:[]});await load;
  assert.doesNotMatch(d.querySelector('.rank-content').textContent,/old/);
});

test('ranked teams keep the original portraits; guild pages continue beyond 50',async t=>{
  const {a,d,ids}=fixture(t),reads=[];
  a.Store.api=async url=>{reads.push(url);const after=Number(new URL(url,'https://game.test').searchParams.get('after'));return {board:'guild',entries:Array.from({length:after?2:50},(_,i)=>({name:`公会${after+i+1}`,value:0,members:1,team:[{id:ids[0],level:50,star:8,training:{grade:6,plus:9}}]})),my_rank:52,my_name:'公会52',my_value:0,next:after?0:50};};
  await a.openFleetRanking('guild');
  const face=d.querySelector('.rank-faces img');
  assert.ok(face);
  assert.equal(face.getAttribute('src'),a.GIRLS.find(g=>g.id===ids[0]).img);
  assert.equal(face.getAttribute('title'),a.GIRLS.find(g=>g.id===ids[0]).name);
  assert.match(d.querySelector('.rank-faces').textContent,/Lv\.50/);
  assert.ok(d.querySelector('[data-rank-action="more"]'));
  await a.fleetRankMore();assert.equal(d.querySelectorAll('[data-rank-row]').length,52);
  assert.match(reads[1],/after=50/);assert.equal(d.querySelector('[data-rank-action="more"]'),null);
});
