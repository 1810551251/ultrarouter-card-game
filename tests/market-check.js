const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {JSDOM} = require("jsdom");
const read = file => fs.readFileSync(path.join(__dirname,"..",file),"utf8");
const market = JSON.parse(read("backend/model/gacha_market.json"));

function player(t) {
 const dom=new JSDOM('<body data-page="page-shop"><div id="shop-body"></div><div id="modal-box"></div></body>',{runScripts:"dangerously"});
 t.after(()=>dom.window.close());const w=dom.window,calls=[];
 const state={token:300,stamina:45,staminaMax:120,daily:{},mats:{arena_coin:35,stamina_pack_30:1},market:{slot:1000,next:2000,bought:{}}};
 Object.assign(w,{SAVE:state,Store:{profile:{market,items:JSON.parse(read("backend/model/gacha_items.json"))},sessionEpoch:3,ready:()=>true,serverNow:()=>1500,mutate:async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;}},requireGame:()=>true,esc:String,nav:()=>{},showModal:html=>{w.document.getElementById("modal-box").innerHTML=html;},closeModal:()=>{w.document.getElementById("modal-box").innerHTML="";},renderTopbar:()=>{},toast:()=>{},fleetLoad:async()=>{},renderBag:()=>{},SITE_ACCOUNT:{quota:5000000},quotaToE:value=>value/500000});
 w.eval(read("js/market.js"));return {w,calls,state,body:w.document.getElementById("shop-body"),modal:w.document.getElementById("modal-box")};
}

test("personal shelves send the displayed window and preserve current prices",async t=>{
 const {w,calls,state,body,modal}=player(t);w.paintShop();
 assert.match(body.textContent,/09:00、14:00、21:00/);assert.match(body.textContent,/60 代币/);
 w.confirmShopItem("stamina_supply");assert.match(modal.textContent,/60 代币/);
 await w.buyShopItem("stamina_supply",1000,3);assert.equal(state.token,300);assert.equal(state.stamina,45);
 state.market.bought.stamina_supply=1;w.paintShop();assert.match(body.textContent,/本期已售罄/);
 w.openGameMarket("arena");w.paintShop();assert.match(body.textContent,/竞技场币/);
 state.market.bought.arena_pack_30=1;w.confirmMarketRefresh("arena");assert.match(modal.textContent,/45 代币/);
 await w.refreshMarketStock("arena",1000,3);await w.openStaminaPack("stamina_pack_30",3);await w.buyShopItem("gold",1000,2);
 assert.deepEqual(calls,[["shop",{item_id:"stamina_supply",choice:"1000"}],["shop_refresh",{item_id:"arena",choice:"1000"}],["use_stamina_pack",{item_id:"stamina_pack_30"}]]);
});

test("shop resources, pack sizes and ladder tickets share their server definitions",()=>{
 const ids=new Set(),items=JSON.parse(read("backend/model/gacha_items.json")).items;
 for(const offer of market.offers){assert(!ids.has(offer.id));ids.add(offer.id);assert(offer.price>0&&offer.amount>0&&offer.limit>0);assert(items[offer.resource]||["gold","stamina","multi","mat_r","mat_sr","mat_ssr"].includes(offer.resource));}
 const supply=market.offers.find(offer=>offer.id==="stamina_supply");assert.deepEqual([supply.amount,supply.price,supply.limit,market.refresh_price],[30,60,1,45]);
 assert.deepEqual(Object.values(market.packs).sort((a,b)=>a-b),[30,60,120]);assert.deepEqual(market.ladder_rewards.map(tier=>tier.limited_ticket),[5,4,3,2,1,1]);
});

test("late purchases, shelf refreshes, packs and balance exchange cannot disturb a later view or dialog",async t=>{
 for(const action of ["shop","refresh","pack","exchange"]) await t.test(action,async t=>{
  const {w,modal}=player(t);let release,closed=0,painted=0;
  w.Store.profile.token_exchange={enabled:true,quota_per_token:500000,max_count:1000000000,daily_limit:100,resets_at:999999};
  w.Store.mutate=()=>new Promise(resolve=>{release=resolve});w.closeModal=()=>{closed++;modal.innerHTML=""};w.renderTopbar=()=>{painted++};
  const invoke=()=>({shop:()=>w.buyShopItem("gold",1000,3),refresh:()=>w.refreshMarketStock("arena",1000,3),pack:()=>w.openStaminaPack("stamina_pack_30",3),exchange:()=>w.exchangeTokens(1,3)})[action]();
  w.paintShop();modal.innerHTML='<section>原确认框</section>';
  let pending=invoke();w.document.body.dataset.page="page-arena";release({exchange:{count:1}});await pending;
  assert.equal(closed,0);assert.equal(painted,0);
  w.document.body.dataset.page="page-shop";pending=invoke();modal.innerHTML='<section>后来打开的框</section>';release({exchange:{count:1}});await pending;
  assert.equal(closed,0);assert.equal(painted,1);assert.equal(modal.textContent,"后来打开的框");
  pending=invoke();release({exchange:{count:1}});await pending;
  assert.equal(closed,action==="pack"?0:1);assert.equal(painted,2);
 });
});
