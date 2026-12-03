(function(){
  const today = () => SAVE.daily?.adventure || {round:0,cleared:0,turn:0};
  const rules = () => Store.profile?.adventure_rules;
  const balance = () => SAVE.mats?.adventure_coin || 0;
  const partner = id => GIRLS.find(girl => girl.id === id);
  const active = () => Store.ready() && document.body.dataset.page === "page-adventure";
  const actionQuote = day => `${SAVE.daily.date}/${day.round}/${day.turn}`;
  const opponent = (day, i) => day.opponents?.[day.route?.[i]];
  const sailing = day => day.round > 0 && day.cleared < 15;
  const canFight = day => (SAVE.squad || []).some(id => !day.crew?.[id] || day.crew[id].hp > 0);
  let busy = false;

  function actButton(label, action, fields = "") {
    return `<button type="button" class="adv-button" data-adv="${action}" ${fields}>${esc(label)}</button>`;
  }
  function roster(ids, reserve, health = {}) {
    return `<ul class="adv-roster">${ids.map(id => {
      const girl = partner(id), hp = health?.[id], owned = reserve[id];
      if (!girl || !owned) return "";
      const pct = hp ? Math.ceil(100 * hp.hp / Math.max(1,hp.max_hp)) : 100;
      return `<li class="${pct ? "" : "adv-fallen"}"><img src="${esc(girl.img)}" alt=""><div><b>${esc(girl.name)}</b><small>Lv.${owned.level} · ${pct ? pct+"% 生命" : "已退场"}</small><progress max="100" value="${pct}" aria-label="${esc(girl.name)}剩余生命"></progress></div></li>`;
    }).join("")}</ul>`;
  }
  function coast(i) {
    const coords = Array.from({length:14},(_,k) => {
      const a = k * Math.PI / 7, radius = 1 + .11 * Math.sin(i + k * 2.1);
      return [Math.round(65 + 51 * radius * Math.cos(a)), Math.round(31 + 16 * radius * Math.sin(a))];
    });
    const mid = (a,b) => `${(a[0]+b[0])/2} ${(a[1]+b[1])/2}`;
    return `M${mid(coords.at(-1),coords[0])} `+coords.map((p,k) => `Q${p.join(" ")} ${mid(p,coords[(k+1)%coords.length])}`).join(" ")+"Z";
  }
  function island(i, day, name, p) {
    const done=day.cleared>i, next=sailing(day)&&day.cleared===i;
    const tier=rules().shards[i+1], guard=opponent(day,i), face=partner(guard?.defense?.squad?.[0]);
    const shape=coast(i);
    return `<button type="button" class="adv-island ${next?"adv-next":done?"adv-done":""}" data-adv="island" data-index="${i}" style="left:${p[0]}px;top:${p[1]}px" ${next?'aria-current="step"':""} aria-label="第 ${i+1} 岛 ${esc(name)} ${done?"已通过":next?"可挑战":""}">
      <svg viewBox="0 0 130 60" aria-hidden="true"><path d="${shape}" fill="none" stroke="#d7ffea" stroke-width="9"/><path d="${shape}" fill="#6fa68a" transform="translate(0 4)"/><path d="${shape}" fill="${tier?"#f2d28a":"#a7cb7b"}" stroke="#fff3bf" stroke-width="2.5"/><path d="m27 28 5-13 6 13zm67 5 6-17 7 17z" fill="#4c9878"/></svg>
      <span class="adv-marker">${face?`<img src="${esc(face.img)}" alt="">`:""}<b>${done?"✓":i+1}</b></span>
      <strong>${esc(name)}</strong><small>${tier?`${esc(tier.rarity)} 碎片 ×${tier.amount}`:guard?`排名 #${guard.rank}`:"补给岛"}</small></button>`;
  }
  function showMap() {
    const root=document.getElementById("adventure-body");
    if (!root || !active()) return;
    const day=today(), spec=rules();
    if (!spec?.islands?.length) {root.innerHTML='<p class="social-empty">冒险航线待服务器同步。</p>';return;}
    const pos=spec.islands.map((_,i)=>[100+i*182,[117,213,116,188,93][i%5]]);
    const width=pos.at(-1)[0]+110;
    const routes=pos.slice(1).map(([x,y],i)=>`<path class="${i<day.cleared?"passed":""}" d="M${pos[i].join(" ")} C${pos[i][0]+80} ${pos[i][1]},${x-80} ${y},${x} ${y}"/>`).join("");
    const main = !day.round?actButton("扬帆出航 →","start"):sailing(day)?
      actButton(`查看第 ${day.cleared+1} 岛 →`,"island",`data-index="${day.cleared}"`):"";
    root.innerHTML=`<section class="adv-panel"><header class="adv-head"><div><h2>冒险之路</h2><p>${day.round?`第 ${day.round} 轮 · 已通过 ${day.cleared} / 15 岛`:"十五座群岛 · 每日可重置一次"}</p></div><button class="adv-purse" data-adv="shop" type="button">冒险商店 <b>◈ ${balance()}</b></button></header>
      <div class="adv-scroll" role="region" tabindex="0" aria-label="十五岛航线，可横向滚动"><div class="adv-chart" style="width:${width}px"><svg viewBox="0 0 ${width} 315" class="adv-routes" aria-hidden="true">${routes}</svg>${spec.islands.map((name,i)=>island(i,day,name,pos[i])).join("")}</div></div>
      <footer class="adv-dock"><div class="adv-pan">${actButton("←","prev",'aria-label="向前浏览航线"')}${actButton("定位","locate")}${actButton("→","next",'aria-label="向后浏览航线"')}</div><div class="adv-actions">${day.round===1?actButton("重置航程","confirm-reset"):""}${day.round===2&&day.first_clear&&day.cleared<15?actButton(`扫荡余下 ${15-day.cleared} 岛`,"confirm-sweep"):""}${main}</div></footer></section>
      <section class="adv-crew"><header><h3>出战伙伴</h3>${actButton("调整编队","squad")}</header>${roster(SAVE.squad||[],SAVE.girls,day.crew)}<p>伙伴与守军继承战后生命和怒气。倒下的伙伴本轮退场，可换替补继续挑战。</p></section>`;
    placeMap(root,day.cleared,false);
    root.onclick=onClick;
  }
  function placeMap(root,i,smooth) {
    const scroller=root.querySelector(".adv-scroll"), island=root.querySelector(`[data-index="${Math.min(14,i)}"]`);
    if (scroller && island) scroller.scrollTo({left:island.offsetLeft-scroller.clientWidth/2,behavior:smooth?"smooth":"instant"});
  }
  function modal(title, body) {
    showModal(`<h3>${esc(title)}</h3><section class="adv-dialog">${body}</section>`);
    const panel=document.querySelector("#modal-box .adv-dialog");
    panel.onclick=onClick;
  }
  function preview(i) {
    const day=today(), guard=opponent(day,i), chest=rules().shards[i+1], current=sailing(day)&&i===day.cleared;
    const names=chest?.cards.map(id=>partner(id)?.name).filter(Boolean).join("、");
    modal(`第 ${i+1} 岛 · ${rules().islands[i]}`,`${guard?`<h4>${esc(guard.name)} · 排名 #${guard.rank}</h4><p>竞技场防守战力 ${guard.power.toLocaleString("zh-CN")}</p>${roster(guard.defense.squad,guard.defense.girls,current?day.enemy:{})}`:"<p>出航时将锁定本轮的竞技场守军。</p>"}${day.champion?"<p>当前为榜首，本轮迎战最接近你的排名对手。</p>":""}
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
      const image=face?`<img class="adv-stock-face" src="${esc(face.img)}" alt="">`:(typeof workshopResourceIcon==="function"?workshopResourceIcon(offer.resource):"");
      return `<article>${image}<div><b>${esc(offerName(offer))} ×${offer.amount}</b><small>${offer.resource.startsWith("card:")?"SR 整卡 · ":""}剩余 ${remaining}</small></div>${actButton(`${offer.price} 币`,"quote",`data-offer="${esc(offer.id)}" ${remaining<=0||offer.price>balance()?"disabled":""}`)}</article>`;
    }).join("")}</div>`);
  }
  function showResult(result) {
    const r=result.adventure,report=r?.report;
    const detail=(result.drops||[]).map(drop=>`<li>${esc(drop)}</li>`).join("");
    modal(report?(report.win?"岛屿宝箱已开启":"守军仍在驻防"):`扫荡完成 · ${r.count} 岛`,`
      ${report?`<p>第 ${r.island} 岛 · ${report.rounds} 回合 · 我方 ${report.alive_n}/${report.total_n} 存活</p>`:""}
      ${detail?`<ul class="adv-loot">${detail}</ul>`:"<p>已保存双方生命和怒气，可调整队伍后再次挑战。</p>"}
      ${report?`<details><summary>查看本场战报</summary><ol class="adv-log">${battleLog(report)}</ol></details>`:""}
      ${actButton("返回海图","close")}`);
  }
  function battleLog(report) {
    const units=new Map([...report.allies,...report.waves.flat()].map(u=>[u.uid,(u.side==="enemy"?"守军·":"")+u.name]));
    return report.events.filter(e=>e.src&&e.skill_name).map(e=>{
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
      case "island":return preview(Number(button.dataset.index));
      case "shop":return shop();
      case "quote":{
        const offer=rules().offers.find(item=>item.id===button.dataset.offer);
        if (!offer) return;
        const girl=offer.resource.startsWith("card:")&&partner(offer.resource.slice(5)), dup=girl&&SAVE.girls[girl.id]?.star>0;
        return modal("确认兑换",`<p>使用 ${offer.price} 冒险币兑换${esc(offerName(offer))} ×${offer.amount}。${dup?`已拥有该伙伴，将转为 ${girl.dupGain} 枚同名碎片。`:""}</p>${actButton("确认购买","buy",`data-offer="${esc(offer.id)}"`)} ${actButton("返回商店","shop")}`);
      }
      case "buy":return send("buy",{item_id:button.dataset.offer});
      case "confirm-reset":return modal("重置航程",`<p>今日剩余 1 次重置。全队恢复，重新匹配第 1 岛的守军。${day.first_clear?"首轮已通关，可扫荡第二轮。":"首轮尚未通关，第二轮需要亲自挑战。"}</p>${actButton("确认重置","reset")} ${actButton("保留当前航程","close")}`);
      case "confirm-sweep":return modal("扫荡群岛",`<p>一次打开余下 ${15-day.cleared} 座岛的宝箱，按各岛奖励分别抽取。</p>${actButton("确认扫荡","sweep")} ${actButton("返回海图","close")}`);
      case "start":case "reset":case "sweep":case "fight":return send(action);
      case "close":return closeModal();
      case "squad":closeModal();return nav("page-squad");
      case "locate":return placeMap(root,day.cleared,true);
      case "prev":case "next":{const scroll=root.querySelector(".adv-scroll");scroll.scrollBy({left:(action==="prev"?-1:1)*scroll.clientWidth*.75,behavior:"smooth"});break;}
    }
  }
  window.renderAdventure=showMap;
  window.showAdventureResult=showResult;
})();

