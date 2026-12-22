const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const read = name => fs.readFileSync('frontend/js/features/activities/whale'+name+'.js','utf8');
const Q = Function(read('-rules')+';return WhaleQuotes')();

function board() {
  const routes = {};
  for (let i=0;i<4;i++) for(let j=0;j<4;j++) if(i!==j) {
    routes[i+'-'+j]={buy:[20,28,37],sell:[31,46,56],hot:0,chance:55,up:20,down:15};
  }
  routes['0-1']={buy:[23,24,37],sell:[50,44,63],hot:2,chance:70,up:18,down:16};
  routes['1-3']={buy:[20,31,29],sell:[25,57,45],hot:0,chance:55,up:22,down:12};
  routes['3-0']={buy:[20,36,33],sell:[31,57,49],hot:2,chance:70,up:18,down:14};
  return {routes,shops:[[4,5,19],[30,25,20],[17,10,37],[36,13,36]],order:[0,1],charter:0};
}
test('Whale quotes reproduce the guide and distinguish a featured relay from a regular one',()=>{
  const b=board(),s=Q.start();
  const a=Q.quote(b,s,1,0,2,0);
  assert.deepEqual([a.low,a.high,a.avg],[16,50,39.8]);
  assert.equal(Q.quote(b,s,1,2,2),null);
  assert.equal(Q.quote(b,s,1,0,1,-1,true),null);
  const second=Q.quote(b,a.next,3,0,1,0,true);
  assert.deepEqual([second.low,second.high,second.relay],[67,67,5]);
  assert.equal(Q.quote(b,second.next,0,0,1).low,83);
  assert.equal(Q.quote(b,second.next,0,0,2,-1,true),null);
  assert.equal(Q.quote(b,a.next,3,0,1,0,true,true).missionBonus,12);
  assert.equal(Q.quote(b,a.next,3,0,1,0,false,true).missionBonus,-8);
  b.relay=1;
  assert.equal(Q.quote(b,a.next,3,0,1,0,true).low,75);
  assert.equal(Q.quote(b,a.next,3,0,1,1,true).relay,0);
  assert.equal(Q.steady(b,s,1).low,Math.max(...Q.solve(b)(s).all.filter(x=>x.to===1).map(x=>x.low)));
});

test('Whale market gates entry, retains cargo across route changes and sends choices only',async t=>{
  const dom=new JSDOM('<body data-page="page-whale"><section id="page-whale"></section></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[];
  w.SAVE={gold:100,captain:{level:89},cleared:{res_caravan:true},whale:{day:'2026-12-20',tickets:[]}};
  w.Store={ready:()=>true,sessionEpoch:1,serverNow:()=>0,mutate:async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return {}}};
  w.toast=()=>{};
  w.eval(read('-rules')+';'+read('')+';window.market=WhaleMarket;');
  const click=key=>d.querySelector('[data-wm="'+key+'"]').click();
  w.market.render();click('start');assert.equal(calls.length,0);
  assert.match(d.body.textContent,/90 级/);
  w.SAVE.captain.level=90;
  w.SAVE.whale.active={id:'ticket',day:'2026-12-20',mode:'guide',legs:[],board:board()};
  w.market.render();click('deck');click('load:0');click('load:2');click('mission');click('sail');
  assert.equal(calls.length,0);assert.match(d.body.textContent,/委托条件未满足/);click('close');
  click('light:0');click('tide');click('lock');click('rules');click('tab:4');
  assert.match(d.body.textContent,/按实际成交单价逐箱收款/);click('close');click('map');click('dest:2');click('deck');
  assert.equal(d.querySelectorAll('.wm-good[aria-pressed=true]').length,2);
  click('sail');
  assert.deepEqual(calls,[['whale_sail',{item_id:'ticket',count:0,whale_order:{to:2,cargo:[0,2],light:-1,lock:false,mission:false}}]]);
  await Promise.resolve();w.market.clear();assert.equal(d.querySelector('#page-whale').childElementCount,0);
});

function exchange(){
  const b=board();
  b.market=Array.from({length:8},(_,i)=>({stock:[2,1,0],demand:[2,0,-2],event:i%6,change:[-7,0,4]}));
  b.shops=b.market.map(()=>[24,28,30]);
  for(let i=0;i<8;i++)for(let j=0;j<8;j++)if(i!==j){
    b.routes[i+'-'+j]={buy:[22,34,42],sell:[19,53,47],hot:1,chance:55,up:20,down:14};
  }
  return b;
}

test('Eight ports share finite origin stock and use cash carried from the last sale',()=>{
  const b=exchange(),s=Q.start();
  assert.equal(new Set(Q.ports.flatMap(p=>p.goods)).size,24);
  assert.deepEqual(Q.destinations(s,b),[1,2,3,4,5,6,7]);
  assert.deepEqual(Q.destinations(s,board()),[1,2,3]);
  for(const to of Q.destinations(s,b)){
    assert.equal(Q.quote(b,s,to,1,1),null);
    assert.equal(Q.quote(b,s,to,2,0),null);
    const a=Q.quote(b,s,to,0,0);
    assert.equal(a.dump,6);assert.equal(a.low,-12);
    assert.equal(Q.steady(b,s,to).cost,56);
  }
  const state=Q.current([{to:7,light:-1,profit:-100}]);
  assert.equal(Q.cash(b,state,Q.route(b,state,6)),44);
  assert.equal(Q.quote(b,state,6,0,1),null);
  assert.equal(Q.steady(b,state,6).cost,44);
  assert.equal(Q.cash(b,{...state,total:40},Q.route(b,state,6)),112);
  const deal={stock:[2,1,0],cash:72,route:b.routes['0-7'],discount:6};
  b.market[0].stock=[0,2,1];b.market[7].demand[0]=-2;
  b.routes['0-7']={...deal.route,buy:[41,39,42]};
  assert.equal(Q.quote(b,s,7,0,0),null);
  assert.equal(Q.quote(b,s,7,0,0,-1,false,false,deal).low,-12);
});

test('Harbor comparison switches origin and destination without resetting stock or the hold',t=>{
  const dom=new JSDOM('<body data-page="page-whale"><section id="page-whale"></section></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document;
  w.SAVE={captain:{level:90},cleared:{res_caravan:true},whale:{active:{id:'test',mode:'free',legs:[],board:exchange()}}};
  w.Store={ready:()=>true,sessionEpoch:1};w.toast=()=>{};
  w.eval(read('-rules')+';'+read('')+';window.market=WhaleMarket;');
  const el=key=>d.querySelector('[data-wm="'+key+'"]'),click=key=>el(key).click();
  w.market.render();click('prices');assert.equal(d.querySelectorAll('.wm-bidrow').length,7);
  click('source:6');assert.match(d.querySelector('.wm-dialog').textContent,/枫扇/);assert.equal(el('choose:7'),null);
  click('source:0');click('choose:7');assert.equal(el('load:2').disabled,true);
  click('load:1');assert.equal(el('load:1').disabled,true);
  click('prices');click('choose:4');assert.equal(el('load:1').disabled,true);
  click('remove:0');assert.equal(el('load:1').disabled,false);
  click('load:0');click('load:0');assert.equal(el('load:0').disabled,true);
  assert.match(d.querySelector('.wm-sum').textContent,/-12/);
  click('album');click('region:9');assert.equal(d.querySelectorAll('.wm-grid button').length,12);
  click('lamp:20');assert.match(d.querySelector('.wm-tale').textContent,/星津.*蜜房/);
});

function merchant(){
  const b=exchange();b.weights=b.market.map(()=>[2,1,1]);
  for(const r of Object.values(b.routes))r.freight=2;
  b.market[0].stock=[5,8,0];b.market[7].demand[1]=1;
  return {id:'market',version:8,mode:'daily',legs:[],board:b,paid:0,total:0};
}
test('Merchant quotes charge by occupied space and lower the bid only for boxes sold',()=>{
  const run=merchant();
  const q=Q.shipment(run,7,[1,1,1],false,200);
  assert.equal(q.purchase,102);assert.equal(q.freight,6);assert.equal(q.ready,true);
  assert.deepEqual(q.low.lines,[39,36,33]);assert.equal(q.low.profit,0);
  assert.deepEqual(q.high.lines,[73,70,67]);assert.equal(q.high.profit,102);
  assert.equal(Q.shipment(run,7,[1,1,1],false,107).ready,false);
  assert.equal(Q.shipment(run,7,[0,0,0,0,0],false,500).ready,false);
  assert.equal(Q.shipment(run,7,[2],false,500),null);
  const sale=Q.sale(q.manifest,q.low.lines.map(()=>53),[0,1,0],[1,2],q.freight);
  assert.deepEqual([sale.sales,sale.basis,sale.profit],[103,68,29]);
  run.hold=[q.manifest[0]];run.legs=[{to:7,profit:29,light:1,lock:false}];
  const next=Q.shipment(run,5,[1],false,100);
  assert.equal(next.purchase,34);assert.equal(next.freight,4);
  assert.deepEqual(next.low.lines,[39,39]);assert.equal(next.low.basis,68);
  assert.equal(Q.plan(run,5,100).ready,true);
});

test('Trade UI confirms account spend, resumes partial sales and requires clearance on return',async t=>{
  const dom=new JSDOM('<body data-page="page-whale"><section id="page-whale"></section></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[],run=merchant();
  w.SAVE={gold:250,captain:{level:90},cleared:{res_caravan:true},whale:{active:run}};
  w.Store={ready:()=>true,sessionEpoch:1,mutate:async(action,payload)=>{calls.push([action,JSON.parse(JSON.stringify(payload))]);return {}}};
  w.eval(read('-rules')+';'+read('')+';window.market=WhaleMarket;');
  const el=key=>d.querySelector('[data-wm="'+key+'"]'),click=key=>el(key).click();
  w.market.render();click('dest:7');click('deck');assert.ok(el('ship').disabled);assert.ok(el('buyMore:2').disabled);
  for(let i=0;i<3;i++)click('buyMore:1');
  click('ship');assert.equal(calls.length,0);assert.match(d.body.textContent,/108 金币/);
  click('confirmShip');await Promise.resolve();await Promise.resolve();
  assert.deepEqual(calls[0][1].whale_order.cargo,[1,1,1]);
  run.landing=true;run.hold=Q.shipment(run,7,[1,1,1],false,250).manifest;
  run.legs=[{to:7,light:-1,cargo:[1,1,1],trade:{manifest:run.hold,freight:6,route:run.board.routes['0-7'],demand:[0,1,0],bids:[53,53,53]}}];
  w.market.clear();w.market.render();click('sellLess:0');assert.match(el('sell').textContent,/103/);
  click('shop:1');click('sell');assert.deepEqual(calls[1],['whale_sell',{item_id:'market',count:1,whale_order:{to:7,cargo:[0,1],light:1,lock:false,mission:false}}]);
  const finalLeg={...run.legs[0],to:0};run.legs.push({...run.legs[0],to:6},finalLeg);
  w.market.render();assert.equal(el('sellLess:0'),null);assert.equal(el('all'),null);assert.match(el('sell').textContent,/150/);
});

function scaledMerchant(mode='daily'){
  const run=merchant();
  run.version=9;run.mode=mode;run.board.scale=10;
  for(const route of Object.values(run.board.routes)){
    route.buy=route.buy.map(n=>n*10);
    route.sell=route.sell.map(n=>n*10);
    route.freight*=10;route.up*=10;route.down*=10;
  }
  return run;
}

test('Scaled merchant quotes multiply all prices, trial cash and profits by 10x',()=>{
  const base=merchant(),scaled=scaledMerchant();
  const q1=Q.shipment(base,7,[1,1,1],false,200);
  const q10=Q.shipment(scaled,7,[1,1,1],false,2000);
  assert.equal(Q.scale(base.board),1);assert.equal(Q.scale(scaled.board),10);
  assert.equal(q10.purchase,q1.purchase*10);
  assert.equal(q10.freight,q1.freight*10);
  assert.deepEqual(q10.low.lines,q1.low.lines.map(n=>n*10));
  assert.deepEqual(q10.high.lines,q1.high.lines.map(n=>n*10));
  assert.equal(q10.low.profit,q1.low.profit*10);
  assert.equal(q10.high.profit,q1.high.profit*10);
  assert.equal(Q.shipment(scaled,7,[1,1,1],false,1079).ready,false);
  const free=scaledMerchant('free');
  assert.equal(Q.shipment(free,7,[1],false,0).cash,2400);
  const s1=Q.sale(q1.manifest,q1.low.lines.map(()=>53),[0,1,0],[1,2],q1.freight,1);
  const s10=Q.sale(q10.manifest,q10.low.lines.map(()=>530),[0,1,0],[1,2],q10.freight,10);
  assert.deepEqual([s10.sales,s10.basis,s10.profit],[s1.sales*10,s1.basis*10,s1.profit*10]);
});

test('Home UI displays 10 daily tickets up to 30 and 10x trade copy',t=>{
  const dom=new JSDOM('<body data-page="page-whale"><section id="page-whale"></section></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,until=Date.UTC(2026,11,24,16,0,0);
  const tickets=Array.from({length:10},(_,i)=>({id:`2026-12-22#${i+1}`,day:'2026-12-22',version:9,until,board:scaledMerchant().board}));
  w.SAVE={gold:20000,captain:{level:90},cleared:{res_caravan:true},whale:{day:'2026-12-22',taught:true,tickets}};
  w.Store={ready:()=>true,sessionEpoch:1};w.toast=()=>{};
  w.eval(read('-rules')+';'+read('')+';window.market=WhaleMarket;');
  const click=key=>d.querySelector('[data-wm="'+key+'"]').click();
  w.market.render();
  assert.equal(d.querySelector('[data-wm="tickets"]').textContent,'航单 10/30');
  click('tickets');
  assert.match(d.querySelector('.wm-dialog').textContent,/每日十张实金航单，最多保留三十张/);
  assert.match(d.querySelector('.wm-dialog').textContent,/12-22\u3000实金跑商 ×10/);
  click('close');click('rules');
  assert.match(d.querySelector('.wm-dialog').textContent,/每天十张/);
  click('tab:2');
  assert.match(d.querySelector('.wm-dialog').textContent,/20 至 60 金.*最低 10 金/);
  assert.match(d.querySelector('.wm-dialog').textContent,/每箱卖价加 40 金.*每箱各加 30 金/);
  click('tab:4');
  assert.match(d.querySelector('.wm-dialog').textContent,/2400 试航金/);
});
