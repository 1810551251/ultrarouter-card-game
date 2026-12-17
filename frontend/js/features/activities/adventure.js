(function(){
  // Reference presentation only; account state and mutations remain server-owned.
  const adventurePageUI = {view: "map", benchOpen: false, epoch: null};
function uiIcon(name, className = '') { return sunlitIcon(name, className); }


  const today = () => SAVE.daily?.adventure || {round:0,cleared:0,turn:0};
  const rules = () => Store.profile?.adventure_rules;
  const balance = () => SAVE.mats?.adventure_coin || 0;
  const partner = id => GIRLS.find(girl => girl.id === id);
  const active = () => Store.ready() && document.body.dataset.page === "page-adventure";
  const actionQuote = day => `${SAVE.daily.date}/${day.round}/${day.turn}`;
  const opponent = (day, i) => day.opponents?.[day.route?.[i]];
  const sailing = day => day.round > 0 && day.cleared < 15;
  const canFight = day => modeSquadIds("adventure").some(id => !day.crew?.[id] || day.crew[id].hp > 0);
  let busy = false;

  function actButton(label, action, fields = "") {
    return `<button type="button" class="adv-button" data-adv="${action}" ${fields}>${esc(label)}</button>`;
  }
  function richButton(label, action, icon, fields = '', className = '') {
    return `<button type="button" class="adv-button ${className}" data-adv="${action}" ${fields}>${icon?uiIcon(icon):''}<span>${esc(label)}</span></button>`;
  }
  function roster(ids, reserve, health = {}) {
    return `<ul class="adv-roster">${ids.map(id => {
      const girl = partner(id), hp = health?.[id], owned = reserve[id];
      if (!girl || !owned) return "";
      const pct = hp ? Math.ceil(100 * hp.hp / Math.max(1,hp.max_hp)) : 100;
      return `<li class="${pct ? "" : "adv-fallen"}"><img src="${esc(girl.img)}" alt=""><div><b>${esc(girl.name)}</b><small>Lv.${owned.level} · ${pct ? pct+"% 生命" : "已退场"}</small><progress max="100" value="${pct}" aria-label="${esc(girl.name)}剩余生命"></progress></div></li>`;
    }).join("")}</ul>`;
  }
  function island(i, day, name) {
    const done=day.cleared>i, next=day.cleared===i;
    const tier=rules().shards[i+1];
    const cell=n=>{const row=Math.floor(i/n),offset=i%n;return {r:row+1,c:row%2?n-offset:offset+1};},five=cell(5),three=cell(3);
    return `<button type="button" class="adv-island ${next?'adv-next':done?'adv-done':'adv-future'} ${tier?'has-treasure':''}" data-adv="island" data-index="${i}" style="--r5:${five.r};--c5:${five.c};--r3:${three.r};--c3:${three.c};--isle-hue:${[0,14,-10,25,-16][i%5]}deg" ${next?'aria-current="step"':''} aria-label="第 ${i+1} 岛 ${esc(name)}，${done?'已通过':next?day.round?'当前可挑战':'起航点':'通过前岛后解锁'}${tier?`，${tier.rarity}碎片奖励`:''}">
      <span class="adv-marker"><i class="adv-isle adv-painted-island" data-island-art="${i}" style="--island-x:${(i%5)*25}%;--island-y:${Math.floor(i/5)*50}%" aria-hidden="true"></i><b>${done?uiIcon('check'):String(i+1).padStart(2,'0')}</b>${next?`<span class="adv-next-flag">${uiIcon('flag')}${day.round?'下一站':'起航点'}</span>`:''}</span>
      <strong>${esc(name)}</strong><small>${done?'已探索':tier?`${uiIcon('chest')}${esc(tier.rarity)} 碎片 ×${tier.amount}`:i===14?'终点宝箱':'冒险补给'}</small></button>`;
  }
function journeyFormationPanel() {
  const ids=modeSquadIds('adventure'),selected=modeSquadUI.selection.adventure,day=SAVE.daily?.adventure;
  const key=`${Store.sessionEpoch}:${SAVE.daily?.date}:${day?.round||0}`;
  if(modeSquadUI.adventureOrigin?.key!==key)modeSquadUI.adventureOrigin={key,ids:[...ids]};
  const unit=id=>{
    const girl=GIRLS.find(g=>g.id===id),own=SAVE.girls[id],health=day?.crew?.[id];if(!girl||!own)return '';
    const hp=health?Math.max(0,Math.ceil(100*health.hp/Math.max(1,health.max_hp))):100;
    return `<span class="adv-unit ${hp?'':'is-down'}" data-id="${id}" style="--rarity:${{SSR:'#c59948',SR:'#a594ba',R:'#7ba6b9',S:'#7aa88e'}[girl.rarity]}"><span class="adv-portrait"><img src="${esc(girl.img)}" alt="" draggable="false"><span class="adv-rarity">${girl.rarity}</span>${!hp?'<span class="adv-state">已退场</span>':''}</span><span class="adv-unit-info"><b>${esc(girl.name)}</b><small>Lv.${own.level}<span>${hp}%</span></small><progress max="100" value="${hp}" aria-label="${esc(girl.name)}剩余生命"></progress></span></span>`;
  };
  const row=start=>`<div class="adv-slots">${Array.from({length:3},(_,n)=>{const i=start+n,id=ids[i];return `<button type="button" class="adv-slot ${id?'':'is-empty'}" data-mode-slot="${i}" data-zone="${i<3?'front':'back'}" data-empty="空位" aria-label="${i<3?'前排':'后排'} ${i%3+1}：${id?esc(GIRLS.find(g=>g.id===id)?.name||id):'空位'}" aria-pressed="${selected===i}" draggable="${!!id}" ${modeSquadUI.busy?'disabled':''} onclick="selectModeSquadSlot('adventure',${i})">${id?unit(id):''}</button>`;}).join('')}</div>`;
  const reserves=GIRLS.filter(g=>SAVE.girls[g.id]?.star&&!ids.includes(g.id));
  const selectedGirl=GIRLS.find(g=>g.id===ids[selected]);
  const alive=ids.filter(adventureMemberAlive).length;
  const msg=modeSquadUI.busy?'伙伴正在就位…':Number.isInteger(selected)?`已选${selectedGirl?`「${selectedGirl.name}」`:'空位'}，点另一阵位换位，或点替补换人。`:'点选或拖动伙伴换位，点替补即可换人。';
  requestAnimationFrame(()=>window.refreshAdventureDeparture?.());
  return `<section class="mode-formation adv-formation" data-mode-formation="adventure"><header class="adv-crew-head"><div><span class="adv-eyebrow">YOUR CREW</span><h2>和伙伴一起出发</h2></div><span class="adv-crew-count">${uiIcon('crew')}${alive}<small> / 6</small></span></header><div class="adv-crew-overview"><span>${uiIcon('bolt')}队伍战力 <b>${ids.reduce((n,id)=>n+(Number(SAVE.card_power?.[id]?.total)||0),0).toLocaleString('zh-CN')}</b></span><button type="button" class="adv-text-button" onclick="autofillAdventureFormation()" ${modeSquadUI.busy?'disabled':''}>一键补位 ${uiIcon('chevron')}</button></div><p class="adv-crew-msg ${Number.isInteger(selected)?'has-selection':''}" role="status" aria-live="polite">${uiIcon(Number.isInteger(selected)?'swap':'help')}<span>${esc(msg)}</span></p><div class="adv-row-head"><span><i class="adv-row-dot front"></i>前排</span><small>抵挡风浪</small></div>${row(0)}<div class="adv-row-head"><span><i class="adv-row-dot back"></i>后排</span><small>输出与支援</small></div>${row(3)}<details class="adv-reserves" ${adventurePageUI.benchOpen?'open':''}><summary><span>${uiIcon('crew')}替补伙伴 <small>${reserves.length}</small></span>${uiIcon('chevron')}</summary><div class="adv-bench">${reserves.map(g=>`<button type="button" class="adv-slot" data-zone="bench" data-mode-reserve="${g.id}" draggable="${adventureMemberAlive(g.id)}" aria-label="换上${esc(g.name)}${adventureMemberAlive(g.id)?'':'（本轮已退场）'}" ${modeSquadUI.busy||!adventureMemberAlive(g.id)?'disabled':''} data-adv="reserve" data-id="${esc(g.id)}">${unit(g.id)}</button>`).join('')||'<p class="adv-crew-note">暂无替补伙伴</p>'}</div></details><footer class="adv-crew-tools"><button type="button" class="adv-text-button" onclick="resetAdventureFormation()" ${modeSquadUI.busy?'disabled':''}>${uiIcon('refresh')}还原编队</button>${Number.isInteger(selected)?`<button type="button" class="adv-text-button danger" onclick="setModeSquadCard('adventure','')" ${modeSquadUI.busy||!ids[selected]||ids.length<=1?'disabled':''}>选中伙伴下阵</button>`:`<span>${uiIcon('heart')}生命与怒气随航程继承</span>`}</footer></section>`;
}


  function chooseReserve(id) {
    if(modeSquadUI.busy||!SAVE.girls[id]?.star||!adventureMemberAlive(id))return;
    if(Number.isInteger(modeSquadUI.selection.adventure))return setModeSquadCard('adventure',id);
    const ids=modeSquadIds('adventure');
    if(ids.length<6){modeSquadUI.selection.adventure=ids.length;return setModeSquadCard('adventure',id);}
    modal(`让${partner(id)?.name||id}加入队伍`,`<p>选择一位要换下的伙伴。</p><div class="adv-replace-options">${ids.map((current,i)=>{const g=partner(current);return `<button type="button" class="adv-replace-option" data-adv="replace" data-id="${esc(id)}" data-slot="${i}"><img src="${esc(g?.img||'')}" alt=""><span><b>${esc(g?.name||current)}</b><small>${i<3?'前排':'后排'} · ${adventureMemberAlive(current)?'出战中':'已退场'}</small></span>${uiIcon('swap')}</button>`;}).join('')}</div>`);
  }

  let mapObserver = null;
  function showMap() {
    const root=document.getElementById("adventure-body");
    if (!root || !active()) return;
    if (typeof hideItemTooltip === "function") hideItemTooltip();
    const day=today(), spec=rules();
    if (!spec?.islands?.length) {root.innerHTML='<p class="adv-empty">冒险航线暂无配置。</p>';return;}
    if (adventurePageUI.epoch !== Store.sessionEpoch) {adventurePageUI.epoch=Store.sessionEpoch;adventurePageUI.view='map';adventurePageUI.benchOpen=false;}
    window.adventureFormationPanel = journeyFormationPanel;
    root.dataset.view=adventurePageUI.view;
    const roundText=day.round?`第 ${day.round} 次航行`:'准备启航';
    root.innerHTML=`<header class="adv-masthead"><a class="adv-brand" href="#adventure-heading" aria-label="回到冒险之路页首"><span class="adv-brand-mark">${uiIcon('compass')}</span><span>冒险之路<small>THE LITTLE VOYAGE</small></span></a><nav class="adv-view-nav" aria-label="冒险页面"><button class="adv-view-tab" type="button" data-adv="view-map" aria-pressed="${adventurePageUI.view==='map'}">${uiIcon('map')}航行海图</button><button class="adv-view-tab" type="button" data-adv="view-crew" aria-pressed="${adventurePageUI.view==='crew'}">${uiIcon('crew')}伙伴编队</button></nav><div class="adv-masthead-tools"><button class="adv-purse" data-adv="shop" type="button" aria-label="冒险商店，余额 ${balance()} 冒险币">${uiIcon('coin')}<b>${balance().toLocaleString('zh-CN')}</b><span>冒险商店</span>${uiIcon('chevron')}</button><button class="adv-icon-button" type="button" data-adv="guide" aria-label="航行指南" title="航行指南">${uiIcon('help')}</button></div></header>
      <section class="adv-hero" aria-labelledby="adventure-heading"><div class="adv-hero-content"><span class="adv-eyebrow">${uiIcon('sun')}风很轻，冒险刚刚好</span><h1 id="adventure-heading">下一站，<br>去看看世界<span>。</span></h1><p>带上伙伴，收藏每一座岛屿的惊喜。</p><div class="adv-hero-tags"><span>${uiIcon('map')}15 座岛屿</span><span>${uiIcon('chest')}沿途都有宝藏</span><span>${uiIcon('refresh')}每日全新启程</span></div></div><div class="adv-hero-stamp" aria-hidden="true">${uiIcon('compass')}<span>晴风群岛<small>SUNLIT ARCHIPELAGO</small></span></div></section>
      <div class="adv-workspace"><section class="adv-panel" aria-labelledby="adventure-map-heading"><header class="adv-map-head"><div><span class="adv-eyebrow">EXPLORE THE ISLANDS</span><h2 id="adventure-map-heading">你的航行海图 <span>${roundText}</span></h2></div><div class="adv-map-actions">${departureContent()}${richButton('回到当前岛','locate','locate','','adv-locate')}</div></header><div class="adv-voyage-progress"><div class="adv-progress-label"><span>${day.cleared>=15?'所有风景，都已抵达':'已探索的岛屿'}</span><b>${String(day.cleared).padStart(2,'0')}<small> / 15</small></b></div><div class="adv-progress-dots" role="progressbar" aria-label="群岛探索进度" aria-valuemin="0" aria-valuemax="15" aria-valuenow="${day.cleared}">${Array.from({length:15},(_,i)=>`<i class="${i<day.cleared?'is-done':i===day.cleared?'is-current':''}"></i>`).join('')}</div></div><div class="adv-scroll" role="region" aria-label="十五岛蛇形航线"><div class="adv-map-watermark" aria-hidden="true">THE SUNLIT SEA</div><div class="adv-chart"><svg class="adv-route" aria-hidden="true"><path class="adv-route-base"/><path class="adv-route-done"/></svg>${spec.islands.map((name,i)=>island(i,day,name)).join('')}</div><span class="adv-map-compass" aria-hidden="true">${uiIcon('compass')}<small>N</small></span></div><footer class="adv-map-foot"><span><i class="map-key current"></i>当前岛屿</span><span><i class="map-key done"></i>已探索</span><span>${uiIcon('chest')}碎片宝藏</span><small>点岛屿查看守军与奖励</small></footer></section><aside class="adv-crew" aria-label="伙伴编队">${adventureFormationPanel()}</aside></div>
      <p class="adv-page-note">每一段旅程，都从一次小小的出发开始。</p>`;
    root.onclick=onClick;
    root.removeEventListener('toggle',rememberBench,true);
    root.addEventListener('toggle',rememberBench,true);
    mapObserver?.disconnect();
    if(typeof ResizeObserver!=='undefined') {
      mapObserver=new ResizeObserver(()=>drawRoute(root));
      mapObserver.observe(root.querySelector('.adv-chart'));
    }
    requestAnimationFrame(()=>drawRoute(root));
  }
  function rememberBench(event) {
    if(event.target.matches?.('.adv-reserves'))adventurePageUI.benchOpen=event.target.open;
  }
  function departureContent() {
    const day=today(),next=Math.min(14,day.cleared),spec=rules();if(!spec)return "";const tier=spec.shards[next+1];
    const finished=day.cleared>=15,alive=modeSquadIds("adventure").filter(adventureMemberAlive).length;
    const title=finished?'晴风群岛，探索完成':spec.islands[next];
    const subtitle=finished?day.round===1?'再启程一次，伙伴恢复全部生命':'今天的宝藏已收好，明天再见':!day.round?'准备好了吗？你的第一座岛屿在等你':`${tier?`${tier.rarity} 碎片 ×${tier.amount} · `:''}胜利可得冒险币与培养材料`;
    const action=!day.round?'start':!finished?alive?'fight':'squad':day.round===1?'confirm-reset':'close';
    const label=!day.round?'扬帆出发':!finished?alive?`挑战第 ${next+1} 岛`:'更换伙伴':day.round===1?'开启新航程':'今日航程已完成';
    return `<div class="adv-inline-actions">${day.round===1&&!finished?richButton('重新启程','confirm-reset','refresh','','adv-reset'):''}${day.round===2&&day.first_clear&&!finished?richButton('一键扫荡','confirm-sweep','bolt','','adv-sweep'):''}${richButton(label,action,finished&&day.round===2?'check':'arrow',finished&&day.round===2?'disabled':'','adv-primary')}</div>`;
  }
  window.refreshAdventureDeparture=()=>{
    const departure=document.querySelector('.adv-map-actions');
    if(departure&&active())departure.innerHTML=departureContent()+richButton('回到当前岛','locate','locate','','adv-locate');
  };
  function drawRoute(root) {
    const chart=root.querySelector('.adv-chart'),svg=root.querySelector('.adv-route');
    if(!chart||!svg||!chart.clientWidth)return;
    const chartRect=chart.getBoundingClientRect();
    const points=[...chart.querySelectorAll('.adv-marker')].map(node=>{const rect=node.getBoundingClientRect();return {x:rect.left-chartRect.left+rect.width/2,y:rect.top-chartRect.top+rect.height/2};});
    const path=points=>points.map((point,i)=>{
      if(!i)return `M ${point.x} ${point.y}`;
      const previous=points[i-1];
      if(Math.abs(point.y-previous.y)<5)return `L ${point.x} ${point.y}`;
      const bend=point.x>chartRect.width/2?34:-34;
      return `C ${previous.x+bend} ${previous.y+36}, ${point.x+bend} ${point.y-36}, ${point.x} ${point.y}`;
    }).join(' ');
    svg.setAttribute('viewBox',`0 0 ${chart.clientWidth} ${chart.clientHeight}`);
    svg.querySelector('.adv-route-base').setAttribute('d',path(points));
    svg.querySelector('.adv-route-done').setAttribute('d',path(points.slice(0,Math.min(15,today().cleared+1))));
  }
  function switchView(view) {
    adventurePageUI.view=view;
    const root=document.getElementById('adventure-body');
    root.dataset.view=view;
    root.querySelectorAll('.adv-view-tab').forEach(button=>button.setAttribute('aria-pressed',button.dataset.adv===`view-${view}`));
    requestAnimationFrame(()=>drawRoute(root));
    root.querySelector(view==='crew'?'.adv-crew':'.adv-panel')?.scrollIntoView({block:'start',behavior:motionBehavior()});
  }
  function motionBehavior() {return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';}
  function placeMap(root,i,smooth) {
    const island=root.querySelector(`.adv-island[data-index="${Math.min(14,i)}"]`);
    if(root.dataset.view!=='map') switchView('map');
    island?.scrollIntoView({block:'center',inline:'nearest',behavior:smooth?motionBehavior():'instant'});
    if(island) {
      island.classList.remove('is-located');
      requestAnimationFrame(()=>island.classList.add('is-located'));
      setTimeout(()=>island.classList.remove('is-located'),1200);
    }
  }
  function modal(title, body) {
    showModal(`<h3>${esc(title)}</h3><section class="adv-dialog">${body}</section>`);
    const panel=document.querySelector("#modal-box .adv-dialog");
    if(!panel)return;
    panel.onclick=onClick;
    const box=panel.closest('#modal-box'),titleNode=box?.querySelector('h3');
    if(titleNode){titleNode.id='adventure-dialog-title';box.setAttribute('aria-labelledby',titleNode.id);}
    box?.querySelector('.mb-close')?.focus({preventScroll:true});
  }
  function preview(i) {
    if(!Number.isInteger(i)||i<0||i>=15)return;
    const day=today(), guard=opponent(day,i), chest=rules().shards[i+1], current=sailing(day)&&i===day.cleared;
    const names=chest?.cards?.map(id=>partner(id)?.name).filter(Boolean).join("、");
    modal(`第 ${i+1} 岛 · ${rules().islands[i]}`,`${guard?`<h4>${esc(guard.name)} · ${guard.practice?"演练守军":"排名 #"+guard.rank}</h4><p>竞技场防守战力 ${Number(guard.power||0).toLocaleString("zh-CN")}</p>${roster(guard.defense.squad,guard.defense.girls,current?day.enemy:{})}`:"<p>出航时将锁定本轮的竞技场守军。</p>"}${day.champion?"<p>当前为榜首，本轮迎战最接近你的排名对手。</p>":""}
      <p>胜利开箱获得冒险币、金币与随机培养材料。${i>=5?`另得 ${Math.floor(i/5)} 代币。`:"第 6 岛起追加代币。"}${chest?`另必得 ${esc(chest.rarity)} 碎片 ×${chest.amount}，从${esc(names)}中抽取。`:""}</p>
      ${current?(canFight(day)?actButton("挑战守军","fight"):actButton("换上存活的伙伴","squad")):i<day.cleared?"<p>本岛奖励已领取。</p>":i>day.cleared?"<p>通过前一座岛后开启。</p>":actButton("扬帆出航","start")}`);
  }
  function offerName(offer) {
    const [kind,id]=offer.resource.split(":");
    if (id) return (partner(id)?.name||id)+(kind==="shard"?"碎片":"");
    return Store.profile.items?.items?.[kind]?.name || kind;
  }
  function shop() {
    const day=today();
    modal("冒险商店",`<div class="adv-shop-head"><b>◈ ${balance()} 冒险币</b><small>每日 00:00 补货</small></div><div class="adv-stock">${rules().offers.map(offer=>{
      const id=offer.resource.split(":")[1], face=partner(id), remaining=offer.limit-(day.bought?.[offer.id]||0);
      const image=face?`<img class="adv-stock-face" src="${esc(face.img)}" alt="">`:(typeof workshopResourceIcon==="function"?workshopResourceIcon(offer.resource):uiIcon("chest"));
      return `<article>${image}<div><b>${esc(offerName(offer))} ×${offer.amount}</b><small>${offer.resource.startsWith("card:")?"SR 整卡 · ":""}剩余 ${remaining}</small></div>${actButton(`${offer.price} 币`,"quote",`data-offer="${esc(offer.id)}" ${remaining<=0||offer.price>balance()?"disabled":""}`)}</article>`;
    }).join("")}</div>`);
  }
  function showResult(result) {
    const r=result?.adventure;if(!r)return;const report=r.report;
    const detail=(result.drops||[]).map(drop=>`<li>${uiIcon("chest")}<span>${esc(drop)}</span></li>`).join("");
    const lost=report&&!report.win,needsCrew=lost&&!canFight(today());
    modal(report?(report.win?"岛屿宝箱已开启":"守军仍在驻防"):`扫荡完成 · ${r.count} 岛`,`
      <div class="adv-result-emblem ${report&&!report.win?'is-loss':''}">${uiIcon(report&&!report.win?'flag':'chest')}</div>
      ${report?`<p>第 ${r.island} 岛 · ${report.rounds} 回合 · 我方 ${report.alive_n}/${report.total_n} 存活</p>`:""}
      ${detail?`<ul class="adv-loot">${detail}</ul>`:"<p>已保存双方生命和怒气，可调整队伍后再次挑战。</p>"}
      ${report?`<details><summary>查看本场战报</summary><ol class="adv-log">${battleLog(report)}</ol></details>`:""}
      <div class="adv-modal-actions">${lost?richButton(needsCrew?'换上替补伙伴':'再次挑战守军',needsCrew?'squad':'fight',needsCrew?'crew':'arrow','','adv-primary'):report&&today().cleared<15?richButton(`继续挑战第 ${today().cleared+1} 岛`,'fight','arrow','','adv-primary'):richButton('收好宝藏，返回海图','close','check','','adv-primary')}${report&&(lost||today().cleared<15)?actButton('先回海图','close'):''}</div>`);
  }
  function battleLog(report) {
    const units=new Map([...(report.allies||[]),...(report.waves||[]).flat()].map(u=>[u.uid,(u.side==="enemy"?"守军·":"")+u.name]));
    return (report.events||[]).filter(e=>e.src&&e.skill_name).map(e=>{
      const target=(e.targets||[]).map(t=>`${units.get(t.uid)||""}${t.damage?` −${t.damage}`:t.heal?` +${t.heal}`:t.shield?` 护盾 ${t.shield}`:""}`).join("、");
      return `<li>第 ${e.round} 回合　${esc(units.get(e.src))} · ${esc(e.skill_name)} ${esc(target)}</li>`;
    }).join("");
  }
  async function send(action,fields={}) {
    if (busy || !active()) return;
    busy=true;
    const epoch=Store.sessionEpoch, quote=action==="buy"?SAVE.daily.date:actionQuote(today());
    try {
      const result=await Store.mutate("adventure_"+action,{choice:quote,...fields});
      if (!active() || epoch!==Store.sessionEpoch) return;
      if (!result) {
        if (!Store.pendingAction) {await Store.refresh();if (active()&&epoch===Store.sessionEpoch){closeModal();showMap();renderTopbar();}}
        return;
      }
      closeModal();showMap();renderTopbar();
      if (result.adventure) showResult(result);
      if (action==="buy") {shop();toast((result.drops||[]).join(" · ")||"兑换成功");}
    } finally {busy=false;}
  }
  function onClick(event) {
    const button=event.target.closest("[data-adv]");
    if (!button || button.disabled || !active() || busy) return;
    const action=button.dataset.adv, day=today(), root=document.getElementById("adventure-body");
    switch(action) {
      case "reserve":return chooseReserve(button.dataset.id);
      case "replace":modeSquadUI.selection.adventure=Number(button.dataset.slot);closeModal();return setModeSquadCard('adventure',button.dataset.id);
      case "view-map":return switchView('map');
      case "view-crew":return switchView('crew');
      case "guide":return modal('晴风群岛 · 航行指南',`<div class="adv-guide"><div>${uiIcon('map')}<section><h4>沿着航线，一座座探索</h4><p>点击岛屿查看守军和奖励。底部「扬帆出发」开启航程，之后可以直接挑战当前岛。</p></section></div><div>${uiIcon('crew')}<section><h4>让合适的伙伴上阵</h4><p>点选伙伴后，点另一个阵位换位；展开替补，点伙伴即可选择换下谁。电脑可直接拖动，触屏先点选再拖动。</p></section></div><div>${uiIcon('heart')}<section><h4>照顾好你的伙伴</h4><p>战后生命与怒气会继承。退场伙伴本轮不能再次上阵，可以让替补接棒。</p></section></div><div>${uiIcon('refresh')}<section><h4>每天，再出发一次</h4><p>每日可重置一次航程并恢复全队生命。首轮通关后，第二轮可以一键扫荡。冒险币可在商店兑换物品。</p></section></div></div>${richButton('准备好了','close','arrow','','adv-primary')}`);
      case "island":return preview(Number(button.dataset.index));
      case "shop":return shop();
      case "quote":{
        const offer=rules().offers.find(item=>item.id===button.dataset.offer);
        if (!offer) return;
        const girl=offer.resource.startsWith("card:")&&partner(offer.resource.slice(5)), dup=girl&&SAVE.girls[girl.id]?.star>0;
        const max=Math.min(offer.limit-(day.bought?.[offer.id]||0),Math.floor(balance()/offer.price));
        if(max<1)return;
        const quantity=max>1?`<p><label>兑换份数 <select id="adventure-buy-count">${Array.from({length:max},(_,i)=>`<option value="${i+1}">${i+1} 份 · 共 ${offer.amount*(i+1)} 件 · ${offer.price*(i+1)} 冒险币</option>`).join("")}</select></label></p>`:"";
        return modal("确认兑换",`<p>每份使用 ${offer.price} 冒险币兑换${esc(offerName(offer))} ×${offer.amount}。${dup?`已拥有该伙伴，将转为 ${girl.dupGain} 枚同名碎片。`:""}</p>${quantity}${actButton("确认购买","buy",`data-offer="${esc(offer.id)}"`)} ${actButton("返回商店","shop")}`);
      }
      case "buy":{
        const count=Number(document.getElementById("adventure-buy-count")?.value||1);
        return send("buy",{item_id:button.dataset.offer,...(count>1?{count}:{})});
      }
      case "confirm-reset":return modal("重置航程",`<p>今日剩余 1 次重置。全队恢复，重新匹配第 1 岛的守军。${day.first_clear?"首轮已通关，可扫荡第二轮。":"首轮尚未通关，第二轮需要亲自挑战。"}</p>${actButton("确认重置","reset")} ${actButton("保留当前航程","close")}`);
      case "confirm-sweep":return modal("扫荡群岛",`<p>一次打开余下 ${15-day.cleared} 座岛的宝箱，按各岛奖励分别抽取。</p>${actButton("确认扫荡","sweep")} ${actButton("返回海图","close")}`);
      case "start":case "reset":case "sweep":case "fight":return send(action);
      case "close":return closeModal();
      case "squad":closeModal();switchView('crew');adventurePageUI.benchOpen=true;repaintModeSquad("adventure");return root.querySelector('[data-mode-formation="adventure"]')?.scrollIntoView({block:'start',behavior:motionBehavior()});
      case "locate":return placeMap(root,day.cleared,true);
      case "prev":case "next":{const scroll=root.querySelector(".adv-scroll");scroll.scrollBy({left:(action==="prev"?-1:1)*scroll.clientWidth*.75,behavior:"smooth"});break;}
    }
  }
  window.renderAdventure=showMap;
})();
