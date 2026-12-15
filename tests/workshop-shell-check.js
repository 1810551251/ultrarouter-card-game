const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {scriptPath} = require('./helpers/game-source.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t) {
  const dom = new JSDOM(read('index.html'), {runScripts:'outside-only', url:'https://game.test/'});
  t.after(() => dom.window.close());
  const w = dom.window, calls = [], pending = [], notices = [];
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const state = {
    girls:{c01:{star:5,level:60,exp:0,shards:0},c04:{star:5,level:60,exp:0,shards:0}},
    squad:['c01'],mats:{},sigils:{},daily:{},cleared:{},stars:{},gold:1000,token:100,stamina:50,staminaMax:100,
    progression:{marks:400,days:[],weeks:[],trial_wins:{c01:3,c04:3}},
  };
  const scripts = ['config','store','data','ui','progression','atelier','training','experience','carry','workshop','battle','codex-data','codex'];
  w.eval(scripts.map(name => read(scriptPath(name))).join('\n;\n') + `
    function requireGame() { return Store.ready(); }
    renderTopbar = () => {};
    window.shell = { Store, GIRLS, openWorkshop, currentWorkshop, paintWorkshop, selectWorkshopTab,
      selectWorkshopModule, workshopModuleKey, switchWorkshopHero, cycleWorkshopHero, openGrowthGirl,
      confirmGrowthBranch, confirmGrowthAwakening, closeGrowthConfirmation, growthMutate, closeModal,
      setSave(value) { SAVE = value; } };
  `);
  const api = w.shell;
  const catalog = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));
  api.Store.profile = Object.fromEntries(['cultivation','equipment','items','carry','training'].map(name => [name,catalog(name)]));
  api.Store.profile.progression = {
    rules:{awakening_costs:[80,120,200]},
    branches:Object.fromEntries(['c01','c04'].map(id => [id,[
      {id:'focus',name:'专注路线',description:'强化单体伤害'},
      {id:'sweep',name:'扩散路线',description:'强化群体伤害'},
    ]])),
  };
  api.Store.sessionEpoch = 1;
  api.Store.authUserId = 7;
  api.Store.ready = () => true;
  api.Store.mutate = (action, fields) => { calls.push([action,plain(fields)]); return new Promise(resolve => pending.push(resolve)); };
  api.setSave(state);
  w.toast = text => notices.push(text);
  w.document.body.dataset.page = 'page-stage';
  return {w,d:w.document,api,state,calls,pending,notices};
}

test('cultivation exposes five modules, preserves direct equipment tabs and separates dossier content', t => {
  const {api,d,state,calls} = fixture(t), before = JSON.stringify(state);
  api.openWorkshop('c01');
  assert.deepEqual([...d.querySelectorAll('[data-workshop-module]')].map(button => button.querySelector('b').textContent),['养成','觉醒','装备','星盘','档案']);
  assert.equal(d.querySelector('[data-workshop-tab="vigil"]'),null);
  assert.equal(d.querySelector('[data-workshop-tab="dispatch"]'),null);
  assert.equal(d.querySelector('.ws-tree'),null);
  for (const tab of ['gems','chips']) {
    api.openWorkshop('c01',tab);
    assert.equal(d.querySelector('[data-workshop-module="astrolabe"]').getAttribute('aria-pressed'),'true');
    assert.equal(d.querySelector(`[data-workshop-tab="${tab}"]`).getAttribute('aria-pressed'),'true');
    assert.deepEqual([...d.querySelectorAll('[data-workshop-tab]')].map(button => button.dataset.workshopTab),['gems','chips']);
  }
  api.selectWorkshopModule('archive');
  assert.equal(api.currentWorkshop().tab,'archive');
  api.selectWorkshopTab('archive');
  const girl = api.GIRLS.find(girl => girl.id === 'c01');
  assert.ok(d.querySelector('.ws-archive').textContent.includes(girl.desc));
  assert.ok(d.querySelector('.ws-skills').textContent.includes(girl.skills.normal.name));
  assert.equal(d.querySelector('[data-workshop-tab="bonds"]').textContent,'羁绊');
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(calls,[]);
});

test('module keyboard navigation and character switching retain the active cultivation tab', t => {
  const {api,d} = fixture(t);
  api.openWorkshop('c01','chips');
  api.switchWorkshopHero('c04');
  assert.equal(api.currentWorkshop().id,'c04');
  assert.equal(api.currentWorkshop().tab,'chips');
  api.cycleWorkshopHero(-1);
  assert.equal(api.currentWorkshop().id,'c01');
  assert.equal(api.currentWorkshop().tab,'chips');
  let prevented = false;
  api.workshopModuleKey({target:d.querySelector('[data-workshop-module="astrolabe"]'),key:'ArrowRight',preventDefault:()=>{prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(api.currentWorkshop().tab,'archive');
  assert.equal(d.activeElement.dataset.workshopModule,'archive');
  api.workshopModuleKey({target:d.activeElement,key:'Home',preventDefault:()=>{}});
  assert.equal(api.currentWorkshop().tab,'overview');
  api.openGrowthGirl('c04');
  assert.equal(api.currentWorkshop().id,'c04');
  assert.equal(api.currentWorkshop().tab,'awakening');
  assert.equal(d.body.dataset.page,'page-stage');
});

test('legacy night-watch and dispatch deep links route to the independent harbor shell', t => {
  const {api,w,d} = fixture(t), visits = [];
  w.openHarborDuty = (...args) => visits.push(args);
  api.openWorkshop('c01','vigil');
  api.openWorkshop('c04','dispatch');
  assert.deepEqual(visits,[['vigil','c01'],['dispatch','c04']]);
  assert.equal(d.querySelector('.hero-workshop'),null);
});

test('awakening confirmation can cancel or Escape without replacing the cultivation workspace', t => {
  const {api,d,w,calls} = fixture(t);
  api.openWorkshop('c01','awakening');
  const pane = d.querySelector('.hero-workshop'), opener = pane.querySelector('.growth-branches button');
  opener.focus();
  api.confirmGrowthBranch('c01','focus');
  let dialog = d.querySelector('dialog[data-workshop-confirm]');
  assert.ok(dialog?.open);
  assert.equal(dialog.parentElement,pane);
  assert.match(dialog.querySelector('.modal-btns button').getAttribute('onclick'),/closeGrowthConfirmation/);
  api.closeGrowthConfirmation();
  assert.equal(d.querySelector('.hero-workshop'),pane);
  assert.equal(d.activeElement,opener);
  assert.equal(d.querySelector('dialog[data-workshop-confirm]'),null);
  api.confirmGrowthBranch('c01','focus');
  dialog = d.querySelector('dialog[data-workshop-confirm]');
  dialog.dispatchEvent(new w.Event('cancel',{cancelable:true}));
  assert.equal(d.querySelector('dialog[data-workshop-confirm]'),null);
  assert.equal(api.currentWorkshop().tab,'awakening');
  assert.equal(d.querySelector('#modal-mask').classList.contains('hidden'),false);
  assert.deepEqual(calls,[]);
});

test('awakening submits once and returns the confirmed server state to the same hero and module', async t => {
  const {api,d,state,calls,pending} = fixture(t);
  api.openWorkshop('c01','awakening');
  api.confirmGrowthBranch('c01','focus');
  const first = api.growthMutate('awakening',{girl_id:'c01',choice:'focus'});
  await api.growthMutate('awakening',{girl_id:'c01',choice:'focus'});
  assert.deepEqual(calls,[['awakening',{girl_id:'c01',choice:'focus'}]]);
  assert.equal(state.girls.c01.awakening,undefined);
  assert.equal(d.querySelectorAll('dialog[data-workshop-confirm] button:not(:disabled)').length,0);
  Object.assign(state.girls.c01,{awakening:1,branch:'focus'});
  state.progression.marks=320;
  pending.shift()({drops:['觉醒已确认']});
  await first;
  assert.equal(d.querySelector('dialog[data-workshop-confirm]'),null);
  assert.equal(d.querySelector('#modal-mask').classList.contains('hidden'),false);
  assert.equal(api.currentWorkshop().id,'c01');
  assert.equal(api.currentWorkshop().tab,'awakening');
  assert.match(d.querySelector('#growth-awakening').textContent,/觉醒1\/3/);
  api.confirmGrowthAwakening('c01');
  const next=api.growthMutate('awakening',{girl_id:'c01'});
  assert.deepEqual(calls.at(-1),['awakening',{girl_id:'c01'}]);
  pending.shift()(null); await next;
  assert.ok(d.querySelector('dialog[data-workshop-confirm]'));
  assert.equal(d.querySelectorAll('dialog[data-workshop-confirm] button:disabled').length,0);
});

test('late awakening receipts cannot reopen closed workspaces or replace another hero, page, or account', async t => {
  for (const boundary of ['closed','hero','page','account']) await t.test(boundary, async t => {
    const {api,d,pending,notices} = fixture(t);
    api.openWorkshop('c01','awakening');
    api.confirmGrowthBranch('c01','focus');
    const request = api.growthMutate('awakening',{girl_id:'c01',choice:'focus'});
    if (boundary === 'closed') api.closeModal();
    if (boundary === 'hero') api.switchWorkshopHero('c04');
    if (boundary === 'page') d.body.dataset.page='page-home';
    if (boundary === 'account') {api.Store.sessionEpoch++;api.Store.authUserId++;}
    const before = d.querySelector('#modal-box').innerHTML;
    pending.shift()({drops:['stale receipt']}); await request;
    assert.deepEqual(notices,[]);
    if (boundary === 'closed') assert.ok(d.querySelector('#modal-mask').classList.contains('hidden'));
    if (boundary === 'hero') assert.equal(d.querySelector('.hero-workshop').dataset.cultivationCard,'c04');
    if (boundary === 'page') assert.equal(d.body.dataset.page,'page-home');
    // Buttons may be re-enabled in the detached/hidden confirmation, but its parent workspace is never rebuilt.
    assert.equal(d.querySelector('.hero-workshop').dataset.cultivationCard,boundary === 'hero' ? 'c04' : 'c01');
    if (boundary === 'hero') assert.equal(d.querySelector('#modal-box').innerHTML,before);
  });
});
