const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function fixture(t) {
  const dom = new JSDOM('<body data-page="page-stage"><div id="modal-mask" class="hidden"><div id="modal-box"></div></div></body>', {runScripts:'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, calls = [], pending = [];
  const rules = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));
  const state = {girls:{c01:{star:2,level:30},c02:{star:1,level:12}},squad:['c01'],mats:{break_seal:10},daily:{date:'2026-12-06'},casebook:{evidence:{ember:2,echo:2,key:2}},dispatch:{}};
  Object.assign(w, {
    SAVE:state, GIRLS:[{id:'c01',name:'一号角色',img:'one.webp'},{id:'c02',name:'二号角色',img:'two.webp'},{id:'c03',name:'未拥有',img:'three.webp'}],
    Store:{ready:()=>true,sessionEpoch:1,authUserId:7,profile:{vigil:rules('vigil'),dispatch:rules('dispatch'),cases:{evidence:{}}},mutate:(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return new Promise(resolve=>pending.push(resolve));}},
    esc:String, requireGame:()=>true, toast:()=>{}, refreshCultivationViews:()=>{},
    currentWorkshop:()=>{throw new Error('Harbor activity accessed cultivation context');},
    paintWorkshop:()=>{throw new Error('Harbor activity repainted cultivation');},
    nav:page=>{w.document.body.dataset.page=page;},
    showModal:html=>{w.document.querySelector('#modal-box').innerHTML=`<div class="mb-scroll">${html}</div>`;w.document.querySelector('#modal-mask').classList.remove('hidden');},
    closeModal:()=>w.document.querySelector('#modal-mask').classList.add('hidden'),
  });
  w.eval(['frontend/js/features/progression/vigil.js','frontend/js/features/activities/cipher.js','frontend/js/features/activities/dispatch.js','frontend/js/features/activities/harbor-duty.js'].map(read).join('\n;\n'));
  return {w,d:w.document,state,calls,pending};
}

test('harbor duty uses its own shell, switches owned heroes, and preserves dispatch desk on hero changes', t => {
  const {w,d} = fixture(t);
  w.openHarborDuty('vigil');
  assert.equal(w.currentHarborDuty().id,'c01');
  assert.equal(d.querySelectorAll('.hero-workshop').length,0);
  assert.equal(d.querySelectorAll('[data-harbor-hero]').length,2);
  w.selectHarborDutyHero('c03');
  assert.equal(w.currentHarborDuty().id,'c01');
  w.selectHarborDutyHero('c02');
  assert.equal(w.currentHarborDuty().id,'c02');
  w.selectHarborDutyTab('dispatch');
  w.setDispatchRoom('cipher');
  w.selectHarborDutyHero('c01');
  assert.equal(w.currentHarborDuty().dispatchRoom,'cipher');
  assert.equal(w.currentHarborDuty().id,'c01');
  w.closeModal();
  assert.equal(w.currentHarborDuty(),null);
  w.paintHarborDuty();
  assert.ok(d.querySelector('#modal-mask').classList.contains('hidden'));
});

test('night watch submits the selected hero once, then paints confirmed state in the harbor shell', async t => {
  const {w,d,state,calls,pending} = fixture(t);
  w.openHarborDuty('vigil','c02');
  w.selectVigilPath('ward');
  const request = w.vigilAction('vigil_bind');
  await w.vigilAction('vigil_bind');
  assert.deepEqual(calls,[['vigil_bind',{girl_id:'c02',choice:'ward'}]]);
  assert.equal(state.girls.c02.vigil,undefined);
  state.girls.c02.vigil={path:'ward',rank:0,marks:0};
  pending.shift()({drops:[]});
  await request;
  assert.equal(d.querySelectorAll('[data-vigil-path]:disabled').length,3);
  assert.ok(w.currentHarborDuty());
  assert.equal(d.querySelector('.hero-workshop'),null);
});

test('closed, replaced, navigated, and different-account harbor views never reopen after night-watch receipts', async t => {
  for (const boundary of ['closed','replaced','page','account']) await t.test(boundary, async t => {
    const {w,d,calls,pending} = fixture(t);
    w.openHarborDuty('vigil');
    const request = w.vigilAction('vigil_bind');
    if (boundary === 'closed') w.closeModal();
    if (boundary === 'replaced') w.showModal('<h3>另一弹窗</h3>');
    if (boundary === 'page') w.nav('page-home');
    if (boundary === 'account') { w.Store.sessionEpoch++; w.Store.authUserId++; }
    pending.shift()({drops:[]});
    await request;
    assert.equal(w.currentHarborDuty(),null);
    await w.vigilAction('vigil_bind');
    assert.equal(calls.length,1);
    if (boundary === 'closed') assert.ok(d.querySelector('#modal-mask').classList.contains('hidden'));
    if (boundary === 'replaced') assert.equal(d.querySelector('[data-harbor-duty]'),null);
  });
});

test('a late night-watch receipt leaves the newer cultivation dialog and its material draft intact',async t=>{
  const {w,d,pending,state}=fixture(t);
  let refreshes=0,topbars=0;
  w.refreshCultivationViews=()=>{refreshes++;w.showModal('<h3>重新绘制培养舱</h3>');};
  w.renderTopbar=()=>{topbars++;};
  w.openHarborDuty('vigil','c01');
  const request=w.vigilAction('vigil_bind');
  w.closeModal();
  w.showModal('<section class="hero-workshop" data-cultivation-card="c01" data-tab="upgrade"><dialog data-upgrade-picker="c01" open><input type="range" min="0" max="20" value="7" data-feed-material="training_manual"></dialog></section>');
  const picker=d.querySelector('[data-upgrade-picker]');
  state.girls.c01.vigil={path:'lantern',rank:0,marks:0};
  pending.shift()({drops:[]});await request;
  assert.equal(refreshes,0);assert.equal(topbars,1);
  assert.equal(d.querySelector('[data-upgrade-picker]'),picker);
  assert.equal(picker.querySelector('[data-feed-material]').value,'7');
  assert.equal(d.querySelector('.hero-workshop').dataset.cultivationCard,'c01');
});

test('dispatch and cipher keep dated server payloads and do not touch cultivation state', async t => {
  const {w,d,state,calls,pending} = fixture(t);
  w.openHarborDuty('dispatch');
  state.daily.dispatch={clock:{hints:[],guesses:[],solved:false}};
  w.setDispatchRoom('clock');
  const order=Object.keys(w.Store.profile.dispatch.symbols).slice(0,3);
  for (const id of order) w.dispatchClockPick(id);
  const clock=w.dispatchAction('clock_align');
  assert.deepEqual(calls.at(-1),['clock_align',{item_id:'2026-12-06',count:1,choice:order.join('-')}]);
  pending.shift()(null); await clock;
  state.cipher={day:'2026-12-06',round:0,solved:false,attempts:[]};
  w.setDispatchRoom('cipher');
  for (const symbol of [0,1,2,3]) w.cipherPick('symbol',symbol);
  const cipher=w.cipherAction('cipher_guess');
  assert.deepEqual(calls.at(-1),['cipher_guess',{item_id:'2026-12-06:0',count:1,choice:'0123'}]);
  w.closeModal(); pending.shift()({drops:[]}); await cipher;
  assert.equal(state.cipher.attempts.length,0);
  assert.ok(d.querySelector('#modal-mask').classList.contains('hidden'));
});
