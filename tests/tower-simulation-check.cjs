// Private development simulator checks; production Go integration is tested separately.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {Game,catalogs}=require('../.local/simulator/game.cjs');
const tower=require('../.local/simulator/tower.cjs');
const act=(g,action,count,extra={})=>g.action({action,count,choice:String(g.save.tower.round),request_id:crypto.randomUUID(),...extra});
test('manual five-floor challenge issues its chest in the battle receipt once, separate from lifetime history',()=>{
  const g=new Game(),t=g.save.tower,route=catalogs.tower_runtime.routes[0].id;
  t.cleared=4;t.path=[route];t.chests={};t.claims={};
  const beforeGold=g.save.gold,beforeCoins=g.save.mats.trial_coin;
  const request={action:'tower_fight',choice:String(t.round),count:5,item_id:`${catalogs.tower_runtime.blessings[0].id}:${route}`,squad:g.save.squad,request_id:crypto.randomUUID()};
  const result=g.action(request);
  assert.equal(g.save.tower.cleared,5);assert.equal(g.save.tower.chests[5],true);
  assert.equal(g.save.gold-beforeGold,500);assert.equal(g.save.mats.trial_coin-beforeCoins,10);
  assert.equal(Object.keys(g.save.tower.claims).length,0);
  assert(result.activity_battle.drops.some(d=>d==='gold ×500'));
  g.action(request);assert.equal(g.save.gold-beforeGold,500);
  assert.throws(()=>act(g,'tower_chest',5));
});
test('history exposes ten server reward previews, rejects five-floor claims and never awards tickets',()=>{
  const g=new Game();g.save.tower.best=500;g.save.tower.claims={5:true,50:true};
  const view=tower.view(g),tickets=g.save.mats.limited_ticket;
  assert.deepEqual(view.history_rewards.map(r=>r.floor),Array.from({length:10},(_,i)=>(i+1)*50));
  for(const floor of [5,45,55,75,495,501,50])assert.throws(()=>act(g,'tower_claim',floor));
  const expected=view.history_rewards.find(r=>r.floor===250).prizes;
  const before=structuredClone(g.save.mats);act(g,'tower_claim',250);
  for(const [id,n]of Object.entries(expected))assert.equal(g.save.mats[id]-before[id],n);
  assert.equal(g.save.mats.limited_ticket,tickets);assert.equal(g.save.tower.claims[5],true);
  assert.throws(()=>act(g,'tower_claim',250));
});
