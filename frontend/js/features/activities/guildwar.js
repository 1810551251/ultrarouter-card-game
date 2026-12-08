/* The server owns registration, brackets, HP, reports and island accrual. */
const guildWarUI={epoch:-1,request:0,reportRequest:0,view:null,draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,timer:null,clock:null,read:null,failures:0,section:'entry',picker:null,pages:{history:1,board:1,matches:1}};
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
function guildWarCharacter(id,i,editable=false){const g=GIRLS.find(g=>g.id===id);return `<${editable?'button type="button"':'div'} class="war-character" ${editable && typeof trainingFrame === "function" ? trainingFrame(SAVE.girls[id]) : ""} ${editable?`data-gw-edit="${i}" data-gw-slot="${i}" draggable="${!!id}" ${guildWarEditable()&&!guildWarUI.busy?'':'disabled'}`:''}><span class="war-position">${i<3?'前排':'后排'} ${i%3+1}</span>${g?.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:'<span class="war-empty-slot">＋</span>'}<strong>${esc(g?.name||'空位待命')}</strong><small>${g?`${esc(g.rarity||'')} · ${SAVE.girls[id]?.star||0} 星`:'选择伙伴'}</small></${editable?'button':'div'}>`;}
function guildWarMatchesMarkup(matches,v){
  const code=v.my_guild_code||v.guild?.code;
  return matches.filter(m=>m.left_code||m.right_code).map(m=>{
    const own=code&&(m.left_code===code||m.right_code===code),done=m.status==='played',lost=done&&own&&m.winner!==code;
    return `<article class="war-match-card"><div><span class="g-overline">ROUND ${m.round} · 争夺 ${m.low} — ${m.high} 名</span><h4>${esc(m.left_name||'轮空')} <small>VS</small> ${esc(m.right_name||'轮空')}</h4><p>${m.status==='bye'?'轮空晋级，不计真实胜场':done?`${esc(m.decision)} · 胜方：${esc(m.winner===m.left_code?m.left_name:m.right_name)}`:`第 ${(m.wave||0)+1} 波准备中`}</p></div><span class="war-tag ${lost?'is-loss':''}">${m.status==='bye'?'轮空':done?(own?(lost?'战败':'胜利'):'已结束'):'进行中'}</span><button class="g-button" data-gw-report="${guildWarMatchKey(m)}" ${guildWarCanReport(m,v)?'':'disabled'}>查看战报</button></article>`;
  }).join('')||'<p class="war-empty">暂无符合条件的比赛</p>';
}
function guildWarWalletMarkup(){
  const resources=['gold','gem_xp_1','chip_xp_1','curio_xp_1'];
  return `<section class="g-panel war-wallet">${guildWarHeading('YOUR VOYAGE REWARDS','我的资源库存')}<div id="war-wallet">${resources.map(id=>`<span>${typeof itemToken==='function'?itemToken(id,Number(id==='gold'?SAVE.gold||0:SAVE.mats?.[id]||0).toLocaleString()):`${esc(guildWarResource(id))}<b>${Number(id==='gold'?SAVE.gold||0:SAVE.mats?.[id]||0).toLocaleString()}</b>`}</span>`).join('')}</div></section>`;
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
function guildWarIslandsMarkup(v){
  if(!v.islands.length)return `<div class="war-island-summary"><h3>${guildWarIcon(4)}群岛静候归航</h3><p>参赛后解锁收益 · 轻触岛屿查看详情</p></div><div class="war-islands resource-archipelago">${['gold','gem_xp_1','chip_xp_1','curio_xp_1'].map((id,n)=>guildWarIslandCard(null,id,n,'preview')).join('')}</div>`;
  return v.islands.map((i,key)=>`<div class="war-island-summary"><h3>${guildWarIcon(1)}第 ${i.rank} 名 · ${esc(i.guild_name)}</h3><small>${esc(i.edition)} 届 · ${guildWarTime(i.end_at)} 到期</small></div><div class="war-islands resource-archipelago">${Object.keys(i.hourly).map((id,n)=>guildWarIslandCard(i,id,n,key)).join('')}</div><div class="war-resource-actions"><small>悬停或轻触岛屿查看收益</small><button class="g-button g-button-primary" data-gw-claim="${esc(i.edition)}" data-gw-version="${i.version}" ${guildWarUI.busy||!Object.values(i.available).some(n=>n>0)?'disabled':''}>${guildWarIcon(5)}一键领取</button></div>`).join('');
}

function guildWarHeaderMarkup(){
  const num=n=>Number(n||0).toLocaleString('zh-CN');
  return `<header class="competition-guild-topbar"><button class="guild-brand" data-nav="page-home" aria-label="返回主页"><span class="ui-art g-icon" data-art="compass-map" aria-hidden="true"></span><span>星霜少女</span></button><div class="guild-resources"><span>船长 <b>${SAVE.captain?.level?'Lv.'+SAVE.captain.level:'—'}</b></span><span>体力 <b>${num(SAVE.stamina)}<small>/${num(SAVE.staminaMax)}</small></b></span><span>金币 <b>${num(SAVE.gold)}</b></span><span>代币 <b>${num(SAVE.token)}</b></span></div><button class="guild-home-link" data-nav="page-home">返回主页 ↗</button></header>`;
}
function guildWarMarkup(v){
  const edit=guildWarEditable(v),busy=guildWarUI.busy,me=v.me,tab=guildWarUI.section||'entry',selected=v.edition?.id||'';
  const rank=v.board.find(r=>r.code===(v.my_guild_code||v.guild?.code)),island=v.islands[0],phase=({open:'报名开放',active:'排名赛进行中',settled:'本届已结算'})[v.edition?.status]||'报名开放';
  const tabs={entry:'战备大厅',ranking:'赛程与排名',reports:'公会战报',islands:'资源群岛'};
  const editions=(selected&&!v.history.some(e=>e.id===selected)?[v.edition,...v.history]:v.history);
  const ownMatches=v.matches.filter(m=>[v.my_guild_code,v.guild?.code].filter(Boolean).some(code=>m.left_code===code||m.right_code===code));
  return `${guildWarHeaderMarkup()}<div class="guildwar-content"><div class="harbor-heading"><div><p>STARFROST HARBOR / GUILD</p><h1>公会 <span>共赴星海，同守一港</span></h1></div><button class="g-text-button" data-nav="page-arena">前往演武场 ↗</button></div><nav class="guild-tabs" aria-label="公会栏目"><div>${Object.entries({crew:'公会总览',raid:'公会副本',war:'公会战',members:'成员与职位',directory:'招募名录'}).map(([key,title])=>`<button class="g-text-button" ${key==='war'?'aria-current="page"':`data-gw-fleet="${key}"`}>${title}</button>`).join('')}</div><button class="g-text-button" data-gw-refresh aria-label="刷新公会战">↻</button></nav>
  <header class="war-hero"><div class="war-hero-copy"><div class="war-hero-title"><h2>公会战<span>群岛争夺</span></h2><span class="war-phase" data-stage="${v.edition?.status==='active'?'running':v.edition?.status||'open'}">${phase}</span></div><div class="war-time"><span>下次开战</span><strong>${guildWarTime(v.next.start_at)}</strong><small>北京时间 · 每周一 20:00</small></div><div class="war-hero-actions"><button class="g-button" data-gw-edit="0" ${edit&&!busy?'':'disabled'}>${me?.status==='open'?'已报名 · 调整队伍':'编队并报名'}</button><button class="war-rule-link competition-help" data-gw-rules aria-label="公会战玩法规则" title="玩法规则">${guildWarIcon(0)}</button></div></div><img class="war-chart" src="assets/gen/ui-guildwar-chart.webp" alt=""><div class="war-hero-bottom"><span><i></i><b data-gw-countdown>截止 ${guildWarTime(v.next.start_at)}</b></span></div></header>
  <div class="war-journey" aria-label="每周活动流程">${[['01','成员备战','提交一支队伍'],['02','周一锁定','20:00 自动开战'],['03','全名次排名赛','同场残血接力'],['04','共享群岛收益','固定 168 小时']].map(([n,title,sub],i)=>`<span class="${i===(v.edition?.status==='active'?2:v.edition?.status==='settled'?3:0)?'is-active':''}">${guildWarIcon([4,2,1,5][i])}<span>${title}</span><small>${sub}</small></span>`).join('')}</div><div class="war-tabs" role="tablist" aria-label="公会战栏目">${Object.entries(tabs).map(([key,title])=>`<button type="button" role="tab" id="gw-tab-${key}" data-gw-section="${key}" aria-controls="gw-panel-${key}" aria-selected="${tab===key}" tabindex="${tab===key?0:-1}">${guildWarIcon({entry:4,ranking:1,reports:2,islands:5}[key])}<span>${title}</span></button>`).join('')}</div>
  <div class="war-period-bar" ${tab==='entry'?'hidden':''}><label>活动届次 <select data-gw-edition><option value="">最新比赛</option>${editions.map(e=>`<option value="${esc(e.id)}" ${selected===e.id?'selected':''}>${esc(e.id)} · ${({open:'报名中',active:'进行中',settled:'已结算'})[e.status]||esc(e.status)}</option>`).join('')}</select></label>${guildWarPager('history',v.pages?.history)}<span>${esc(selected)} · ${phase}</span></div>
  <section class="war-panel" id="gw-panel-entry" role="tabpanel" aria-labelledby="gw-tab-entry" ${tab==='entry'?'':'hidden'}><div class="war-metrics"><div><span>下届已报名</span><strong>${v.entries.length}<small> / ${v.guild?.member_limit||'—'} 人</small></strong><em>伙伴集结中</em></div><div><span>我的状态</span><strong class="war-metric-label">${!v.guild?'未加入公会':me?.status==='open'?'已报名':'待备战'}</strong><em>每人一支队伍</em></div><div><span>本届名次</span><strong>${rank?.rank?`<small>第</small> ${rank.rank} <small>名</small>`:'—'}</strong><em>${v.edition?.guilds||0} 家有效参赛公会</em></div><div><span>资源系数</span><strong>${island?(island.numerator/island.denominator/(island.rank_scale||1)).toFixed(2):'—'}<small> 倍</small></strong><em>每名参赛成员独立额度</em></div></div><div class="war-prep-grid"><div class="war-prep-main"><section class="g-panel war-team-panel">${guildWarHeading('MY BATTLE FORMATION','我的公会战队伍',`<span class="war-tag">${me?.status==='open'?'已报名':'未报名'}</span>`)}<p class="war-panel-hint">${v.guild?'独立保存公会战阵容，截止前可随时调整。培养或换装后，请重新保存。':'加入公会后可报名；已有资源权益仍可在资源群岛领取。'}</p><div class="war-team">${guildWarUI.draft.map((id,i)=>guildWarCharacter(id,i,true)).join('')}</div>${typeof formationBench==='function'?formationBench('guildwar'):''}<footer class="war-team-footer"><span role="status">${busy?'正在提交…':guildWarUI.dirty?'有未保存的阵容修改':me?.status==='open'?`已上阵 ${guildWarUI.draft.filter(Boolean).length} / 6 名角色 · 独立公会战编队`:'一人一队 · 六个位置 · 至少一名角色'}</span><div><button class="g-text-button g-danger" data-gw-cancel ${me?.status==='open'?'':'hidden'} ${edit&&!busy&&me?.status==='open'?'':'disabled'}>取消报名</button><button class="g-button g-button-primary" data-gw-edit="0" ${edit&&!busy?'':'disabled'}>${me?.status==='open'?'调整参战队伍':'编队并报名'}</button><button class="g-button g-button-primary" data-gw-save ${edit&&!busy&&guildWarLegal()?'':'disabled'}>保存并报名</button></div></footer><div class="war-team-tools" ${guildWarUI.dirty||!guildWarCurrent(v)?'':'hidden'}><button class="g-text-button" data-gw-reload ${busy?'disabled':''}>重新读取已保存阵容</button></div>${!guildWarCurrent(v)?'<p class="war-panel-hint" role="alert">服务器版本或届次已更新，草稿已保留。请读取服务器阵容后重新调整。</p>':''}${!v.can_edit&&v.guild?'<p class="war-panel-hint">本届比赛尚未结算，下届报名将在结算后开放。</p>':''}</section><section class="g-panel war-participants-panel">${guildWarHeading('READY TO SAIL',`集结中的伙伴 <span class="g-count">${v.entries.length}</span>`,'<span class="war-muted">离线也将自动出战</span>')}${v.entries.map((e,n)=>{const g=GIRLS.find(g=>g.id===e.squad[0]);return `<div class="war-participant">${g?.img?`<img class="guild-avatar" src="${esc(g.img)}" alt="">`:'<span class="guild-avatar war-avatar-fallback">✦</span>'}<div><strong>${esc(e.name)}</strong><span>${e.squad.length} 名角色已集结</span></div><span class="war-ready-dot">已就绪</span><button class="g-text-button" data-gw-roster="${n}">查看阵容</button></div>`;}).join('')||'<p class="war-empty">暂无报名成员，成为第一位启航的伙伴。</p>'}</section></div><aside class="war-prep-aside"><section class="war-result-card"><span class="g-overline">THIS WEEK'S HONOR</span><h3>${v.edition?.status==='settled'?'本届战绩':'本届战况'}</h3><div class="war-medal">${rank?.rank?`<span>最终名次</span><strong>${rank.rank}</strong><small>${rank.wins} 胜 · ${rank.losses} 负 · ${rank.byes} 轮空</small>`:`<strong>⚑</strong><span>${v.edition?.status==='settled'?'本届未有效参赛':'正在争夺名次'}</span>`}</div><button class="g-button" data-gw-section="ranking">查看赛程与排名 →</button><button class="g-text-button" data-gw-section="islands">前往资源群岛 →</button></section><section class="war-tips war-quick-rules"><h3>出航须知</h3><div>${[[4,"一人一队"],[2,"残血接力"],[1,"全名次赛"]].map(([icon,label])=>`<button type="button" data-gw-rules aria-label="查看${label}规则">${guildWarIcon(icon)}<span>${label}</span></button>`).join("")}</div></section></aside></div></section>
  <section class="war-panel" id="gw-panel-ranking" role="tabpanel" aria-labelledby="gw-tab-ranking" ${tab==='ranking'?'':'hidden'}><section class="g-panel">${guildWarHeading('OUR VOYAGE','本公会晋级航线')}<div class="war-own-path">${ownMatches.map(m=>`<article class="war-path-card"><span class="g-overline">第 ${m.round} 轮 · ${m.low}—${m.high} 名</span><h4>${esc(m.left_name||'轮空')} / ${esc(m.right_name||'轮空')}</h4><p>${m.status==='bye'?'轮空晋级':m.status==='played'?esc(m.decision):'等待比赛'}</p><button class="g-text-button" data-gw-report="${guildWarMatchKey(m)}" ${guildWarCanReport(m,v)?'':'disabled'}>查看战报 →</button></article>`).join('')||'<p class="war-empty">本届暂无本公会赛程</p>'}</div></section><section class="g-panel war-rank-panel">${guildWarHeading('THE FINAL STANDINGS','本届最终排名','<span class="war-muted">同服 · 星霜海域</span>')}<div class="war-rank-header"><span>公会 / 名次</span><span>参赛成员</span><span>胜 / 负 / 轮空</span><span>名次进度</span><span>战报</span></div>${v.board.map(r=>`<div class="war-rank-row ${r.code===v.guild?.code?'is-home':''}"><div><span class="war-rank-number ${r.rank<=3?'is-podium':''}">${r.rank||'—'}</span><strong>${esc(r.name)}<small>${r.code===v.guild?.code?'本公会':'参赛公会'}</small></strong></div><span>${r.members} 人</span><span>${r.wins} / ${r.losses} / ${r.byes}</span><b>${r.rank?'已锁定':`${r.low}～${r.high} 名`}</b><button class="g-text-button" data-gw-section="reports">战报 →</button></div>`).join('')||'<p class="war-empty">无有效排名；零家公会参赛不发放新权益。</p>'}${guildWarPager('board',v.pages?.board)}</section><details class="war-all-matches"><summary>查看本届完整赛程</summary>${guildWarMatchesMarkup(v.matches,v)}${guildWarPager('matches',v.pages?.matches)}</details></section>
  <section class="war-panel" id="gw-panel-reports" role="tabpanel" aria-labelledby="gw-tab-reports" ${tab==='reports'?'':'hidden'}><section class="g-panel">${guildWarHeading('LET EVERY BATTLE BE REMEMBERED','公会战报','<span class="war-muted">重温每一场并肩作战</span>')}<div class="war-report-filters"><div class="war-filter-group" role="group" aria-label="战报范围">${Object.entries({guild:'本公会',mine:'我的参赛战报',all:'公开战报'}).map(([key,title])=>`<button data-gw-filter="${key}" aria-pressed="${guildWarUI.filter===key}">${title}</button>`).join('')}</div></div>${guildWarMatchesMarkup(v.matches.filter(m=>guildWarMatchVisible(m,v)),v)}${guildWarPager('matches',v.pages?.matches)}<p class="war-panel-hint">比赛结束后公开原始战报；赛中仅双方公会成员与锁定参赛者可查看已完成部分。</p><dialog id="guildwar-report" class="guild-dialog war-report-dialog" aria-label="公会对战战报">${guildWarReportMarkup()}</dialog></section></section>
  <section class="war-panel" id="gw-panel-islands" role="tabpanel" aria-labelledby="gw-tab-islands" ${tab==='islands'?'':'hidden'}>${guildWarIslandsMarkup(v)}${guildWarWalletMarkup()}<button type="button" class="g-text-button war-income-rules" data-gw-rules>${guildWarIcon(0)}收益规则</button></section><dialog class="guild-dialog war-rules-dialog" id="gw-rules" aria-label="公会战玩法规则"><header class="g-dialog-heading"><div><span class="g-overline">THE RULES OF THE SEA</span><h2>公会战 · 航行须知</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭玩法规则">×</button></header><div class="war-rules-content"><section><h3>报名与锁定</h3><p>每周一 20:00 截止并自动开战。一人一队，最多六人。比赛使用最后成功保存的完整配置，截止前可调整或取消。</p></section><section><h3>全名次排名赛</h3><p>胜者争夺较高名次，败者继续争夺较低名次，最终每家公会获得唯一名次。首轮依据上届排名和固定抽签安排，空位轮空不计胜场。</p></section><section><h3>残血接力</h3><p>同一场公会对战继承生命、阵亡、保命使用标记和奇物有限触发次数；等待不回血。每次队伍战斗重置怒气、护盾与临时状态，下一场公会对战恢复全员初始生命。</p><p>超时依次比较存活人数、全队剩余生命比例、有效伤害，完全相同才固定抽签。双方公会同时全灭时比较累计有效伤害占对方初始生命比例，相同则固定抽签。</p></section><section><h3>群岛收益</h3><p>新届第 1 名：每位有效参赛成员每日金币 20000，初级宝石、芯片、奇物强化石各 20。其余名次按比例递减至冠军的三分之一；仅一家参赛时按冠军发放。收益连续累计 168 小时，随时领取不损失小数进度。已锁定的旧届权益按当时配置保留。</p></section></div></dialog><footer class="guild-page-footer">✦ &nbsp; 为同伴而战，向星海启航 &nbsp; ✦</footer><dialog class="guild-dialog war-team-dialog" aria-label="公会战队伍详情"></dialog></div>`;
}
function guildWarOpenDialog(content){const dialog=document.querySelector('#guildwar-body .war-team-dialog');dialog.innerHTML=`<header class="g-dialog-heading"><div><span class="g-overline">GUILD WAR FORMATION</span><h2>编成你的出战队伍</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭">×</button></header>${content}`;if(!dialog.open)dialog.showModal();}
function guildWarRenderPicker(){const p=guildWarUI.picker;if(!p)return;guildWarOpenDialog(`<p class="war-muted">先选择位置，再选择角色替换。截止 ${guildWarTime(guildWarUI.view.next.start_at)}</p><div class="war-editor-toolbar"><span>独立编成你的出战队伍</span><button class="g-text-button" data-gw-copy>复制当前编队</button></div><div class="war-editor-slots">${p.squad.map((id,i)=>`<div class="war-editor-slot ${p.slot===i?'is-selected':''}">${guildWarCharacter(id,i,true)}</div>`).join('')}</div><div class="war-editor-toolbar"><h3>可上阵角色</h3><button class="g-text-button g-danger" data-gw-remove>移除所选位置</button></div><div class="war-card-picker" data-formation-bench="guildwar">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<button class="war-pick-card ${p.squad.includes(g.id)?'is-used':''}" draggable="true" data-gw-pick="${esc(g.id)}">${g.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:''}<span><strong>${esc(g.name)}</strong><small>${esc(g.rarity||'')} · ${SAVE.girls[g.id].star} 星</small></span><em>${p.squad.includes(g.id)?'已上阵':'选择'}</em></button>`).join('')}</div><footer class="g-dialog-actions"><span>${p.squad.filter(Boolean).length} / 6 位</span><button class="g-button" data-gw-close>取消</button><button class="g-button g-button-primary" data-gw-apply>保存并报名</button></footer>`);}

function guildWarReportMarkup(){
  const r=guildWarUI.report;if(!r)return '';
  const waves=[...new Set(r.bouts.map(b=>b.wave))];
  return `<header class="g-dialog-heading"><div><span class="g-overline">ROUND ${r.match.round} · GUILD WAR REPORT</span><h2>${esc(r.match.left_name||'轮空')} 对 ${esc(r.match.right_name||'轮空')}</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭公会战报">×</button></header><div class="war-versus-summary"><div><h3>${esc(r.match.left_name||'轮空')}</h3><p>${r.stats?.[0]?`可继续参战 ${r.stats[0].active} / ${r.stats[0].members} 人`:'等待战况'}</p></div><strong>VS</strong><div><h3>${esc(r.match.right_name||'轮空')}</h3><p>${r.stats?.[1]?`可继续参战 ${r.stats[1].active} / ${r.stats[1].members} 人`:'等待战况'}</p></div></div><p class="war-judgment">${esc(r.match.decision||'正在进行')}</p><div class="war-report-toolbar"><span class="war-muted">按波次查看成员战斗</span>${r.match.status==='played'&&r.bouts.length?'<button class="g-button" data-gw-sequence>▶ 全场回放</button>':''}</div>${waves.map(wave=>`<details class="war-wave" open><summary>第 ${wave} 波<span>同波队伍同时作战 · 存活成员残血接力</span></summary>${r.bouts.filter(b=>b.wave===wave).map(b=>`<article class="war-pair"><div><span><strong>${esc(b.left_name)}</strong><small>${esc(b.left_out||'残血继续参战')}</small><em>${guildWarHealthMarkup(b.end_health?.[0])}</em></span><i>VS</i><span><strong>${esc(b.right_name)}</strong><small>${esc(b.right_out||'残血继续参战')}</small><em>${guildWarHealthMarkup(b.end_health?.[1])}</em></span></div><div><span class="war-muted">${esc(b.decision||'')}</span><button class="g-button" data-gw-replay="${b.round},${b.slot},${b.wave},${b.pair}" data-gw-replay-edition="${esc(b.edition)}">▶ 战斗回放</button></div></article>`).join('')}</details>`).join('')||'<p class="war-empty">暂无成员战斗；轮空不产生虚假战报。</p>'}${guildWarPager('report',r.page)}${guildWarStatsMarkup(r)}${guildWarWaitingMarkup(r)}`;
}
function paintGuildWar(){if(typeof renderGuildChrome==='function')renderGuildChrome();const body=document.getElementById('guildwar-body');if(!body||!guildWarUI.view)return;const viewport=body.closest('.guild-viewport'),y=viewport?viewport.scrollTop:window.scrollY;body.innerHTML=guildWarMarkup(guildWarUI.view);body.onclick=guildWarClick;body.onchange=guildWarChange;body.onkeydown=guildWarTabKey;if(viewport)viewport.scrollTop=y;else if(y&&typeof window.scrollTo==='function')window.scrollTo(0,y);}
function guildWarTick(){clearTimeout(guildWarUI.clock);if(guildWarUI.epoch!==Store.sessionEpoch||document.body.dataset.page!=='page-guildwar'||!guildWarUI.view)return;const body=document.getElementById('guildwar-body'),v=guildWarUI.view,label=body.querySelector('[data-gw-countdown]');if(label)label.textContent=Store.serverNow()>=v.next.start_at?'报名截止，正在读取锁定结果…':`截止 ${guildWarTime(v.next.start_at)} · 剩余 ${Math.ceil((v.next.start_at-Store.serverNow())/60000)} 分钟`;if(!guildWarEditable())body.querySelectorAll('[data-gw-slot],[data-gw-save],[data-gw-cancel]').forEach(el=>el.disabled=true);guildWarUI.clock=setTimeout(guildWarTick,500);}
async function renderGuildWar(force=false){
  if(typeof renderGuildChrome==='function')renderGuildChrome();
  if(document.body.dataset.page!=='page-guildwar'||document.hidden||!requireGame())return;const epoch=Store.sessionEpoch;
  if(guildWarUI.epoch!==epoch){stopGuildWarUpdates();Object.assign(guildWarUI,{epoch,view:null,draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,read:null,failures:0,section:'entry',picker:null,pages:{history:1,board:1,matches:1}});}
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
  const islandButton=event.target.closest('[data-gw-island]');if(islandButton){const article=islandButton.closest('.resource-island'),expanded=islandButton.getAttribute('aria-expanded')!=='true';article.classList.toggle('is-expanded',expanded);islandButton.setAttribute('aria-expanded',String(expanded));return;}
  const sectionButton=event.target.closest('[data-gw-section]');if(sectionButton){guildWarUI.section=sectionButton.dataset.gwSection;paintGuildWar();return;}
  const control=event.target.closest('button');if(control?.hasAttribute('data-gw-close')){control.closest('dialog').close();guildWarUI.picker=null;return;}
  const b=event.target.closest('button');if(!b||b.disabled||guildWarUI.busy||!Store.ready()||guildWarUI.epoch!==Store.sessionEpoch)return;
  if(b.dataset.nav)return nav(b.dataset.nav);const v=guildWarUI.view,epoch=Store.sessionEpoch;
  if(b.dataset.gwFleet){fleetScreen.tab=b.dataset.gwFleet;return nav('page-fleet');}
  if(b.hasAttribute('data-gw-refresh'))return renderGuildWar(true);
  if(b.hasAttribute('data-gw-rules')){const rules=document.getElementById('gw-rules');if(!rules.open)rules.showModal();return;}
  if(b.hasAttribute('data-gw-roster')){const member=v.entries[Number(b.dataset.gwRoster)];if(member)guildWarOpenDialog(`<p class="war-muted">${esc(member.name)}</p><div class="war-team">${member.squad.map((id,i)=>guildWarCharacter(id,i)).join('')}</div>`);return;}
  if(b.hasAttribute('data-gw-edit')){
    if(!guildWarEditable())return;
    const slot=Number(b.dataset.gwEdit);
    if(!guildWarUI.picker||!b.closest('dialog'))guildWarUI.picker={slot,squad:[...guildWarUI.draft]};else guildWarUI.picker.slot=slot;
    return guildWarRenderPicker();
  }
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
