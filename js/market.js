const GAME_MARKETS = {
  token:["代币商店","代币","完成副本、任务或争取每日排名奖励。"], arena:["竞技场商店","竞技场币","免费排名竞技主动挑战及每日排名结算发放；自愿额度对战不产生竞技币。"],
  dungeon:["资源副本商店","副本币","每日资源航线通关或三星扫荡，在邮箱领取本次物资。"], expedition:["远征商店","远征币","远征每通一层发放，层数越深越多。"]
};
let marketTab="token", marketTimer=null, marketRequest=0;

function openGameMarket(shop) {
  if (!Object.hasOwn(GAME_MARKETS,shop) || !requireGame()) return;
  marketTab=shop; nav("page-shop");
}
function shopBalance(shop) { return shop==="token" ? SAVE.token : SAVE.mats[shop+"_coin"] || 0; }
function shopItemName(item) { return Store.profile?.items?.items?.[item.resource]?.name || {gold:"金币补给",stamina:"即用体力补给",multi:"副本双倍卡"}[item.resource] || MATS[item.resource]?.name || item.resource; }
function shopRemaining(item) { return Math.max(0,item.limit-(SAVE.market?.bought?.[item.id] || 0)); }
function shopBlockReason(item) {
  if (!shopRemaining(item)) return "本期已售罄";
  if (item.resource==="stamina" && SAVE.stamina+item.amount>SAVE.staminaMax) return "体力空间不足";
  return shopBalance(item.shop)<item.price ? GAME_MARKETS[item.shop][1]+"不足" : "";
}
async function loadGameMarket() {
  const body=document.getElementById("shop-body"), epoch=Store.sessionEpoch, request=++marketRequest;
  clearTimeout(marketTimer);body.textContent="正在读取个人库存…";
  const profile=await Store.refresh();
  if (epoch!==Store.sessionEpoch || request!==marketRequest || document.body.dataset.page!=="page-shop") return;
  if (!profile?.market || !SAVE?.market) {body.innerHTML='<p class="social-empty">未取得商店档案。<button class="social-refresh" onclick="renderShop()">重新同步</button></p>';return;}
  renderTopbar();paintShop();
  marketTimer=setTimeout(()=>{if(epoch===Store.sessionEpoch && Store.ready() && document.body.dataset.page==="page-shop")renderShop();},Math.max(1000,Math.min(43201000,SAVE.market.next-Store.serverNow()+500)));
}
function staminaPackShelf() {
  return `<div class="social-wallet"><b>背包 · 体力礼包</b>${Object.entries(Store.profile.market.packs || {}).filter(([id])=>/^stamina_pack_\d+$/.test(id)).sort((first,second)=>first[1]-second[1]).map(([id,amount])=>`<button type="button" class="social-refresh" data-market-pack="${id}" onclick="openStaminaPack('${id}',${Store.sessionEpoch})" ${(SAVE.mats[id] || 0)>0 ? "" : "disabled"}>使用 ${amount} 体力礼包（${SAVE.mats[id] || 0}）</button>`).join("")}</div>`;
}
function paintShop() {
  const rules=Store.profile.market,[name,currency,source]=GAME_MARKETS[marketTab];
  const items=rules.offers.filter(item=>item.shop===marketTab && /^[a-z0-9_]+$/.test(item.id)), used=items.some(item=>shopRemaining(item)<item.limit);
  const next=new Date(SAVE.market.next).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
  document.getElementById("shop-body").innerHTML=`<nav class="arena-filters" aria-label="补给商店">${Object.entries(GAME_MARKETS).map(([key,[label]])=>`<button type="button" class="social-refresh" data-market-shop="${key}" aria-pressed="${key===marketTab}" onclick="openGameMarket('${key}')">${label}</button>`).join("")}</nav><div class="social-wallet"><span>${name} · 我的${currency} <b>${shopBalance(marketTab)}</b></span><span>下次补货：${esc(next)}</span><button type="button" class="social-refresh" data-market-refresh="${marketTab}" onclick="confirmMarketRefresh('${marketTab}')" ${used && SAVE.token>=rules.refresh_price ? "" : "disabled"}>${rules.refresh_price} 代币刷新本店</button></div><p class="social-note">${source} 每人独立库存，北京时间 09:00、14:00、21:00 免费补满。</p><div class="shop-grid">${items.map(item=>{
    const reason=shopBlockReason(item),info=Store.profile.items?.items?.[item.resource];
    return `<article class="shop-item" data-market-offer="${item.id}"><span class="shop-mark" aria-hidden="true">${info && typeof atelierIcon==="function" ? atelierIcon(item.resource) : "◆"}</span><div><h3>${esc(shopItemName(item))} ×${item.amount}</h3><p>${esc(info?.use || (item.resource==="stamina" ? "直接恢复，不超过自然体力上限" : "培养补给"))}</p></div><div class="shop-stock">个人剩余 ${shopRemaining(item)} / ${item.limit}</div><button type="button" class="gbtn gbtn-sm gbtn-primary" onclick="confirmShopItem('${item.id}')" ${reason?"disabled":""}><span>${esc(reason || "兑换")}</span><span class="sub">${item.price} ${currency}</span></button></article>`;
  }).join("")}</div>${staminaPackShelf()}`;
}
function confirmShopItem(id) {
  if (!requireGame()) return;
  const item=Store.profile.market?.offers.find(offer=>offer.id===id && offer.shop===marketTab);
  if (!item || shopBlockReason(item) || !/^[a-z0-9_]+$/.test(id)) return;
  showModal(`<h3>兑换补给</h3><p>${esc(shopItemName(item))} ×${item.amount} · 个人剩余 ${shopRemaining(item)}</p><p>消耗 ${item.price} ${GAME_MARKETS[item.shop][1]}，持有 ${shopBalance(item.shop)}。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="buyShopItem('${id}',${SAVE.market.slot},${Store.sessionEpoch})"><span>确认兑换</span></button></div>`);
}
function confirmMarketRefresh(shop) {
  if (!requireGame() || !Object.hasOwn(GAME_MARKETS,shop)) return;
  const price=Store.profile.market.refresh_price;
  showModal(`<h3>刷新${GAME_MARKETS[shop][0]}？</h3><p>只补满你在本店的库存；下次免费刷新时间不变。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="refreshMarketStock('${shop}',${SAVE.market.slot},${Store.sessionEpoch})"><span>支付 ${price} 代币</span></button></div>`);
}
async function marketAction(action,fields,epoch) {
  if (!requireGame() || epoch!==Store.sessionEpoch) return;
  const request=marketRequest,modal=document.getElementById("modal-box")?.firstElementChild;
  const result=await Store.mutate(action,fields);
  if (!result || epoch!==Store.sessionEpoch || document.body.dataset.page!=="page-shop" || request!==marketRequest) return;
  if (action!=="use_stamina_pack" && modal && modal===document.getElementById("modal-box")?.firstElementChild) closeModal();
  renderTopbar();paintShop();toast((result.drops || []).join(" · ") || "兑换成功，补给已入库");
}
function buyShopItem(id,slot,epoch) { return marketAction("shop",{item_id:id,choice:String(slot)},epoch); }
function refreshMarketStock(shop,slot,epoch) { return marketAction("shop_refresh",{item_id:shop,choice:String(slot)},epoch); }
function openStaminaPack(id,epoch) { return marketAction("use_stamina_pack",{item_id:id},epoch); }
