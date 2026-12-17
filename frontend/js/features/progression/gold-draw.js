/* Gold lottery presentation. All fees, prizes and balances come from Store. */
let goldLottery = null;
const goldNumber = n => Number(n || 0).toLocaleString('zh-CN');
const goldSigned = n => `${n > 0 ? '+' : ''}${goldNumber(n)}`;
const goldArt = name => `assets/ui/gold-lottery/${name}.webp`;

function currentGoldLottery() {
  if (!goldLottery || goldLottery.epoch !== Store.sessionEpoch || goldLottery.owner !== Store.authUserId) {
    stopGoldDrawView();
    goldLottery = {epoch:Store.sessionEpoch, owner:Store.authUserId, view:'machine', phase:'idle', busy:false, syncing:false, visit:0, body:null, timer:null, clock:null, receipt:null, refreshDay:null, message:''};
  }
  return goldLottery;
}
function goldViewActive(state) {
  return state === goldLottery && state.epoch === Store.sessionEpoch && state.owner === Store.authUserId && Store.ready() &&
    state.body?.isConnected && document.body.dataset.page === 'page-gacha' && drawPoolState().id === 'gold';
}
function stopGoldDrawView() {
  if (!goldLottery) return;
  window.clearTimeout(goldLottery.timer); window.clearInterval(goldLottery.clock);
  goldLottery.timer = goldLottery.clock = null;
  goldLottery.visit++; goldLottery.body = null; goldLottery.phase = 'idle';
  closeGoldDialog(false);
}
function goldToday() {
  const now = Store.serverNow?.();
  return Number.isFinite(now) ? new Date(now + 8 * 3600000).toISOString().slice(0,10) : SAVE.daily?.date;
}
function goldRemaining() { return Math.max(0, (Store.profile?.gold_draw?.daily_limit || 0) - (SAVE.daily?.gold_draws || 0)); }
function goldDrawNetCost(rules) {
  return SAVE.festival?.day === 2 && SAVE.daily.date === goldToday() ? rules.cost / 2 : rules.cost;
}
function goldRewardArt(prize) {
  const ranks = [...(Store.profile?.gold_draw?.prizes || [])].sort((a,b)=>a.gold-b.gold);
  return goldArt(`reward-${Math.max(1, Math.min(7, ranks.findIndex(p=>p.gold === prize)+1))}`);
}
function goldRulesContent() {
  const rules = Store.profile?.gold_draw;
  if (!rules) return '';
  const expected = rules.prizes.reduce((sum,p)=>sum+p.gold*p.weight/100,0);
  return `<p>每次消耗 <b>${goldNumber(rules.cost)}</b> 金币，每天最多 ${rules.daily_limit} 次。北京时间 00:00 刷新，次数不累积。${goldDrawNetCost(rules) < rules.cost ? '今天参加消耗有礼，净变化已计入返还金额。' : ''}</p>
    <table><thead><tr><th>奖励金币</th><th>概率</th><th>净变化</th></tr></thead><tbody>${rules.prizes.map(p=>`<tr><td>${goldNumber(p.gold)}</td><td>${p.weight}%</td><td class="${p.gold>=goldDrawNetCost(rules)?'gl-positive':'gl-negative'}">${goldSigned(p.gold-goldDrawNetCost(rules))}</td></tr>`).join('')}</tbody></table>
    <p>每次独立抽取。长期平均奖励 ${goldNumber(expected)} 金币，平均净变化 ${goldSigned(expected-goldDrawNetCost(rules))}；平均值不代表每次或每日保底。</p><p>结果确认后自动入账，无需再次领取。关闭动画不影响已经获得的奖励。</p>`;
}
function goldHistoryContent(limit) {
  const history = (SAVE.gold_draw_history || []).slice(0,limit);
  return history.length ? `<ol class="gl-history-list">${history.map(r=>`<li><img src="${goldRewardArt(r.prize)}" alt="" loading="lazy"><span><b>${goldNumber(r.prize)} <small>金币</small></b><small>${esc(r.day)} · 第 ${r.ordinal} 次</small></span><span class="gl-history-net ${r.net>=0?'gl-positive':'gl-negative'}">${goldSigned(r.net)}<small>净变化</small></span></li>`).join('')}</ol>` : '<div class="gl-empty"><span aria-hidden="true">✦</span><p>还没有抽奖记录</p><small>第一份好运，从这里开始。</small></div>';
}
function goldDrawButton(state) {
  const rules=Store.profile.gold_draw, pending=Store.pendingAction?.body.action==='gold_draw';
  const stale=goldToday()!==SAVE.daily?.date, otherPending=Store.pendingAction && !pending;
  const disabled=state.busy || state.syncing || state.phase==='spinning' || (!pending && !stale && (goldRemaining()===0 || SAVE.gold<rules.cost));
  const text=state.busy?'正在确认结果…':state.syncing?'正在同步今日次数…':state.phase==='spinning'?'好运揭晓中…':pending?'恢复上次抽奖结果':otherPending?'处理未完成的操作':stale?'同步今日次数':goldRemaining()===0?'今日次数已用完':SAVE.gold<rules.cost?'金币不足':'启动抽奖机';
  return `<button type="button" class="gl-draw" data-gold-draw onclick="drawGold()" ${disabled?'disabled':''}><span>${text} <b aria-hidden="true">✦</b></span><small>${pending?'查询原抽奖 · 不会重复扣费':`<img src="${goldArt('coin')}" alt="金币"> ${goldNumber(rules.cost)} / 次`}</small></button>`;
}
function renderGoldDraw(body) {
  const state=currentGoldLottery(), rules=Store.profile?.gold_draw;
  state.body=body; window.clearInterval(state.clock); state.clock=null;
  if (!rules) {
    body.innerHTML='<section class="gl-shell gl-unavailable"><h2>金币抽奖机</h2><p>抽奖规则尚未同步。</p><button class="gl-secondary" type="button" onclick="syncGoldDraw()">重新同步</button></section>';
    return;
  }
  const remaining=goldRemaining(), max=Math.max(...rules.prizes.map(p=>p.gold));
  const history=SAVE.gold_draw_history || [], spinning=state.phase==='spinning';
  body.innerHTML=`<section class="gl-shell" aria-label="金币抽奖机" data-gold-phase="${state.phase}">
    <header class="gl-header"><div><span class="gl-eyebrow">✦ 幸运游乐场</span><h2>金币抽奖机</h2></div><div class="gl-wallet"><img src="${goldArt('coin')}" alt="金币余额"><strong>${goldNumber(SAVE.gold)}</strong><button type="button" class="gl-icon-button" onclick="syncGoldDraw()" aria-label="同步金币与次数" ${state.busy||state.syncing||spinning?'disabled':''}>↻</button></div></header>
    <nav class="gl-tabs" aria-label="抽奖机栏目">${[['machine','✦','抽奖机'],['rewards','◇','奖励图鉴'],['history','◷','我的记录']].map(([key,icon,label])=>`<button type="button" onclick="selectGoldView('${key}')" aria-current="${state.view===key?'page':'false'}" ${spinning?'disabled':''}><span aria-hidden="true">${icon}</span> ${label}</button>`).join('')}<button type="button" class="gl-rules-link" onclick="openGoldRules()">玩法说明 ⓘ</button></nav>
    <div class="gl-panel" ${state.view!=='machine'?'hidden':''}>
      <div class="gl-hero"><div class="gl-copy"><span class="gl-badge">每日 ${rules.daily_limit} 次 · 好运时刻</span><h3>下一份好运，<br>也许就属于你</h3><p>转动星光，开启你的金币惊喜。</p><div class="gl-max"><small>最高可获得</small><strong>${goldNumber(max)}</strong><span>金币大奖</span></div><button type="button" class="gl-text-button" onclick="selectGoldView('rewards')">查看全部奖励 <span aria-hidden="true">↗</span></button></div>
        <div class="gl-machine-stage ${spinning?'is-spinning':''}"><div class="gl-orbit" aria-hidden="true"></div><img class="gl-machine-art" src="${goldArt('machine')}" alt="紫金玻璃金币抽奖机"><img class="gl-floating-coin gl-coin-a" src="${goldArt('coin')}" alt=""><img class="gl-floating-coin gl-coin-b" src="${goldArt('capsule')}" alt=""><span class="gl-spark gl-spark-a" aria-hidden="true">✦</span><span class="gl-spark gl-spark-b" aria-hidden="true">✧</span>${spinning?'<button type="button" class="gl-skip" onclick="finishGoldReveal()">跳过动画 · 查看结果</button>':'<span class="gl-machine-caption">星霜幸运号 / GOLDEN FORTUNE</span>'}</div></div>
      <div class="gl-action-strip"><div class="gl-attempts"><small>今日剩余</small><strong>${remaining} <span>/ ${rules.daily_limit} 次</span></strong><div class="gl-pips" aria-hidden="true">${Array.from({length:Math.min(rules.daily_limit,10)},(_,i)=>`<i class="${i<remaining?'available':''}"></i>`).join('')}</div></div><div class="gl-reset"><small>距离次数刷新</small><b data-gold-countdown>--:--:--</b><small>北京时间 00:00</small></div>${goldDrawButton(state)}</div>
      <p class="gl-status" role="status">${esc(state.message || (spinning?'奖励已入账，正在揭晓…':Store.pendingAction?.body.action==='gold_draw'?'上次结果尚未确认，点击恢复继续查询。':'每次独立抽取 · 奖励自动到账'))}</p>
      <div class="gl-bottom"><section class="gl-recent"><header><h3>最近的好运</h3><button type="button" class="gl-text-button" onclick="selectGoldView('history')">全部记录 →</button></header>${goldHistoryContent(3)}</section><aside class="gl-tip"><span aria-hidden="true">✧</span><h3>一点幸运，刚刚好</h3><p>每次抽奖消耗 ${goldNumber(rules.cost)} 金币，奖励可能高于或低于费用。</p><small>点击奖励图标，可查看概率与本次净变化。</small></aside></div>
    </div>
    <section class="gl-panel" ${state.view!=='rewards'?'hidden':''}><div class="gl-section-heading"><h3>奖励图鉴</h3><p>${rules.prizes.length} 档金币奖励 · 点击查看详情</p></div><div class="gl-rewards">${rules.prizes.map((p,i)=>`<button type="button" class="gl-reward gl-tier-${Math.min(i,6)}" onclick="openGoldReward(${i})" title="${goldNumber(p.gold)} 金币 · 概率 ${p.weight}% · 净变化 ${goldSigned(p.gold-goldDrawNetCost(rules))}" aria-label="${goldNumber(p.gold)} 金币，概率 ${p.weight}%，查看详情"><img src="${goldRewardArt(p.gold)}" alt="" loading="lazy"><strong>${goldNumber(p.gold)}</strong><small>${p.weight}%</small>${p.gold===max?'<span class="gl-jackpot">最高奖励</span>':''}</button>`).join('')}</div><details class="gl-rules"><summary>完整概率与抽奖规则</summary>${goldRulesContent()}</details></section>
    <section class="gl-panel" ${state.view!=='history'?'hidden':''}><div class="gl-section-heading"><h3>我的记录 <small>${history.length} / 30</small></h3><p>最近 30 次 · 显示奖励金额与扣除费用后的净变化</p></div>${goldHistoryContent(30)}</section>
  </section>`;
  if (goldViewActive(state)) {
    state.clock=window.setInterval(updateGoldClock,1000);
    updateGoldClock();
  }
}
function selectGoldView(view) {
  const state=currentGoldLottery();
  if (!['machine','rewards','history'].includes(view) || state.phase==='spinning' || !goldViewActive(state)) return;
  state.view=view; renderGoldDraw(state.body);
  state.body.querySelector(`.gl-tabs button[aria-current="page"]`)?.focus({preventScroll:true});
}
function updateGoldClock() {
  const state=goldLottery;
  if (!state || !goldViewActive(state)) { stopGoldDrawView(); return; }
  const now=Store.serverNow?.();
  if (!Number.isFinite(now)) return;
  const seconds=Math.max(0,Math.ceil((86400000-((now+8*3600000)%86400000))/1000));
  const label=state.body.querySelector('[data-gold-countdown]');
  if (label) label.textContent=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  if (goldToday()!==SAVE.daily?.date && state.refreshDay!==goldToday() && !state.busy && !state.syncing && state.phase!=='spinning') {
    state.refreshDay=goldToday(); void syncGoldDraw();
  }
}
async function syncGoldDraw() {
  if (!Store.ready()) return;
  const state=currentGoldLottery();
  if (state.busy || state.syncing || state.phase==='spinning') return;
  state.syncing=true; state.message=''; state.refreshDay=goldToday();
  if (goldViewActive(state)) renderGoldDraw(state.body);
  try {
    const ok=await Store.refresh();
    if (!ok || goldToday()!==SAVE.daily?.date) state.message='同步暂未完成，请稍后点击刷新重试。';
  } catch (_) { state.message='同步失败，请稍后点击刷新重试。'; }
  finally {
    state.syncing=false;
    if (goldViewActive(state)) { renderGacha(); renderTopbar(); }
  }
}
async function drawGold() {
  if (!Store.ready()) return;
  const state=currentGoldLottery(), rules=Store.profile?.gold_draw;
  if (!rules || state.busy || state.syncing || state.phase==='spinning') return;
  const pending=Store.pendingAction?.body.action==='gold_draw';
  if (Store.pendingAction && !pending) { if(typeof showPendingAction==='function') showPendingAction('请先确认上一操作的结果'); return; }
  if (!pending && goldToday()!==SAVE.daily?.date) { await syncGoldDraw(); return; }
  if (!pending && (!goldRemaining() || SAVE.gold<rules.cost)) return;
  const visit=state.visit;
  state.busy=true; state.phase='submitting'; state.message='';
  if (goldViewActive(state)) renderGoldDraw(state.body);
  try {
    const result=pending ? await Store.retryPendingAction() : await Store.mutate('gold_draw',{choice:SAVE.daily.date,count:(SAVE.daily.gold_draws||0)+1,item_id:rules.version});
    if (state.epoch!==Store.sessionEpoch || state.owner!==Store.authUserId || !Store.ready()) return;
    const receipt=result?.gold_draw;
    state.busy=false; state.phase='idle';
    if (receipt && ['prize','net','cost','balance','ordinal'].every(k=>Number.isSafeInteger(receipt[k]))) {
      state.receipt=receipt;
      if (visit!==state.visit || !goldViewActive(state)) return;
      state.phase='spinning'; state.view='machine'; renderGacha(); renderTopbar();
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.hidden) finishGoldReveal();
      else state.timer=window.setTimeout(finishGoldReveal,1800);
    } else {
      state.message=Store.pendingAction?.body.action==='gold_draw'?'结果尚未确认，请恢复上次抽奖结果。':result?'结果已处理，请查看抽奖记录。':'抽奖未完成，请检查余额、次数或稍后重试。';
    }
  } catch (_) { state.message='连接暂时中断，请重试查询抽奖结果。'; }
  finally {
    state.busy=false;
    if (state.phase==='submitting') state.phase='idle';
    if (state.phase!=='spinning' && goldViewActive(state)) renderGacha();
  }
}
function finishGoldReveal() {
  const state=goldLottery;
  if (!state || state.phase!=='spinning') return;
  window.clearTimeout(state.timer); state.timer=null; state.phase='idle';
  if (!goldViewActive(state)) return;
  state.message='奖励已到账，可在「我的记录」中再次查看。';
  renderGoldDraw(state.body); openGoldResult(state.receipt);
}
function closeGoldDialog(restore=true) {
  const dialog=document.getElementById('gold-lottery-dialog');
  if (!dialog) return;
  const previous=dialog._goldPrevious;
  dialog.remove();
  if (restore) (previous?.isConnected?previous:goldLottery?.body?.querySelector('[data-gold-draw]'))?.focus({preventScroll:true});
}
function showGoldDialog(title, content) {
  closeGoldDialog(false);
  const dialog=document.createElement('dialog'); dialog.id='gold-lottery-dialog'; dialog.className='gl-dialog';
  dialog.setAttribute('aria-labelledby','gold-dialog-title'); dialog._goldPrevious=document.activeElement;
  dialog.innerHTML=`<button type="button" class="gl-dialog-close" onclick="closeGoldDialog()" aria-label="关闭">×</button><h2 id="gold-dialog-title">${title}</h2>${content}`;
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeGoldDialog();});
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeGoldDialog();}});
  document.body.append(dialog); dialog.showModal();
}
function openGoldRules() { if(Store.profile?.gold_draw) showGoldDialog('玩法说明',`<div class="gl-rules">${goldRulesContent()}</div>`); }
function openGoldReward(index) {
  const rules=Store.profile?.gold_draw,p=rules?.prizes[index]; if(!p)return;
  showGoldDialog('奖励详情',`<img class="gl-result-art" src="${goldRewardArt(p.gold)}" alt=""><strong class="gl-result-amount">${goldNumber(p.gold)} <small>金币</small></strong><dl class="gl-receipt"><div><dt>抽中概率</dt><dd>${p.weight}%</dd></div><div><dt>每次费用</dt><dd>${goldNumber(rules.cost)}</dd></div><div><dt>本次净变化</dt><dd class="${p.gold>=goldDrawNetCost(rules)?'gl-positive':'gl-negative'}">${goldSigned(p.gold-goldDrawNetCost(rules))}</dd></div></dl><p class="gl-dialog-note">奖励随机抽取，图鉴展示不代表已获得。</p>`);
}
function openGoldResult(receipt) {
  if (!receipt) return;
  const canDraw=goldRemaining()>0 && SAVE.gold>=Store.profile.gold_draw.cost;
  showGoldDialog('金币奖励已到账',`<img class="gl-result-art" src="${goldRewardArt(receipt.prize)}" alt=""><strong class="gl-result-amount">${goldNumber(receipt.prize)} <small>金币</small></strong><dl class="gl-receipt"><div><dt>本次费用</dt><dd>${goldNumber(receipt.cost)}</dd></div>${receipt.rebate ? `<div><dt>消耗有礼</dt><dd>+${goldNumber(receipt.rebate)}</dd></div>` : ''}<div><dt>本次净变化</dt><dd class="${receipt.net>=0?'gl-positive':'gl-negative'}">${goldSigned(receipt.net)}</dd></div><div><dt>结算后余额</dt><dd>${goldNumber(receipt.balance)}</dd></div><div><dt>今日剩余</dt><dd>${goldRemaining()} 次</dd></div></dl><p class="gl-dialog-note">${esc(receipt.day)} · 第 ${receipt.ordinal} 次 · 无需领取</p><div class="gl-dialog-actions"><button type="button" class="gl-secondary" onclick="closeGoldDialog()">收下好运</button><button type="button" class="gl-draw" onclick="closeGoldDialog();drawGold()" ${canDraw?'':'disabled'}>${canDraw?'再抽一次':goldRemaining()===0?'明天再来':'金币不足'}${canDraw?`<small>${goldNumber(Store.profile.gold_draw.cost)} 金币</small>`:''}</button></div>`);
}
document.addEventListener('keydown',event=>{if(event.key==='Escape' && goldLottery?.phase==='spinning')finishGoldReveal();});
document.addEventListener('visibilitychange',()=>{if(document.hidden && goldLottery?.phase==='spinning')finishGoldReveal();});
window.addEventListener('pagehide',stopGoldDrawView);
