const bountyUI={epoch:-1,request:0,view:null,draft:null,dirty:false,busy:false,version:0,choice:'',timer:null,clock:null,read:null,failures:0,replayRequest:0,tab:'arena',picker:null};
function stopBountyUpdates(){clearTimeout(bountyUI.timer);clearTimeout(bountyUI.clock);bountyUI.request++;bountyUI.replayRequest++;}
function bountyName(id){return GIRLS.find(g=>g.id===id)?.name||id;}
function bountyDraftLegal(ids=bountyUI.draft?.flat()||[]){return ids.length===18&&ids.every(id=>id&&SAVE.girls[id]?.star>0)&&new Set(ids).size===18;}
function bountyEditable(v=bountyUI.view){
  if(!v||!v.can_edit||bountyUI.epoch!==Store.sessionEpoch)return false;
  const now=Store.serverNow();
  return v.day.status==='open'?now<v.cutoff:v.day.status==='preparing'&&v.me?.status==='active'&&now<v.lock_at;
}
function bountyDraftCurrent(v=bountyUI.view){return bountyUI.choice===v.intent_choice&&bountyUI.version===(v.me?.version||0);}
function bountyTime(ms){return new Date(ms).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});}
function bountyCountdown(ms){const seconds=Math.max(0,Math.ceil((ms-Store.serverNow())/1000));return `${Math.floor(seconds/60)}分${String(seconds%60).padStart(2,'0')}秒`;}
function bountyStatus(v){
  const now=Store.serverNow(),me=v.me;
  if(me?.status==='champion')return '本届冠军 · 最终第 1 名';
  if(me?.status==='eliminated')return `第 ${me.round} 轮淘汰 · 最终第 ${me.rank} 名已锁定`;
  if(v.day.status==='completed'||v.day.status==='settled')return '本届比赛已结束';
  if(!me)return now<v.cutoff?'报名开放':'今日报名已截止';
  if(v.day.status==='open')return now<v.cutoff?'已报名 · 19:30 抽签配对':'报名已截止 · 等待抽签';
  if(now>=v.start)return `第 ${v.day.round} 轮正在自动结算`;
  if(now>=v.lock_at||v.day.status==='locked')return `第 ${v.day.round} 轮阵容已锁定 · ${bountyCountdown(v.start)}后自动开战`;
  return `第 ${v.day.round} 轮${v.match?.right_id===0?'轮空，等待晋级':'已配对'} · ${bountyCountdown(v.lock_at)}后锁定 · ${bountyTime(v.start)} 自动开战`;
}
function bountyHistoryMarkup(history){
  return history.map(m=>`<article class="guild-task"><h4>${esc(m.day)} · 第 ${m.round} 轮</h4>${m.status==='bye'?`<p>${esc(m.left_name)} 轮空晋级</p>`:`<p>${esc(m.left_name)} ${m.left_score} : ${m.right_score} ${esc(m.right_name)}</p><div class="fleet-actions">${[1,2,3].map(n=>`<button class="fleet-button" data-bounty-replay="${n}" data-bounty-day="${esc(m.day)}" data-bounty-round="${m.round}" ${n<=m.left_score+m.right_score?'':'disabled'}>第 ${n} 局${n>m.left_score+m.right_score?' · 未进行':''}</button>`).join('')}</div>`}</article>`).join('')||'<p>尚无已结束轮次</p>';
}
function bountyIcon(name) {
  const cell={info:0,trophy:1,ranks:1,battle:2,swords:2,coin:3,guild:4,gift:5,shop:5}[name];
  if(cell!==undefined)return `<span class="competition-icon bounty-icon" data-competition-icon="${cell}" aria-hidden="true"></span>`;
  const art = { battle:'swords', ranks:'podium', record:'journal', info:'guide', edit:'scroll', up:'arrow', down:'arrow', plus:'add', copy:'journal', preview:'target', people:'squad' }[name] || name;
  return `<span class="ui-art bounty-icon${name === 'up' || name === 'down' ? ` art-${name}` : ''}" data-art="${art}" aria-hidden="true"></span>`;
}
function bountyCard(id,slot,team,editable=true){
  const girl=GIRLS.find(g=>g.id===id),owned=SAVE.girls[id],label=girl?.name||'选择角色';
  return `<button type="button" class="unit-card ${girl?.rarity?.toLowerCase()||'empty-card'}" ${editable && typeof trainingFrame === "function" ? trainingFrame(owned) : ""} ${editable?`data-bounty-edit="${team},${slot}" data-bounty-team="${team}" data-bounty-slot="${slot}" draggable="${!!id}" ${bountyEditable()&&bountyDraftCurrent()&&!bountyUI.busy?'':'disabled'}`:'tabindex="-1"'} aria-label="${esc(label)}，${slot<3?'前排':'后排'}第 ${slot%3+1} 位">${girl?.img?`<img class="unit-image" src="${esc(girl.img)}" alt="" loading="lazy">`:'<span class="empty-portrait">＋</span>'}<span class="unit-position">${slot<3?'前':'后'} ${slot%3+1}</span>${girl?`<span class="unit-rarity">${esc(girl.rarity||'')}</span>`:''}<span class="unit-caption"><strong>${esc(label)}</strong><small>${owned?`Lv.${owned.level||1} · ${owned.star} 星`:'等待伙伴入队'}</small></span>${editable?`<span class="card-hover">${bountyIcon('edit')}</span>`:''}</button>`;
}
function bountySaveState(v){return bountyUI.busy?'保存中…':bountyUI.dirty?'有未保存修改':v.me?'阵容已保存':'尚未报名';}
function bountyTeamsMarkup(v){return bountyUI.draft.map((team,i)=>`<article class="team"><div class="team-head"><div class="team-title"><div><strong>第 ${i+1} 队</strong><small>${['先锋','中坚','决胜'][i]}</small><span class="team-status">${bountyIcon('check')} ${team.filter(Boolean).length} / 6 位</span></div></div><div class="team-actions"><span class="team-power"><small>已保存战力</small>${v.me?.power?.[i]?.toLocaleString()||'—'}</span><span class="reorder">${[-1,1].map(d=>`<button type="button" class="icon-button" data-bounty-swap="${i},${i+d}" aria-label="第 ${i+1} 队${d<0?'提前':'延后'}出场" ${i+d<0||i+d>2||!bountyEditable()||!bountyDraftCurrent()||bountyUI.busy?'disabled':''}>${bountyIcon(d<0?'up':'down')}</button>`).join('')}</span><button class="text-button" data-bounty-edit="${i},0" ${!bountyEditable()||!bountyDraftCurrent()||bountyUI.busy?'disabled':''}>${bountyIcon('edit')} 编队</button></div></div><div class="card-row">${team.map((id,j)=>bountyCard(id,j,i)).join('')}</div><div class="line-hint"><span>前排 1–3 · 后排 4–6</span><span>${bountyIcon(bountyUI.dirty?'info':'check')} ${bountySaveState(v)}</span></div>${v.opponent?`<div class="bounty-opponent"><small>对位：${esc(v.opponent.name)} · 战力 ${v.opponent.power[i].toLocaleString()}</small><div class="card-row">${v.opponent.squads[i].map((id,j)=>bountyCard(id,j,i,false)).join('')}</div></div>`:v.match?.right_id===0?'<p class="notice">本轮轮空，等待自动晋级</p>':''}</article>`).join('');}
function bountyBoardMarkup(v,preview=false){
  const day = v.board_day || v.board[0]?.day;
  if(preview) {
    if(!v.board.length)return '<p class="notice">首届比赛结束后公布榜单。</p>';
    return `${day?`<p class="schedule-date">${esc(day)} · 已公布</p>`:''}${v.board.slice(0,3).map(e=>`<div class="leader-row"><span class="leader-rank">${e.rank}</span><div><strong>${esc(e.name)}</strong><small>${e.status==='champion'?'冠军':`第 ${e.round} 轮淘汰`}</small></div><span class="leader-score">第 ${e.rank} 名</span></div>`).join('')}`;
  }
  return `<div class="content-heading"><div><h2>赏金排行榜</h2><p>${day?`${esc(day)} · `:''}最新一期最终名次 · 展示前 100 条记录</p></div><button class="secondary" data-bounty-tab="rewards">查看排名奖励</button></div><div class="table-wrap"><table class="board-table"><thead><tr><th>排名</th><th>舰长</th><th>比赛轮次</th><th>状态</th></tr></thead><tbody>${v.board.map(e=>`<tr><td>${e.rank}</td><td>${esc(e.name)}</td><td>第 ${e.round} 轮</td><td>${e.status==='champion'?'冠军':'名次已锁定'}</td></tr>`).join('')||'<tr><td colspan="4">首届比赛结束后公布榜单</td></tr>'}</tbody></table></div>`;
}
function bountyRewardsMarkup(v){return `<div class="content-heading"><div><h2>排名奖励</h2><p>每日比赛结束且到达 21:00 后，通过邮件发放</p></div></div><section class="reward-banner"><div><h3>${v.me?.rank?`当前第 ${v.me.rank} 名`:'踏上竞技场，争取你的赏金'}</h3><p>三队交锋，决出今日冠军。排名锁定后等待奖励邮件。</p></div><button class="secondary" data-nav="page-mail">前往邮件 →</button></section><div class="table-wrap"><table class="reward-table"><thead><tr><th>名次</th><th>限定券</th><th>宝石抽卡券</th><th>芯片抽卡券</th><th>赏金币</th></tr></thead><tbody>${v.rewards.map((r,i)=>`<tr><td>${r.max_rank?`${i?v.rewards[i-1].max_rank+1:1}${r.max_rank>(i?v.rewards[i-1].max_rank+1:1)?'–'+r.max_rank:''}`:'其余名次'}</td><td>× ${r.tickets}</td><td>× ${r.tickets}</td><td>× ${r.tickets}</td><td>${r.coins.toLocaleString()}</td></tr>`).join('')}</tbody></table></div>`;}
function bountyShopMarkup(v){
  const filter=bountyUI.shopFilter||'all';
  const filters={all:'全部',chests:'自选宝箱',SSR:'SSR',SR:'SR',S:'S',R:'R',A:'A',B:'B'};
  const offers=v.offers.filter(o=>filter==='all'||(filter==='chests'?!o.resource.startsWith('shard:'):GIRLS.find(g=>g.id===o.resource.slice(6))?.rarity===filter));
  return `<div class="content-heading"><h2>${bountyIcon('shop')}赏金商店</h2><span class="badge gold">每周一 00:00 重置限购</span></div><nav class="bounty-shop-filters" aria-label="商品分类">${Object.entries(filters).map(([id,name])=>`<button class="secondary" data-bounty-shop-filter="${id}" aria-pressed="${id===filter}">${name}</button>`).join('')}</nav><div class="shop-grid">${offers.map(o=>{
    const shard=o.resource.startsWith('shard:'),id=shard?o.resource.slice(6):o.resource,g=shard?GIRLS.find(g=>g.id===id):null,bought=SAVE.bounty?.bought?.[o.id]||0;
    const label=shard?`${bountyName(id)}碎片`:(typeof itemInfo==='function'?itemInfo(id).name:Store.profile?.items?.items?.[id]?.name||id);
    const art=typeof itemIcon==='function'?itemIcon(o.resource):g?.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:bountyIcon('gift');
    return `<article class="shop-card bounty-offer" data-offer-kind="${shard?'shard':'chest'}"><div class="shop-portrait" aria-label="${esc(label)}">${art}</div><div class="shop-body"><h3>${esc(label)}<small>×${o.amount}</small></h3><div class="shop-meta"><span>持有 ${shard?SAVE.girls[id]?.shards||0:SAVE.mats[id]||0}</span><span>限购 ${bought} / ${o.limit}</span></div><div class="shop-buy"><span class="shop-price" aria-label="${o.price} 赏金币">${bountyIcon('coin')}${o.price.toLocaleString()}</span><button class="secondary" data-bounty-buy="${esc(o.id)}" aria-label="兑换${esc(label)}" ${bountyUI.busy||bought>=o.limit||(SAVE.mats.bounty_coin||0)<o.price?'disabled':''}>${bought>=o.limit?'已售罄':(SAVE.mats.bounty_coin||0)<o.price?'余额不足':'兑换'}</button></div></div></article>`;
  }).join('')||'<p class="notice">此分类暂无商品</p>'}</div><p class="notice">宝箱兑换后在背包选择奖励。碎片不含强者世界及其它商店专属角色。</p>`;
}

function bountyMarkup(v){
  const me=v.me,tab=bountyUI.tab||'arena',canSave=bountyEditable(v)&&bountyDraftCurrent(v)&&!bountyUI.busy;
  const tabs={arena:'编队与备战',ranking:'赏金排行榜',rewards:'排名奖励',shop:'赏金商店'},icons=['swords','trophy','gift','shop'];
  const first=v.rewards[0],history=v.history||[];
  const portrait=GIRLS.find(g=>g.id===SAVE.squad[0]),name=Store.profile?.name||'船长',level=SAVE.captain?.level;
  const navButtons=(side=false)=>Object.entries(tabs).map(([key,title],i)=>`<button type="button" data-bounty-tab="${key}" class="${tab===key?'active':''}" aria-pressed="${tab===key}">${bountyIcon(icons[i])}<span>${side&&key==='arena'?'赏金竞技场':title}</span>${side&&tab===key?'<span class="nav-dot"></span>':''}</button>`).join('');
  return `<aside class="sidebar"><button type="button" class="brand" data-nav="page-home" aria-label="返回主页"><span class="brand-emblem">${bountyIcon('star')}</span><span>星霜少女</span></button><div class="side-label">竞技中心</div><nav class="side-nav" aria-label="竞技中心">${navButtons(true)}</nav><div class="side-season"><div class="season-line"><span></span></div><small>${esc(v.day.day)} · 每日赛事</small></div><div class="side-bottom"><span class="connection-dot"></span> 自动赛程<button data-bounty-rules aria-label="玩法说明">${bountyIcon('info')}</button></div></aside><div class="app-shell"><header class="topbar"><div class="breadcrumb"><button data-nav="page-home">主页</button><b>/</b><span>竞技中心</span><b>/</b><strong>${tab==='arena'?'赏金竞技场':tabs[tab]}</strong></div><div class="account-bar"><div class="coin-balance">${bountyIcon('coin')}<span>${(SAVE.mats.bounty_coin||0).toLocaleString()}</span><small>赏金币</small></div><span class="account-divider"></span>${portrait?.img?`<img src="${esc(portrait.img)}" alt="我的头像">`:`<span class="account-avatar">${bountyIcon('star')}</span>`}<div class="account-name">${esc(name)}<small>${level?`Lv. ${level} 舰长`:'舰长资料待同步'}</small></div></div></header><main><section class="hero"><div class="hero-landscape"></div><div class="hero-lines"></div><img class="hero-character" src="assets/gen/ui-dragon.webp" alt="龙音"><div class="hero-copy"><div class="hero-kicker"><span class="season-pill">每日赛事</span></div><h1>赏金竞技场</h1><div class="hero-tags"><span>三支队伍</span><i></i><span>三局两胜</span><i></i><span>策略换序</span></div></div><button class="hero-rules competition-help" data-bounty-rules aria-label="赏金竞技场玩法规则" title="玩法规则">${bountyIcon('info')}</button></section><section class="stats-strip" aria-label="我的比赛数据"><div class="stat-rank"><span class="rank-emblem">${bountyIcon('trophy')}</span><div><small>参赛状态</small><strong>${me?({active:'已报名',champion:'本届冠军',eliminated:'名次已锁定'}[me.status]||'已报名'):'等待报名'}</strong></div></div><div><small>比赛轮次</small><strong>${v.day.round||'—'}</strong></div><div><small>当前排名</small><strong>${me?.rank?'# '+me.rank:'未锁定'}</strong></div><div><small>出战角色</small><strong>${bountyUI.draft.flat().filter(Boolean).length} <em>/ 18 位</em></strong></div><div><small>已结束轮次</small><strong>${history.length}</strong></div></section><nav class="page-tabs" aria-label="赏金竞技场栏目">${navButtons()}<span class="save-state" role="status" data-bounty-save-status>${bountyIcon(bountyUI.dirty?'info':'check')}${bountySaveState(v)}</span></nav>
  <div ${tab==='arena'?'':'hidden'}><div class="arena-layout"><section><div class="section-heading"><h2>我的出战队伍 <span>${bountyUI.draft.filter(t=>t.every(Boolean)).length} / 3 队</span></h2><button class="text-button" data-bounty-history>战斗记录 ${bountyIcon('arrow')}</button></div>${bountyTeamsMarkup(v)}${typeof formationBench==='function'?formationBench('bounty'):''}<div class="strategy-tip">${bountyIcon('info')}<p><strong>策略小贴士</strong> · 点击卡牌更换角色，用 ↑ ↓ 调整整队出场顺序。每轮锁定前可根据对手阵容调整，争取两局胜利。</p></div></section><aside class="aside-stack"><section class="panel"><div class="panel-heading"><h3>今日赛程</h3><span class="badge gold">${me?'已报名':'等待报名'}</span></div><p class="schedule-date">${esc(v.day.day)} · 北京时间 UTC+8</p><div class="schedule"><div class="schedule-item current"><span>报名与编队</span><strong>开放备战</strong></div><div class="schedule-item"><span>报名截止</span><strong>19:30</strong></div><div class="schedule-item"><span>首轮开战</span><strong>20:00</strong></div></div><div class="registration"><p data-bounty-countdown>${esc(bountyStatus(v))}</p><p data-bounty-legality>${bountyDraftLegal()?'三支队伍已就绪 · 18 / 18 位':'请填满三队，每名角色只能出现一次。'}</p><button class="primary full" data-bounty-save ${canSave&&bountyDraftLegal()?'':'disabled'}>${me?'保存三队配置':'保存并报名'} ${bountyIcon('arrow')}</button><button class="preview-link" data-bounty-reload ${bountyUI.busy?'disabled':''}>读取服务器配置</button>${me&&v.day.status==='open'&&Store.serverNow()<v.cutoff?`<button class="preview-link" data-bounty-cancel ${canSave?'':'disabled'}>取消今日报名</button>`:''}<small>报名后自动出战 · 离线也能参赛</small>${!bountyDraftCurrent(v)?'<p role="alert">轮次或服务器阵容已更新，草稿已保留。请读取服务器配置后重新调整。</p>':''}</div></section><section class="panel leader-panel"><div class="panel-heading"><h3>最新榜单前三名</h3>${bountyIcon('trophy')}</div><div class="leader-preview">${bountyBoardMarkup(v,true)}</div><button class="preview-link" data-bounty-tab="ranking">查看完整排行榜 ${bountyIcon('arrow')}</button></section><section class="panel reward-preview"><div class="panel-heading"><h3>登顶赏金</h3>${bountyIcon('gift')}</div><p>本届第 1 名${first?` · 另有 ${first.coins.toLocaleString()} 赏金币`:''}</p><div class="mini-rewards">${['limited_ticket','gem_ticket','chip_ticket'].map((id,n)=>`<div class="mini-reward">${typeof itemToken==='function'?itemToken(id,first?.tickets??'—'):`${first?.tickets??'—'}<small>${['限定券','宝石抽卡券','芯片抽卡券'][n]}</small>`}</div>`).join('')}</div></section></aside></div><details class="bounty-history"><summary>我的比赛记录 · 最近 30 天</summary>${bountyHistoryMarkup(history)}</details></div>
  <section id="bounty-ranking" ${tab==='ranking'?'':'hidden'}>${bountyBoardMarkup(v)}</section><section ${tab==='rewards'?'':'hidden'}>${bountyRewardsMarkup(v)}</section><section ${tab==='shop'?'':'hidden'}>${bountyShopMarkup(v)}</section><footer class="footer"><span>星霜少女 <i>·</i> 赏金竞技场</span><button data-nav="page-home">返回主页 →</button></footer></main></div><dialog class="bounty-dialog" aria-label="赏金竞技场详情"></dialog>`;
}
function bountyOpenDialog(content){const dialog=document.querySelector('#bounty-body .bounty-dialog');dialog.innerHTML=content;if(!dialog.open)dialog.showModal();}
function bountyDialogHeading(title,subtitle=''){return `<div class="modal-head"><div><h2>${title}</h2><p>${subtitle}</p></div><button class="icon-button" data-bounty-close aria-label="关闭">${bountyIcon('close')}</button></div>`;}
function bountyRenderPicker(){
  const p=bountyUI.picker;if(!p)return;
  bountyOpenDialog(`${bountyDialogHeading(`编辑第 ${p.team+1} 队`,'先选一个站位，再选角色。已上阵角色会交换双方站位。')}<div class="modal-body"><div class="modal-team">${p.teams[p.team].map((id,j)=>`<div class="${j===p.slot?'selected':''}">${bountyCard(id,j,p.team)}</div>`).join('')}</div><div class="picker-tools"><input type="search" data-bounty-search placeholder="搜索角色名称" aria-label="搜索角色名称" value="${esc(p.search||'')}"><select data-bounty-rarity aria-label="筛选稀有度"><option value="all">全部稀有度</option>${['SSR','SR','R'].map(r=>`<option value="${r}" ${p.rarity===r?'selected':''}>${r}</option>`).join('')}</select></div><div class="picker-grid" data-formation-bench="bounty">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<button class="unit-card ${g.rarity?.toLowerCase()||''}" draggable="true" data-bounty-pick="${esc(g.id)}" data-picker-name="${esc(g.name)}" data-picker-rarity="${esc(g.rarity||'')}">${g.img?`<img class="unit-image" src="${esc(g.img)}" alt="" loading="lazy">`:'<span class="empty-portrait">✦</span>'}<span class="unit-rarity">${esc(g.rarity||'')}</span><span class="unit-caption"><strong>${esc(g.name)}</strong><small>${p.teams.flat().includes(g.id)?'已上阵 · 点击换位':'可上阵'}</small></span></button>`).join('')}</div></div><div class="modal-footer"><span>确认后仍需保存三队配置，才会用于本轮比赛。</span><button class="secondary" data-bounty-close>取消</button><button class="primary" data-bounty-apply>确认编队 ${bountyIcon('check')}</button></div>`);
  bountyPickerFilter();
}

function paintBounty(){const body=document.getElementById('bounty-body');if(!body||!bountyUI.view)return;body.innerHTML=bountyMarkup(bountyUI.view);body.onclick=bountyClick;body.onchange=bountyChange;body.oninput=bountyPickerFilter;}
function resetBountyDraft(v){const teams=v.me?.squads||SAVE.bounty?.squads||[];bountyUI.draft=Array.from({length:3},(_,i)=>Array.from({length:6},(_,j)=>teams[i]?.[j]||(i===0?SAVE.squad[j]||'':'')));bountyUI.dirty=false;bountyUI.version=v.me?.version||0;bountyUI.choice=v.intent_choice;}
function bountyTick(){
  clearTimeout(bountyUI.clock);
  if(bountyUI.epoch!==Store.sessionEpoch||document.body.dataset.page!=='page-bounty'||!bountyUI.view)return;
  const body=document.getElementById('bounty-body'),label=body.querySelector('[data-bounty-countdown]');
  if(label)label.textContent=bountyStatus(bountyUI.view);
  if(!bountyEditable()||!bountyDraftCurrent())body.querySelectorAll('[data-bounty-team],[data-bounty-swap],[data-bounty-save],[data-bounty-cancel]').forEach(el=>el.disabled=true);
  bountyUI.clock=setTimeout(bountyTick,500);
}
async function renderBounty(){
  if(document.body.dataset.page!=='page-bounty'||document.hidden||!requireGame())return;
  const epoch=Store.sessionEpoch;
  if(bountyUI.epoch!==epoch){stopBountyUpdates();Object.assign(bountyUI,{epoch,view:null,draft:null,dirty:false,busy:false,version:0,choice:'',read:null,failures:0,tab:'arena',picker:null});}
  if(bountyUI.busy)return;
  if(bountyUI.read){if(bountyUI.read.request!==bountyUI.request)bountyUI.read.queued=true;return bountyUI.read.promise;}
  clearTimeout(bountyUI.timer);
  const read={epoch,request:++bountyUI.request,queued:false};bountyUI.read=read;
  const body=document.getElementById('bounty-body');if(!bountyUI.view)body.innerHTML='<p role="status">正在读取比赛…</p>';
  const current=()=>epoch===Store.sessionEpoch&&read.request===bountyUI.request&&document.body.dataset.page==='page-bounty'&&!document.hidden;
  read.promise=(async()=>{try{
    const view=await Store.api(SITE.ep.bounty,'GET');if(!current())return;
    bountyUI.failures=0;
    Store.applyState(view);const newDay=bountyUI.view?.day.day!==view.day.day;bountyUI.view=view;
    if(!bountyUI.dirty||newDay)resetBountyDraft(view);
    if(!body.querySelector('dialog[open]')&&(!bountyUI.dirty||!body.contains(document.activeElement)||!bountyEditable()||!bountyDraftCurrent()))paintBounty();
    bountyTick();renderTopbar();
  }catch(e){if(current()){bountyUI.failures=Math.min(3,bountyUI.failures+1);if(bountyUI.failures===1)toast(e.message);if(!bountyUI.view)body.innerHTML='<p role="status">暂时无法读取比赛，正在等待重连。</p><button class="fleet-button" onclick="renderBounty()">重试</button>';}}
  finally{if(bountyUI.read===read){bountyUI.read=null;if(epoch===Store.sessionEpoch&&document.body.dataset.page==='page-bounty'&&!document.hidden&&!bountyUI.busy){if(read.queued)return renderBounty();clearTimeout(bountyUI.timer);bountyUI.timer=setTimeout(renderBounty,Math.min(30000,5000*2**bountyUI.failures));}}}})();
  return read.promise;
}
function bountyPickerFilter(event){
  const p=bountyUI.picker,el=event?.target;if(!p)return;
  if(el?.hasAttribute('data-bounty-search'))p.search=el.value;
  if(el?.hasAttribute('data-bounty-rarity'))p.rarity=el.value;
  let count=0;
  document.querySelectorAll('[data-bounty-pick]').forEach(card=>{card.hidden=!card.dataset.pickerName.toLocaleLowerCase().includes((p.search||'').trim().toLocaleLowerCase())||(p.rarity&&p.rarity!=='all'&&card.dataset.pickerRarity!==p.rarity);if(!card.hidden)count++;});
  const grid=document.querySelector('#bounty-body .picker-grid');if(!grid)return;
  grid.querySelector('.empty')?.remove();if(!count)grid.insertAdjacentHTML('beforeend','<p class="empty" role="status">没有符合条件的角色</p>');
}
function bountyChange(event){if(event.target.hasAttribute('data-bounty-rarity'))return bountyPickerFilter(event);const select=event.target.closest('[data-bounty-team]');if(!select||select.disabled||bountyUI.busy||!bountyEditable()||!bountyDraftCurrent())return;const i=Number(select.dataset.bountyTeam),j=Number(select.dataset.bountySlot);bountyUI.draft[i][j]=select.value;bountyUI.dirty=true;paintBounty();}
function swapBountyTeams(i,j){if(bountyUI.busy||!bountyEditable()||!bountyDraftCurrent()||![0,1,2].includes(i)||![0,1,2].includes(j)||i===j)return;[bountyUI.draft[i],bountyUI.draft[j]]=[bountyUI.draft[j],bountyUI.draft[i]];bountyUI.dirty=true;paintBounty();}
async function bountyClick(event){
  const control=event.target.closest('button');
  if(control?.hasAttribute('data-bounty-close')){control.closest('dialog').close();bountyUI.picker=null;return;}
  const b=event.target.closest('button');if(!b||b.disabled||bountyUI.busy||!Store.ready()||bountyUI.epoch!==Store.sessionEpoch)return;
  const v=bountyUI.view,epoch=Store.sessionEpoch;
  if(b.dataset.nav)return nav(b.dataset.nav);
  if(b.dataset.bountyShopFilter){bountyUI.shopFilter=b.dataset.bountyShopFilter;paintBounty();return;}
  if(b.dataset.bountyTab){bountyUI.tab=b.dataset.bountyTab;paintBounty();return;}
  if(b.hasAttribute('data-bounty-history'))return bountyOpenDialog(`${bountyDialogHeading('我的比赛记录','最近 30 天 · 各轮自动保存')}<div class="modal-body">${bountyHistoryMarkup(v.history||[])}</div>`);
  if(b.hasAttribute('data-bounty-rules'))return bountyOpenDialog(`${bountyDialogHeading('赏金竞技场 · 玩法说明')}<div class="modal-body rules-body"><h3>01 / 报名与编队</h3><p>19:30 截止报名并抽签，20:00 首轮自动开战。三队各 6 人，18 名角色不得重复。培养或换装后，请在本轮锁定前重新保存。</p><h3>02 / 三局两胜</h3><p>每轮三局两胜，2:0 时第三局不进行。败者淘汰、锁定名次，胜者自动抽签进入下一轮，直至决出冠军。奇数人数时一人轮空。</p><h3>03 / 调整与锁定</h3><p>每轮开战前 30 秒锁定；锁定前可调整角色、站位和三队顺序。下一轮等待 ${v.day.wait_seconds/60} 分钟。比赛使用最后成功保存的完整配置。</p><h3>04 / 排名与赏金</h3><p>同轮淘汰者并列名次。比赛结束且到达 21:00 后发放排名邮件。第 1 名获得 1000 赏金币，后续档位递减。赏金商店每周一 00:00 重置限购；宝箱兑换后在背包选择奖励。</p></div>`);
  if(b.dataset.bountyEdit){
    if(!bountyEditable()||!bountyDraftCurrent())return;
    const [team,slot]=b.dataset.bountyEdit.split(',').map(Number);
    if(!bountyUI.picker||!b.closest('dialog'))bountyUI.picker={team,slot,search:'',rarity:'all',teams:bountyUI.draft.map(t=>[...t])};
    else Object.assign(bountyUI.picker,{team,slot});
    return bountyRenderPicker();
  }
  if(b.dataset.bountyPick){
    const p=bountyUI.picker,id=b.dataset.bountyPick;if(!p||!bountyEditable()||!bountyDraftCurrent()||!SAVE.girls[id]?.star)return;
    const old=p.teams[p.team][p.slot];
    for(const team of p.teams){const at=team.indexOf(id);if(at>=0)team[at]=old;}
    p.teams[p.team][p.slot]=id;return bountyRenderPicker();
  }
  if(b.hasAttribute('data-bounty-apply')){
    if(!bountyUI.picker||!bountyEditable()||!bountyDraftCurrent())return toast('本轮已锁定或阵容已更新，请关闭编队并重新读取。');
    bountyUI.draft=bountyUI.picker.teams;bountyUI.dirty=true;bountyUI.picker=null;b.closest('dialog').close();paintBounty();return;
  }
  if(b.dataset.bountySwap){const [i,j]=b.dataset.bountySwap.split(',').map(Number);return swapBountyTeams(i,j);}
  if(b.hasAttribute('data-bounty-reload')){if(bountyUI.dirty&&!window.confirm('放弃未保存修改并读取服务器配置？'))return;bountyUI.dirty=false;return renderBounty();}
  if(b.dataset.bountyReplay){const token=++bountyUI.replayRequest,current=()=>epoch===Store.sessionEpoch&&token===bountyUI.replayRequest&&document.body.dataset.page==='page-bounty';try{const day=b.dataset.bountyDay,round=b.dataset.bountyRound,bout=b.dataset.bountyReplay;const report=await Store.api(`${SITE.ep.bountyReplay}?day=${encodeURIComponent(day)}&round=${round}&bout=${bout}`,'GET');if(current()){document.querySelectorAll('#bounty-body dialog[open]').forEach(dialog=>dialog.close());showActivityBattle(report,`bounty-${day}-${round}-${bout}`);}}catch(e){if(current())toast(e.message);}return;}
  let action,fields={choice:bountyUI.choice,count:bountyUI.version};
  if(b.dataset.bountyBuy){action='bounty_shop';fields={choice:v.day.day,count:1,item_id:b.dataset.bountyBuy};}
  else {
    if(!bountyEditable()||!bountyDraftCurrent())return;
    if(b.hasAttribute('data-bounty-save')){if(!bountyDraftLegal())return;action='bounty_save';fields.squad=bountyUI.draft.flat();}
    else if(b.hasAttribute('data-bounty-cancel')){if(Store.serverNow()>=v.cutoff||!window.confirm('取消今日报名？19:30 前可以重新报名。'))return;action='bounty_cancel';}
    else return;
  }
  bountyUI.busy=true;bountyUI.request++;clearTimeout(bountyUI.timer);paintBounty();
  try{const result=await Store.mutate(action,fields);if(epoch!==Store.sessionEpoch||!result)return;if(action!=='bounty_shop')bountyUI.dirty=false;toast(result.drops?.join(' · ')||'今日报名已取消');}
  finally{if(epoch===Store.sessionEpoch){bountyUI.busy=false;if(document.body.dataset.page==='page-bounty')await renderBounty();}}
}
document.addEventListener('visibilitychange',()=>{if(document.body.dataset.page==='page-bounty'){if(document.hidden)stopBountyUpdates();else{bountyTick();renderBounty();}}});
window.addEventListener('online',()=>{if(document.body.dataset.page==='page-bounty'&&!document.hidden){bountyUI.failures=0;renderBounty();}});
