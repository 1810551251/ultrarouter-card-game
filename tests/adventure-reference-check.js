const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname,'..');
const source = fs.readFileSync(path.join(root,'frontend/js/features/activities/adventure.js'),'utf8');
const rules = JSON.parse(fs.readFileSync(path.join(root,'backend/model/catalogs/gacha_adventure.json'),'utf8'));

function fixture(day = {}) {
  const dom = new JSDOM('<body data-page="page-adventure"><div id="adventure-body"></div><div id="modal-box"></div></body>',{runScripts:'outside-only'});
  const w = dom.window;
  const state = {daily:{date:'2026-12-07',adventure:{round:1,cleared:2,turn:4,crew:{},...day}},mats:{adventure_coin:1000},girls:{c01:{star:2,level:10}},squad:['c01']};
  const calls=[];
  Object.assign(w,{SAVE:state,GIRLS:[{id:'c01',name:'测试伙伴',rarity:'SR',img:'portrait.webp'}],
    Store:{ready:()=>true,sessionEpoch:1,profile:{adventure_rules:rules},mutate:async(action,fields)=>{calls.push({action,fields});return null;},refresh:async()=>null},
    esc:value=>String(value).replaceAll('<','&lt;'),modeSquadIds:()=>state.squad,modeSquadUI:{selection:{},busy:false},adventureMemberAlive:id=>state.daily.adventure.crew[id]?.hp!==0,
    showModal:html=>{w.document.getElementById('modal-box').innerHTML=html;},closeModal:()=>{w.document.getElementById('modal-box').innerHTML='';},renderTopbar:()=>{},toast:()=>{},requestAnimationFrame:()=>0});
  w.eval(fs.readFileSync(path.join(root,'frontend/js/shared/sunlit-art.js'),'utf8')+'\n'+source);w.renderAdventure();
  const click=selector=>w.document.querySelector(selector).click();
  return {dom,w,state,calls,click};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('adventure supply orders combine the remaining daily stock in one purchase',async t=>{
  const {dom,w,state,calls,click}=fixture({bought:{ink:1}});
  t.after(()=>dom.window.close());
  const before=JSON.stringify(state);
  click('.adv-purse');click('[data-adv="quote"][data-offer="ink"]');
  const field=w.document.getElementById('adventure-buy-count');
  assert.equal(field.options.length,2);
  assert.match(field.options[1].textContent,/16 件 · 72 冒险币/);
  field.value='2';click('[data-adv="buy"]');await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{action:'adventure_buy',fields:{choice:'2026-12-07',item_id:'ink',count:2}}]);
  assert.equal(JSON.stringify(state),before);
});

test('adventure challenges use the server round/turn quote and do not grant local rewards',async()=>{
  const {dom,w,state,calls,click}=fixture();
  const before=JSON.stringify(state);
  click('.adv-map-actions [data-adv="fight"]');await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{action:'adventure_fight',fields:{choice:'2026-12-07/1/4'}}]);
  assert.equal(JSON.stringify(state),before);
  assert.equal(w.document.querySelectorAll('.adv-island').length,15);
  dom.window.close();
});

test('an in-flight challenge rejects duplicate clicks and ignores a stale account response',async()=>{
  const {dom,w,state,calls,click}=fixture();let finish;
  w.Store.mutate=(action,fields)=>{calls.push({action,fields});return new Promise(resolve=>{finish=resolve;});};
  const before=JSON.stringify(state);
  click('.adv-map-actions [data-adv="fight"]');click('.adv-map-actions [data-adv="fight"]');
  assert.equal(calls.length,1);
  w.Store.sessionEpoch++;
  finish({adventure:{count:13},drops:['不应展示的旧会话奖励']});await tick();
  assert.equal(w.document.getElementById('modal-box').textContent,'');
  assert.equal(JSON.stringify(state),before);
  dom.window.close();
});

test('sweep and reset remain conditional on the authoritative daily state',()=>{
  const {dom,w,state}=fixture({round:1,cleared:15,first_clear:true});
  assert.ok(w.document.querySelector('.adv-map-actions [data-adv="confirm-reset"]'));
  assert.equal(w.document.querySelector('[data-adv="confirm-sweep"]'),null);
  state.daily.adventure={round:2,cleared:0,turn:0,first_clear:false,crew:{}};w.renderAdventure();
  assert.equal(w.document.querySelector('[data-adv="confirm-sweep"]'),null);
  state.daily.adventure.first_clear=true;w.renderAdventure();
  assert.ok(w.document.querySelector('[data-adv="confirm-sweep"]'));
  state.daily.adventure.cleared=15;w.renderAdventure();
  assert.equal(w.document.querySelector('[data-adv="confirm-reset"]'),null);
  assert.equal(w.document.querySelector('.adv-map-actions .adv-primary').disabled,true);
  dom.window.close();
});
