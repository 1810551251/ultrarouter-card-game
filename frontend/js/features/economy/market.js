const GAME_MARKETS = {
  card: ["卡牌商店","万能石","万能石仅用于兑换同品质卡牌，不可跨品质兑换。分解后再兑换有损耗；重复兑换按标示数量获得同卡碎片。"],
  token: ["代币商店", "代币", "通关、任务与排名奖励。"],
  arena: ["竞技场商店", "竞技场币", "参加排名挑战获得竞技场币；每日 21:00 的排名邮件也含竞技场币、限定券。挑战券在免费次数用完后自动使用。"],
  dungeon: ["副本商店", "副本币", "完成每日资源航线；三星扫荡与手动通关获得相同副本币。"],
  expedition: ["远征商店", "远征币", "星穹远征每通一层发放，越深层数奖励越多。"],
};
let marketTab = "token", marketTimer = null, marketLoadVersion = 0;

function openGameMarket(shop) {
  if (!Object.hasOwn(GAME_MARKETS, shop) || !requireGame()) return;
  marketTab = shop;
  nav("page-shop");
}
// A receipt may update Store after navigation, but must not close a newer dialog.
function marketReceiptContext(epoch) {
  return {epoch,page:document.body.dataset.page,version:marketLoadVersion,tab:marketTab,modal:document.getElementById("modal-box")?.firstElementChild};
}
function marketReceiptVisible(context) {
  return context.epoch === Store.sessionEpoch && context.page === document.body.dataset.page &&
    (context.page !== "page-shop" || context.version === marketLoadVersion && context.tab === marketTab);
}
function closeMarketReceiptModal(context) {
  if (context.modal && context.modal === document.getElementById("modal-box")?.firstElementChild) closeModal();
}
function shopBalance(shop, item) { if (item?.currency) return SAVE.mats?.[item.currency] || 0; return shop === "token" ? SAVE.token : SAVE.mats[shop + "_coin"] || 0; }
function shopItemName(item) {
  const girl = item.shop === "card" && GIRLS.find(g => g.id === item.resource);
  if (girl) return girl.name + " · " + girl.rarity;
  return Store.profile?.items?.items?.[item.resource]?.name || { gold:"金币补给", stamina:"即用体力补给", multi:"副本双倍卡" }[item.resource] || item.resource;
}
function tokenShopUsed() { return Object.values(SAVE.daily?.shopBought || {}).reduce((total, count) => total + count, 0); }
function tokenShopRemaining() { return Math.max(0, (Store.profile?.market?.token_daily_limit || 0) - tokenShopUsed()); }
function shopRemaining(item) { return item.shop === "token" ? tokenShopRemaining() : Math.max(0, item.limit - (SAVE.market?.bought?.[item.id] || 0)); }
function shopQuoteSlot(item) { return item?.shop === "token" ? SAVE.market?.token_slot : SAVE.market?.slot; }
function marketRefreshAllowed(shop) { return shop !== "token" && Store.profile?.market?.restock_shops?.includes(shop); }
function shopBlockReason(item) {
  const expires = item.shop === "token" ? SAVE.market?.token_next : SAVE.market?.next;
  if (!expires || Store.serverNow() >= expires) return "请同步商店";
  if (!shopRemaining(item)) return item.shop === "token" ? "今日购买次数已用完" : "本期已售罄";
  if (item.resource === "stamina" && SAVE.stamina + item.amount > SAVE.staminaMax) return "体力空间不足";
  return shopBalance(item.shop,item) < item.price ? shopCurrencyName(item) + "不足" : "";
}
function shopCurrencyName(item) { return Store.profile?.items?.items?.[item.currency]?.name || GAME_MARKETS[item.shop][1]; }
function marketTime(value) {
  return new Date(value).toLocaleString("zh-CN", {timeZone:"Asia/Shanghai", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hour12:false});
}
function scheduleMarketRestock(page, callback) {
  clearTimeout(marketTimer);
  const next = page === "page-shop" && marketTab === "token" ? SAVE.market?.token_next : SAVE.market?.next;
  if (!next) return;
  const epoch = Store.sessionEpoch;
  marketTimer = setTimeout(() => {
    if (epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === page) callback();
  }, Math.max(1000, Math.min(86401000, next - Store.serverNow() + 1000)));
}
async function loadGameMarket() {
  const epoch = Store.sessionEpoch, request = ++marketLoadVersion;
  const body = document.getElementById("shop-body");
  body.innerHTML = '<p class="social-empty" role="status">正在读取个人库存…</p>';
  const profile = await Store.refresh();
  if (epoch !== Store.sessionEpoch || request !== marketLoadVersion || document.body.dataset.page !== "page-shop") return;
  if (!profile?.market || !SAVE?.market) {
    body.innerHTML = '<p class="social-empty">未取得商店档案。<button class="social-refresh" onclick="renderShop()">重新同步</button></p>';
    return;
  }
  renderTopbar();
  paintShop();
  scheduleMarketRestock("page-shop", renderShop);
}
function staminaPackShelf() {
  const packs = Store.profile?.market?.packs;
  if (!packs) return "";
  return `<div class="social-wallet"><b>我的体力礼包</b>${Object.entries(packs).filter(([id]) => /^stamina_pack_\d+$/.test(id)).sort((first,second) => first[1]-second[1]).map(([id,amount]) => `<button type="button" class="social-refresh" onclick="openStaminaPack('${id}',${Store.sessionEpoch})" ${(SAVE.mats[id] || 0) > 0 ? "" : "disabled"}>${typeof itemToken === "function" ? `${itemToken(id,SAVE.mats[id] || 0)} 使用` : `使用 ${amount} 体力礼包（${SAVE.mats[id] || 0}）`}</button>`).join("")}</div>`;
}
function paintShop() {
  const rules = Store.profile.market, currency = GAME_MARKETS[marketTab][1];
  const items = rules.offers.filter(item => item.shop === marketTab && /^[a-z0-9_]+$/.test(item.id));
  const tokenShop = marketTab === "token", restock = items.some(item => shopRemaining(item) < item.limit);
  const availability = tokenShop
    ? `<span>今日全店共用购买次数：已用 ${tokenShopUsed()} / ${rules.token_daily_limit}，剩余 <b data-token-shop-remaining>${tokenShopRemaining()}</b> 次</span><span>下次重置：${esc(marketTime(SAVE.market.token_next))}</span><button type="button" class="social-refresh" onclick="renderShop()">同步商店</button>`
    : `<span>下一次免费补货：${esc(marketTime(SAVE.market.next))}</span>${marketRefreshAllowed(marketTab) ? `<button type="button" class="social-refresh" onclick="confirmMarketRefresh('${marketTab}')" ${restock && SAVE.token >= rules.refresh_price ? "" : "disabled"}>${rules.refresh_price} 代币刷新本店</button>` : ""}`;
  const stockRule = tokenShop
    ? `所有商品每天共用 ${rules.token_daily_limit} 次购买，北京时间零点重置；不设单品库存，不提供付费补货。`
    : "库存独立，北京时间 09:00、14:00、21:00 免费补满；本店购买与刷新不影响代币商店的每日购买次数。";
  document.getElementById("shop-body").innerHTML = `<nav class="arena-filters" aria-label="补给商店">${Object.entries(GAME_MARKETS).map(([key,[name]]) => `<button type="button" class="social-refresh" aria-pressed="${key === marketTab}" onclick="openGameMarket('${key}')">${name}</button>`).join("")}</nav>
    <div class="social-wallet"><span>${marketTab === "card" ? ["R","S","SR","SSR"].map(r=>r+" 石 <b>"+currencyAmount(SAVE.mats?.["card_stone_"+r.toLowerCase()] || 0)+"</b>").join(" · ") : "我的"+currency+" <b>"+currencyAmount(shopBalance(marketTab))+"</b>"}</span>${availability}</div>
    ${tokenShop ? tokenExchangeMarkup() : ""}
    <p class="social-note">${GAME_MARKETS[marketTab][2]} ${stockRule}</p><div class="shop-grid">${items.map(item => {
      const reason = shopBlockReason(item), design = Store.profile.items?.items?.[item.resource];
      const girl = item.shop === "card" && GIRLS.find(g => g.id === item.resource);
      const detail = girl ? "首次兑换获得整卡，重复获得 "+girl.dupGain+" 枚同卡碎片。" : design?.use || { gold:"用于角色培养与招募", stamina:"直接恢复，不能超过自然恢复上限", multi:"主页开启后用于下一次普通副本" }[item.resource] || "培养补给";
      const icon = typeof itemIcon === "function" ? itemIcon(girl ? "shard:"+girl.id : item.resource,{name:shopItemName(item)}) : girl ? `<img class="card-shop-art" src="${esc(girl.img)}" alt="">` : design && typeof atelierIcon === "function" ? atelierIcon(item.resource) : "◆";
      return `<article class="shop-item shop-${esc(item.resource)}" data-item-quantity="${item.amount}"><span class="shop-mark" aria-hidden="true">${icon}</span><div><h3>${esc(shopItemName(item))} <b>×${item.amount}</b></h3><p>${esc(detail)}</p></div><div class="shop-stock">${tokenShop ? `全店今日共剩 ${shopRemaining(item)} / ${rules.token_daily_limit} 次` : `个人剩余 ${shopRemaining(item)} / ${item.limit}`}</div><button class="gbtn gbtn-sm gbtn-primary" onclick="confirmShopItem('${item.id}')" ${reason ? "disabled" : ""}><span>${reason || '兑换'}</span><span class="sub">${typeof itemToken === "function" ? itemToken(item.currency || (item.shop === "token" ? "token" : item.shop+"_coin"),item.price) : `${item.price} ${esc(shopCurrencyName(item))}`}</span></button></article>`;
    }).join("")}</div>${staminaPackShelf()}`;
  updateTokenExchange();
}
function confirmShopItem(id) {
  if (!requireGame() || !/^[a-z0-9_]+$/.test(id)) return;
  const item = Store.profile.market?.offers.find(offer => offer.id === id && offer.shop === marketTab);
  if (!item || shopBlockReason(item)) return;
  showModal(`<h3>兑换补给</h3><p>${esc(shopItemName(item))} ×${item.amount} · ${item.shop === "token" ? "全店今日共剩" : "个人剩余"} ${shopRemaining(item)}${item.shop === "token" ? " 次；本次占用 1 次" : ""}</p><p>消耗 <b>${item.price} ${esc(shopCurrencyName(item))}</b>，持有 ${shopBalance(item.shop,item)}。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="buyShopItem('${id}',${shopQuoteSlot(item)},${Store.sessionEpoch})"><span>确认兑换</span></button></div>`);
}
async function buyShopItem(id, slot = shopQuoteSlot(Store.profile?.market?.offers.find(item => item.id === id)), epoch = Store.sessionEpoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("shop", {item_id:id, choice:String(slot)});
  if (!result || !marketReceiptVisible(context)) return;
  closeMarketReceiptModal(context); renderTopbar();
  if (document.body.dataset.page === "page-shop") paintShop();
  toast("兑换成功，补给已到账");
}
function confirmMarketRefresh(shop) {
  if (!requireGame() || !marketRefreshAllowed(shop) || !SAVE.market?.slot) return;
  const price = Store.profile.market.refresh_price;
  showModal(`<h3>刷新${GAME_MARKETS[shop]?.[0] || '公会商店'}？</h3><p>消耗 ${price} 代币，只补满你在这家商店的库存；下次免费刷新时间不变，不影响代币商店的每日购买次数。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="refreshMarketStock('${shop}',${SAVE.market.slot},${Store.sessionEpoch})"><span>支付 ${price} 代币</span></button></div>`);
}
async function refreshMarketStock(shop, slot, epoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || !marketRefreshAllowed(shop)) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("shop_refresh", {item_id:shop, choice:String(slot)});
  if (!result || !marketReceiptVisible(context)) return;
  closeMarketReceiptModal(context); renderTopbar();
  if (document.body.dataset.page === "page-shop") paintShop();
  if (document.body.dataset.page === "page-fleet") await fleetLoad(true);
  toast((result.drops || []).join(" · ") || "本店个人库存已补满");
}
async function openStaminaPack(id, epoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || !Store.profile.market?.packs[id] || !(SAVE.mats[id] > 0)) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("use_stamina_pack", {item_id:id});
  if (!result || !marketReceiptVisible(context)) return;
  renderTopbar();
  if (document.body.dataset.page === "page-shop") paintShop();
  if (document.body.dataset.page === "page-bag") renderBag();
  toast((result.drops || []).join(" · "));
}

let tokenExchangePending = null;
function tokenExchangeMax() {
  const rules = Store.profile?.token_exchange;
  if (!rules?.enabled || !Number.isSafeInteger(rules.quota_per_token) || rules.quota_per_token < 1 || !Number.isSafeInteger(rules.max_count)) return 0;
  return Math.max(0, Math.min(Math.floor((SITE_ACCOUNT?.quota || 0) / rules.quota_per_token), rules.max_count - SAVE.token));
}
function tokenExchangeMarkup() {
  const rules = Store.profile?.token_exchange;
  if (!rules) return "";
  const maximum = tokenExchangeMax();
  return `<section class="token-exchange" aria-labelledby="token-exchange-title"><div><h3 id="token-exchange-title">站点余额兑换代币</h3><p>1 E = 1 代币 · 站点余额 <strong>${currencyAmount(quotaToE(SITE_ACCOUNT?.quota || 0), " E")}</strong></p><p>按当前余额与代币容量可兑换 <strong data-exchange-remaining>${maximum}</strong> 代币；余额兑换不设每日限额，不占商店购买次数。</p></div><div class="token-exchange-controls"><label for="token-exchange-count">兑换数量（整数）</label><input id="token-exchange-count" type="number" inputmode="numeric" min="1" max="${maximum}" step="1" value="${Math.max(1,Math.min(10,maximum))}" oninput="updateTokenExchange()" aria-describedby="token-exchange-cost" ${maximum ? "" : "disabled"}><p id="token-exchange-cost" aria-live="polite"></p><button id="token-exchange-submit" class="gbtn gbtn-sm gbtn-primary" onclick="confirmTokenExchange()"><span>兑换代币</span></button><button type="button" class="social-refresh" onclick="renderShop()">同步余额</button></div></section>`;
}
function updateTokenExchange() {
  const input = document.getElementById("token-exchange-count");
  if (!input) return false;
  const rules = Store.profile?.token_exchange, count = Number(input.value), maximum = tokenExchangeMax();
  let message = "";
  if (tokenExchangePending?.epoch === Store.sessionEpoch) message = "正在确认兑换…";
  else if (!rules?.enabled) message = "余额兑换暂不可用";
  else if (maximum < 1) message = "余额不足1 E或代币已达上限";
  else if (!Number.isSafeInteger(count) || count < 1 || count > maximum) message = `请输入1–${maximum}的整数`;
  document.getElementById("token-exchange-submit").disabled = Boolean(message);
  document.getElementById("token-exchange-cost").textContent = message || `消耗 ${count} E，获得 ${count} 代币`;
  return !message;
}
function confirmTokenExchange() {
  if (!requireGame() || !updateTokenExchange()) return;
  const count = Number(document.getElementById("token-exchange-count").value);
  showModal(`<h3>确认兑换代币</h3><p>从站点余额扣除 <b>${count} E</b>，获得 <b>${count} 代币</b>。</p><p>代币不能换回站点余额；此次兑换不占商店购买次数。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" data-exchange-confirm onclick="exchangeTokens(${count},${Store.sessionEpoch})"><span>确认兑换</span></button></div>`);
}
async function exchangeTokens(count, epoch = Store.sessionEpoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || tokenExchangePending?.epoch === epoch || !Number.isSafeInteger(count) || count < 1 || count > tokenExchangeMax()) return;
  const pending = {epoch}, context = marketReceiptContext(epoch); tokenExchangePending = pending;
  const confirms = [...document.querySelectorAll('[data-exchange-confirm]')];
  confirms.forEach(button => { button.disabled = true; });
  updateTokenExchange();
  try {
    const result = await Store.mutate("token_exchange", {count});
    if (!result || !marketReceiptVisible(context) || !Store.ready()) return;
    closeMarketReceiptModal(context); renderTopbar();
    if (document.body.dataset.page === "page-shop") paintShop();
    toast(`兑换成功，获得 ${result.exchange.count} 代币`);
  } finally {
    if (tokenExchangePending === pending) tokenExchangePending = null;
    if (marketReceiptVisible(context)) {
      updateTokenExchange();
      confirms.filter(button => button.isConnected).forEach(button => { button.disabled = false; });
    }
  }
}
