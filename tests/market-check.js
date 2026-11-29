const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const market = JSON.parse(read('backend/model/gacha_market.json'));

function player() {
  const body = {innerHTML:''}, calls = [], state = {token:300,stamina:45,staminaMax:120,mats:{arena_coin:35},market:{slot:1000,next:2000,bought:{}}};
  const context = {SAVE:state,Store:{profile:{market,items:JSON.parse(read('backend/model/gacha_items.json'))},sessionEpoch:3,
    mutate:async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;}},MATS:{},requireGame:()=>true,esc:String,
    nav:()=>{},showModal:html=>{body.modal=html;},document:{body:{dataset:{page:'page-shop'}},getElementById:()=>body}};
  vm.createContext(context);vm.runInContext(read('js/market.js'),context);return {context,body,calls,state};
}

test('the player sees one personal shelf and submits the quoted window, never the price or reward',async()=>{
  const {context,body,calls,state}=player();context.paintShop();
  assert.match(body.innerHTML,/09:00、14:00、21:00/);assert.match(body.innerHTML,/个人剩余 6 \/ 6/);assert.match(body.innerHTML,/36 代币/);
  assert.doesNotMatch(body.innerHTML,/余额兑换|arena_pack_120/);context.confirmShopItem('stamina_supply');assert.match(body.modal,/消耗 36 代币/);
  await context.buyShopItem('stamina_supply',1000,3);assert.equal(state.token,300);assert.equal(state.stamina,45);
  state.market.bought.stamina_supply=6;context.paintShop();assert.match(body.innerHTML,/本期已售罄/);
  context.openGameMarket('arena');context.paintShop();assert.match(body.innerHTML,/竞技场币/);assert.match(body.innerHTML,/arena_pack_120/);
  state.market.bought.arena_pack_30=1;context.confirmMarketRefresh('arena');assert.match(body.modal,/支付 180 代币/);
  await context.refreshMarketStock('arena',1000,3);await context.openStaminaPack('stamina_pack_30',3);await context.buyShopItem('gold',1000,2);
  assert.deepEqual(calls,[['shop',{item_id:'stamina_supply',choice:'1000'}],['shop_refresh',{item_id:'arena',choice:'1000'}],['use_stamina_pack',{item_id:'stamina_pack_30'}]]);
});

test('shop and reward sources share ids, three stamina packs and a non-profitable direct stamina price',()=>{
  const ids=new Set(), items=JSON.parse(read('backend/model/gacha_items.json')).items,carry=JSON.parse(read('backend/model/gacha_carry.json'));
  for(const offer of market.offers){assert.ok(!ids.has(offer.id));ids.add(offer.id);assert.ok(offer.price>0 && offer.amount>0 && offer.limit>0);assert.ok(items[offer.resource] || ['gold','stamina','multi','mat_r','mat_sr','mat_ssr'].includes(offer.resource));}
  const supply=market.offers.find(offer=>offer.id==='stamina_supply');assert.deepEqual([supply.amount,supply.price,supply.limit,market.refresh_price],[30,36,6,180]);
  assert.ok(supply.price>supply.amount);assert.deepEqual(Object.values(market.packs).sort((first,second)=>first-second),[30,60,120]);
  for(const resource of [...Object.keys(carry.stones),...Object.keys(market.packs),'effort_stone','iv_solvent','keepsake_lens','field_notes'])assert.ok(market.offers.some(offer=>offer.shop==='arena' && offer.resource===resource));
  assert.deepEqual(market.ladder_rewards.map(tier=>tier.limited_ticket),[5,4,3,2,1,1]);
});

test('a delayed shop receipt never closes the next modal or redraws an unrelated page', async()=>{
  const {context,body}=player();let release,closed=0,painted=0;
  context.Store.mutate=()=>new Promise(resolve=>{release=resolve;});
  context.closeModal=()=>{closed++;};context.renderTopbar=()=>{painted++;};context.toast=()=>{};
  body.firstElementChild={};
  let purchase=context.buyShopItem('gold',1000,3);
  context.document.body.dataset.page='page-arena';release({});await purchase;
  assert.equal(closed,0);assert.equal(painted,0);
  context.document.body.dataset.page='page-shop';purchase=context.buyShopItem('gold',1000,3);
  body.firstElementChild={};release({});await purchase;
  assert.equal(closed,0);assert.equal(painted,1);
  purchase=context.buyShopItem('gold',1000,3);release({});await purchase;
  assert.equal(closed,1);assert.equal(painted,2);
});
