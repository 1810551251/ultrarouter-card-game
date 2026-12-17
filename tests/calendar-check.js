const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function calendarFixture(t,day='2026-12-16') {
  const dom = new JSDOM('<body><button data-home-checkin><i data-checkin-badge></i></button><div id="modal-mask"></div></body>', {runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w = dom.window, d = w.document, calls = [];
  w.SAVE = {daily:{date:day,gold_spent:1045},festival:{day:2},checkins:{}};
  w.Store = {ready:()=>true,sessionEpoch:7,serverNow:()=>Date.parse(day+'T08:00:00+08:00'),refresh:async()=>null};
  Object.assign(w,{battleRunning:false,requireGame:()=>w.Store.ready(),itemRewards:items=>JSON.stringify(items),
    showModal:html=>{d.getElementById('modal-mask').innerHTML=html;},renderTopbar:()=>w.renderCheckinBadge()});
  w.eval(read('frontend/js/shared/reward-chests.js')+'\n'+read('frontend/js/features/activities/calendar.js'));
  w.Store.mutate=(action,fields)=>new Promise(resolve=>calls.push({action,fields:JSON.parse(JSON.stringify(fields)),resolve}));
  w.openCheckinCalendar();
  return {w,d,calls};
}

test('monthly chests send only the server date and wait for a single accepted receipt', async t=>{
  const {w,d,calls}=calendarFixture(t);
  const cell=()=>d.querySelector('[aria-current="date"]');
  assert.equal(d.querySelectorAll('[data-checkin-day]').length,31);
  assert.equal(d.querySelectorAll('[data-checkin-day]:enabled').length,1);
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/10%.*暴击.*翻倍/);
  assert.match(d.querySelector('.rebate-banner').textContent,/1,045.*522/);
  cell().click();cell().click();
  assert.equal(calls.length,1);assert.equal(calls[0].action,'checkin_claim');
  assert.deepEqual(calls[0].fields,{item_id:'2026-12-16'});
  assert.equal(cell().dataset.state,'ready');assert.equal(cell().disabled,true);
  assert.deepEqual(w.SAVE.checkins,{});
  w.SAVE.checkins['2026-12-16']={gold:200,chip_xp_1:5};
  calls[0].resolve({save:w.SAVE});await new Promise(setImmediate);
  assert.equal(cell().dataset.state,'claimed');assert.match(cell().textContent,/✓/);
  assert.equal(d.querySelector('[data-checkin-badge]').hidden,true);
  cell().click();assert.equal(calls.length,1);
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/chip_xp_1/);
});

test('account changes discard late check-in results and a stale month never sends the old date',async t=>{
  const {w,d,calls}=calendarFixture(t,'2028-02-29');
  assert.equal(d.querySelectorAll('[data-checkin-day]').length,29);
  d.querySelector('[aria-current="date"]').click();
  w.Store.sessionEpoch++;calls[0].resolve({drops:['旧账号']});await new Promise(setImmediate);
  assert.doesNotMatch(d.getElementById('modal-mask').textContent,/已签到|旧账号/);
  w.Store.serverNow=()=>Date.parse('2028-02-29T16:00:00Z');
  await w.openCheckinCalendar();assert.equal(d.querySelector('[data-checkin-day]'),null);
  w.Store.refresh=async()=>{w.SAVE={daily:{date:'2028-03-01'},festival:{day:2}};};
  d.querySelector('[data-checkin-sync]').click();await new Promise(setImmediate);
  assert.equal(d.querySelector('[aria-current="date"]').dataset.checkinDay,'2028-03-01');
  assert.equal(calls.length,1);
});

test('a rejected claim does not mark a chest, and a previous day opens its existing receipt only',async t=>{
  const {w,d,calls}=calendarFixture(t);
  w.SAVE.checkins['2026-12-15']={gold:200,forge_ore:5};
  d.querySelector('[aria-current="date"]').click();
  calls[0].resolve(null);await new Promise(setImmediate);
  assert.equal(d.querySelector('[aria-current="date"]').disabled,false);
  d.querySelector('[data-checkin-day="2026-12-15"]').click();
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/forge_ore/);
  assert.equal(calls.length,1);
});
