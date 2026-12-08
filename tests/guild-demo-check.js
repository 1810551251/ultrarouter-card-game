const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');

function setup(t) {
  const dom = new JSDOM('<body data-page="page-fleet"><div id="modal-box"></div></body>', {runScripts:'outside-only'});
  t.after(() => dom.window.close());
  const w = dom.window, calls = [], notices = [];
  const guild = {code:'00000001', coins:100, attempts_today:0, attempt_limit:2,
    shop:[{id:'ore', unlocked:true, can_buy:true, remaining:5, cost:10}],
    activity:{tasks:[{id:'checkin', can_claim:true},{id:'sortie',can_claim:true}], missions:[{id:'raid',can_claim:true}]},
    harbor:{beacons:[{tier:1, eligible:true}]},
    raid_stages:[{stage:1,unlocked:true,can_claim:true,hp:1000}]};
  const store = w.Store = {ready:()=>true,sessionEpoch:1,profile:{guild},refresh:async()=>store.profile,
    mutate:async(action,fields)=>{calls.push({action,fields:JSON.parse(JSON.stringify(fields))});return null;}};
  Object.assign(w,{SAVE:{stamina:30,squad:['c01']},renderTopbar(){},toast:message=>notices.push(message),
    esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),showModal(){}});
  w.eval(fs.readFileSync('frontend/js/features/harbor/fleet.js','utf8')+';window.fleetState=fleetScreen;');
  return {w,store,guild,calls,notices};
}

test('claim all posts one eligible server intent at a time and never fabricates currency', async t => {
  const {w,store,guild,calls} = setup(t);
  const coins = guild.coins;
  store.mutate = async(action,fields) => {
    calls.push({action,fields:JSON.parse(JSON.stringify(fields))});
    assert.equal(guild.coins,coins);
    if(action==='guild_checkin') guild.activity.tasks[0].can_claim=false;
    if(action==='guild_activity_claim') guild.activity.tasks[1].can_claim=false;
    if(action==='guild_mission_claim') guild.activity.missions[0].can_claim=false;
    if(action==='guild_supply_claim') guild.harbor.beacons[0].eligible=false;
    if(action==='guild_claim') guild.raid_stages[0].can_claim=false;
    return {drops:[]};
  };
  await w.fleetClaimAllFromChrome();
  assert.deepEqual(calls,[{action:'guild_checkin',fields:{}},{action:'guild_activity_claim',fields:{item_id:'sortie'}},
    {action:'guild_mission_claim',fields:{item_id:'raid'}},{action:'guild_supply_claim',fields:{count:1}},
    {action:'guild_claim',fields:{count:1}}]);
  assert.equal(guild.coins,coins);
  assert.equal(w.fleetState.busy,false);
});

test('batch shop repeats the existing single-item contract and stops at refreshed stock', async t => {
  const {w,store,guild,calls} = setup(t);
  w.fleetState.shopQty.ore=4;
  store.mutate=async(action,fields)=>{
    calls.push({action,fields:JSON.parse(JSON.stringify(fields))});
    guild.shop[0].remaining=calls.length===1?1:0;
    guild.coins-=10;
    return {drops:['ore']};
  };
  await w.fleetBuyQuantity('ore');
  assert.deepEqual(calls,[{action:'guild_shop',fields:{item_id:'ore'}},{action:'guild_shop',fields:{item_id:'ore'}}]);
  assert.equal(guild.coins,80);
  assert.equal(w.fleetState.shopQty.ore,1);
});

test('pending, rejected and obsolete batch requests do not trigger another purchase', async t => {
  for(const change of ['failure','account','guild','page']) {
    const {w,store,guild,calls} = setup(t);
    let resolve;
    store.mutate=(action,fields)=>{calls.push({action,fields});return new Promise(r=>resolve=r);};
    w.fleetState.shopQty.ore=3;
    const pending=w.fleetBuyQuantity('ore');
    await w.fleetBuyQuantity('ore');
    assert.equal(calls.length,1,'rapid repeat stays within the original request');
    assert.equal(guild.coins,100,'no client debit before confirmation');
    if(change==='account') store.sessionEpoch++;
    if(change==='guild') guild.code='00000002';
    if(change==='page') w.document.body.dataset.page='page-home';
    resolve(change==='failure'?null:{drops:[]});
    await pending;
    assert.equal(calls.length,1,change);
  }
});

test('continuous raid uses stable stage IDs and stops after the server clears the boss', async t => {
  const {w,store,guild,calls} = setup(t);
  let summary;
  w.showGuildRaidResult = receipt => summary=receipt;
  store.mutate=async(action,fields)=>{
    calls.push({action,fields:JSON.parse(JSON.stringify(fields))});
    guild.attempts_today++;
    guild.raid_stages[0].cleared=true;
    return {guild_battle:{stage_name:'海潮首领',damage:1000,boss_hp:0,boss_max_hp:1000,cleared:true},drops:['公会币 +60']};
  };
  await w.fleetSweep(1);
  assert.deepEqual(calls,[{action:'guild_attack',fields:{count:1}}]);
  assert.equal(summary.runs,1);
  assert.equal(summary.damage,1000);
  assert.equal(summary.boss_hp,0);
});

test('a freshly revoked entitlement is skipped during claim all', async t => {
  const {w,store,guild,calls}=setup(t);
  store.mutate=async(action,fields)=>{
    calls.push({action,fields});
    guild.activity.tasks[1].can_claim=false;
    guild.activity.missions[0].can_claim=false;
    guild.harbor.beacons[0].eligible=false;
    guild.raid_stages[0].can_claim=false;
    return {drops:[]};
  };
  await w.fleetClaimAllFromChrome();
  assert.equal(calls.length,1);
  assert.equal(calls[0].action,'guild_checkin');
});
