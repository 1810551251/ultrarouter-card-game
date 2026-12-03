function cardExchangeRules() {
  return Store.profile?.market?.card_exchange;
}

function exchangeResourceName(id) {
  if (id.startsWith("shard:")) return (GIRLS.find(card => card.id === id.slice(6))?.name || "") + "碎片";
  if (id.startsWith("evidence:")) return Store.profile?.cases?.evidence?.[id.slice(9)] || "证物";
  return Store.profile?.items?.items?.[id]?.name || {gold:"金币",token:"代币",marks:"契约印"}[id] || id;
}

function exchangeRewardText(items) {
  return Object.entries(items || {}).filter(([, count]) => count > 0)
    .map(([id, count]) => exchangeResourceName(id) + " ×" + count).join("、");
}

function summonChestShelf() {
  const rules = cardExchangeRules();
  if (!rules?.summon_rewards?.length) return "";
  const tiers = rules.summon_rewards, claimed = SAVE.summon_chests || 0;
  const round = Math.floor(claimed / tiers.length), cycle = tiers.at(-1).points;
  const points = Math.max(0, SAVE.totalPull - round * cycle);
  const boxes = SAVE.mats?.summon_sr_choice || 0;
  return `<section class="summon-ledger"><header><h3>常驻招募积分</h3><span>第 ${round+1} 轮 · ${Math.min(points,cycle)} / ${cycle} 分</span></header>
    <progress value="${Math.min(points,cycle)}" max="${cycle}" aria-label="本轮招募积分"></progress>
    <div class="summon-tiers">${tiers.map((tier,index) => {
      const order = round*tiers.length+index+1, taken = order<=claimed;
      const ready = order===claimed+1 && points>=tier.points;
      return `<button type="button" class="${ready ? "ready" : ""}" onclick="claimSummonChest(${order})" ${ready ? "" : "disabled"}>
        <b>${tier.points} 分</b><span>${esc(exchangeRewardText(tier.items))}</span><small>${taken ? "已领取" : ready ? "领取" : "待领取"}</small></button>`;
    }).join("")}</div><footer><span>每次常驻角色召唤积 1 分</span><button type="button" class="social-refresh" onclick="openSummonChoice()">${boxes ? "打开自选箱 ×"+boxes : "查看自选名单"}</button></footer></section>`;
}

let exchangePending = null;
async function submitCardExchange(action, fields, onReceipt) {
  if (!requireGame() || exchangePending?.epoch === Store.sessionEpoch) return;
  const request = {epoch:Store.sessionEpoch, page:document.body.dataset.page, modal:document.getElementById("modal-box")?.firstElementChild};
  exchangePending = request;
  try {
    const result = await Store.mutate(action,fields);
    if (!result || !Store.ready() || Store.sessionEpoch !== request.epoch || document.body.dataset.page !== request.page) return;
    if (request.modal && request.modal !== document.getElementById("modal-box")?.firstElementChild) return;
    onReceipt(result);
  } finally {
    if (exchangePending === request) exchangePending = null;
  }
}

function claimSummonChest(order) {
  return submitCardExchange("summon_chest",{count:order}, result => {
    renderTopbar();
    renderGacha();
    toast((result.drops || []).join(" · ") || "已领取积分奖励");
    if ((SAVE.mats?.summon_sr_choice || 0) > 0) openSummonChoice();
  });
}

function openSummonChoice() {
  const rules = cardExchangeRules();
  if (!rules || !requireGame()) return;
  const boxes = SAVE.mats?.summon_sr_choice || 0;
  showModal(`<h3>SR 卡自选箱</h3><p>持有 ${boxes} 个 · 选择一名伙伴。重复整卡转为该伙伴的碎片。</p>
    <div class="summon-choices">${rules.choice.map(id => GIRLS.find(g => g.id === id)).filter(Boolean).map(g =>
      `<button type="button" onclick="confirmSummonChoice('${g.id}')" ${boxes ? "" : "disabled"}><img src="${esc(g.img)}" alt=""><b>${esc(g.name)}</b><small>${SAVE.girls?.[g.id]?.star ? "碎片 ×"+g.dupGain : "整卡"}</small></button>`
    ).join("")}</div><button class="social-refresh" onclick="closeModal()">关闭</button>`);
}

function confirmSummonChoice(id) {
  const girl = GIRLS.find(g => g.id===id);
  if (!girl || !cardExchangeRules()?.choice.includes(id) || !(SAVE.mats?.summon_sr_choice>0)) return;
  showModal(`<h3>选择${esc(girl.name)}？</h3><p>使用 1 个自选箱获得${SAVE.girls?.[id]?.star ? girl.dupGain+" 枚"+esc(girl.name)+"碎片" : "该伙伴的整卡"}。</p>
    <div class="modal-btns"><button class="gbtn" onclick="openSummonChoice()"><span>重新选择</span></button><button class="gbtn gbtn-primary" onclick="receiveSummonChoice('${id}')"><span>确认领取</span></button></div>`);
}

function receiveSummonChoice(id) {
  return submitCardExchange("summon_choice",{girl_id:id}, result => {
    closeModal(); renderTopbar();
    if (document.body.dataset.page === "page-gacha") renderGacha();
    if (document.body.dataset.page === "page-bag") renderBag();
    toast((result.drops || []).join(" · ") || "自选伙伴已到账");
  });
}

function cardExchangeCommands(girl, own) {
  const rules = cardExchangeRules();
  if (!rules || !own?.star) return "";
  const copy = own.copies>0, onTeam = SAVE.squad.includes(girl.id) || SAVE.progression?.reserve_squad?.includes(girl.id) || SAVE.progression?.trial_squad?.includes(girl.id) || SAVE.teams?.some(team => team.includes(girl.id));
  return `<section class="ws-paper"><h4>重生与分解</h4><div class="card-salvage">
    <button class="ws-command" onclick="previewCardReset('${girl.id}','rebirth')">重生 · 查看返还</button>
    <button class="ws-command" onclick="previewCardReset('${girl.id}','${copy ? "copy" : "owned"}')" ${!copy && onTeam ? "disabled" : ""}>${copy ? "分解留存副本" : onTeam ? "下阵后可分解" : "分解整卡"} · ${rules.stone_yield[girl.rarity]} ${girl.rarity} 石</button>
    <button class="ws-command" onclick="closeModal();openGameMarket('card')">前往卡牌商店</button></div></section>`;
}

function previewCardReset(id, mode) {
  const girl=GIRLS.find(g=>g.id===id), own=SAVE.girls[id], rules=cardExchangeRules();
  if (!rules || !girl || !own?.star || !["rebirth","copy","owned"].includes(mode)) return;
  const rebirth = mode === "rebirth", copy = mode === "copy";
  const items = exchangeRewardText(own.investment?.paid);
  const info = copy ? "消耗 1 张留存副本。" : rebirth ? "伙伴回到初始星级、等级 1。已装宝石、芯片、奇物和灵印回到背包。" : "分解后失去该整卡，保留碎片，配装回到背包。";
  const stone = rebirth ? "" : `<p>获得 <b>${rules.stone_yield[girl.rarity]} 枚 ${girl.rarity} 万能石</b></p>`;
  showModal(`<h3>${rebirth ? "重生" : "分解"} · ${esc(girl.name)}</h3><p>${info}</p>${stone}${copy ? "" : "<p>返还培养资源 · "+esc(items || "无可返还材料")+"</p>"}
    <div class="modal-btns"><button class="gbtn" onclick="openWorkshop('${id}')"><span>返回</span></button><button class="gbtn gbtn-primary" onclick="commitCardReset('${id}','${mode}')"><span>确认${rebirth ? "重生" : "分解"}</span></button></div>`);
}

function commitCardReset(id,mode) {
  const rebirth=mode==="rebirth";
  return submitCardExchange(rebirth ? "card_rebirth" : "card_dismantle",rebirth ? {girl_id:id} : {girl_id:id,choice:mode},result => {
    closeModal();
    renderTopbar();
    if (document.body.dataset.page==="page-squad") renderSquad();
    if (SAVE.girls[id]?.star) openWorkshop(id);
    toast((result.drops || []).join(" · ") || "已重生");
  });
}

let summonAnimationTimer;
function playCardSummonAnimation() {
  const fx = document.getElementById("summon-fx");
  if (!fx || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  clearTimeout(summonAnimationTimer);
  fx.classList.remove("hidden");
  summonAnimationTimer = setTimeout(() => fx.classList.add("hidden"),950);
}
