/* Reference bag presentation. Inventory and mutations remain owned by Store. */
(() => {
'use strict';
const BAG_TABS = {all:'全部',supplies:'补给',materials:'养成',equipment:'装备',shards:'碎片',evidence:'证物'};
const BAG_GROUPS = {
 all:{all:'所有物品'}, supplies:{all:'全部补给',packs:'礼包与自选',tickets:'召唤与入场券',currency:'商店货币'},
 materials:{all:'全部材料',character:'角色养成',gear:'装备强化',gems:'宝石养成',chips:'芯片养成',sigils:'灵印打造',carry:'藏具养成',curios:'奇物养成',recycle:'回收兑换',other:'其他材料'},
 equipment:{all:'全部装备',gems:'宝石',chips:'芯片',sigils:'灵印',carry:'随身藏具',curios:'奇物'},
 shards:{all:'所有伙伴',SSR:'SSR',SR:'SR',S:'S',R:'R',A:'A',B:'B'}, evidence:{all:'调查证物'}
};
const INVENTORIES={gems:'gem_inventory',chips:'chip_inventory',curios:'curio_inventory',carry:'carry_inventory'};
const BAG_DATA={frames:ITEM_ICON_DATA.frames.filter(id=>Object.hasOwn(ITEM_QUALITY_NAMES,id)),
organization: {
    supplies: {
      packs: ['summon_sr_choice', 'stamina_pack_30', 'stamina_pack_60', 'stamina_pack_120'],
      tickets: ['arena_challenge_ticket', 'limited_ticket', 'gem_ticket', 'chip_ticket', 'curio_ticket'],
      currency: ['bounty_coin', 'constellation_badge', 'trial_coin', 'adventure_coin', 'arena_coin', 'dungeon_coin', 'expedition_coin'],
    },
    materials: {
      character: ['iv_solvent', 'route_badge', 'training_manual', 'field_notes', 'expedition_atlas', 'astral_treatise', 'skill_credit', 'effort_stone', 'effort_advanced', 'training_ink', 'break_seal', 'mat_r', 'mat_sr', 'mat_ssr', 'card_stone_r', 'card_stone_s', 'card_stone_sr', 'card_stone_ssr', 'break_blue_crystal', 'break_blue_leaf', 'break_blue_core', 'break_blue_sigil', 'break_purple_crystal', 'break_purple_leaf', 'break_purple_core', 'break_purple_sigil', 'break_gold_crystal', 'break_gold_leaf', 'break_gold_core', 'break_gold_sigil', 'break_orange_crystal', 'break_orange_leaf', 'break_orange_core', 'break_orange_sigil', 'break_red_crystal', 'break_red_leaf', 'break_red_core', 'break_red_sigil'],
      gear: ['forge_ore', 'weapon_core', 'gear_plate', 'gear_thread', 'gear_rivet', 'stellar_core', 'awakening_alloy', 'awakening_prism', 'rune_ink', 'rune_matrix', 'rune_edge', 'rune_ward', 'rune_tempo'],
      gems: ['gem_xp_1', 'gem_xp_2', 'gem_xp_3', 'gem_xp_bank', 'gem_ticket_fragment', 'gem_dust', 'gem_shard', 'gem_stellar_core'],
      chips: ['chip_xp_1', 'chip_xp_2', 'chip_xp_3', 'chip_xp_bank', 'chip_ticket_fragment', 'chip_dust', 'chip_shard', 'chip_core_stellar', 'chip_core_galaxy', 'chip_core_apocalypse', 'chip_core_chaos', 'chip_core_origin'],
      sigils: ['sigil_dust', 'essence_ember', 'essence_tide', 'essence_grove', 'essence_astral', 'essence_umbra', 'essence_chrono'],
      carry: ['carry_stone_green', 'carry_stone_blue', 'carry_stone_purple'],
      curios: ['curio_stub', 'curio_xp_1', 'curio_xp_2', 'curio_xp_3', 'curio_xp_bank'],
      recycle: ['shard_dust', 'shard_dust_r', 'shard_dust_sr', 'shard_dust_ssr'],
    },
  }
};
let view, packPending = null;
function ensureSession() {
 if (view?.epoch === Store.sessionEpoch) return;
 view={epoch:Store.sessionEpoch,tab:'all',group:'all',query:'',quality:'all',sort:'recommended',onlyUsable:false,selected:'summon_sr_choice',rememberedGroups:{}};
}
function ensureHeader() {
 const page=document.getElementById('page-bag');
 if(page.querySelector('.bag-header')) return;
 page.querySelector(':scope > .harbor-heading')?.remove();
 page.insertAdjacentHTML('afterbegin',`<header class="bag-header"><div class="bag-brand"><span class="brand-mark" aria-hidden="true">${sunlitIcon('bag')}</span><div><p class="eyebrow">TRAVELER’S COLLECTION</p><h1>行旅背包<span>每一件，都有它的旅程</span></h1></div></div><div id="bag-wallet" class="bag-wallet" aria-label="当前资源"></div></header>`);
}
function bagEntries() {
 const entries=[];
 const add=(id,count,category,group,extra={})=>{if(Number.isSafeInteger(count)&&count>0) entries.push({...itemInfo(id),id,count,category,group,...extra});};
 for(const [id,count] of Object.entries(SAVE.mats||{})) {
  let category='materials',group='other';
  for(const [tab,groups] of Object.entries(BAG_DATA.organization)) {
   const match=Object.entries(groups).find(([,ids])=>ids.includes(id));
   if(match){category=tab;group=match[0];break;}
  }
  if(group==='other') {
   if(typeof choiceChestSpec==='function'&&choiceChestSpec(id)){category='supplies';group='packs';}
   else if(/^stamina_pack_/.test(id)){category='supplies';group='packs';}
   else if(/_ticket$/.test(id)){category='supplies';group='tickets';}
   else if(/_coin$/.test(id)){category='supplies';group='currency';}
   else if(/^gem_/.test(id))group='gems';else if(/^chip_/.test(id))group='chips';else if(/^curio_/.test(id))group='curios';
  }
  add(id,count,category,group);
 }
 add('permits',SAVE.progression?.permits||0,'supplies','tickets');
 add('marks',SAVE.progression?.marks||0,'materials','character');
 add('multi',SAVE.multi||0,'supplies','packs');
 for(const [group,key] of Object.entries(INVENTORIES)) for(const [id,count] of Object.entries(SAVE[key]||{})) add(id,count,'equipment',group);
 for(const sigil of ownedSigils()) {
  const iconId='sigil_'+sigil.family,quality=({1:'white',2:'blue',3:'purple'})[sigil.quality];
  add(iconId,1,'equipment','sigils',{...itemInfo(iconId,{name:sigilName(sigil),quality}),id:sigil.id,iconId,sigil});
 }
 for(const girl of GIRLS) add('shard:'+girl.id,SAVE.girls?.[girl.id]?.shards||0,'shards',girl.rarity,{girl});
 for(const [id,count] of Object.entries(SAVE.casebook?.evidence||{})) add(id,count,'evidence','all');
 return entries;
}
function isUsableEntry(entry) {
 if(typeof choiceChestSpec==='function'&&choiceChestSpec(entry.id)) return entry.count>0;
 if(entry.id==='summon_sr_choice'||Object.hasOwn(Store.profile?.market?.packs||{},entry.id)) return entry.count>0;
 if(entry.group==='recycle')return entry.count>=(cultivationRules()?.shards?.legacy_dust_per_ore||Infinity);
 if(entry.sigil)return !sigilHolder(entry.id)||(growthBudget().refinement>0&&SAVE.gold>=500&&(SAVE.mats.sigil_dust||0)>=10);
 return false;
}
function bagIcon(id,options) { return itemIcon(id,options).replace(/ tabindex="0"/g,''); }
function detailActions(entry) {
 const id=esc(entry.id),pack=Store.profile?.market?.packs?.[entry.id];
 if(typeof choiceChestSpec==='function'&&choiceChestSpec(entry.id)) return `<button type="button" class="gbtn gbtn-gold" data-choice-chest-open="${id}">打开自选宝箱 ${uiIcon('arrow')}</button><p class="action-note">自选一件同品质物品 · 每次消耗 1 个宝箱</p><p class="action-note">获取途径暂未设置</p>`;
 if(entry.id==='summon_sr_choice') return `<button class="gbtn gbtn-primary" onclick="openSummonChoice()">选择伙伴 ${uiIcon('arrow')}</button><p class="action-note">每次消耗 1 个自选箱 · 领取前可以重新选择</p>`;
 if(pack) return `<div class="pack-quantity"><label>使用数量<input type="number" data-pack-quantity data-pack-amount="${pack}" min="1" max="${Math.min(100,entry.count)}" value="1" aria-label="体力礼包使用数量"></label><div><button type="button" data-pack-preset="1">1</button><button type="button" data-pack-preset="${Math.min(10,entry.count)}">10</button><button type="button" data-pack-preset="${Math.min(100,entry.count)}">最大</button></div></div><button class="gbtn gbtn-primary" data-bag-use-pack="${id}" ${packPending?.epoch===Store.sessionEpoch?'disabled':''}>使用礼包 · 体力 +<span data-pack-gain>${pack}</span></button><p class="action-note">当前体力 ${formatCount(SAVE.stamina)} · 单次最多使用 100 份</p>`;
 if(entry.group==='recycle') return `<button class="gbtn gbtn-primary" onclick="exchangeLegacyDust('${id}')" ${isUsableEntry(entry)?'':'disabled'}>兑换星锻矿 ${uiIcon('arrow')}</button><p class="action-note">${cultivationRules()?.shards?.legacy_dust_per_ore||'—'} 共鸣尘兑换 1 星锻矿</p>`;
 if(entry.sigil) {
  const holder=sigilHolder(entry.id),ready=growthBudget().refinement>0&&SAVE.gold>=500&&(SAVE.mats.sigil_dust||0)>=10;
  return `<button class="gbtn gbtn-primary" onclick="openSigilRefine('${id}')" ${ready?'':'disabled'}>定向一条属性 ${uiIcon('arrow')}</button><p class="action-note">剩余 ${growthBudget().refinement} 次 · 500 金币 + 10 粉尘</p>${holder?`<p class="equipped-note">${esc(GIRLS.find(g=>g.id===holder)?.name||holder)}已装备</p>`:`<button class="gbtn" onclick="confirmSigilSalvage('${id}')">分解 · 获得 ${SIGIL_DUST[entry.sigil.quality]} 粉尘</button>`}`;
 }
 if(entry.category==='equipment') return `<button type="button" class="gbtn gbtn-primary" data-bag-cultivate="${id}">前往装备与培养 ${uiIcon('arrow')}</button>${['gems','chips','curios'].includes(entry.group)?`<button type="button" class="gbtn" data-bag-draw="${entry.group}">前往召唤</button>`:''}`;
 if(entry.category==='shards') return `<button class="gbtn gbtn-primary" onclick="closeModal();openGirl('${esc(entry.girl.id)}')">查看伙伴 ${uiIcon('arrow')}</button><p class="action-note">${SAVE.girls[entry.girl.id]?.star?`伙伴已拥有 · 当前 ${SAVE.girls[entry.girl.id].star} 星`:`解锁伙伴需要 ${RARITY[entry.girl.rarity].shardToUnlock} 枚碎片`}</p>`;
 if(entry.category==='evidence') return `<button class="gbtn" onclick="closeModal();nav('page-cases')">前往调查事件 ${uiIcon('arrow')}</button>`;
 const pool=({gem_ticket:'gems',chip_ticket:'chips',curio_ticket:'curios',permits:'heroes'})[entry.id];
 if(pool)return `<button type="button" class="gbtn gbtn-primary" data-bag-draw="${pool}">前往召唤 ${uiIcon('arrow')}</button>`;
 return `<p class="action-note">${entry.category==='supplies'?'在对应商店或玩法中使用':'在对应的培养界面消耗'}</p><button type="button" class="gbtn" data-bag-sources="${id}">查看获取途径 ${uiIcon('arrow')}</button>`;
}
function uiIcon(name, className = '') { return sunlitIcon(name, className); }

function formatCount(value) { return Number(value).toLocaleString('zh-CN'); }

function filteredBagEntries(entries = bagEntries()) {
  const { tab, group, query, quality, onlyUsable, sort } = view;
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtered = entries.filter(entry => (tab === 'all' || entry.category === tab)
    && (group === 'all' || entry.group === group)
    && (quality === 'all' || entry.quality === quality)
    && (!onlyUsable || isUsableEntry(entry))
    && words.every(word => entry.name.toLocaleLowerCase().includes(word)));
  const grade = entry => Math.max(0, BAG_DATA.frames.indexOf(entry.quality));
  return filtered.sort((a, b) => {
    if (sort === 'quantity') return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
    if (sort === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    if (sort === 'quality') return grade(b) - grade(a) || a.name.localeCompare(b.name, 'zh-CN');
    return Number(isUsableEntry(b)) - Number(isUsableEntry(a)) || grade(b) - grade(a);
  });
}

function tileName(entry) {
  return entry.name.replace(/^(鎏金|绛紫|苍蓝|青纹|微光)·/, '').replace(/\s*Lv\.\d+\s*\/\s*\d+阶$/, '');
}

function itemTile(entry) {
  return `<button type="button" class="inventory-tile${entry.category === 'shards' ? ' portrait-tile' : ''}" data-bag-item="${esc(entry.id)}" data-item-compact="true" data-item-quality="${entry.quality}" aria-pressed="${entry.id === view.selected}" aria-label="${esc(entry.name)}，持有 ${entry.count}" style="--quality:${ITEM_QUALITY_COLORS[entry.quality]}">
    <span class="tile-art">${bagIcon(entry.iconId || entry.id, { name: entry.name, quality: entry.quality })}${isUsableEntry(entry) ? '<span class="tile-use-dot" title="可使用" aria-hidden="true"></span>' : ''}<span class="tile-count">${formatCount(entry.count)}</span></span>
    <span class="tile-name">${esc(tileName(entry))}</span>${entry.sigil && sigilHolder(entry.id) ? '<span class="tile-equipped">已装备</span>' : ''}
  </button>`;
}

function detailMarkup(entry) {
  if (!entry) return `<div class="detail-empty">${uiIcon('materials')}<h2>行囊暂空</h2><p>尝试切换分类，或清除筛选条件。</p></div>`;
  const lines = [...new Set((entry.detail || '暂无额外说明').split('\n').filter(Boolean))];
  const labels = ['物品说明', '使用说明', '更多说明'];
  const affixes = entry.sigil ? `<div class="detail-affixes">${Object.entries(entry.sigil.affixes).map(([key, n]) => `<span>${esc(SIGIL_STATS[key].name)}<b>+${n}${esc(SIGIL_STATS[key].unit)}</b></span>`).join('')}</div>` : '';
  return `<div class="detail-content bag-reference-detail" style="--quality:${ITEM_QUALITY_COLORS[entry.quality]}">
    <p class="detail-breadcrumb">${BAG_TABS[entry.category]}<span>/</span>${BAG_GROUPS[entry.category][entry.group] || '其他材料'}</p>
    <div class="detail-hero"><div class="detail-orbit" aria-hidden="true"></div>${bagIcon(entry.iconId || entry.id, { name: entry.name, quality: entry.quality })}</div>
    <p class="detail-grade"><span></span>${esc(ITEM_QUALITY_NAMES[entry.quality] || entry.quality)}</p><h2>${esc(entry.name)}</h2>
    <div class="detail-stock"><span>持有数量</span><b>${formatCount(entry.count)}<small>${entry.category === 'shards' ? '枚' : '件'}</small></b></div>
    ${affixes}<div class="detail-description">${lines.map((line, index) => `<section><h3>${labels[Math.min(index, 2)]}</h3><p>${esc(line.replaceAll('服务端记录的实际投入', '记录的实际投入'))}</p></section>`).join('')}</div>
    <div class="detail-actions">${detailActions(entry)}</div>
  </div>`;
}

function inventoryMarkup(entries) {
  if (!entries.length) return `<div class="inventory-empty">${uiIcon('search')}<h3>这里还没有物品</h3><p>${view.query || view.quality !== 'all' || view.onlyUsable ? '没有找到符合条件的物品，试试调整筛选。' : '旅途中收集的物品，会在这里妥善收好。'}</p>${view.query || view.quality !== 'all' || view.onlyUsable ? '<button class="gbtn gbtn-sm" data-clear-filters>清除筛选</button>' : ''}</div>`;
  if (view.tab === 'all' && view.sort === 'recommended') return Object.entries(BAG_TABS).filter(([key]) => key !== 'all').map(([key, label]) => {
    const section = entries.filter(entry => entry.category === key);
    return section.length ? `<section class="inventory-section"><div class="section-heading"><h3>${label}<span>${section.length}</span></h3><button data-bag-tab="${key}">查看分类 ${uiIcon('arrow')}</button></div><div class="inventory-grid">${section.map(itemTile).join('')}</div></section>` : '';
  }).join('');
  return `<div class="inventory-grid">${entries.map(itemTile).join('')}</div>`;
}

function updateBagContents() {
  hideItemTooltip();
  const entries = filteredBagEntries();
  if (!entries.some(entry => entry.id === view.selected)) view.selected = entries[0]?.id || null;
  document.getElementById('inventory-items').innerHTML = inventoryMarkup(entries);
  document.getElementById('item-detail').innerHTML = detailMarkup(entries.find(entry => entry.id === view.selected));
  document.getElementById('bag-result-count').textContent = `${entries.length} 种物品`;
  document.getElementById('usable-filter').setAttribute('aria-pressed', String(view.onlyUsable));
  document.getElementById('clear-search').hidden = !view.query;
  document.getElementById('active-filters').innerHTML = `${view.query ? `<button data-remove-filter="query">搜索：${esc(view.query)} ${uiIcon('close')}</button>` : ''}${view.quality !== 'all' ? `<button data-remove-filter="quality">${esc(ITEM_QUALITY_NAMES[view.quality])} ${uiIcon('close')}</button>` : ''}${view.onlyUsable ? `<button data-remove-filter="usable">可使用 ${uiIcon('close')}</button>` : ''}`;
}

function renderReferenceBag() {
  if (!requireGame()) return false;
  ensureSession(); ensureHeader();
  hideItemTooltip();
  const entries = bagEntries(), { tab, group } = view;
  const scrollTop = document.querySelector('.inventory-scroll')?.scrollTop || 0;
  const navScroll = document.querySelector('.category-nav')?.scrollLeft || 0;
  document.getElementById('bag-wallet').innerHTML = `<span class="wallet-resource gold">${uiIcon('gold')}<span><small>金币</small><b>${formatCount(SAVE.gold)}</b></span></span><span class="wallet-resource energy">${uiIcon('stamina')}<span><small>体力</small><b>${formatCount(SAVE.stamina)}</b></span></span>`;
  const categoryEntries = entries.filter(entry => entry.category === tab);
  document.getElementById('bag-body').innerHTML = `<section class="bag-shell">
    <nav class="category-nav" aria-label="背包分类"><span class="nav-caption">行囊</span>${Object.entries(BAG_TABS).map(([key, label]) => `<button type="button" data-bag-tab="${key}" aria-pressed="${key === tab}">${uiIcon(key)}<span>${label}</span><small>${key === 'all' ? entries.length : entries.filter(entry => entry.category === key).length}</small></button>`).join('')}<span class="nav-decoration" aria-hidden="true">✦<i></i>✧</span></nav>
    <div class="inventory-main">
      <div class="inventory-heading"><div><p class="eyebrow">${tab === 'all' ? 'YOUR INVENTORY' : 'TRAVELER’S ' + ({ supplies: 'SUPPLIES', materials: 'MATERIALS', equipment: 'EQUIPMENT', shards: 'COMPANIONS', evidence: 'FINDINGS' })[tab]}</p><h2>${tab === 'all' ? '我的行囊' : ({ supplies: '旅途补给', materials: '培养与成长', equipment: '珍藏装备', shards: '伙伴碎片', evidence: '调查证物' })[tab]}<span id="bag-result-count"></span></h2></div><button type="button" class="usable-filter" id="usable-filter" data-toggle-usable aria-pressed="${view.onlyUsable}">${uiIcon('stamina')}可使用</button></div>
      <div class="bag-toolbar"><label class="bag-search">${uiIcon('search')}<input id="bag-search" type="search" placeholder="搜索物品名称…" aria-label="搜索当前分类的物品" value="${esc(view.query)}" autocomplete="off"><button type="button" id="clear-search" data-remove-filter="query" aria-label="清除搜索" ${view.query ? '' : 'hidden'}>${uiIcon('close')}</button></label><label class="select-control"><span>品质</span><select id="bag-quality" aria-label="筛选品质"><option value="all">全部品质</option>${BAG_DATA.frames.map(key => `<option value="${key}" ${view.quality === key ? 'selected' : ''}>${esc(ITEM_QUALITY_NAMES[key])}</option>`).join('')}</select></label><label class="select-control"><span>排序</span><select id="bag-sort" aria-label="物品排序">${Object.entries({ recommended: '推荐顺序', quality: '品质优先', quantity: '数量优先', name: '名称顺序' }).map(([key, name]) => `<option value="${key}" ${view.sort === key ? 'selected' : ''}>${name}</option>`).join('')}</select></label></div>
      <nav class="group-nav" aria-label="物品用途">${Object.entries(BAG_GROUPS[tab]).map(([key, label]) => `<button type="button" data-bag-group="${key}" aria-pressed="${key === group}">${label}${tab !== 'all' ? `<small>${key === 'all' ? categoryEntries.length : categoryEntries.filter(entry => entry.group === key).length}</small>` : ''}</button>`).join('')}</nav>
      <div id="active-filters" class="active-filters" aria-label="当前筛选"></div>
      ${tab === 'equipment' && (group === 'all' || group === 'sigils') ? `<div class="craft-shortcut"><span>${uiIcon('craft')}<b>灵印工坊</b><small>${ownedSigils().length}/${(Store.profile?.run_rules?.sigil_capacity || 160)} 枚灵印</small></span><button type="button" class="gbtn gbtn-sm" onclick="BagReference.workshop()">前往打造 ${uiIcon('arrow')}</button></div>` : ''}
      <div class="inventory-scroll"><div id="inventory-items"></div></div>
      <footer class="inventory-footer"><span><i></i>点击物品，查看详情与使用方式</span><span>✦ 旅途所得，悉数珍藏</span></footer>
    </div>
    <aside id="item-detail" class="item-detail" aria-label="选中物品详情"></aside>
  </section>`;
  updateBagContents();
  document.querySelector('.inventory-scroll').scrollTop = scrollTop;
  document.querySelector('.category-nav').scrollLeft = navScroll;
  return true;
}

// 所有校验先于扣款，失败时库存不变。
function selectReferenceBag(tab,group) {
 if(!requireGame()) return;
 ensureSession();
 if(Object.hasOwn(INVENTORIES,tab)||tab==='sigils'){group=tab;tab='equipment';}
 else if(tab==='materials'&&group==='tickets'){tab='supplies';group='tickets';}
 else if(tab==='materials'&&group==='workshop')group='all';
 else if(tab==='materials'&&group==='stars')group='character';
 if(!Object.hasOwn(BAG_TABS,tab))return;
 view.rememberedGroups[view.tab]=view.group;
 view.tab=tab;view.group=Object.hasOwn(BAG_GROUPS[tab],group)?group:view.rememberedGroups[tab]||'all';
 workshopBag={epoch:Store.sessionEpoch,tab:tab==='equipment'&&view.group!=='all'?view.group:tab,group:view.group};
 renderReferenceBag();
 document.querySelector('#page-bag .inventory-scroll').scrollTop=0;
 (group?document.querySelector('#page-bag [data-bag-group][aria-pressed="true"]'):document.querySelector(`#page-bag [data-bag-tab="${tab}"]`))?.focus();
}
function selectItem(id) {
 const entry=bagEntries().find(item=>item.id===id);if(!entry)return;
 view.selected=id;
 document.querySelectorAll('#page-bag [data-bag-item]').forEach(tile=>tile.setAttribute('aria-pressed',String(tile.dataset.bagItem===id)));
 document.getElementById('item-detail').innerHTML=detailMarkup(entry);
 if(matchMedia('(max-width:900px)').matches)showModal(`<h3>物品详情</h3>${detailMarkup(entry)}`);
}
function openCultivation(id) {
 const entry=bagEntries().find(item=>item.id===id);if(!entry)return;
 const owner=entry.identity?.bound||SAVE.squad?.find(key=>SAVE.girls[key]?.star)||Object.keys(SAVE.girls||{}).find(key=>SAVE.girls[key]?.star);
 closeModal();
 if(!owner){nav('page-squad');return;}
 openGirl(owner);if(typeof selectWorkshopTab==='function')selectWorkshopTab(entry.group);
 const current=typeof currentWorkshop==='function'?currentWorkshop():null;
 if(current&&entry.group==='curios'){current.curioChoice=id;paintWorkshop();}
}
function updatePackGain(input) {
 const detail=input.closest('.detail-actions'),gain=detail?.querySelector('[data-pack-gain]');
 if(gain)gain.textContent=formatCount(Math.max(0,Number(input.value)||0)*Number(input.dataset.packAmount));
}
async function usePack(button) {
 const id=button.dataset.bagUsePack,quantity=Number(button.closest('.detail-actions').querySelector('[data-pack-quantity]').value);
 if(!requireGame()||packPending?.epoch===Store.sessionEpoch)return;
 if(!Object.hasOwn(Store.profile?.market?.packs||{},id)||!Number.isSafeInteger(quantity)||quantity<1||quantity>Math.min(100,SAVE.mats[id]||0))return toast('请输入有效的礼包数量');
 const token={epoch:Store.sessionEpoch,id};packPending=token;button.disabled=true;
 let used=0;
 try {
  // The current server endpoint consumes one pack per authoritative action.
  for(;used<quantity;used++) {
   if(token.epoch!==Store.sessionEpoch||!Store.ready())return;
   const result=await Store.mutate('use_stamina_pack',{item_id:id});
   if(!result)break;
  }
  if(token.epoch!==Store.sessionEpoch||!Store.ready())return;
  renderTopbar();
  if(document.body.dataset.page==='page-bag'){
   renderReferenceBag();
   if(document.querySelector('#modal-box .bag-reference-detail')&&!document.getElementById('modal-mask').classList.contains('hidden')){
    const entry=bagEntries().find(item=>item.id===id);
    if(entry)showModal(`<h3>物品详情</h3>${detailMarkup(entry)}`);else closeModal();
   }
  }
  if(used)toast(`已使用 ${used} 份礼包`);
 } catch(error) {
  if(token.epoch===Store.sessionEpoch&&Store.ready())toast(error.message||'礼包使用未完成，请稍后重试');
 } finally {
  if(packPending===token)packPending=null;
  document.querySelectorAll('[data-bag-use-pack]').forEach(node=>node.disabled=false);
 }
}
document.addEventListener('click',event=>{
 if(document.body.dataset.page!=='page-bag'||!Store.ready())return;
 const target=event.target.closest?.('#page-bag, #modal-box');if(!target)return;
 const tab=event.target.closest('[data-bag-tab]');if(tab)return selectReferenceBag(tab.dataset.bagTab);
 const group=event.target.closest('[data-bag-group]');if(group)return selectReferenceBag(view.tab,group.dataset.bagGroup);
 const tile=event.target.closest('.inventory-tile[data-bag-item]');if(tile)return selectItem(tile.dataset.bagItem);
 if(event.target.closest('[data-toggle-usable]')){view.onlyUsable=!view.onlyUsable;updateBagContents();return;}
 const remove=event.target.closest('[data-remove-filter]');
 if(remove||event.target.closest('[data-clear-filters]')){
  const filter=remove?.dataset.removeFilter;
  if(!filter||filter==='query')view.query='';if(!filter||filter==='quality')view.quality='all';if(!filter||filter==='usable')view.onlyUsable=false;
  document.getElementById('bag-search').value=view.query;document.getElementById('bag-quality').value=view.quality;updateBagContents();document.getElementById('bag-search').focus();return;
 }
 const preset=event.target.closest('[data-pack-preset]');if(preset){const input=preset.closest('.pack-quantity').querySelector('input');input.value=preset.dataset.packPreset;updatePackGain(input);return;}
 const pack=event.target.closest('[data-bag-use-pack]');if(pack)return void usePack(pack);
 const cultivate=event.target.closest('[data-bag-cultivate]');if(cultivate)return openCultivation(cultivate.dataset.bagCultivate);
 const draw=event.target.closest('[data-bag-draw]');if(draw){closeModal();nav('page-gacha');selectDrawPool(draw.dataset.bagDraw);return;}
 const sources=event.target.closest('[data-bag-sources]');if(sources&&typeof openMaterialSources==='function')openMaterialSources(sources.dataset.bagSources);
});
document.addEventListener('input',event=>{
 if(document.body.dataset.page!=='page-bag'||!view)return;
 if(event.target.id==='bag-search'){view.query=event.target.value;updateBagContents();}
 if(event.target.matches('[data-pack-quantity]'))updatePackGain(event.target);
});
document.addEventListener('change',event=>{
 if(document.body.dataset.page!=='page-bag'||!view)return;
 if(event.target.id==='bag-quality'){view.quality=event.target.value;updateBagContents();}
 if(event.target.id==='bag-sort'){view.sort=event.target.value;updateBagContents();}
});
document.addEventListener('keydown',event=>{
 const tile=event.target.closest?.('#page-bag .inventory-tile');
 if(!tile||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
 const tiles=[...document.querySelectorAll('#page-bag .inventory-tile')],index=tiles.indexOf(tile),columns=getComputedStyle(tile.closest('.inventory-grid')).gridTemplateColumns.split(' ').length;
 const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns};
 const next=event.key==='Home'?0:event.key==='End'?tiles.length-1:Math.max(0,Math.min(tiles.length-1,index+offsets[event.key]));
 event.preventDefault();tiles[next]?.focus();
});
window.renderWorkshopBag=renderReferenceBag;
window.selectWorkshopBag=selectReferenceBag;
window.BagReference={entries:bagEntries,select:selectReferenceBag,workshop(){if(requireGame())showModal(`<h3>灵印工坊</h3><div class="bag-reference-workshop">${sigilInventoryMarkup()}</div>`);}};
})();
