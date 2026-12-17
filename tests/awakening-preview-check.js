const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
function fixture(t){const dom=new JSDOM('<body data-page="page-growth"><main></main></body>');t.after(()=>dom.window.close());const calls=[],modals=[],plays=[],save={progression:{trial_wins:{c01:1},marks:0},girls:{c01:{level:40,star:3,awakening:0}}};const receipt={mode:'awakening',preview:{rank:3,before:{name:'当前',mult:1},after:{name:'预演',mult:2}}};const store={sessionEpoch:1,ready:()=>true,mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return {activity_battle:receipt};}};const ctx=vm.createContext({Store:store,SAVE:save,GIRLS:[{id:'c01',name:'伙伴'}],window:dom.window,toast:()=>{},renderGrowth:()=>{},renderSquad:()=>{},document:dom.window.document,esc:s=>String(s).replace(/</g,'&lt;'),growthMutate:async(a,f)=>calls.push([a,JSON.parse(JSON.stringify(f))]),growthBranches:id=>store.profile?.progression?.branches?.[id]||[{id:'focus',name:'专注'}],showModal:s=>modals.push(s),closeModal:()=>{},showActivityBattle:r=>plays.push(r)});const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/awakening-preview.js','utf8')+';({growthPreviewMarkup,startAwakeningPreview,playAwakeningPreview,awakeningPreviewComparison,growthSecondaryMarkup,growthSecondarySelector,trainSecondary,selectSecondary,diagnosePersonalTrial,growthMarkReserveMarkup,growthMarkShopMarkup,buyContractOffer,setContractStyle,applyContractAppearance})',ctx);dom.window.document.querySelector('main').innerHTML=api.growthPreviewMarkup('c01');return {api,save,store,calls,modals,plays,doc:dom.window.document,ctx,receipt};}

function workshopFixture(t){
  const f=fixture(t),{doc,ctx,api}=f,nested=[],refreshes=[];
  doc.body.dataset.page='page-squad';f.store.authUserId=7;
  const mask=doc.createElement('div');mask.id='modal-mask';
  mask.innerHTML='<section class="hero-workshop" data-cultivation-card="c01" data-tab="awakening"></section>';
  doc.body.append(mask);
  const host=mask.firstElementChild;host.innerHTML=api.growthPreviewMarkup('c01');
  let view={id:'c01',tab:'awakening',epoch:1};
  ctx.currentWorkshop=()=>view;
  ctx.showGrowthConfirmation=(html,id)=>{
    nested.push({html,id});
    host.querySelectorAll('dialog').forEach(node=>node.remove());
    const dialog=doc.createElement('dialog');dialog.dataset.workshopConfirm=id;dialog.innerHTML=html;dialog.open=true;host.append(dialog);
  };
  ctx.refreshCultivationViews=id=>refreshes.push(id);
  ctx.closeModal=()=>{host.querySelectorAll('dialog').forEach(node=>node.remove());mask.classList.add('hidden');};
  return {...f,host,mask,nested,refreshes,leave(kind){
    if(kind==='closed')ctx.closeModal();
    if(kind==='page')doc.body.dataset.page='page-stage';
    if(kind==='hero'){view={id:'c02',tab:'awakening',epoch:1};host.dataset.cultivationCard='c02';}
    if(kind==='tab'){view={...view,tab:'potential'};host.dataset.tab='potential';}
    if(kind==='account')f.store.authUserId=8;
    if(kind==='epoch')f.store.sessionEpoch++;
  }};
}
test('preview offers only passed trials but allows any effect tier without marks',t=>{const f=fixture(t);assert.equal(f.doc.querySelectorAll('[data-preview-trial] option').length,1);assert.equal(f.doc.querySelectorAll('[data-preview-rank] option').length,3);assert.equal(f.doc.querySelector('[data-preview-start]').disabled,false);assert.match(f.doc.body.textContent,/不产生奖励/);});
test('preview sends only an intent, displays authoritative differences, and preserves owned data',async t=>{const f=fixture(t);const before=JSON.stringify(f.save);f.doc.querySelector('[data-preview-rank]').value='3';await f.api.startAwakeningPreview('c01');assert.deepEqual(f.calls,[['awakening_preview',{girl_id:'c01',choice:'focus',count:3,item_id:'1'}]]);assert.equal(JSON.stringify(f.save),before);assert.match(f.modals[0],/伤害倍率/);f.api.playAwakeningPreview();assert.equal(f.plays.length,1);});
test('account change discards delayed preview and prevents another account replay',async t=>{const f=fixture(t);let done;f.store.mutate=()=>new Promise(r=>done=r);const pending=f.api.startAwakeningPreview('c01');f.store.sessionEpoch=2;done({activity_battle:{preview:{}}});await pending;assert.equal(f.modals.length,0);f.api.playAwakeningPreview();assert.equal(f.plays.length,0);});
test('no passed trial exposes an explanation without a preview action',t=>{const f=fixture(t);f.save.progression.trial_wins.c01=0;assert.doesNotMatch(f.api.growthPreviewMarkup('c01'),/data-preview-start/);});

test('secondary training uses server costs and sends the observed tier without changing the primary',async t=>{
  const f=fixture(t);f.store.profile={progression:{secondary_costs:[120,180,300]}};f.save.squad=['c01'];f.save.team_on=2;f.save.girls.c01.awakening=3;f.save.girls.c01.branch='sweep';
  assert.match(f.api.growthSecondaryMarkup('c01'),/120／180／300/);assert.match(f.api.growthSecondaryMarkup('c01'),/disabled/);
  f.save.progression.marks=600;const before=JSON.stringify(f.save);await f.api.trainSecondary('c01','focus');
  assert.deepEqual(f.calls[0],['secondary_train',{girl_id:'c01',choice:'focus',count:0}]);assert.equal(JSON.stringify(f.save),before);
  f.save.girls.c01.secondary={rank:1,branch:'focus'};await f.api.selectSecondary('c01',true);assert.deepEqual(f.calls[1],['secondary_select',{girl_id:'c01',count:2,enabled:true}]);
});

test('personal trial diagnosis is available without a clear and suppresses delayed account responses',async t=>{
  const f=fixture(t);f.save.progression.trial_wins={};f.store.mutate=async(a,data)=>{f.calls.push([a,data]);return {trial_diagnosis:{needs:[{name:'净化',covered:false,reason:'沉默'}],suggestions:[]}};};
  await f.api.diagnosePersonalTrial('c01',2);assert.equal(f.calls[0][0],'trial_diagnosis');assert.match(f.modals[0],/当前队伍缺少/);
  let resolve;f.store.mutate=()=>new Promise(r=>resolve=r);const pending=f.api.diagnosePersonalTrial('c01',3);f.store.sessionEpoch++;resolve({trial_diagnosis:{needs:[],suggestions:[]}});await pending;assert.equal(f.modals.length,1);
});

test('cultivation diagnosis and preview use an inner dialog while secondary changes refresh the same workspace',async t=>{
  const f=workshopFixture(t),before=JSON.stringify(f.save);
  f.store.mutate=async(a,data)=>{f.calls.push([a,JSON.parse(JSON.stringify(data))]);return a==='trial_diagnosis'?{trial_diagnosis:{needs:[{name:'净化',covered:false,reason:'沉默'}],suggestions:[]}}:{activity_battle:f.receipt};};
  await f.api.diagnosePersonalTrial('c01',2);
  assert.equal(f.nested[0].id,'c01');assert.match(f.nested[0].html,/当前队伍缺少/);
  assert.equal(f.doc.querySelector('.hero-workshop'),f.host);
  assert.equal(f.modals.length,0);
  f.host.querySelector('dialog').remove();
  f.host.querySelector('[data-preview-rank]').value='3';
  await f.api.startAwakeningPreview('c01');
  assert.deepEqual(f.calls.at(-1),['awakening_preview',{girl_id:'c01',choice:'focus',count:3,item_id:'1'}]);
  assert.match(f.nested.at(-1).html,/伤害倍率/);
  assert.equal(f.doc.querySelector('.hero-workshop'),f.host);
  assert.equal(JSON.stringify(f.save),before);
  f.api.playAwakeningPreview();assert.equal(f.plays.length,1);
  f.mask.classList.remove('hidden');
  await f.api.trainSecondary('c01','focus');
  assert.deepEqual(f.refreshes,['c01']);
});

test('cultivation readouts and secondary receipts ignore closed, changed, or switched-account views',async t=>{
  for(const action of ['diagnosis','preview','secondary'])for(const boundary of ['closed','page','hero','tab','account','epoch'])await t.test(`${action}/${boundary}`,async t=>{
    const f=workshopFixture(t);let resolve;
    f.save.squad=['c01'];f.save.girls.c01.secondary={rank:1,branch:'focus'};
    f.store.mutate=()=>new Promise(done=>{resolve=done;});
    const pending=action==='diagnosis'?f.api.diagnosePersonalTrial('c01',1):action==='preview'?f.api.startAwakeningPreview('c01'):f.api.trainSecondary('c01','focus');
    f.leave(boundary);
    if(action==='preview')assert.doesNotMatch(f.api.growthPreviewMarkup('c01'),/data-preview-start[^>]*disabled/,'a departed request must not disable newly rendered controls');
    if(action==='secondary')assert.doesNotMatch(f.api.growthSecondarySelector('c01'),/disabled/,'a departed secondary request must not disable newly rendered controls');
    resolve({activity_battle:f.receipt,trial_diagnosis:{needs:[],suggestions:[]},drops:[]});await pending;
    assert.equal(f.nested.length,0);assert.equal(f.modals.length,0);assert.equal(f.refreshes.length,0);
    f.api.playAwakeningPreview();assert.equal(f.plays.length,0);
    if(boundary==='closed')assert.equal(f.mask.classList.contains('hidden'),true);
  });
});

test('closing a cultivation preview result invalidates its replay button',async t=>{
  const f=workshopFixture(t);await f.api.startAwakeningPreview('c01');
  f.host.querySelector('dialog').remove();f.api.playAwakeningPreview();
  assert.equal(f.plays.length,0);
});

test('mark shop batches shards up to the lower of remaining funds and weekly allowance',async t=>{
  const f=fixture(t);
  f.ctx.GIRLS[0].sources=['growth'];
  f.store.profile={progression:{mark_offers:[{id:'shard',name:'碎片',cost:20}],features:{shop:true}}};
  f.save.progression.marks=85;f.save.progression.mark_shop={shards:7,owned:{},active:{}};
  f.doc.body.innerHTML=f.api.growthMarkShopMarkup();
  const field=f.doc.querySelector('#contract-shop-count');
  assert.equal(field.options.length,3);
  field.value='3';await f.api.buyContractOffer('shard');
  assert.deepEqual(f.calls,[['contract_shop',{choice:'shard',girl_id:'c01',count:3}]]);
  assert.equal(f.save.progression.marks,85);
  f.save.progression.marks=55;f.doc.body.innerHTML=f.api.growthMarkShopMarkup();
  assert.equal(f.doc.querySelector('#contract-shop-count').options.length,2);
});
test('mark shop uses server prices, shared weekly limits and cosmetic toggles without local spending',async t=>{
  const f=fixture(t);f.store.profile={progression:{mark_offers:[{id:'title',name:'守约之星',cost:150},{id:'shard',name:'碎片',cost:20}],features:{shop:true}}};f.save.progression.marks=300;f.save.progression.mark_shop={shards:10,owned:{title:true},active:{title:true}};
  const html=f.api.growthMarkShopMarkup();assert.match(html,/10\/10/);assert.match(html,/已拥有/);assert.match(html,/关闭守约之星/);
  const before=JSON.stringify(f.save);await f.api.setContractStyle('title',false);assert.deepEqual(f.calls[0],['contract_style',{choice:'title',enabled:false}]);assert.equal(JSON.stringify(f.save),before);
  f.doc.body.innerHTML='<div id="squad-slots"></div>';f.api.applyContractAppearance();assert.equal(f.doc.querySelector('[data-contract-title]').textContent,'守约之星');
  f.save.progression.mark_shop.active={frame:true,effect:true};f.api.applyContractAppearance();assert.equal(f.doc.querySelector('[data-contract-title]'),null);assert.ok(f.doc.body.classList.contains('contract-star-frame'));
  f.save.progression.mark_shop.active={};f.api.applyContractAppearance();assert.equal(f.doc.body.classList.contains('contract-star-frame'),false);
});
test('mark reserve includes unfinished primary and secondary costs before suggesting cosmetic spending',t=>{
 const f=fixture(t);f.store.profile={progression:{rules:{awakening_costs:[80,120,200]},secondary_costs:[120,180,300],branches:{c01:[{id:'a'},{id:'b'}]}}};
 f.save.girls.c01.awakening=1;f.save.progression.marks=900;const before=JSON.stringify(f.save);
 assert.match(f.api.growthMarkReserveMarkup(),/920印/);assert.doesNotMatch(f.api.growthMarkReserveMarkup(),/富余/);assert.equal(JSON.stringify(f.save),before);
 f.save.progression.marks=1000;assert.match(f.api.growthMarkReserveMarkup(),/富余80印/);
 f.save.girls.c01.awakening=3;f.save.girls.c01.secondary={rank:1,branch:'b'};assert.match(f.api.growthMarkReserveMarkup(),/480印/);
 f.save.girls.c01.secondary.rank=3;assert.match(f.api.growthMarkReserveMarkup(),/满阶预算：0印/);
 assert.equal(f.calls.length,0);
});
test('mark reserve uses current server costs and omits unavailable rules or unowned characters',t=>{
 const f=fixture(t);assert.equal(f.api.growthMarkReserveMarkup(),'');
 f.store.profile={progression:{rules:{awakening_costs:[100,150,250]},secondary_costs:[120,180,300],features:{secondary:false},branches:{c01:[{id:'a'},{id:'b'}]}}};
 f.save.progression.marks=550;assert.match(f.api.growthMarkReserveMarkup(),/500印/);assert.match(f.api.growthMarkReserveMarkup(),/富余50印/);assert.doesNotMatch(f.api.growthMarkReserveMarkup(),/及副修/);
 f.save.girls.c01.star=0;assert.equal(f.api.growthMarkReserveMarkup(),'');
});
