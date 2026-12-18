/* The server owns registration, brackets, HP, reports and island accrual. */
const guildWarUI={epoch:-1,request:0,reportRequest:0,view:null,draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,timer:null,clock:null,read:null,failures:0,section:'entry',picker:null,activeSlot:0,benchRarity:'ALL',drag:null,pages:{history:1,board:1,matches:1}};
function stopGuildWarUpdates(){clearTimeout(guildWarUI.timer);clearTimeout(guildWarUI.clock);guildWarUI.request++;guildWarUI.reportRequest++;}
let guildWarReplayContext=null,guildWarReplayRequest=0;
function cancelGuildWarReplay(){guildWarReplayRequest++;guildWarReplayContext=null;}
function setGuildWarReplayContext(context){guildWarReplayContext=context;}
function guildWarCardStatsMarkup(rows){
  if(!rows?.length)return '';
  return `<ul class="guildwar-card-stats">${rows.map(r=>`<li><b>${esc(r.name||GIRLS.find(g=>g.id===r.girl_id)?.name||r.girl_id)}</b><p>有效伤害 ${r.damage||0} · 实际治疗 ${r.healing||0} · 提供护盾 ${r.shielding||0}</p><p>生命受伤 ${r.taken||0} · 护盾吸收 ${r.absorbed||0} · 怒气技能 ${r.casts||0} 次</p></li>`).join('')}</ul>`;
}
function guildWarReplayStatsMarkup(receipt){
  if(!receipt.guildwar?.cards)return '';
  return `<details><summary>双方逐角色战斗统计</summary>${receipt.guildwar.cards.map((rows,n)=>`<h4>${n?'右方':'左方'}</h4>${guildWarCardStatsMarkup(rows)}${receipt.guildwar.unattributed?.[n]?`<p>无法归属具体角色的持续伤害：${receipt.guildwar.unattributed[n]}</p>`:''}`).join('')}<p>有效伤害含护盾吸收，治疗只计实际恢复；自身代价不计伤害，保命生命重设不计治疗。</p></details>`;
}
function guildWarWaitingMarkup(report){
  if(!report.waiting?.length)return '';
  return `<details><summary>按波查看等待队伍</summary>${report.waiting.map(w=>`<p>第 ${w.wave} 波：${['left','right'].map((key,n)=>`${n?'右方':'左方'} ${(w[key]||[]).map(id=>esc(report.stats?.[n]?.roster.find(m=>m.id===id)?.name||id)).join('、')||'无等待成员'}`).join('；')}</p>`).join('')}<p>等待成员保持已有生命，不自动回血。</p></details>`;
}
async function playGuildWarReplay(cursor,automatic,token=++guildWarReplayRequest){
  const epoch=Store.sessionEpoch,origin=document.body.dataset.page;
  try{
    const {edition,round,slot,wave,pair}=cursor;
    const receipt=await Store.api(`${SITE.ep.guildwarReplay}?edition=${encodeURIComponent(edition)}&round=${round}&slot=${slot}&wave=${wave}&pair=${pair}`,'GET');
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!==origin)return;
    document.querySelectorAll('#guildwar-body dialog[open]').forEach(dialog=>dialog.close());
    const context={cursor,automatic,token,epoch};
    return showActivityBattle(receipt,`guildwar-${edition}-${round}-${slot}-${wave}-${pair}`,context);
  }catch(e){
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!==origin)return;
    if(automatic&&origin==='page-battle'){
      showModal(`<h3>连续回放暂时中断</h3><p>${esc(e.message)}</p><button class="fleet-button" onclick="retryGuildWarSequence()">重试下一场</button><button class="fleet-button" onclick="leaveActivityReplay()">返回玩法</button>`);
    }else toast(e.message);
  }
}
async function startGuildWarSequence(){
  const r=guildWarUI.report;if(!r||r.match.status!=='played')return;
  const token=++guildWarReplayRequest,epoch=Store.sessionEpoch,match={...r.match};
  try{
    const first=await Store.api(`${SITE.ep.guildwarReport}?edition=${encodeURIComponent(match.edition)}&round=${match.round}&slot=${match.slot}&page=1`,'GET');
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!=='page-guildwar'||guildWarUI.report?.match!==r.match)return;
    const b=first.bouts[0];if(!b)return toast('本场没有已保存的成员战报');
    return playGuildWarReplay({edition:match.edition,round:match.round,slot:match.slot,wave:b.wave,pair:b.pair},true,token);
  }catch(e){if(epoch===Store.sessionEpoch&&token===guildWarReplayRequest)toast(e.message);}
}
function finishGuildWarSequence(battle){
  const c=guildWarReplayContext,next=battle.activityBattle?.guildwar?.next;
  if(battle.activityBattle?.mode!=='guildwar'||!c?.automatic||c.epoch!==Store.sessionEpoch||c.token!==guildWarReplayRequest||!next)return false;
  if(battle.guildWarAdvancing)return true;
  battle.guildWarAdvancing=true;
  c.pending={...c.cursor,...next};
  showModal('<p role="status">正在读取下一场原始战报…</p><button class="fleet-button" onclick="leaveActivityReplay()">停止连续回放</button>');
  // Let the current playback finish cleanup before installing the next battle.
  setTimeout(()=>retryGuildWarSequence(),0);
  return true;
}
function retryGuildWarSequence(){
  const c=guildWarReplayContext;
  if(!c?.pending||c.epoch!==Store.sessionEpoch||c.token!==guildWarReplayRequest||document.body.dataset.page!=='page-battle')return;
  if(c.loading)return c.loading;
  closeModal(true);
  c.loading=playGuildWarReplay(c.pending,true,c.token).finally(()=>{c.loading=null;});
  return c.loading;
}
function guildWarPager(kind,page){if(!page||page.total<=page.size)return '';const n=page.number,pages=Math.max(1,Math.ceil(page.total/page.size));return `<nav class="fleet-actions" aria-label="${{history:'历届记录',matches:'比赛列表',board:'排行榜',report:'成员战报'}[kind]}分页"><button class="fleet-button" data-gw-page="${kind}" data-gw-number="${n-1}" ${n<=1?'disabled':''}>上一页</button><span>第 ${n} / ${pages} 页 · 共 ${page.total} 条</span><button class="fleet-button" data-gw-page="${kind}" data-gw-number="${n+1}" ${page.more?'':'disabled'}>下一页</button></nav>`;}
function guildWarQueryString(){const fields=[];if(guildWarUI.edition)fields.push('edition='+encodeURIComponent(guildWarUI.edition));for(const [key,n] of Object.entries(guildWarUI.pages))if(n>1)fields.push(key+'_page='+n);if(guildWarUI.filter!=='all')fields.push('filter='+guildWarUI.filter);return fields.length?'?'+fields.join('&'):'';}
function guildWarHealthMarkup(rows){return (rows||[]).map(h=>`${esc(GIRLS.find(g=>g.id===h.girl_id)?.name||h.girl_id)} ${h.hp}/${h.max_hp}${h.hp===0?'（阵亡）':''}`).join(' · ');}
function guildWarStatsMarkup(r){if(!r.stats?.length)return '';return `<div class="guildwar-stats">${r.stats.map((s,n)=>`<section><h5>${esc(n?r.match.right_name:r.match.left_name)}</h5><p>初始 ${s.members} 人 · 可继续参战 ${s.active} · 阵亡 ${s.fallen} · 超时淘汰 ${s.eliminated}</p><p>实际剩余生命 ${s.health_complete===false?'部分早期记录缺失':`${s.hp}/${s.max_hp}`} · 有效伤害 ${s.damage}</p><details><summary>锁定成员与当前状态</summary><ul>${s.roster.map(m=>`<li><b>${esc(m.name)}</b> · ${esc(m.out||'可继续参战')}<p>${(m.squad||[]).map(id=>esc(GIRLS.find(g=>g.id===id)?.name||id)).join('、')}</p><small>${guildWarHealthMarkup(m.health)||'尚无已保存的生命记录'}</small><p>${m.last_wave?'最近出战：第 '+m.last_wave+' 波':'尚无出战记录'}</p>${m.combat_complete===false?'<p>早期角色统计不完整，仅显示已记录部分</p>':''}${guildWarCardStatsMarkup(m.combat)}</li>`).join('')}</ul></details></section>`).join('')}</div>`;}
function guildWarTime(ms){return new Date(ms).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});}
function guildWarIcon(cell){return `<span class="competition-icon" data-competition-icon="${cell}" aria-hidden="true"></span>`;}
function guildWarResource(id){return Store.profile?.items?.items?.[id]?.name||({gold:'金币',gem_xp_1:'初级宝石强化石',chip_xp_1:'初级芯片强化石',curio_xp_1:'初级奇物强化石'})[id]||id;}
function guildWarCurrent(v=guildWarUI.view){return !!v&&guildWarUI.next===v.next.id&&guildWarUI.version===(v.me?.version||0);}
function guildWarEditable(v=guildWarUI.view){return !!v&&v.can_edit&&Store.serverNow()<v.next.start_at&&guildWarCurrent(v)&&guildWarUI.epoch===Store.sessionEpoch;}
function guildWarLegal(){const ids=guildWarUI.draft.filter(Boolean);return ids.length>0&&ids.length<=6&&ids.every(id=>SAVE.girls[id]?.star>0)&&new Set(ids).size===ids.length;}
function resetGuildWarDraft(v){guildWarUI.draft=Array.from({length:6},(_,i)=>(v.me?.squad||SAVE.squad)[i]||'');guildWarUI.version=v.me?.version||0;guildWarUI.next=v.next.id;guildWarUI.dirty=false;}
function guildWarMatchKey(m){return `${m.round},${m.slot}`;}
function guildWarMatchVisible(m,v){const code=guildWarUI.filter==='mine'?v.my_guild_code:guildWarUI.filter==='guild'?v.guild?.code:null;return guildWarUI.filter==='all'||!!code&&(m.left_code===code||m.right_code===code);}
function guildWarCanReport(m,v){return ['played','bye'].includes(m.status)||[v.my_guild_code,v.guild?.code].filter(Boolean).some(code=>code===m.left_code||code===m.right_code);}
function guildWarHeading(kicker,title,extra=''){return `<header class="g-panel-heading"><div><span class="g-overline">${kicker}</span><h3>${title}</h3></div>${extra}</header>`;}
function guildWarStars(id) {
  const stars = SAVE.girls[id]?.star;
  return Number.isInteger(stars) && stars > 0 ? `${stars} 星` : '';
}
function guildWarCharacter(id,i,editable=false){const g=GIRLS.find(g=>g.id===id);return `<${editable?'button type="button"':'div'} class="war-character" ${editable && typeof trainingFrame === "function" ? trainingFrame(SAVE.girls[id]) : ""} ${editable?`data-gw-edit="${i}" data-gw-slot="${i}" draggable="${!!id}" ${guildWarEditable()&&!guildWarUI.busy?'':'disabled'}`:''}><span class="war-position">${i<3?'前排':'后排'} ${i%3+1}</span>${g?.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:'<span class="war-empty-slot">＋</span>'}<strong>${esc(g?.name||'空位待命')}</strong><small>${g?`${esc(g.rarity||'')}${editable ? ' '+guildWarStars(id) : ''}`:'选择伙伴'}</small></${editable?'button':'div'}>`;}
function guildWarMatchesMarkup(matches, v) {
  const code = v.my_guild_code || v.guild?.code;
  return matches.filter(m => m.left_code || m.right_code).map(m => {
    const own = code && (m.left_code === code || m.right_code === code);
    const done = m.status === "played";
    const lost = done && own && m.winner !== code;
    const outcome = m.status === "bye" ? "轮空" : done ? (own ? (lost ? "惜败" : "胜出") : "已完赛") : "激战中";
    return `
      <article class="war-match-card ${lost ? "is-loss" : done && own ? "is-win" : ""}">
        <div class="war-match-main">
          <div class="war-match-meta">
            <span class="sf-kicker">ROUND ${m.round} · 争夺 ${m.low}–${m.high} 名</span>
            <span class="war-outcome-pill ${lost ? "is-loss" : done ? "is-win" : ""}">${outcome}</span>
          </div>
          <div class="war-match-vs">
            <strong class="${m.winner === m.left_code ? "is-winner" : ""}">${esc(m.left_name || "轮空")}</strong>
            <span class="vs-emblem">VS</span>
            <strong class="${m.winner === m.right_code ? "is-winner" : ""}">${esc(m.right_name || "轮空")}</strong>
          </div>
          <p class="sf-desc">${m.status === "bye" ? "轮空自动晋级，不计入真实胜场" : done ? `${esc(m.decision)} · 胜方：${esc(m.winner === m.left_code ? m.left_name : m.right_name)}` : `第 ${(m.wave || 0) + 1} 波舰队接力准备中`}</p>
        </div>
        <button type="button" class="sf-btn sf-btn-cyan" data-gw-report="${guildWarMatchKey(m)}" ${guildWarCanReport(m, v) ? "" : "disabled"}>查看战报 →</button>
      </article>
    `;
  }).join("") || `
    <div class="war-empty-stage">
      <p>当前处于报名备战阶段，尚无已开赛的对战记录。</p>
    </div>
  `;
}
function guildWarWalletMarkup() {
  const resources = ["gold", "gem_xp_1", "chip_xp_1", "curio_xp_1"];
  return `
    <section class="sf-card war-wallet-bar">
      <div class="war-wallet-title">
        <span class="sf-kicker">PERSONAL INVENTORY</span>
        <h4>我的群岛物资库存</h4>
      </div>
      <div class="war-wallet-items">
        ${resources.map(id => {
          const count = id === "gold" ? (SAVE.gold || 0) : (SAVE.mats?.[id] || 0);
          return `
            <div class="war-wallet-chip">
              ${fleetPrizeIcon(id)}
              <div>
                <small>${esc(guildWarResource(id))}</small>
                <b>${fleetNumber(count)}</b>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </section>
  `;
}
function guildWarDailyProduction(island,id){
  return (island.hourly?.[id]||0)*island.numerator/island.denominator*86400/(island.period_seconds||3600)/(island.rank_scale||1);
}
function guildWarIslandCard(island,id,index,key){
  const name=({gold:'鎏金矿岛',gem_xp_1:'星晶宝石岛',chip_xp_1:'机巧芯片岛',curio_xp_1:'秘藏奇物岛'})[id]||guildWarResource(id);
  const amount=island?.available?.[id]||0,panel=`war-island-detail-${key}-${index}`,cell=({gold:0,gem_xp_1:1,chip_xp_1:4,curio_xp_1:5})[id]??2;
  const resource=typeof itemIcon==='function'?itemIcon(id):guildWarIcon(5);
  return `<article class="war-island resource-island"><button type="button" class="resource-island-focus" data-gw-island aria-expanded="false" aria-controls="${panel}" aria-label="${esc(name)}，查看${esc(guildWarResource(id))}产出"><span class="resource-island-art" data-island-cell="${cell}" aria-hidden="true"></span><span class="resource-island-stock">${resource}<b>${island?amount.toLocaleString():'—'}</b></span></button><div class="war-island-info resource-island-detail" id="${panel}"><h3>${esc(name)}</h3><p>${esc(guildWarResource(id))}</p><span class="war-rate">${island?`${guildWarDailyProduction(island,id).toLocaleString('zh-CN',{maximumFractionDigits:2})} / 日`:'等待参赛权益'}</span><small>${island&&Store.serverNow()>=island.end_at?'已到期 · 未领收益保留':'随时间累计 · 点击领取'}</small><button class="g-button" ${island?`data-gw-claim="${esc(island.edition)}" data-gw-resource="${esc(id)}" data-gw-version="${island.version}"`:''} ${guildWarUI.busy||!amount?'disabled':''}>领取 ${amount.toLocaleString()}</button></div></article>`;
}
function guildWarIslandsMarkup(v) {
  const resMeta = {
    gold: { title: "星金矿脉岛", tone: "gold" },
    gem_xp_1: { title: "晶辉宝石岛", tone: "cyan" },
    chip_xp_1: { title: "星核芯片岛", tone: "violet" },
    curio_xp_1: {title:"秘藏奇物岛",tone:"violet"}
  };

  if (!v.islands?.length) {
    return `
      <section class="sf-card island-empty-hero">
        <div class="island-empty-left">
          <span class="sf-kicker">STARFROST ARCHIPELAGO</span>
          <h3>浮空资源群岛静候凯旋</h3>
          <p>每周一 20:00 开战并决出最终名次后，所有锁定参赛的船员将按公会名次赢得 168 小时独立资源岛收益（最高 ×3.00 倍率）。</p>
        </div>
      </section>
      <div class="floating-islands-grid">
        ${["gold", "gem_xp_1", "chip_xp_1", "curio_xp_1"].map(id => `
          <article class="sf-card crystal-island-card tone-${resMeta[id].tone} is-dormant">
            <div class="island-levitate-stage">
              <img class="island-crystal-base" src="assets/guild-v2/icon-island-crystal.webp" alt="">
              <span class="island-orbit-item">${fleetPrizeIcon(id)}</span>
            </div>
            <h4>${resMeta[id].title}</h4>
            <span class="sf-muted-pill">等待本届排位结算解锁</span>
            <div class="island-yield-box"><small>当前待收取</small><strong>—</strong></div>
            <button type="button" class="sf-btn sf-btn-muted sf-btn-full" disabled>尚未解锁收益</button>
          </article>
        `).join("")}
      </div>
    `;
  }

  return v.islands.map(i => {
    const expired = Store.serverNow() >= i.end_at;
    const mult = (i.numerator / i.denominator / (i.rank_scale || 1)).toFixed(4);
    const hasAny = Object.values(i.available || {}).some(n => n > 0);
    return `
      <section class="sf-card island-harvest-banner">
        <div>
          <span class="sf-kicker">${esc(i.edition)} 届 · ${esc(i.guild_name)} · 荣耀第 ${i.rank} 名</span>
          <h3>${expired ? "这段航程的收获仍为你保留" : "冠军浮空群岛 · 持续产出中"}</h3>
          <p>权益倍率 <b class="gold-text">×${mult}</b> · 有效期至 ${guildWarTime(i.end_at)} · 每名参赛船员独立额度，频繁领取不损小数。</p>
        </div>
        <button type="button" class="sf-btn sf-btn-gold sf-btn-lg" data-gw-claim="${esc(i.edition)}" data-gw-version="${i.version}" ${guildWarUI.busy || !hasAny ? "disabled" : ""}>
          ${hasAny ? "✦ 一键收取全部群岛收益" : "✓ 收益已全部入库"}
        </button>
      </section>

      <div class="floating-islands-grid">
        ${Object.entries(i.hourly).map(([id, base]) => {
          const info = resMeta[id] || { title: guildWarResource(id) + "岛", tone: "cyan" };
          const avail = i.available[id] || 0;
          const rate = guildWarDailyProduction(i,id).toLocaleString("zh-CN",{maximumFractionDigits:2});
          return `
            <article class="sf-card crystal-island-card tone-${info.tone} ${avail > 0 ? "is-ready" : ""}">
              <div class="island-levitate-stage">
                <img class="island-crystal-base" src="assets/guild-v2/icon-island-crystal.webp" alt="">
                <span class="island-orbit-item">${fleetPrizeIcon(id)}</span>
              </div>
              <h4>${info.title}</h4>
              <span class="island-rate-pill">+${rate} ${esc(guildWarResource(id))} / 日</span>
              <div class="island-yield-box">
                <small>${expired ? "到期待收取" : "当前可收取"}</small>
                <strong>${fleetNumber(avail)}</strong>
                <span>${esc(guildWarResource(id))}</span>
              </div>
              <button type="button"
                class="sf-btn ${avail > 0 ? "sf-btn-gold" : "sf-btn-muted"} sf-btn-full"
                data-gw-claim="${esc(i.edition)}"
                data-gw-resource="${esc(id)}"
                data-gw-version="${i.version}"
                ${guildWarUI.busy || !avail ? "disabled" : ""}>
                ${avail > 0 ? `收取 ${esc(guildWarResource(id))}` : "已收妥"}
              </button>
            </article>
          `;
        }).join("")}
      </div>
    `;
  }).join("");
}

function guildWarHeaderMarkup(){
  const num=n=>Number(n||0).toLocaleString('zh-CN');
  return `<header class="competition-guild-topbar"><button class="guild-brand" data-nav="page-home" aria-label="返回主页"><span class="ui-art g-icon" data-art="compass-map" aria-hidden="true"></span><span>星霜少女</span></button><div class="guild-resources"><span>船长 <b>${SAVE.captain?.level?'Lv.'+SAVE.captain.level:'—'}</b></span><span>体力 <b>${num(SAVE.stamina)}<small>/${num(SAVE.staminaMax)}</small></b></span><span>金币 <b>${num(SAVE.gold)}</b></span><span>代币 <b>${num(SAVE.token)}</b></span></div><button class="guild-home-link" data-nav="page-home">返回主页 ↗</button></header>`;
}
function guildWarMarkup(v) {
  const edit = guildWarEditable(v);
  const busy = guildWarUI.busy;
  const me = v.me;
  const tab = guildWarUI.section || "entry";
  const rank = v.board.find(r => r.code === (v.my_guild_code || v.guild?.code));
  const island = v.islands[0];
  const status = v.edition?.status || "open";
  const phaseLabel = ({ open: "报名备战中", active: "全名次排名赛进行中", settled: "本届已结算 · 群岛丰收" })[status] || "报名备战中";
  const ownMatches = v.matches.filter(m => [v.my_guild_code, v.guild?.code].filter(Boolean).some(code => m.left_code === code || m.right_code === code));
  const islandReadyCount = (v.islands || []).reduce((sum, i) => sum + Object.values(i.available || {}).filter(n => n > 0).length, 0);

  const warSubTabs = [
    { key: "entry", label: "战备编队", badge: 0 },
    { key: "ranking", label: "赛程与排名", badge: v.board.length ? 0 : 0 },
    { key: "reports", label: "对战战报", badge: v.matches.length },
    { key: "islands", label: "星晶资源群岛", badge: islandReadyCount }
  ];

  const activeStep = status === "active" ? 2 : status === "settled" ? 3 : 0;

  return `
    <div class="harbor-canvas guildwar-canvas">
      <section class="hero-stage war-hero-stage" style="--hero-art:url('${esc(new window.URL('assets/guild-v2/banner-guildwar.webp', document.baseURI).href)}')">
        <div class="hero-overlay"></div>
        <div class="war-hero-inner">
          <div class="war-hero-top">
            <div>
              <div class="war-phase-row">
                <span class="sf-kicker">STARFROST ARCHIPELAGO CONQUEST</span>
                <span class="war-phase-badge phase-${esc(status)}">${phaseLabel}</span>
              </div>
              <h1>群岛公会战 · 星海争霸</h1>
              <p class="war-hero-sub">每周一 20:00（北京时间）锁定阵容并自动开战，六人小队同场残血接力，角逐全服唯一名次与 168 小时浮空岛收益。</p>
            </div>
            <div class="war-hero-right">
              <div class="war-countdown-box">
                <small>下届开战锁定</small>
                <strong>${guildWarTime(v.next.start_at)}</strong>
                <span data-gw-countdown>计算倒计时中…</span>
              </div>
              <div class="war-hero-btns">
                <button type="button" class="sf-btn sf-btn-ghost" data-gw-rules>航行规则 ↗</button>
              </div>
            </div>
          </div>

          <div class="war-journey-rail" aria-label="公会战流程">
            ${[
              ["01", "成员备战", "独立配置六人队"],
              ["02", "周一锁定", "20:00 自动出航"],
              ["03", "全名次排名", "同场残血接力"],
              ["04", "共享群岛", "168 小时资源岛"]
            ].map(([n, title, sub], i) => `
              <div class="journey-step ${i === activeStep ? "is-active" : i < activeStep ? "is-passed" : ""}">
                <span>${n}</span>
                <div><b>${title}</b><small>${sub}</small></div>
              </div>
            `).join("")}
          </div>

          <div class="war-hero-kpis">
            <div><small>下届已集结</small><b>${v.entries.length} / ${v.guild?.member_limit || "—"} 队</b></div>
            <div><small>我的备战态</small><b>${!v.guild ? "未入港" : me?.status === "open" ? "✓ 已报名就绪" : "待报名"}</b></div>
            <div><small>本届战绩名次</small><b>${rank?.rank ? `第 ${rank.rank} 名 (${rank.wins}胜${rank.losses}负)` : "待开战"}</b></div>
            <div><small>资源岛倍率</small><b>${island ? `×${(island.numerator / island.denominator / (island.rank_scale || 1)).toFixed(2)}` : "最高 ×3.00"}</b></div>
          </div>
        </div>
      </section>

      <div class="war-subtab-bar" role="tablist" aria-label="公会战栏目">
        ${warSubTabs.map(t => `
          <button type="button" role="tab" id="gw-tab-${t.key}" class="war-subtab-btn" data-gw-section="${t.key}" aria-controls="gw-panel-${t.key}" aria-selected="${tab === t.key}" tabindex="${tab === t.key ? 0 : -1}">
            <span>${t.label}</span>
            ${t.badge > 0 ? `<em>${t.badge}</em>` : ""}
          </button>
        `).join("")}
      </div>

      ${guildWarPeriodMarkup(v,tab)}
      <!-- 子页 1：战备编队 -->
      <section class="war-panel" id="gw-panel-entry" role="tabpanel" ${tab === "entry" ? "" : "hidden"}>
        <div class="war-prep-layout">
          <div class="war-prep-main">
            <section class="sf-card war-formation-card">
              <header class="sf-card-head">
                <div>
                  <span class="sf-kicker">INDEPENDENT 6-HERO SQUAD</span>
                  <h3>我的公会战六人阵型</h3>
                </div>
                <div class="formation-head-actions">
                  <span class="sf-status-pill ${me?.status === "open" ? "is-done" : "is-ready"}">${me?.status === "open" ? "✓ 已报名" : "尚未报名"}</span>
                  <button type="button" class="sf-btn sf-btn-ghost is-sm" data-gw-sync-main ${edit && !busy ? "" : "disabled"}>同步主队</button>
                </div>
              </header>

              <div class="war-six-grid">
                ${guildWarUI.draft.map((id, i) => guildWarFormationSlot(id, i, true)).join("")}
              </div>

              ${guildWarBenchMarkup()}

              <footer class="formation-save-bar">
                <div class="formation-status-text" role="status">
                  ${busy
                    ? "正在提交编队…"
                    : guildWarUI.dirty
                      ? (!guildWarCurrent(v) ? "服务器版本或届次已更新，草稿已保留。请还原已保存阵容后重新调整。" : "● 阵容有未保存修改，点击「保存并报名」生效")
                      : me?.status === "open"
                        ? `已部署 ${guildWarUI.draft.filter(Boolean).length} / 6 名角色 · 独立公会战配置`
                        : "一人一队，最多六人 · 至少部署 1 名角色即可报名"}
                </div>
                <div class="formation-save-btns">
                  ${guildWarUI.dirty ? `<button type="button" class="sf-btn sf-btn-ghost" data-gw-reload ${busy ? "disabled" : ""}>还原已保存</button>` : ""}
                  ${me?.status === "open" ? `<button type="button" class="sf-btn sf-btn-danger-ghost" data-gw-cancel ${edit && !busy ? "" : "disabled"}>取消报名</button>` : ""}
                  <button type="button" class="sf-btn sf-btn-gold" data-gw-save ${edit && !busy && guildWarLegal() ? "" : "disabled"}>
                    ${guildWarUI.dirty ? "✦ 保存最新阵容" : me?.status === "open" ? "✓ 更新并保持报名" : "✦ 保存并报名参战"}
                  </button>
                </div>
              </footer>
            </section>
          </div>

          <aside class="war-prep-side">
            <section class="sf-card war-crew-assembled">
              <header class="sf-card-head">
                <div>
                  <span class="sf-kicker">READY FLEET</span>
                  <h3>已集结伙伴 (${v.entries.length})</h3>
                </div>
                <span class="sf-muted-pill">离线自动出战</span>
              </header>
              <div class="assembled-list">
                ${v.entries.map((e, n) => {
                  const squadChars = (e.squad || []).map(id => GIRLS.find(g => g.id === id)).filter(Boolean);
                  return `
                    <div class="assembled-row">
                      <div class="crew-avatar-ring is-online">
                        <img src="${esc(squadChars[0]?.img || fleetMemberAvatar(e))}" alt="">
                      </div>
                      <div class="assembled-info">
                        <div class="assembled-name-line">
                          <strong>${esc(e.name)}</strong>
                          ${e.power ? `<small>战力 ${fleetNumber(e.power)}</small>` : ""}
                        </div>
                        <div class="mini-squad-strip">
                          ${squadChars.slice(0, 6).map(ch => `<img src="${esc(ch.img)}" alt="${esc(ch.name)}" title="${esc(ch.name)}">`).join("")}
                        </div>
                      </div>
                      <button type="button" class="sf-btn sf-btn-ghost is-xs" data-gw-roster="${n}">阵容</button>
                    </div>
                  `;
                }).join("") || `<p class="sf-empty-note">暂无报名船员，率先完成编队点亮集结信号吧！</p>`}
              </div>
            </section>

            <section class="sf-card war-honor-card">
              <span class="sf-kicker">WEEKLY HONOR</span>
              <h3>${status === "settled" ? "本届荣耀战绩" : "本届征程概览"}</h3>
              <div class="honor-medal-display">
                ${rank?.rank
                  ? `<span class="honor-rank-num">第 <b>${rank.rank}</b> 名</span><small>${rank.wins} 胜 · ${rank.losses} 负 · ${rank.byes} 轮空</small>`
                  : `<span class="honor-rank-pending">⚑ 蓄势待发</span><small>开战后在此展示全服排位与群岛倍率</small>`}
              </div>
              <div class="honor-quick-btns">
                <button type="button" class="sf-btn sf-btn-cyan sf-btn-full" data-gw-section="ranking">查看赛程与排名 →</button>
                <button type="button" class="sf-btn sf-btn-ghost sf-btn-full" data-gw-section="islands">前往浮空资源群岛 →</button>
              </div>
            </section>
          </aside>
        </div>
      </section>

      <!-- 子页 2：赛程与排名 -->
      <section class="war-panel" id="gw-panel-ranking" role="tabpanel" ${tab === "ranking" ? "" : "hidden"}>
        <section class="sf-card">
          <header class="sf-card-head">
            <div>
              <span class="sf-kicker">OUR VOYAGE PATH</span>
              <h3>本公会晋级航线</h3>
            </div>
            <span class="sf-muted-pill">${v.edition ? `${esc(v.edition.id)} 届` : "待开赛"}</span>
          </header>
          <div class="voyage-timeline">
            ${ownMatches.map(m => {
              const code = v.my_guild_code || v.guild?.code;
              const won = m.status === "played" && m.winner === code;
              return `
                <article class="voyage-step-card ${won ? "is-win" : ""}">
                  <span class="sf-kicker">第 ${m.round} 轮 · ${m.low}–${m.high} 名排位</span>
                  <h4>${esc(m.left_name || "轮空")} <em>VS</em> ${esc(m.right_name || "轮空")}</h4>
                  <p>${m.status === "bye" ? "轮空晋级" : m.status === "played" ? esc(m.decision) : "等待开战"}</p>
                  <button type="button" class="sf-btn sf-btn-cyan is-sm" data-gw-report="${guildWarMatchKey(m)}" ${guildWarCanReport(m, v) ? "" : "disabled"}>查看详细战报 →</button>
                </article>
              `;
            }).join("") || `
              <div class="war-empty-stage">
                <p>本周公会战尚未开赛，完成备战报名后将于周一 20:00 自动生成晋级航线。</p>
              </div>
            `}
          </div>
        </section>

        <section class="sf-card">
          <header class="sf-card-head">
            <div>
              <span class="sf-kicker">STARFROST STANDINGS</span>
              <h3>本届全服排名榜</h3>
            </div>
            <span class="sf-muted-pill">共 ${v.board.length} 家参赛公会</span>
          </header>
          ${guildWarPager("board",v.pages?.board)}
          <div class="war-standings-list">
            ${v.board.map(r => `
              <div class="standing-row ${r.rank <= 3 ? `podium-${r.rank}` : ""} ${r.code === v.guild?.code ? "is-home" : ""}">
                <span class="standing-rank">${r.rank || "—"}</span>
                <div class="standing-guild">
                  <img src="assets/guild-v2/emblem-crest.webp" alt="" width="34" height="34">
                  <div>
                    <strong>${esc(r.name)}${r.code === v.guild?.code ? ' <em class="me-tag">本会</em>' : ""}</strong>
                    <small>${r.members} 支参赛小队 · ${r.rank ? "名次已锁定" : `争夺 ${r.low}–${r.high} 名`}</small>
                  </div>
                </div>
                <div class="standing-record">
                  <span class="rec-win">${r.wins} 胜</span>
                  <span class="rec-loss">${r.losses} 负</span>
                  ${r.byes ? `<span class="rec-bye">${r.byes} 轮空</span>` : ""}
                </div>
                <button type="button" class="sf-btn sf-btn-ghost is-sm" data-gw-section="reports">战报 →</button>
              </div>
            `).join("") || `<p class="sf-empty-note">开赛结算后展示同服各公会最终排位。</p>`}
          </div>
        </section>
      </section>

      <!-- 子页 3：对战战报 -->
      <section class="war-panel" id="gw-panel-reports" role="tabpanel" ${tab === "reports" ? "" : "hidden"}>
        <section class="sf-card">
          <header class="sf-card-head">
            <div>
              <span class="sf-kicker">BATTLE ARCHIVE</span>
              <h3>星海对决战报档案</h3>
            </div>
            <div class="roster-filter-pills" role="group" aria-label="战报筛选">
              ${Object.entries({ guild: "本公会", mine: "我的参战", all: "全部公开" }).map(([key, label]) => `
                <button type="button" class="filter-pill is-xs" data-gw-filter="${key}" aria-pressed="${guildWarUI.filter === key}">${label}</button>
              `).join("")}
            </div>
          </header>
          ${guildWarPager("matches",v.pages?.matches)}
          <div class="war-matches-stack">
            ${guildWarMatchesMarkup(v.matches.filter(m => guildWarMatchVisible(m, v)), v)}
          </div>
          <dialog id="guildwar-report" class="guild-dialog war-report-dialog" aria-label="公会对战战报">${guildWarReportMarkup()}</dialog>
        </section>
      </section>

      <!-- 子页 4：浮空资源群岛 -->
      <section class="war-panel" id="gw-panel-islands" role="tabpanel" ${tab === "islands" ? "" : "hidden"}>
        ${guildWarIslandsMarkup(v)}
        ${guildWarWalletMarkup()}
      </section>

      <!-- 规则与阵容弹窗 -->
      <dialog class="guild-dialog war-rules-dialog" id="gw-rules" aria-label="公会战航行须知">
        <header class="sf-dialog-head">
          <div>
            <span class="sf-kicker">THE RULES OF THE SEA</span>
            <h2>群岛公会战 · 航行须知</h2>
          </div>
          <button type="button" class="dialog-close-btn" data-gw-close aria-label="关闭">×</button>
        </header>
        <div class="war-rules-grid">
          <article><h4>01 · 报名与锁定</h4><p>每周一 20:00 截止报名并自动开战。每人提交一支独立六人小队，截止前可随时调整或取消报名。</p></article>
          <article><h4>02 · 全名次排名赛</h4><p>胜者角逐更高名次区间，败者继续争夺各自排位，最终每家参赛公会均获得全服唯一名次。</p></article>
          <article><h4>03 · 同场残血接力</h4><p>同一公会对战内继承剩余生命与阵亡状态，等待队伍不回血；进入下一轮公会对战时全员重置满血。</p></article>
          <article><h4>04 · 168 小时资源岛</h4><p>收益按本届规则与最终名次计算，金币、宝石、芯片与奇物强化石分岛领取；实际日产量见资源群岛，到期未领收益保留。</p></article>
        </div>
      </dialog>
      <dialog class="guild-dialog war-team-dialog" aria-label="公会战阵容详情"></dialog>
    </div>
  `;
}
function guildWarOpenDialog(content){const dialog=document.querySelector('#guildwar-body .war-team-dialog');dialog.innerHTML=`<header class="g-dialog-heading"><div><span class="g-overline">GUILD WAR FORMATION</span><h2>编成你的出战队伍</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭">×</button></header>${content}`;if(!dialog.open)dialog.showModal();}
function guildWarRenderPicker(){const p=guildWarUI.picker;if(!p)return;guildWarOpenDialog(`<p class="war-muted">先选择位置，再选择角色替换。截止 ${guildWarTime(guildWarUI.view.next.start_at)}</p><div class="war-editor-toolbar"><span>独立编成你的出战队伍</span><button class="g-text-button" data-gw-copy>复制当前编队</button></div><div class="war-editor-slots">${p.squad.map((id,i)=>`<div class="war-editor-slot ${p.slot===i?'is-selected':''}">${guildWarCharacter(id,i,true)}</div>`).join('')}</div><div class="war-editor-toolbar"><h3>可上阵角色</h3><button class="g-text-button g-danger" data-gw-remove>移除所选位置</button></div><div class="war-card-picker" data-formation-bench="guildwar">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<button class="war-pick-card ${p.squad.includes(g.id)?'is-used':''}" draggable="true" data-gw-pick="${esc(g.id)}">${g.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:''}<span><strong>${esc(g.name)}</strong><small>${esc(g.rarity||'')} ${guildWarStars(g.id)}</small></span><em>${p.squad.includes(g.id)?'已上阵':'选择'}</em></button>`).join('')}</div><footer class="g-dialog-actions"><span>${p.squad.filter(Boolean).length} / 6 位</span><button class="g-button" data-gw-close>取消</button><button class="g-button g-button-primary" data-gw-apply>保存并报名</button></footer>`);}

function guildWarReportMarkup(){
  const r=guildWarUI.report;if(!r)return '';
  const waves=[...new Set(r.bouts.map(b=>b.wave))];
  return `<header class="g-dialog-heading"><div><span class="g-overline">ROUND ${r.match.round} · GUILD WAR REPORT</span><h2>${esc(r.match.left_name||'轮空')} 对 ${esc(r.match.right_name||'轮空')}</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭公会战报">×</button></header><div class="war-versus-summary"><div><h3>${esc(r.match.left_name||'轮空')}</h3><p>${r.stats?.[0]?`可继续参战 ${r.stats[0].active} / ${r.stats[0].members} 人`:'等待战况'}</p></div><strong>VS</strong><div><h3>${esc(r.match.right_name||'轮空')}</h3><p>${r.stats?.[1]?`可继续参战 ${r.stats[1].active} / ${r.stats[1].members} 人`:'等待战况'}</p></div></div><p class="war-judgment">${esc(r.match.decision||'正在进行')}</p><div class="war-report-toolbar"><span class="war-muted">按波次查看成员战斗</span>${r.match.status==='played'&&r.bouts.length?'<button class="g-button" data-gw-sequence>▶ 全场回放</button>':''}</div>${waves.map(wave=>`<details class="war-wave" open><summary>第 ${wave} 波<span>同波队伍同时作战 · 存活成员残血接力</span></summary>${r.bouts.filter(b=>b.wave===wave).map(b=>`<article class="war-pair"><div><span><strong>${esc(b.left_name)}</strong><small>${esc(b.left_out||'残血继续参战')}</small><em>${guildWarHealthMarkup(b.end_health?.[0])}</em></span><i>VS</i><span><strong>${esc(b.right_name)}</strong><small>${esc(b.right_out||'残血继续参战')}</small><em>${guildWarHealthMarkup(b.end_health?.[1])}</em></span></div><div><span class="war-muted">${esc(b.decision||'')}</span><button class="g-button" data-gw-replay="${b.round},${b.slot},${b.wave},${b.pair}" data-gw-replay-edition="${esc(b.edition)}">▶ 战斗回放</button></div></article>`).join('')}</details>`).join('')||'<p class="war-empty">暂无成员战斗；轮空不产生虚假战报。</p>'}${guildWarPager('report',r.page)}${guildWarStatsMarkup(r)}${guildWarWaitingMarkup(r)}`;
}
function paintGuildWar(){if(typeof renderGuildChrome==='function')renderGuildChrome();const body=document.getElementById('guildwar-body');if(!body||!guildWarUI.view)return;const viewport=body.closest('.guild-viewport'),y=viewport?viewport.scrollTop:window.scrollY;body.innerHTML=guildWarMarkup(guildWarUI.view);body.onclick=guildWarClick;body.onchange=guildWarChange;body.onkeydown=guildWarReferenceKey;if(viewport)viewport.scrollTop=y;else if(y&&typeof window.scrollTo==='function')window.scrollTo(0,y);}
function guildWarTick(){clearTimeout(guildWarUI.clock);if(guildWarUI.epoch!==Store.sessionEpoch||document.body.dataset.page!=='page-guildwar'||!guildWarUI.view)return;const body=document.getElementById('guildwar-body'),v=guildWarUI.view,label=body.querySelector('[data-gw-countdown]');if(label)label.textContent=Store.serverNow()>=v.next.start_at?'报名截止，正在读取锁定结果…':`截止 ${guildWarTime(v.next.start_at)} · 剩余 ${Math.ceil((v.next.start_at-Store.serverNow())/60000)} 分钟`;if(!guildWarEditable())body.querySelectorAll('[data-gw-slot],[data-gw-save],[data-gw-cancel],[data-gw-reserve],[data-gw-sync-main],[data-gw-clear-slot]').forEach(el=>{el.disabled=true;el.setAttribute('aria-disabled','true');el.draggable=false;if(el.hasAttribute('data-gw-slot'))el.tabIndex=-1;});guildWarUI.clock=setTimeout(guildWarTick,500);}
async function renderGuildWar(force=false){
  if(typeof renderGuildChrome==='function')renderGuildChrome();
  if(document.body.dataset.page!=='page-guildwar'||document.hidden||!requireGame())return;const epoch=Store.sessionEpoch;
  if(guildWarUI.epoch!==epoch){stopGuildWarUpdates();Object.assign(guildWarUI,{epoch,view:null,draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,read:null,failures:0,section:'entry',picker:null,activeSlot:0,benchRarity:'ALL',drag:null,pages:{history:1,board:1,matches:1}});}
  if(guildWarUI.busy)return;
  const query=guildWarQueryString();
  if(guildWarUI.read){const read=guildWarUI.read;read.force=read.force||force;if(read.query!==query||read.request!==guildWarUI.request){read.queued=true;guildWarUI.request++;}return read.promise;}
  clearTimeout(guildWarUI.timer);
  const read={epoch,query,request:++guildWarUI.request,queued:false,force};guildWarUI.read=read;
  const body=document.getElementById('guildwar-body');if(!guildWarUI.view)body.innerHTML='<p role="status">正在读取公会战…</p>';
  const current=()=>epoch===Store.sessionEpoch&&read.request===guildWarUI.request&&document.body.dataset.page==='page-guildwar'&&!document.hidden;
  read.promise=(async()=>{try{const view=await Store.api(SITE.ep.guildwar+query,'GET');if(!current())return;guildWarUI.failures=0;Store.applyState(view);guildWarUI.view=view;for(const [k,p] of Object.entries(view.pages||{}))guildWarUI.pages[k]=p.number;if(!guildWarUI.edition&&view.edition)guildWarUI.edition=view.edition.id;if(!guildWarUI.dirty)resetGuildWarDraft(view);if(guildWarUI.report?.match.edition!==view.edition?.id)guildWarUI.report=null;if(!body.querySelector('dialog[open]')&&(read.force||!guildWarUI.dirty||!body.contains(document.activeElement)||!guildWarEditable()))paintGuildWar();guildWarTick();renderTopbar();}
  catch(e){if(current()){guildWarUI.failures=Math.min(3,guildWarUI.failures+1);if(guildWarUI.failures===1)toast(e.message);if(!guildWarUI.view)body.innerHTML='<p role="status">暂时无法读取公会战，正在等待重连。</p><button class="fleet-button" onclick="renderGuildWar(true)">重试</button>';}}
  finally{if(guildWarUI.read===read){guildWarUI.read=null;if(epoch===Store.sessionEpoch&&document.body.dataset.page==='page-guildwar'&&!document.hidden&&!guildWarUI.busy){if(read.queued)return renderGuildWar(read.force);clearTimeout(guildWarUI.timer);guildWarUI.timer=setTimeout(()=>renderGuildWar(),Math.min(30000,5000*2**guildWarUI.failures));}}}})();
  return read.promise;
}
function guildWarTabKey(event){
  const button=event.target.closest('[role="tab"]');if(!button||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const tabs=[...button.parentElement.querySelectorAll('[role="tab"]')],index=tabs.indexOf(button);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
  event.preventDefault();guildWarUI.section=tabs[next].dataset.gwSection;paintGuildWar();document.getElementById('gw-tab-'+guildWarUI.section)?.focus();
}
function guildWarChange(event){const el=event.target;if(el.hasAttribute('data-gw-edition')){cancelGuildWarReplay();guildWarUI.edition=el.value;guildWarUI.pages.board=1;guildWarUI.pages.matches=1;guildWarUI.report=null;guildWarUI.reportRequest++;return renderGuildWar(true);}if(el.hasAttribute('data-gw-slot')&&!el.disabled&&!guildWarUI.busy&&guildWarEditable()){guildWarUI.draft[Number(el.dataset.gwSlot)]=el.value;guildWarUI.dirty=true;paintGuildWar();}}
async function guildWarClick(event){
  const slot=event.target.closest('[data-gw-edit]'),remove=event.target.closest('[data-gw-clear-slot]');
  if(slot && guildWarEditable() && !guildWarUI.busy && Store.ready()){
    const index=Number(slot.dataset.gwEdit);
    if(!Number.isInteger(index)||index<0||index>=6)return;
    if(remove){guildWarUI.draft[index]='';guildWarUI.dirty=true;}
    guildWarUI.activeSlot=index;paintGuildWar();return;
  }
  const islandButton=event.target.closest('[data-gw-island]');if(islandButton){const article=islandButton.closest('.resource-island'),expanded=islandButton.getAttribute('aria-expanded')!=='true';article.classList.toggle('is-expanded',expanded);islandButton.setAttribute('aria-expanded',String(expanded));return;}
  const sectionButton=event.target.closest('[data-gw-section]');if(sectionButton){guildWarUI.section=sectionButton.dataset.gwSection;paintGuildWar();document.querySelector("#guildwar-body")?.closest(".guild-viewport")?.scrollTo(0,0);return;}
  const control=event.target.closest('button');if(control?.hasAttribute('data-gw-close')){control.closest('dialog').close();guildWarUI.picker=null;return;}
  const b=event.target.closest('button');if(!b||b.disabled||guildWarUI.busy||(typeof fleetScreen!=='undefined'&&fleetScreen.busy)||!Store.ready()||guildWarUI.epoch!==Store.sessionEpoch)return;
  if(b.dataset.nav)return nav(b.dataset.nav);const v=guildWarUI.view,epoch=Store.sessionEpoch;
  if(b.dataset.gwFleet){fleetScreen.tab=b.dataset.gwFleet;return nav('page-fleet');}
  if(b.hasAttribute('data-gw-refresh'))return renderGuildWar(true);
  if(b.hasAttribute('data-gw-rules')){const rules=document.getElementById('gw-rules');if(!rules.open)rules.showModal();return;}
  if(b.hasAttribute('data-gw-roster')){const member=v.entries[Number(b.dataset.gwRoster)];if(member)guildWarOpenRosterDialog(member);return;}
  if(b.dataset.gwRarity){guildWarUI.benchRarity=b.dataset.gwRarity;return paintGuildWar();}
  if(b.dataset.gwReserve)return guildWarMove(b.dataset.gwReserve,guildWarUI.activeSlot||0);
  if(b.hasAttribute('data-gw-sync-main')){if(!guildWarEditable())return;guildWarUI.draft=Array.from({length:6},(_,i)=>SAVE.squad[i]||'');guildWarUI.dirty=true;return paintGuildWar();}
  if(b.dataset.gwPick||b.hasAttribute('data-gw-copy')||b.hasAttribute('data-gw-remove')||b.hasAttribute('data-gw-apply')){
    const p=guildWarUI.picker;if(!p||!guildWarEditable())return toast('报名已截止或阵容已更新，请关闭编队并重新读取。');
    if(b.dataset.gwPick){const id=b.dataset.gwPick;if(!SAVE.girls[id]?.star)return;const old=p.squad.indexOf(id);if(old>=0)p.squad[old]=p.squad[p.slot];p.squad[p.slot]=id;}
    if(b.hasAttribute('data-gw-copy'))p.squad=Array.from({length:6},(_,i)=>SAVE.squad[i]||'');
    if(b.hasAttribute('data-gw-remove'))p.squad[p.slot]='';
    if(b.hasAttribute('data-gw-apply')){guildWarUI.draft=p.squad;guildWarUI.dirty=true;if(!guildWarLegal())return toast('请至少选择一名已拥有的角色。');guildWarUI.picker=null;b.closest('dialog').close();paintGuildWar();return guildWarClick({target:document.querySelector('[data-gw-save]')});}
    return guildWarRenderPicker();
  }
  if(b.dataset.gwPage){
    const kind=b.dataset.gwPage,n=Number(b.dataset.gwNumber),page=kind==='report'?guildWarUI.report?.page:v.pages?.[kind];
    if(!page||!Number.isSafeInteger(n)||n<1||n>Math.ceil(page.total/page.size))return;
    if(kind==='report'){const match=guildWarUI.report.match;const proxy=document.createElement('button');proxy.dataset.gwReport=`${match.round},${match.slot}`;proxy.dataset.gwReportPage=String(n);return guildWarClick({target:proxy});}
    guildWarUI.pages[kind]=n;return renderGuildWar(true);
  }
  if(b.dataset.gwFilter){guildWarUI.filter=b.dataset.gwFilter;guildWarUI.pages.matches=1;return v.pages?renderGuildWar(true):paintGuildWar();}
  if(b.hasAttribute('data-gw-reload')){if(guildWarUI.dirty&&!window.confirm('放弃未保存的阵容修改并读取服务器配置？'))return;guildWarUI.dirty=false;return renderGuildWar();}
  if(b.dataset.gwReport){cancelGuildWarReplay();const [round,slot]=b.dataset.gwReport.split(','),edition=v.edition.id,token=++guildWarUI.reportRequest;try{const report=await Store.api(`${SITE.ep.guildwarReport}?edition=${encodeURIComponent(edition)}&round=${round}&slot=${slot}${b.dataset.gwReportPage?'&page='+b.dataset.gwReportPage:''}`,'GET');if(epoch===Store.sessionEpoch&&token===guildWarUI.reportRequest&&document.body.dataset.page==='page-guildwar'&&guildWarUI.view?.edition?.id===edition){guildWarUI.report=report;guildWarUI.section='reports';paintGuildWar();document.getElementById('guildwar-report').showModal();}}catch(e){if(epoch===Store.sessionEpoch)toast(e.message);}return;}
  if(b.hasAttribute('data-gw-sequence'))return startGuildWarSequence();
  if(b.dataset.gwReplay){const [round,slot,wave,pair]=b.dataset.gwReplay.split(',').map(Number);return playGuildWarReplay({edition:b.dataset.gwReplayEdition,round,slot,wave,pair},false);}

  let action,fields;
  if(b.dataset.gwClaim){action='guildwar_claim';fields={choice:b.dataset.gwClaim,count:Number(b.dataset.gwVersion)};if(b.dataset.gwResource)fields.item_id=b.dataset.gwResource;}
  else{if(!guildWarEditable())return;fields={choice:guildWarUI.next,count:guildWarUI.version};if(b.hasAttribute('data-gw-save')){if(!guildWarLegal())return;action='guildwar_save';fields.squad=guildWarUI.draft.filter(Boolean);}else if(b.hasAttribute('data-gw-cancel')){if(!window.confirm('取消下届公会战报名？截止前可重新报名。'))return;action='guildwar_cancel';}else return;}
  guildWarUI.busy=true;guildWarUI.request++;clearTimeout(guildWarUI.timer);paintGuildWar();try{const result=await Store.mutate(action,fields);if(epoch!==Store.sessionEpoch||!result)return;if(action!=='guildwar_claim')guildWarUI.dirty=false;toast(result.drops?.join(' · ')||'公会战记录已更新');}finally{if(epoch===Store.sessionEpoch){guildWarUI.busy=false;if(document.body.dataset.page==='page-guildwar')await renderGuildWar();}}
}
document.addEventListener('visibilitychange',()=>{if(document.body.dataset.page==='page-guildwar'){if(document.hidden)stopGuildWarUpdates();else{guildWarTick();renderGuildWar();}}});
window.addEventListener('online',()=>{if(document.body.dataset.page==='page-guildwar'&&!document.hidden){guildWarUI.failures=0;renderGuildWar();}});


function guildWarFormationSlot(id, i, editable = false, own = editable) {
  const g = GIRLS.find(entry => entry.id === id);
  const rarity = (g?.rarity || "EMPTY").toLowerCase();
  const isSelected = editable && guildWarUI.activeSlot === i;
  const locked = !guildWarEditable() || guildWarUI.busy;

  return `
    <div class="war-slot-card rarity-${esc(rarity)} ${isSelected ? "is-selected" : ""} ${!g ? "is-empty" : ""}"
      ${editable ? `data-gw-edit="${i}" role="button" tabindex="${locked ? -1 : 0}" aria-label="${esc(g?.name || '空位')}，${i < 3 ? '前排' : '后排'} ${i % 3 + 1}" aria-disabled="${locked}" data-gw-slot="${i}" draggable="${Boolean(id && !locked)}"` : ""}>
      <span class="slot-pos-badge ${i < 3 ? "is-front" : "is-back"}">${i < 3 ? "前排" : "后排"} ${i % 3 + 1}</span>
      ${editable && id && !locked ? `<button type="button" class="slot-remove-btn" data-gw-clear-slot="${i}" title="下阵" aria-label="下阵">×</button>` : ""}
      ${g?.img
        ? `<div class="slot-portrait-wrap"><img src="${esc(g.img)}" alt="" loading="lazy" draggable="false"><span class="slot-rarity-chip r-${esc(rarity)}">${esc(g.rarity)}</span></div>`
        : `<div class="slot-empty-stage"><span>＋</span><small>点击下方角色上阵</small></div>`}
      <div class="slot-caption">
        <strong>${esc(g?.name || "待命空位")}</strong>
        ${own && g ? `<small class="slot-stars">${guildWarStars(id)}</small>` : ''}
      </div>
    </div>
  `;
}

function guildWarBenchMarkup() {
  const locked = !guildWarEditable() || guildWarUI.busy;
  const owned = GIRLS.filter(g => SAVE.girls[g.id]?.star > 0);
  const rarityFilter = guildWarUI.benchRarity || "ALL";
  const filtered = rarityFilter === "ALL" ? owned : owned.filter(g => g.rarity === rarityFilter);

  return `
    <div class="war-bench-panel" data-gw-bench data-formation-bench="guildwar">
      <div class="war-bench-head">
        <div>
          <h4>星港待命角色库 <small>点击角色直接部署到所选阵位（当前：${guildWarUI.activeSlot < 3 ? "前排" : "后排"} ${guildWarUI.activeSlot % 3 + 1}），或直接拖拽换位</small></h4>
        </div>
        <div class="bench-rarity-tabs" role="group" aria-label="稀有度筛选">
          ${["ALL", "SSR", "SR", "R"].map(r => `
            <button type="button" class="filter-pill is-xs" data-gw-rarity="${r}" aria-pressed="${rarityFilter === r}">${r === "ALL" ? `全部 ${owned.length}` : r}</button>
          `).join("")}
        </div>
      </div>
      <div class="war-bench-grid">
        ${filtered.map(g => {
          const inSquadIdx = guildWarUI.draft.indexOf(g.id);
          const r = (g.rarity || "r").toLowerCase();
          return `
            <button type="button"
              class="bench-char-card rarity-${esc(r)} ${inSquadIdx >= 0 ? "is-deployed" : ""}"
              draggable="${!locked}"
              ${locked ? "disabled" : ""}
              data-gw-reserve="${esc(g.id)}" data-gw-pick="${esc(g.id)}">
              <div class="bench-char-art">
                <img src="${esc(g.img)}" alt="" draggable="false" loading="lazy">
                <span class="slot-rarity-chip r-${esc(r)}">${esc(g.rarity)}</span>
                ${inSquadIdx >= 0 ? `<em class="bench-deployed-tag">${inSquadIdx < 3 ? "前" : "后"}${inSquadIdx % 3 + 1}</em>` : ""}
              </div>
              <strong>${esc(g.name)}</strong>
              <small class="slot-stars">${guildWarStars(g.id)}</small>
            </button>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function guildWarMove(id, slot) {
  if (!Store.ready() || !guildWarEditable() || guildWarUI.busy || !SAVE.girls[id]?.star) return;
  const squad = guildWarUI.draft;
  const source = squad.indexOf(id);
  if (slot === null) {
    if (source >= 0) squad[source] = "";
  } else {
    if (!Number.isInteger(slot) || slot < 0 || slot >= 6) return;
    if (source >= 0) squad[source] = squad[slot];
    squad[slot] = id;
    const nextEmpty = squad.findIndex(x => !x);
    guildWarUI.activeSlot = nextEmpty >= 0 ? nextEmpty : (slot + 1) % 6;
  }
  guildWarUI.dirty = true;
  paintGuildWar();
}





function guildWarOpenRosterDialog(member) {
  const ownerID = Store.authUserId || Store.profile?.user_id || guildWarUI.view?.me?.user_id;
  const own = Number.isSafeInteger(ownerID) && ownerID > 0 && ownerID === member.user_id;
  const dialog = document.querySelector("#guildwar-body .war-team-dialog");
  if (!dialog) return;
  dialog.innerHTML = `
    <header class="sf-dialog-head">
      <div>
        <span class="sf-kicker">SQUAD INSPECTION</span>
        <h2>${esc(member.name)} 的出战阵型</h2>
      </div>
      <button type="button" class="dialog-close-btn" data-gw-close aria-label="关闭">×</button>
    </header>
    <div class="war-six-grid is-readonly">
      ${Array.from({ length: 6 }, (_, i) => guildWarFormationSlot(member.squad?.[i] || "", i, false, own)).join("")}
    </div>
  `;
  if (!dialog.open) dialog.showModal();
}
function guildWarReferenceKey(event){
  const slot=event.target.closest('[data-gw-edit]');
  if(slot && event.target===slot && ['Enter',' '].includes(event.key)){event.preventDefault();return guildWarClick({target:slot});}
  guildWarTabKey(event);
}
function guildWarPeriodMarkup(v,tab){
  const selected=v.edition?.id||'',history=v.history||[];
  const editions=selected&&!history.some(e=>e.id===selected)?[v.edition,...history]:history;
  return `<div class="war-period-bar sf-card" ${tab==='entry'?'hidden':''}><label>活动届次 <select class="sf-select" data-gw-edition><option value="">最新比赛</option>${editions.map(e=>`<option value="${esc(e.id)}" ${selected===e.id?'selected':''}>${esc(e.id)}</option>`).join('')}</select></label>${guildWarPager('history',v.pages?.history)}</div>`;
}
