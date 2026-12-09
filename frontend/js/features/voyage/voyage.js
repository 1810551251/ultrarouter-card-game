const VOYAGE_MODES = { story: "剧情", hard: "困难", nightmare: "噩梦" };
const VOYAGE_PORTS = { story: "主线副本", resources: "资源副本", rifts: "元素裂缝" };
let voyageView = { epoch: -1, port: "story", chapter: 0, mode: "story", rift: 0 };
let voyageNoticeTimer;
let voyageDayTimer, voyageDayRequest;

function voyageServerDay(now = Store.serverNow()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0,10);
}

function voyageDayStatus(retry = false) {
  const now = Store.serverNow(), today = voyageServerDay(now), epoch = Store.sessionEpoch;
  clearTimeout(voyageDayTimer);
  if (SAVE.daily.date === today) {
    const next = Date.parse(`${today}T00:00:00+08:00`) + 86400000;
    voyageDayTimer = setTimeout(() => {
      if (epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === "page-stage") updateStageRunLimits();
    },next-now+50);
    return "";
  }
  if (voyageDayRequest?.epoch !== epoch || voyageDayRequest.day !== today || retry && !voyageDayRequest.pending) {
    const request = {epoch, day:today, pending:true};
    voyageDayRequest = request;
    Promise.resolve().then(() => epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === "page-stage" ? Store.refresh() : null).catch(() => null).then(() => {
      request.pending = false;
      if (voyageDayRequest !== request || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== "page-stage") return;
      if (SAVE.daily.date === voyageServerDay()) { renderStage(); renderTopbar(); }
      else updateStageRunLimits();
    });
  }
  return voyageDayRequest.pending ? "新航日正在同步，暂不可出战或扫荡" : "今日次数尚未同步，暂不可出战或扫荡";
}

function voyageDayNotice(node, message) {
  if (!node) return;
  if (message ? node.dataset.voyDayStatus === message : !node.dataset.voyDayStatus) return;
  node.textContent = message;
  if (!message) { delete node.dataset.voyDayStatus; return; }
  node.dataset.voyDayStatus = message;
  if (!voyageDayRequest.pending) {
    const retry = document.createElement("button");
    retry.type = "button"; retry.className = "harbor-link"; retry.dataset.voyRetry = ""; retry.textContent = "重新同步";
    retry.onclick = event => { event.stopPropagation(); voyageUpdateRunButton(gameRestSeconds(), true); };
    node.append(" ", retry);
  }
}

function voyageCurrentDetail(detail) {
  if (!Store.ready() || document.body.dataset.page !== "page-stage" || detail !== document.querySelector("#modal-mask:not(.hidden) [data-voy-detail]") || detail.dataset.voyEpoch !== String(Store.sessionEpoch)) return false;
  const today = voyageServerDay();
  if (detail.dataset.voyDay === today && SAVE.daily.date === today) return true;
  updateStageRunLimits();
  return false;
}

function voyageSession() {
  if (voyageView.epoch !== Store.sessionEpoch) voyageView = { epoch: Store.sessionEpoch, port: "story", chapter: 0, mode: "story", rift: 0 };
  return voyageView;
}

function openVoyage(port, stageId) {
  if (!requireGame() || !Object.hasOwn(VOYAGE_PORTS, port)) return;
  if (stageId) closeModal();
  const view = voyageSession();
  view.port = port;
  if (Store.profile?.voyage && (port === 'resources' || port === 'rifts')) {
    view.port = 'resources';
    view.resourceMenu = port === 'rifts' ? 'rifts' : 'root';
    view.resourceGroup = '';
    if (stageId) {
      const group = voyageDailyGroups().find(group => group.stages.includes(stageId));
      if (group) { view.resourceGroup = group.id; view.resourceMenu = 'tiers'; }
    }
  }
  if (stageId) view.selected = stageId;
  if (!Store.profile?.voyage && port === "rifts") stageView.ch = 4;
  nav("page-stage");
  if (stageId && voyageContext()?.ids.includes(stageId)) voyageDetail(stageId);
  if (!Store.profile?.voyage && port === "resources") toast("当前服务器尚未开放定向资源航线");
}

function voyageLedger() {
  const book = Store.profile?.voyage;
  if (!book?.chapters?.length || !book.stages || !SAVE?.stars) return null;
  const all = new Set(), tiers = [];
  for (const [index,chapter] of book.chapters.entries()) {
    for (const mode of Object.keys(VOYAGE_MODES)) {
      const ids = chapter.routes?.[mode], chests = chapter.chests?.[mode];
      if (!Array.isArray(ids) || !ids.length || !Array.isArray(chests) || !chests.length) return null;
      ids.forEach(id => all.add(id));
      const total = voyageTotal(ids), open = !voyageGate(voyageStage(ids[0]));
      for (const chest of chests) tiers.push({index,mode,name:chapter.name,chest,open,claimed:!!SAVE.voyage_claims?.[chest.id],missing:Math.max(0,chest.stars-total)});
    }
  }
  const pending = tiers.filter(tier => !tier.claimed), ready = pending.filter(tier => !tier.missing);
  const next = ready[0] || pending.sort((left,right) => Number(right.open)-Number(left.open) || left.missing-right.missing)[0] || tiers.at(-1);
  return {stars:voyageTotal([...all]), maximum:all.size*3, chapterCount:book.chapters.length, ready:ready.length, next};
}

function renderVoyageSummary() {
  const chapterNode = document.getElementById("home-campaign-progress"), chestNode = document.getElementById("home-chest-progress");
  if (!chapterNode || !chestNode) return;
  const ledger = voyageLedger();
  chapterNode.textContent = ledger ? `${ledger.chapterCount} 章 · 剧情 / 困难 / 噩梦` : "章节与难度待同步";
  chestNode.textContent = ledger ? `${ledger.stars} / ${ledger.maximum} 星 · ${ledger.ready ? `${ledger.ready} 档可领取` : ledger.next.claimed ? "已全部领取" : `下档还差 ${ledger.next.missing} 星`}` : "星级记录待同步";
  chestNode.closest("button").classList.toggle("is-ready", !!ledger?.ready);
}

function openVoyageChests() {
  if (!requireGame()) return;
  const next = voyageLedger()?.next, view = voyageSession();
  view.port = "story";
  if (next) { view.chapter = next.index; view.mode = next.mode; }
  nav("page-stage");
  if (next && voyageContext()) voyageChest(next.chest.id);
  else document.querySelector("#voyage-unavailable:not([hidden]) button")?.focus();
}

async function syncVoyageBook(button) {
  if (!Store.ready() || button.disabled) return;
  const epoch = Store.sessionEpoch;
  button.disabled = true;
  try {
    const result = await Store.refresh();
    if (!result || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== "page-stage") return;
    renderStage(); renderTopbar();
    if (!voyageContext()) toast("当前服务器尚未提供三难度副本与星级宝箱");
  } finally { if (button.isConnected && epoch === Store.sessionEpoch) button.disabled = false; }
}

function voyageStage(id) {
  const local = STAGES.find(stage => stage.id === id);
  const point = Store.profile?.voyage?.stages?.[id];
  if (!point) return local;
  return { ...local, ...point, type: VOYAGE_MODES[point.kind] || (point.kind === 'rift' ? '元素裂缝' : "资源航线"), desc: point.description || local?.desc || "" };
}

function voyageGate(point) {
  if (!point) return "副本资料待同步";
  const reasons = [];
  if ((point.captain_min || 0) > (SAVE.captain?.level || 1)) reasons.push(`船长达到 Lv.${point.captain_min}`);
  for (const id of new Set([...(point.requires || []), ...(point.unlockStage ? [point.unlockStage] : [])])) {
    if (!SAVE.cleared[id]) reasons.push(`通关「${voyageStage(id)?.name || id}」`);
  }
  if (point.chapter_gate && !SAVE.voyage_passes?.[point.id] && !SAVE.cleared[point.id] && !SAVE.cleared[point.chapter_gate]) reasons.push(`完成前章「${voyageStage(point.chapter_gate)?.name || point.chapter_gate}」`);
  return reasons.join("、");
}

function voyageContext() {
  const view = voyageSession(), book = Store.profile?.voyage;
  if (!book?.chapters?.length || !book.stages || !book.resources?.length) return null;
  const chapter = book.chapters[view.chapter] || book.chapters[0];
  if (view.port === "resources") return { view, book, chapter, ids: [...new Set([...book.resources,...voyageDailyGroups().flatMap(group=>group.stages)])], title: "群岛补给线", caption: "定向物资 · 同类各档共用次数", chests: [], region: 2 };
  if (view.port === "rifts") {
    const rift = CHAPTERS[4 + view.rift];
    return { view, book, chapter, ids: rift.stages, title: rift.name, caption: "灵印打捞 · 六系守门人", chests: [], region: 3 };
  }
  return { view, book, chapter, ids: chapter.routes[view.mode], title: chapter.name, caption: `第 ${view.chapter + 1} 海域 · ${chapter.landmark}`, chests: chapter.chests[view.mode], region: view.chapter };
}

function voyageChart(context) {
  const {view,ids,region,title,chapter} = context;
  const stages = ids.map((id,index) => {
    const point = voyageStage(id), count = Math.max(1,Math.min(3,point.waves*point.enemyCount));
    const monsters = globalThis.MigrationUI?.enemies(point);
    return {...point, number:index+1, elite:point.hasBoss && index < ids.length-1, portrait:monsters?.find(m=>m.id===point.mainBoss)?.img || monsters?.[0]?.img || ENEMY_TPL[point.hasBoss ? ENEMY_TPL.length-1 : index%count].img,
      deputyPortrait:monsters?.find(m=>m.id===point.subBoss)?.img,
      material:view.port === "resources" && point.prize?.length ? voyageItem(point.prize[0].item) : ""};
  });
  const selectedId = ids.includes(view.selected) ? view.selected : ids.find(id => !SAVE.cleared[id] && !voyageGate(voyageStage(id))) || ids[0];
  return VoyageMap.render({chapter:{id:chapter.id,region,number:view.chapter+1,name:title,landmark:view.port === "story" ? chapter.landmark : title,migration:view.port === 'story' && globalThis.MigrationUI?.chapter(stages[0])},mode:{id:view.mode},stages,selectedId,
    getProgress:id => ({stars:voyageTotal([id])}), getGate:id => { const reason = voyageGate(voyageStage(id)); return {open:!reason,reason}; }});
}

function voyageDailyGroups() {
  const book = Store.profile?.voyage;
  if (!book) return [];
  if (Array.isArray(book.daily_groups) && book.daily_groups.length) return book.daily_groups;
  // Older servers keep their actual stages; the browser never invents playable tiers.
  return [...(book.resources||[]).map(id=>({id,name:voyageStage(id)?.name||id,kind:'resources',stages:[id]})),
    ...(CHAPTERS[4]?.stages||[]).map((id,index)=>({id,name:voyageStage(id)?.name||id,kind:'rift',stages:[id,CHAPTERS[5]?.stages?.[index]].filter(id=>id&&voyageStage(id))}))];
}

function voyageDailyPrize(point) {
  if (point.prize?.length) return voyagePrizes(point.prize);
  return voyagePrizes([{item:'gold',amount:(point.gold||[]).join('–')},{item:'essence_'+point.lootFamily,amount:(point.essence||[]).join('–')}]);
}

function voyageResourceMenu(context){
  const format = value => currencyAmount(value || 0);
  const {view}=context,depth=view.resourceMenu||'root',daily=depth==='daily',shop=depth==='shop',rifts=depth==='rifts',tiers=depth==='tiers';
  const groups=voyageDailyGroups(),group=groups.find(group=>group.id===view.resourceGroup);
  const groupCard=(group,index)=>{
    const points=group.stages.map(voyageStage).filter(Boolean),first=points[0],open=points.filter(point=>!voyageGate(point));
    return {name:group.name,subtitle:group.kind==='rift'?'元素裂缝 · 灵印与精华':'定向培养物资',description:`${first?.desc||''} 进入后选择挑战等级。`,badge:`已解锁 ${open.length} / ${points.length} 档`,english:'DAILY EXPEDITION',color:['green','blue','rose','gold'][index%4],hero:index,action:`data-resource-group="${esc(group.id)}"`,cta:'展开等级',locked:!open.length};
  };
  const cards=tiers&&group?group.stages.map((id,index)=>{
    const point=voyageStage(id),gate=voyageGate(point),remaining=voyageRemaining(point);
    return {name:point.captain_min?`Lv.${point.captain_min}`:point.name,subtitle:group.name,description:gate?`解锁条件：${gate}`:SAVE.cleared[id]?'已通关本档，可继续挑战或选择更高等级。':'等级已满足，通关后可解锁下一档。',badge:gate?'未解锁':SAVE.cleared[id]?'已通关':'可挑战',english:'DIFFICULTY LEVEL',color:['green','blue','rose','gold'][index%4],hero:groups.indexOf(group)%GIRLS.length,rewards:voyageDailyPrize(point),note:remaining===null?'灵印补给次数全裂缝共用':`同类共享 · 今日余 ${remaining}/${point.daily_limit} 次`,action:`data-voy-point="${esc(id)}"`,cta:gate?'查看解锁条件':'查看详情与挑战',locked:!!gate};
  }):rifts?groups.filter(group=>group.kind==='rift').map(groupCard):daily?[
    ...groups.filter(group=>group.kind==='resources').map(groupCard),
    {name:'元素裂缝',subtitle:'六系守门人',description:'选择元素副本，逐级挑战守门人，获取灵印与本系精华。',badge:'六系裂缝',english:'ELEMENTAL RIFTS',color:'rose',hero:6,action:'data-resource-page="rifts"',cta:'选择元素副本'}
  ]:shop?[
    {name:'冒险商店',subtitle:'冒险航程的馈赠',description:'用冒险币兑换新的航行补给。',badge:currencyAmount(SAVE.mats.adventure_coin || 0, ' 冒险币'),english:'VOYAGE EXCHANGE',color:'blue',hero:3,action:'data-resource-nav="adventure-shop"',cta:'前往商店'},
    {name:'试炼商店',subtitle:'高塔深处的珍藏',description:'本周精选英雄碎片与培养物资。',badge:currencyAmount(SAVE.mats.trial_coin || 0, ' 试炼币'),english:'TOWER EXCHANGE',color:'green',hero:4,action:'data-resource-nav="tower-shop"',cta:'前往商店'},
    {name:'副本商店',subtitle:'定向补给',description:'使用副本币补齐成长物资。',badge:currencyAmount(SAVE.mats.dungeon_coin || 0, ' 副本币'),english:'DUNGEON EXCHANGE',color:'gold',hero:5,action:'data-resource-nav="dungeon-shop"',cta:'前往商店'}
  ]:[
    {name:'日常副本',subtitle:'大海的馈赠',description:'经验、工料与研训，每天都有新收获。',badge:'每日补给',english:'DAILY EXPEDITIONS',color:'gold',hero:1,action:'data-resource-page="daily"',cta:'选择副本'},
    {name:'冒险之路',subtitle:'循着海风前行',description:'跨过十五座岛屿，与伙伴一路向前。',badge:`${SAVE.daily.adventure?.cleared||0} / 15 岛`,english:'THE LONG VOYAGE',color:'blue',hero:0,action:'data-resource-nav="adventure"',cta:'展开海图'},
    {name:'试炼之塔',subtitle:'向更高处挑战',description:'穿过五百层试炼，将名字留在塔顶。',badge:`本轮 ${SAVE.tower?.cleared||0} 层`,english:'TOWER OF TRIALS',color:'green',hero:2,action:'data-resource-nav="tower"',cta:'进入高塔'},
    {name:'兑换商店',subtitle:'旅途的回报',description:'带上战利品，换取珍贵的航行补给。',badge:'珍藏兑换',english:'TREASURES & SUPPLIES',color:'rose',hero:3,action:'data-resource-page="shop"',cta:'前往商店'}
  ];
  const back=tiers?(group?.kind==='rift'?'rifts':'daily'):rifts?'daily':'root';
  const title=tiers?group?.name||'副本等级':rifts?'元素裂缝':daily?'日常副本':shop?'兑换商店':'向冒险出发';
  return `<div class="resource-menu"><div class="resource-menu-hud"><button type="button" class="resource-back" ${depth==='root'?'data-voy-home':`data-resource-page="${back}"`} aria-label="${depth==='root'?'返回星霜港':'返回上一级副本菜单'}">←</button><div class="resource-wallet"><span>金币 <b>${format(SAVE.gold)}</b></span><span>冒险币 <b>${format(SAVE.mats.adventure_coin||0)}</b></span><span>试炼币 <b>${format(SAVE.mats.trial_coin||0)}</b></span><span>体力 <b>${SAVE.stamina}</b></span></div></div><section class="menu-screen"><header class="menu-heading"><span class="eyebrow">${daily||tiers||rifts?'DAILY EXPEDITIONS':shop?'TREASURES & SUPPLIES':'THE GRAND LINE'}</span><h1>${esc(title)}</h1><span class="menu-subtitle">${tiers?'达到船长等级，并通关上一档后解锁':daily||rifts?'60 级起，每 10 级开启一档新挑战':shop?'把旅途收获变成新的力量':'选择你的下一段旅程'}</span><nav class="resource-scroll-tools" aria-label="横向浏览副本"><span>左右拖动查看</span><button type="button" data-resource-scroll="-1" aria-label="向左浏览">←</button><button type="button" data-resource-scroll="1" aria-label="向右浏览">→</button></nav></header><div class="menu-grid" tabindex="0" aria-label="${esc(title)}列表，可左右拖动" style="--card-count:${cards.length}">${cards.map((card,index)=>`<button type="button" class="expedition-card theme-${card.color}${card.locked?' is-locked':''}" ${card.action}><span class="expedition-art"><span class="card-orbit"></span><img src="${esc(GIRLS[card.hero]?.battleImg||GIRLS[card.hero]?.img||'assets/gen/ui-resource-voyage.webp')}" alt="" draggable="false"><span class="card-emblem">${['☀','⚑','♜','✧'][index%4]}</span><span class="card-badge">${esc(card.badge)}</span><span class="card-english">${card.english}</span></span><span class="card-copy"><span class="card-kicker">${esc(card.subtitle)}</span><strong class="card-title">${esc(card.name)}</strong><span class="card-description">${esc(card.description)}</span>${card.rewards?`<span class="card-rewards">${card.rewards}</span>`:''}${card.note?`<small class="card-limit">${esc(card.note)}</small>`:''}<span class="card-enter"><span>${esc(card.cta)}</span><span>↗</span></span></span></button>`).join('')}</div></section><p class="voy-status" role="status"></p></div>`;
}

function bindResourceDrag(mount) {
  const rail=mount.querySelector('.menu-grid');
  if(!rail)return;
  let drag=null,suppressUntil=0;
  rail.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'||event.button!==0)return;
    drag={id:event.pointerId,x:event.clientX,left:rail.scrollLeft,moved:false};
  });
  rail.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    const delta=event.clientX-drag.x;
    if(!drag.moved&&Math.abs(delta)<6)return;
    if(!drag.moved){drag.moved=true;rail.setPointerCapture(event.pointerId);rail.classList.add('is-dragging');}
    rail.scrollLeft=drag.left-delta;event.preventDefault();
  });
  const finish=()=>{if(drag?.moved)suppressUntil=Date.now()+350;drag=null;rail.classList.remove('is-dragging');};
  rail.addEventListener('pointerup',finish);rail.addEventListener('pointercancel',finish);rail.addEventListener('lostpointercapture',finish);
  rail.addEventListener('pointerleave',()=>{if(drag&&!drag.moved)drag=null;});
  rail.addEventListener('click',event=>{if(Date.now()<suppressUntil){event.preventDefault();event.stopPropagation();}},true);
  rail.addEventListener('keydown',event=>{if(event.target===rail&&['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();rail.scrollLeft+=(event.key==='ArrowLeft'?-1:1)*rail.clientWidth*.8;}});
}

function voyageItem(id) {
  if (id.startsWith("card:") || id.startsWith("shard:")) {
    const [kind,cardId] = id.split(":"), card = GIRLS.find(girl => girl.id === cardId);
    return (card?.name || cardId) + (kind === "card" ? "整卡" : "碎片");
  }
  return id === "gold" ? "金币" : id === "token" ? "代币" : Store.profile?.items?.items?.[id]?.name || id;
}

function voyagePrizes(prizes) {
  if (typeof itemToken === "function") return (prizes || []).map(prize => itemToken(prize.item,prize.amount)).join("");
  return (prizes || []).map(prize => `<span class="voy-prize">${esc(voyageItem(prize.item))} <b>×${esc(prize.amount)}</b></span>`).join("");
}

function voyageCardShardNote(point) {
  const drops = point.card_shard_drops || [];
  if (!drops.length) return "";
  return `<div class="voy-drop-grid">${voyagePrizes(drops)}</div><p class="voy-card-shard-note">通关固定获得 ${drops.map(drop=>`${esc(voyageItem(drop.item))} ×${drop.amount}`).join("、")}。${point.sweep_prize?.length ? "三星扫荡按次数获得同一角色的碎片。" : ""}</p>`;
}

function voyageTotal(ids, state = SAVE) {
  return ids.reduce((sum, id) => sum + (state.cleared?.[id] ? Math.max(0, Math.min(3, Number(state.stars?.[id]) || 0)) : 0), 0);
}

function voyageIcon(id) {
  const art = {story:'compass-map',hard:'swords',nightmare:'dragon',gold:'coin',back:'arrow',next:'arrow'}[id] || id;
  return `<span class="ui-art icon${id === 'back' ? ' art-flipped' : ''}" data-art="${art}" aria-hidden="true"></span>`;
}

function voyageChestPanel(chests,total,maximum) {
  return `<section id="starRewards" class="star-panel voy-chests" aria-label="副本星级宝箱"><div class="star-top"><h2>${voyageIcon("chest")}副本星级宝箱</h2><span aria-label="本章此难度 ${total} / ${maximum} 星">${voyageIcon("star")}<b>${total}</b><small> / ${maximum}</small></span></div><nav class="chest-grid" aria-label="三档星级奖励">${chests.map((chest,index) => {
    const claimed = !!SAVE.voyage_claims?.[chest.id], ready = !claimed && total >= chest.stars;
    const status = claimed ? "已领取" : ready ? "可领取" : `还差 ${chest.stars-total} 星`;
    return `<button type="button" data-voy-chest="${esc(chest.id)}" data-tier="${index+1}" class="chest-button ${claimed ? "claimed" : ready ? "ready" : ""}" aria-label="${chest.stars} 星宝箱，${status}"><span class="chest-art">${rewardChestArt({tier:index + 1, state:claimed ? "claimed" : ready ? "ready" : "locked"})}</span><span><b>${chest.stars} <span aria-hidden="true">★</span></b><small>${status}</small></span></button>`;
  }).join("")}</nav><progress class="star-track" value="${total}" max="${maximum}" aria-label="章节星级进度"></progress></section>`;
}

function renderVoyage() {
  const mount = document.getElementById("voyage-map"), context = voyageContext();
  const fallback = document.getElementById("voyage-unavailable");
  if (fallback) fallback.hidden = !!context;
  if (!mount || !context) {
    clearTimeout(voyageDayTimer);
    delete document.body.dataset.voyage;
    if (mount) { mount.hidden = true; mount.replaceChildren(); }
    return false;
  }
  const { view, chapter, chests, ids, book, title, caption } = context;
  const total = voyageTotal(ids), story = view.port === "story", maxStars = 3 * ids.length;
  const tabs = story ? Object.entries(VOYAGE_MODES).map(([id, label]) => {
    const gate = voyageGate(voyageStage(chapter.routes[id][0]));
    return `<button type="button" class="difficulty-tab ${{story:"gold",hard:"purple",nightmare:"red"}[id]} ${id === view.mode ? "active" : ""}" data-voy-mode="${id}" aria-pressed="${id === view.mode}" aria-label="${label}${gate ? "，未解锁" : ""}" title="${esc(gate ? `解锁条件：${gate}` : label)}">${voyageIcon(id)}<span>${label}</span>${gate ? `<span class="difficulty-lock">${voyageIcon("lock")}</span>` : ""}</button>`;
  }).join("") : view.port === "rifts" ? ["普通裂隙","噩梦回响"].map((label, index) => `<button type="button" class="difficulty-tab ${view.rift === index ? "active" : ""}" data-voy-rift="${index}" aria-pressed="${view.rift === index}">${label}</button>`).join("") : `<span class="voy-port-label">定向补给 · 北京零点换日</span>${Store.profile?.market ? '<button type="button" class="difficulty-tab" onclick="openGameMarket(\'dungeon\')">副本商店 ›</button>' : ""}`;
  const chestPanel = story ? voyageChestPanel(chests,total,maxStars) : `<section class="voy-legend"><strong>${view.port === "resources" ? "补给清单" : "裂隙图谱"}</strong><span>${view.port === "resources" ? "每港独立计次 · 胜利取得指定物资" : `已突破 ${ids.filter(id=>SAVE.cleared[id]).length} / ${ids.length} 道裂隙`}</span></section>`;
  const arrows = story ? `<nav class="map-chapter-controls" aria-label="切换章节">${view.chapter + 1 < book.chapters.length ? `<button type="button" class="chapter-step chapter-step-next" data-voy-step="1" title="下一章 · ${esc(book.chapters[view.chapter+1].name)}" aria-label="下一章">${voyageIcon("next")}</button>` : ""}${view.chapter ? `<button type="button" class="chapter-step chapter-step-prev" data-voy-step="-1" title="上一章" aria-label="上一章">${voyageIcon("back")}</button>` : ""}</nav>` : "";
  const backLabel = (typeof materialReturnLabel === "function" && materialReturnLabel()) || "返回星霜港";
  document.body.dataset.voyage = "open";
  mount.hidden = false;
  mount.dataset.region = context.region;
  if(view.port==='resources'){
    mount.innerHTML=voyageResourceMenu(context);mount.onclick=voyageClickMap;bindResourceDrag(mount);updateStageRunLimits();return true;
  }
  mount.innerHTML = `<section class="map-panel" aria-label="副本地图"><div class="map-scroll"><div id="seaMap" class="sea-map" tabindex="-1" role="group" aria-label="${esc(title)}关卡">${voyageChart(context)}</div></div>
    <button class="map-back" type="button" data-voy-home aria-label="${esc(backLabel)}" title="${esc(backLabel)}">${voyageIcon("back")}</button>
    <div class="map-status"><details class="voy-port-menu"><summary class="map-pill voy-heading" title="切换副本分类">${voyageIcon("story")}<span><b>${esc(title)} ▾</b><small>${VOYAGE_PORTS[view.port]} · ${story ? VOYAGE_MODES[view.mode] : esc(caption)}</small></span></summary><nav aria-label="副本分类">${Object.entries(VOYAGE_PORTS).map(([id,label]) => `<button type="button" data-voy-port="${id}" aria-pressed="${view.port === id}">${label}</button>`).join("")}${typeof harborDutyTabs === "function" ? Object.entries(harborDutyTabs()).map(([id,label]) => `<button type="button" data-voy-duty="${id}">港务 · ${label}</button>`).join("") : ""}</nav></details>${story ? `<span class="map-star-count">${voyageIcon("star")}${total}<small> / ${maxStars}</small></span>` : ""}</div>
    <div id="wallet" class="wallet-bar" aria-label="副本资源">${[["gold","金币",SAVE.gold],["token","代币",SAVE.token]].map(([id,label,value]) => `<span class="wallet-item" aria-label="${label} ${esc(value)}">${voyageIcon(id)}<span class="resource-name">${label}</span><b>${esc(value)}</b></span>`).join("")}<span class="wallet-item" aria-label="体力 ${esc(SAVE.stamina)} / ${esc(SAVE.staminaMax)}">${voyageIcon("stamina")}<span class="resource-name">体力</span><b>${esc(SAVE.stamina)}<small> / ${esc(SAVE.staminaMax)}</small></b><button type="button" class="wallet-plus" data-voy-stamina aria-label="补充体力" title="前往时段体力补给">+</button></span></div>
    ${arrows}<div class="map-bottom-layer"><nav id="difficultyNav" class="difficulty-nav" aria-label="关卡难度">${tabs}</nav>${chestPanel}</div><span class="voy-status" role="status"></span></section>`;
  VoyageMap.drawRoutes(mount);
  mount.onclick = voyageClickMap;
  updateStageRunLimits();
  return true;
}

function voyageClickMap(event) {
  const button = event.target.closest("button");
  if (!button || !requireGame()) return;
  const data = button.dataset, context = voyageContext();
  if (!context) return renderStage();
  if (data.voyDuty && typeof openHarborDuty === "function") { const menu=button.closest("details"); if(menu)menu.open=false; return openHarborDuty(data.voyDuty); }
  if(data.resourceScroll){const rail=document.querySelector('#voyage-map .menu-grid');if(rail)rail.scrollLeft+=Number(data.resourceScroll)*rail.clientWidth*.8;return;}
  if(data.resourceGroup&&voyageDailyGroups().some(group=>group.id===data.resourceGroup)){context.view.resourceGroup=data.resourceGroup;context.view.resourceMenu='tiers';return renderVoyage();}
  if(data.resourcePage){context.view.resourceMenu=data.resourcePage;return renderVoyage();}
  if(data.resourceNav){
    if(data.resourceNav==='dungeon-shop')return openGameMarket('dungeon');
    if(data.resourceNav==='adventure-shop'){nav('page-adventure');return document.querySelector('[data-adv="shop"]')?.click();}
    if(data.resourceNav==='tower-shop'){nav('page-tower');towerUI.tab='shop';return;}
    return nav(data.resourceNav==='tower'?'page-tower':'page-adventure');
  }
  if ("voyHome" in data) return typeof materialReturnLabel === "function" && materialReturnLabel() ? returnToMaterialWorkshop() : nav("page-home");
  if ("voyStamina" in data) return nav("page-captain");
  if (data.voyPort) return openVoyage(data.voyPort);
  if (data.voyPoint) { context.view.selected = data.voyPoint; if(context.view.port!=='resources')renderVoyage(); return voyageDetail(data.voyPoint); }
  if (data.voyChest) return voyageChest(data.voyChest);
  if (data.voyMode && Object.hasOwn(VOYAGE_MODES, data.voyMode)) context.view.mode = data.voyMode;
  if (data.voyRift === "0" || data.voyRift === "1") context.view.rift = Number(data.voyRift);
  if (data.voyStep) {
    const to = context.view.chapter + Number(data.voyStep), next = context.book.chapters[to];
    if (!next) return;
    const gate = voyageGate(voyageStage(next.routes[context.view.mode][0]));
    if (gate && to > context.view.chapter) {
      const notice = document.querySelector("#voyage-map .voy-status");
      if (notice.dataset.voyDayStatus) return;
      notice.textContent = `下一章需${gate}`;
      clearTimeout(voyageNoticeTimer);
      voyageNoticeTimer = setTimeout(() => { notice.textContent = ""; }, 3500);
      return;
    }
    context.view.chapter = to;
  }
  renderVoyage();
  const group = ["voyMode", "voyRift", "voyStep"].find(key => key in data);
  if (group) Array.from(document.querySelectorAll("#voyage-map button")).find(candidate => candidate.dataset[group] === data[group])?.focus();
}

function voyageRemaining(point) {
  return point.daily_limit ? Math.max(0, point.daily_limit - (SAVE.daily.voyage_attempts?.[point.attempt_key||point.id] || 0)) : null;
}

function voyageSweepCredit(point) {
  const profile = Store.profile, rules = profile?.captain_rules;
  const task = rules?.tasks?.find(entry => entry.id === "voyage");
  const patrol = task?.points > 0 && rules.chests?.length ? `每成功扫荡一次，计入每日「${esc(task.name)}」一次；不计其他每日战斗任务。` : "此版本未提供扫荡计入每日巡航的规则，任务进度以服务器回执为准。";
  const contract = point.kind === "resources" ? "资源航线不计限期委托。" : profile?.dispatch?.sweep_reports === true ? "已签主线委托时，服务器按当前编队逐场验战报；符合条款才计数，不凭历史三星计数。" : "当前服务器未提供扫荡委托战报，请手动出战。";
  return contract + patrol;
}

function voyageContractStopControl(point) {
  const contract=SAVE.daily?.dispatch?.contract;
  if (!Store.profile?.dispatch?.contracts_v2 || !Store.profile.dispatch.sweep_reports || point.kind==='resources' || !contract || contract.claimed || contract.progress >= (contract.rule?.target || Store.profile.dispatch.contracts.find(c=>c.id===contract.id)?.target)) return '';
  return '<label class="dp-note"><input type="checkbox" data-voy-contract-stop checked> 密约达成即止</label><p>按最多场次检查体力；达成后只结算实际执行场次。关闭后整批扣费并发放整批物资。</p>';
}

function voyageDetail(id) {
  const point = voyageStage(id), context = voyageContext();
  if (!point || !context?.ids.includes(id)) return;
  const gate = voyageGate(point), left = voyageRemaining(point), best = voyageTotal([id]), date = SAVE.daily.date;
  const milestones = context.view.port === "story" ? `<div class="voy-milestones"><p>首胜${SAVE.cleared[id] ? " · 已达成" : ""} ${voyagePrizes(context.book.first_clear)}</p><p>首次三星${best === 3 ? " · 已达成" : ""} ${voyagePrizes(context.book.first_three)}</p></div>` : "";
  const waves = Array.from({length: Math.min(point.waves, 8)}, (_, wave) => {
    const monsters = globalThis.MigrationUI?.enemies(point);
    if (monsters) return monsters;
    const boss = point.hasBoss && wave === point.waves-1;
    const units = boss ? [ENEMY_TPL.at(-1)] : Array.from({length:point.enemyCount}, (_, enemy) => ENEMY_TPL[(wave * point.enemyCount + enemy) % 3]);
    const guard = point.guard && wave === point.waves-1 && GIRLS.find(girl => girl.id === point.guard);
    if (guard) units.splice(boss ? units.length : units.length-1, boss ? 0 : 1, guard);
    return units;
  });
  const enemies = [...new Set(waves.flat())].map(enemy => `<figure><img src="${esc(enemy.img)}" alt=""><figcaption>${esc(enemy.name)}</figcaption></figure>`).join("");
  const mobs = waves.map((wave,index) => `<p>第 ${index+1} 波 · ${wave.map(enemy => esc(enemy.name)).join("、")}</p>`).join("");
  const rewards = point.prize ? `<div class="voy-drop-grid">${voyagePrizes(point.prize)}</div>${voyageCardShardNote(point)}<p>出战伙伴经验 +${point.exp}</p>` : `<div class="voy-legacy-loot">${legacyStageDetailHTML(point, true)}</div>${voyageCardShardNote(point)}`;
  const sweep = point.sweep_prize?.length ? `<section class="voy-sweep"><h4>三星扫荡</h4><div class="voy-drop-grid">${voyagePrizes(point.sweep_prize)}</div>${voyageCardShardNote(point)}<p>每次直接获得上述固定物资，消耗 ${point.cost} 体力${point.daily_limit ? "及一次挑战次数" : ""}。${voyageSweepCredit(point)}不发站点额度、首胜、首次三星或其它战斗附加奖励。</p><div class="voy-sweep-buttons">${[1,3].map(count => `<button type="button" class="gbtn gbtn-sm" data-voy-sweep="${count}"><span>扫荡 ${count} 次 · ${point.cost*count} 体力</span></button>`).join("")}</div><small data-voy-sweep-status></small></section>` : "";
  const mechanic = DUNGEON_MECHANICS[point.mechanic];
  showModal(`<h3>${esc(point.name)}</h3><article class="voy-detail" data-voy-detail="${esc(id)}"><header><b>${esc(point.type)} · 敌人 Lv.${point.enemyLv}</b><span>历史最佳 ${starsHTML(best, 13)}</span></header><div class="voy-detail-grid"><figure class="voy-stage-art"><img src="${esc(point.img)}" alt=""><figcaption>${esc(point.desc)}</figcaption></figure><div><h4>三星挑战条件</h4><ul class="voy-star-rules"><li>战斗胜利</li><li>全员存活</li><li>${point.starRound} 回合内取胜</li></ul><h4>敌人阵容</h4><div class="voy-enemy-row">${enemies}</div></div></div><details class="voy-waves"><summary>波次情报 · ${point.waves} 波</summary>${mobs}${mechanic ? `<p>${esc(mechanic)}</p>` : ""}</details><h4>胜利奖励</h4>${rewards}${milestones}${sweep}<div class="voy-meta"><b>体力 ${point.cost}</b>${left !== null ? `<b data-voy-left>今日余 ${left}/${point.daily_limit} 次</b>` : ""}<span>当前 ${SAVE.stamina} 体力</span></div><p class="voy-gate" role="status">${gate ? `解锁条件：${esc(gate)}` : ""}</p><div class="modal-btns"><button class="gbtn gbtn-sm" type="button" data-voy-formation><span>布阵</span></button><button class="gbtn gbtn-primary" type="button" data-voy-start="${esc(id)}"><span>挑战 · ${point.cost} 体力</span></button></div></article>`);
  const detail = document.querySelector("[data-voy-detail]");
  const migration = globalThis.MigrationUI?.chapter(point);
  if (migration) {
    const art = detail.querySelector('.voy-stage-art');
    art.innerHTML = `<div class="migration-art" style="${MigrationUI.style(migration)}" role="img" aria-label="${esc(migration.landmark)}"></div><figcaption>${esc(point.desc)}</figcaption>`;
    const roster = MigrationUI.enemies(point);
    const row = detail.querySelector('.voy-enemy-row');
    row.className = 'voy-migration-enemies';
    row.innerHTML = roster.map(m=>`<figure class="${m.role==='随从'?'':'is-boss'}"><small>${m.slot<3?'前排':'后排'} ${m.slot%3+1} · ${m.role}</small><img src="${esc(m.img)}" alt=""><figcaption>${esc(m.name)}</figcaption><small>Lv.${point.enemyLv} · 原始强度第 ${m.rank} 名</small></figure>`).join('');
    const waveInfo = detail.querySelector('.voy-waves');
    waveInfo.querySelector('summary').textContent = `六人遭遇 · ${point.hasBoss?'正副 Boss 协同':'完整前后排'}`;
    waveInfo.insertAdjacentHTML('afterend',`<details class="voy-migration-skills"><summary>怪物能力与应对情报</summary>${roster.map(m=>`<p><b>${esc(m.name)} · ${esc(m.mechanic)}</b><br>${m.skills.filter(s=>s.type!=='生态').map(s=>`${esc(s.name)}〔${esc(s.type)}〕 ${esc(s.text)}`).join('<br>')}</p>`).join('')}</details>`);
  }
  if (typeof materialReturnButton === "function") detail.insertAdjacentHTML("beforeend",materialReturnButton());
  detail.querySelector("header").insertAdjacentHTML("afterend",dungeonBriefing(id,point));
  detail.dataset.voyDay = date;
  detail.dataset.voyEpoch = String(Store.sessionEpoch);
  detail.querySelector('.voy-sweep-buttons')?.insertAdjacentHTML('beforebegin',voyageContractStopControl(point));
  detail.querySelector("[data-voy-formation]").onclick = () => detail.querySelector("[data-mode-formation]").scrollIntoView({block:"center"});
  if(typeof modeSquadPanel === "function") detail.querySelector(".modal-btns").insertAdjacentHTML("beforebegin",modeSquadPanel("voyage"));
  const start = detail.querySelector("[data-voy-start]");
  start.onclick = () => {
    if (!voyageCurrentDetail(detail) || start.disabled) return;
    closeModal(); startBattle(id);
  };
  detail.querySelectorAll("[data-voy-sweep]").forEach(button => { button.onclick = () => voyageSweep(detail, id, Number(button.dataset.voySweep)); });
  if (point.extra_sweep_price && !gate && best === 3 && left === 0) {
    const buy = document.createElement("button");
    buy.type="button"; buy.className="gbtn gbtn-sm"; buy.dataset.voyPaid="";
    const label = document.createElement("span");
    label.textContent=`加扫 1 次 · ${point.extra_sweep_price} 代币 + ${point.cost} 体力`;
    buy.append(label);
    detail.querySelector(".voy-sweep-buttons").append(buy);
    buy.onclick = () => voyageSweep(detail,id,1,true);
  }
  updateStageRunLimits();
  document.querySelector("#modal-box .mb-close")?.focus();
}

function voyageUpdateRunButton(seconds, retry = false) {
  if (!Store.ready() || document.body.dataset.page !== "page-stage" || document.body.dataset.voyage !== "open" || !Store.profile?.voyage) return;
  const dayStatus = voyageDayStatus(retry), mapNotice = document.querySelector("#voyage-map .voy-status");
  if (dayStatus) clearTimeout(voyageNoticeTimer);
  voyageDayNotice(mapNotice, dayStatus);
  const detail = document.querySelector("#modal-mask:not(.hidden) [data-voy-detail]"), button = detail?.querySelector("[data-voy-start]");
  if (!button) return;
  const point = voyageStage(button.dataset.voyStart);
  if (!point || detail.dataset.voyEpoch !== String(Store.sessionEpoch)) { closeModal(); return; }
  if (!dayStatus && detail.dataset.voyDay !== SAVE.daily.date) { voyageDetail(point.id); return; }
  const gate = voyageGate(point);
  const left = voyageRemaining(point), leftLabel = detail.querySelector("[data-voy-left]"), gateNote = detail.querySelector(".voy-gate");
  if (leftLabel) leftLabel.textContent = dayStatus ? "今日次数待同步" : `今日余 ${left}/${point.daily_limit} 次`;
  const reason = dayStatus || (gate ? `解锁条件：${gate}` : left === 0 ? "今日次数已用完，北京时间零点刷新" : seconds ? `连续挑战休整中，${seconds} 秒后可出战` : SAVE.stamina < point.cost ? "体力不足，可回港领取时段补给" : "");
  button.disabled = !!reason;
  const paidButton=detail.querySelector("[data-voy-paid]");
  if (paidButton) paidButton.disabled=!!(dayStatus || gate || seconds || Store.activeRun || Store.mutationBusy || SAVE.token < point.extra_sweep_price || SAVE.stamina < point.cost || left !== 0);
  voyageDayNotice(gateNote, dayStatus);
  if (!dayStatus) gateNote.textContent = reason;
  const sweepStatus = detail.querySelector("[data-voy-sweep-status]");
  if (sweepStatus) {
    const deny = dayStatus || (voyageTotal([point.id]) < 3 ? "本航点取得三星后可扫荡" : Store.activeRun ? "请先结算进行中的战斗" : reason);
    detail.querySelectorAll("[data-voy-sweep]").forEach(control => {
      const count = Number(control.dataset.voySweep);
      control.disabled = !!deny || Store.mutationBusy || SAVE.stamina < point.cost * count || left !== null && left < count;
    });
    sweepStatus.textContent = deny || "";
  }
}

async function voyageSweep(detail, id, count, paid = false) {
  const button = detail.querySelector(paid ? "[data-voy-paid]" : `[data-voy-sweep="${count}"]`);
  if (!button || !requireGame() || !voyageCurrentDetail(detail) || button.disabled) return;
  const epoch = Store.sessionEpoch;
  detail.querySelectorAll("[data-voy-sweep]").forEach(control => { control.disabled = true; });
  button.disabled = true;
  const stop=detail.querySelector('[data-voy-contract-stop]');
  const receipt = await Store.mutate("voyage_sweep", {item_id:id, count, choice:detail.dataset.voyDay, ...(paid ? {enabled:true} : {}), ...(stop ? {stop_on_contract:stop.checked} : {})});
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (!receipt) { if (detail.isConnected) updateStageRunLimits(); return; }
  renderTopbar();
  if (document.body.dataset.page === "page-stage") {
    renderStage();
    if (detail.isConnected && !document.getElementById("modal-mask").classList.contains("hidden")) voyageDetail(id);
  }
  toast((receipt.drops || []).join(" · ") || "扫荡已结算");
}

function voyageChest(id) {
  const context = voyageContext(), chest = context?.chests.find(candidate => candidate.id === id);
  if (!chest) return;
  const stars = voyageTotal(context.ids), claimed = !!SAVE.voyage_claims?.[id], epoch = Store.sessionEpoch;
  showModal(`<h3>${esc(context.title)} · ${chest.stars} 星宝箱</h3><article class="voy-detail" data-voy-chest-detail="${esc(id)}"><p>${esc(VOYAGE_MODES[context.view.mode])} · 本章已收集 ${stars} / ${context.ids.length*3} 星</p><div class="voy-drop-grid">${voyagePrizes(chest.prize)}</div><p>各关只计历史最高星。每章、每个难度的宝箱独立计星，每档限领一次，领取后物资立即到账。</p><div class="modal-btns"><button class="gbtn gbtn-primary" type="button" data-voy-claim ${claimed || stars < chest.stars ? "disabled" : ""}><span>${claimed ? "已领取" : stars < chest.stars ? `还差 ${chest.stars - stars} 星` : "领取奖励"}</span></button></div></article>`);
  const button = document.querySelector("[data-voy-claim]");
  button.onclick = async () => {
    if (button.disabled || !Store.ready() || epoch !== Store.sessionEpoch || document.body.dataset.page !== "page-stage" || button !== document.querySelector("#modal-mask:not(.hidden) [data-voy-claim]")) return;
    button.disabled = true;
    const result = await Store.mutate("voyage_chest", {item_id:id});
    if (epoch !== Store.sessionEpoch || !Store.ready()) return;
    if (result) {
      if (button.isConnected) closeModal();
      if (document.body.dataset.page === "page-stage") renderStage();
      renderTopbar(); toast((result.drops || []).join(" · ") || "副本星级奖励已到账");
    } else if (button.isConnected) button.disabled = false;
  };
  document.querySelector("#modal-box .mb-close")?.focus();
}

function voyageResultSummary(id, result) {
  const book = Store.profile?.voyage;
  if (!book || !result.win || !result.save?.stars) return "";
  for (const chapter of book.chapters) {
    for (const [mode, ids] of Object.entries(chapter.routes)) {
      if (!ids.includes(id)) continue;
      const total = voyageTotal(ids, result.save), ready = chapter.chests[mode].filter(chest => total >= chest.stars && !result.save.voyage_claims?.[chest.id]);
      return `<p class="voy-result">${esc(chapter.name)} · ${esc(VOYAGE_MODES[mode])} ${total}/${ids.length*3} ★${ready.length ? ` · ${ready.length} 档星箱可领` : ""}</p>`;
    }
  }
  return "";
}

window.addEventListener("resize", () => {
  const world = document.querySelector("#voyage-map .voyage-world");
  if (world && document.body.dataset.page === "page-stage" && Store.ready() && world.dataset.layout !== VoyageMap.detectLayout()) renderStage();
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || document.body.dataset.page !== "page-stage" || document.getElementById("modal-mask")?.classList.contains("hidden")) return;
  const point = document.querySelector("[data-voy-detail]")?.dataset.voyDetail, chest = document.querySelector("[data-voy-chest-detail]")?.dataset.voyChestDetail;
  if (!point && !chest) return;
  closeModal();
  if (point) Array.from(document.querySelectorAll("[data-voy-point]")).find(button => button.dataset.voyPoint === point)?.focus();
  if (chest) Array.from(document.querySelectorAll("[data-voy-chest]")).find(button => button.dataset.voyChest === chest)?.focus();
});

function dungeonBriefing(key, stage = {}) {
  if (globalThis.MigrationUI?.chapter(stage)) return `<section class="voy-briefing" data-difficulty-key="${esc(key)}" aria-label="敌情与备战"><strong>敌情 · Lv.${stage.enemyLv} 六人遭遇</strong><p>${stage.hasBoss?'正、副 Boss 分别占据前后排，与四名随从协同出战。':'敌人拥有完整前后三人阵列，优先确认护卫、治疗和控制来源。'}怪物保留各自技能与原始六维差异。</p><small>按关卡等级固定培养；等级、升星、装备与突破沿用卡牌规则。</small></section>`;
  const book = Store.profile?.difficulty;
  if (!book || !Object.hasOwn(book.stages || {},key)) return "";
  const tier = book.tiers?.[book.stages[key]], encounter = book.encounters?.[key] || {};
  if (!tier || ![tier.hp,tier.atk,tier.def].every(value => Number.isSafeInteger(value) && value > 0)) return "";
  const element = stage.enemyElem || encounter.element, mechanic = stage.mechanic || encounter.mechanic;
  const counters = {fire:"水",water:"木",plant:"焰",star:"时",dark:"星",time:"暗"};
  const tactics = {fury:"优先爆发或先手控场，不要拖长回合。",barrier:"集中输出击穿护盾，利用补盾前的空档。",regrowth:"用侵蚀压制敌方回血，再集火收尾。",reflection:"准备护盾或治疗，避免主攻手被反伤击倒。",venom:"侵蚀会削弱治疗，考虑护盾和尽快减员。",silence:"封怒会打断怒技节奏，可换普攻或反击角色。"};
  const tactic = tactics[mechanic] || (stage.waves > 1 ? "多波连续出战，给主攻手留一个续航位置。" : "先稳住生存，再按目标数量选择单攻或群攻。");
  const advantage = Object.hasOwn(counters,element) ? `敌人为${ELEM[element].name}系，可用${counters[element]}系克制。` : "";
  return `<section class="voy-briefing" data-difficulty-key="${esc(key)}" aria-label="敌情与备战"><strong>敌情 · ${esc(tier.name)}</strong><p>${esc(advantage)}${esc(mechanic && DUNGEON_MECHANICS[mechanic] ? DUNGEON_MECHANICS[mechanic]+"。" : "")}${esc(tactic)}</p><small>相对本关基础：生命 ×${tier.hp/100} · 攻击 ×${tier.atk/100} · 防御 ×${tier.def/100}。难度固定，不随你的战力上涨。</small></section>`;
}
