/* Trial progress, draws, rewards and combat are supplied by the server. */
const towerUI={tab:'climb',shopTab:'shards',view:null,epoch:-1,request:0,busy:false,panel:null};
let lastActivityBattle=null;
let towerScene=null;
function stopTowerScene(){towerScene?.dispose();towerScene=null;}

function towerArt(icon){return `<span class="tower-art" data-tower-art="${icon}" aria-hidden="true"></span>`;}
function towerLoot(prizes){return `<ul class="tower-loot">${Object.entries(prizes||{}).filter(([,n])=>n>0).map(([id,n])=>`<li>${typeof itemToken==='function'?itemToken(id,n):`${esc(towerResource(id))} ×${n}`}</li>`).join('')}</ul>`;}
function towerHistoryCount(){return (towerUI.view?.history_rewards||[]).filter(r=>r.floor<=SAVE.tower.best&&!r.claimed&&!SAVE.tower.claims[r.floor]).length;}
function towerSweepState(){
  const t=SAVE.tower;
  if(t.design_version!==towerUI.view?.design?.version)return {ready:false,note:'请先重置，进入新版试炼'};
  if(t.sweep_available&&!t.locked&&t.cleared===0&&t.sweep_target>0)return {ready:true,note:`扫荡至 ${t.sweep_target} 层 · 奖励自动领取`};
  return {ready:false,note:t.cleared||t.locked?'重置本轮后可扫荡至本轮已通关层数':'先挑战并通关，再重置以开启扫荡'};
}
function towerHistoryMarkup(view){
  const t=SAVE.tower,rows=view.history_rewards||[];
  return `<header class="tower-panel-summary">${towerArt('record')}<div><strong>历史最高 ${t.best} 层</strong><p>每 50 层领取一次 · 重置保留 · ${towerHistoryCount()} 个可领取</p></div></header><p class="tower-panel-note">向上攀登，点亮下一只宝箱。挑战奖励已在通关或扫荡时发放。</p><ol class="tower-chest-path" aria-label="历史突破宝箱，从下向上每50层一档">${[...rows].sort((a,b)=>b.floor-a.floor).map(r=>{
    const claimed=r.claimed||t.claims[r.floor],ready=r.floor<=t.best&&!claimed,state=claimed?'claimed':ready?'ready':'locked';
    return `<li class="tower-history-node" data-floor="${r.floor}" data-state="${state}"><button type="button" class="tower-history-chest" data-tower-action="tower_claim" data-count="${r.floor}" ${!ready||towerUI.busy?'disabled':''} aria-label="${r.floor}层历史宝箱，${claimed?'已领取':ready?'领取奖励':'未达成'}">${towerArt(claimed?'loot':'history')}<b>${r.floor} 层</b><span>${claimed?'已领取':ready?'领取宝箱':'未达成'}</span></button><div class="tower-history-prizes">${towerLoot(r.prizes)}</div></li>`;
  }).join('')||'<li>奖励清单暂未取得，请重新打开。</li>'}</ol>`;
}
function towerRankMarkup(view){
  const tiers=(view.rules.reinforcement_bands||[]).filter(b=>SAVE.tower.cleared>=b.min_floor).at(-1)?.tiers||[1],tier=tiers.at(-1);
  const rewards=view.rules.rewards||[],current=view.rank>0?rewards.find(r=>!r.max_rank||view.rank<=r.max_rank):null;
  const prizes=r=>({limited_ticket:r.tickets,[`gem_xp_${tier}`]:r.stones,[`chip_xp_${tier}`]:r.stones,[`curio_xp_${tier}`]:r.stones,trial_coin:r.coins,weapon_core:r.rare});
  return `<header class="tower-panel-summary">${towerArt('ranking')}<div><strong>${view.rank?`当前第 ${view.rank} 名`:'尚未上榜'}</strong><p>每日 00:00（北京时间）结算 · 邮件领取</p></div></header><section class="tower-rank-current"><h4>当前名次预计奖励</h4>${current?towerLoot(prizes(current)):'<p>通关至少 1 层后参与排名奖励。</p>'}</section><h4>排名奖励一览</h4><div class="tower-rank-rewards">${rewards.map((r,i)=>{
    const low=i?rewards[i-1].max_rank+1:1,label=!r.max_rank?`第 ${low} 名及以后`:low===r.max_rank?`第 ${low} 名`:`第 ${low}–${r.max_rank} 名`;
    return `<article class="tower-rank-tier ${r===current?'is-current':''}"><h5>${towerArt('ranking')}${label}${r===current?'<small>当前档位</small>':''}</h5>${towerLoot(prizes(r))}</article>`;
  }).join('')}</div><p class="tower-panel-note">三类万能强化石等级取本轮通关层数已开放的最高等级：1–74 层初级，75–149 层中级，150–500 层高级。上方按你当前层数展示。同层先到者优先，再按角色编号。</p><h4>每日层数排名</h4><ol class="fleet-list">${view.board.map((e,i)=>`<li class="fleet-row"><b>${i+1}</b><span>${esc(e.name)}</span><strong>${e.cleared} 层</strong></li>`).join('')||'<li>暂无通关记录</li>'}</ol>`;
}
function towerShopMarkup(view){
  const t=SAVE.tower,shards=towerUI.shopTab==='shards';
  const offers=(view.rules.offers||[]).filter(o=>o.resource.startsWith('shard:')===shards);
  return `<header class="tower-panel-summary">${towerArt('shop')}<div><strong>${Number(SAVE.mats.trial_coin||0).toLocaleString('zh-CN')} 试炼币</strong><p>每周一 00:00（北京时间）随机换一批 · 本周货架保持不变</p></div></header><nav class="tower-shop-tabs" aria-label="试炼商品分类">${[['shards','英雄碎片'],['materials','培养物资']].map(([id,label])=>`<button type="button" data-tower-shop-tab="${id}" aria-pressed="${towerUI.shopTab===id}">${label}</button>`).join('')}</nav>${shards?'<p class="tower-panel-note">本周精选 4 位英雄 · 每份 5 枚碎片 · 每位限购 4 份</p>':''}<div class="tower-shop-grid">${offers.map(o=>{
    const girl=shards?GIRLS.find(g=>g.id===o.resource.slice(6)):null,bought=t.bought[o.id]||0,sold=bought>=o.limit;
    return `<article>${girl?`<div class="tower-shop-hero"><img src="${esc(girl.img)}" alt="" loading="lazy"><div><small>${esc(girl.rarity||'')} · 英雄碎片</small><h4>${esc(girl.name)}</h4><span>×${o.amount}</span></div></div>`:towerLoot({[o.resource]:o.amount})}<small>本周已购 ${bought}/${o.limit}</small>${towerButton(sold?'本周售罄':`${o.price} 试炼币`,'tower_shop',1,o.id,sold||(SAVE.mats.trial_coin||0)<o.price)}</article>`;
  }).join('')||'<p class="tower-panel-note">本周货架暂未取得，请重新打开商店。</p>'}</div>`;
}
function towerOpenPanel(kind,{scrollTop}={}){
  if(!towerUI.view||!['history','ranking','shop'].includes(kind))return;
  towerUI.panel?.remove();
  const dialog=document.createElement('dialog'),epoch=Store.sessionEpoch,round=SAVE.tower.round;
  dialog.id='tower-panel';dialog.className='tower-panel';dialog.dataset.kind=kind;
  dialog.setAttribute('aria-labelledby','tower-panel-title');
  const title={history:'历史突破宝箱',ranking:'登塔排名与奖励',shop:'试炼商店'}[kind];
  dialog.innerHTML=`<header class="tower-panel-head"><h3 id="tower-panel-title">${title}</h3><button type="button" data-tower-close aria-label="关闭${title}">×</button></header><div class="tower-panel-scroll">${kind==='history'?towerHistoryMarkup(towerUI.view):kind==='ranking'?towerRankMarkup(towerUI.view):towerShopMarkup(towerUI.view)}</div>`;
  document.getElementById('tower-body').append(dialog);towerUI.panel=dialog;
  dialog.addEventListener('close',()=>{if(towerUI.panel===dialog)towerUI.panel=null;dialog.remove();});
  dialog.onclick=event=>{
    event.stopPropagation();
    if(event.target.closest('[data-tower-close]')||event.target===dialog){dialog.close();return;}
    if(epoch===Store.sessionEpoch&&round===SAVE.tower.round)void towerClick(event);
  };
  dialog.showModal();
  const scroll=dialog.querySelector('.tower-panel-scroll');
  if(scrollTop!=null)scroll.scrollTop=scrollTop;
  else if(kind==='history'){
    const node=dialog.querySelector('[data-state="ready"]')||dialog.querySelector(`[data-floor="${Math.min(500,Math.floor(SAVE.tower.best/50)*50+50)}"]`);
    scroll.scrollTop=node?Math.max(0,node.offsetTop-scroll.clientHeight/2):scroll.scrollHeight;
  }
}

function towerSceneMarkup(view){
  const t=SAVE.tower,ids=t.locked?.squad||SAVE.squad,locked=!!t.locked,sweep=towerSweepState();
  return `<div class="tower-scene"><div id="vignette" aria-hidden="true"></div><header class="topbar"><div class="top-inner"><button class="brand" data-tower-scene="locate"><span class="brand-seal">${towerArt('record')}</span><span><span class="brand-title">试炼之塔</span></span></button><div class="top-actions"><button class="wallet" data-tower-tab="shop"><span class="ui-art" data-art="coin" aria-hidden="true"></span><span>${Number(SAVE.mats.trial_coin||0).toLocaleString("zh-CN")}</span></button></div></div></header><div class="top-progress"><b>${t.cleared}</b> / 500 层</div><aside class="journey" aria-label="登塔进度"><div class="mini-label">${t.failed?'本轮挑战已结束':'本轮已通关'}</div><div class="floor-display"><strong>${t.cleared}</strong><span>/ 500 层</span></div><div class="progress-track"><i style="width:${t.cleared/5}%"></i></div><div class="history-line"><span>历史最高 <b>${t.best}</b> 层</span><span>${(t.cleared/5).toFixed(1)}%</span></div><div class="fine-rule"></div><button class="squad-shortcut" ${locked?'data-tower-scene="team"':'data-nav="page-squad"'}><span class="ui-art icon" data-art="squad" aria-hidden="true"></span><span><strong>本轮出战阵容</strong><small>${locked?'阵容已锁定 · 查看配置':'尚未锁定 · 点击编队'}</small></span><span class="arrow">›</span></button><div class="portrait-row">${ids.map(id=>{const g=GIRLS.find(g=>g.id===id);return g?`<img src="${esc(g.img)}" alt="${esc(g.name)}">`:'';}).join('')}</div><div class="legend"><span><i style="--c:#f0704f"></i>战斗牢房</span><span><i style="--c:#c18aff"></i>精英守关</span><span><i style="--c:#e5bf70"></i>五层宝箱</span><span><i style="--c:#e77b91"></i>首领王座</span></div></aside><nav class="side-menu" aria-label="试炼功能">${[['history','history','历史宝箱',`${towerHistoryCount()} 个可领 · 每50层一箱`],['shop','shop','试炼商店','本周精选英雄碎片'],['ranking','ranking','排名奖励',view.rank?`当前第 ${view.rank} 名`:'查看各档奖励']].map(([tab,icon,label,note])=>`<button class="menu-item" data-tower-tab="${tab}"><span class="menu-symbol">${towerArt(icon)}</span><span><b>${label}</b><small>${note}</small></span></button>`).join('')}<p class="countdown">每日 00:00 · 北京时间结算</p></nav><div class="tower-scroll"><main aria-label="试炼之塔地图，可向上滚动探索"><div id="stage"><div id="map" role="group" aria-label="选择发光牢门挑战下一层"></div></div></main></div><nav id="track" aria-label="当前塔段楼层定位"></nav><div class="segment-nav"><p id="segment-label"></p><div class="segment-buttons"><button class="subtle" id="prev-segment" data-tower-scene="prev">↓ 下段</button><button class="subtle" id="next-segment" data-tower-scene="next">↑ 上段</button></div><button class="subtle locate" data-tower-scene="locate">◇ 当前位置</button></div><footer class="bottom-area"><div class="action-dock">${towerArt('fight')}<div class="dock-info"><h2>${t.cleared>=500?'已通关全部 500 层':t.failed?'本轮挑战已结束':`第 ${t.cleared+1} 层 · 试炼牢房`}</h2><p>${locked?'本轮阵容已锁定':'首次开战锁定编队'} · 通关奖励自动领取</p></div><div class="dock-buttons">${towerButton('重置本轮','tower_reset',t.cleared,null,t.reset_day===SAVE.daily.date&&t.design_version===view.design?.version)}${towerButton(t.sweep_target?`扫荡至 ${t.sweep_target} 层`:'扫荡','tower_sweep',t.sweep_target,null,!sweep.ready)}<button class="btn" data-tower-action="tower_fight" data-count="${t.cleared+1}" ${t.failed||t.cleared>=500?'disabled':''}>${towerArt('fight')}<span>进入试炼</span></button></div><p class="tower-sweep-note" role="status">${sweep.note}</p></div><p class="dock-note">今日重置 ${t.reset_day===SAVE.daily.date?0:1} / 1 ${t.last_battle_id?`<button data-tower-replay="${esc(t.last_battle_id)}">上次挑战战报</button>`:''}</p></footer><div id="tip" aria-hidden="true"></div></div>`;
}

function towerMount(){
  stopTowerScene();
  const root=document.querySelector('#tower-body .tower-scene');if(!root||typeof mountTowerScene!=='function')return;
  towerScene=mountTowerScene(root,()=>towerPreview());
  const t=SAVE.tower;towerScene.render({progress:t.cleared,status:t.failed?'failed':'active'});towerScene.locate(false);
}

function towerStrategyMarkup(){
  const t=SAVE.tower,d=towerUI.view?.design,stage=towerUI.view?.next_trial;
  if(!d)return '<p>服务器尚未提供新版试炼规则。</p>';
  if(t.design_version!==d.version)return '<p>试炼难度已更新。请重置本轮后进入新塔；历史突破奖励保留。</p>';
  const path=t.path||[],needed=Math.floor(t.cleared%50/5)+1,locked=path.length===needed;
  const previous=d.routes.find(r=>r.id===path.at(-1));
  const choices=d.routes.filter(r=>locked?r.id===previous?.id:!previous||Math.abs(r.lane-previous.lane)<=1);
  return `<section class="tower-strategy"><p>${esc(stage?.name||'')} · 推荐等级 ${stage?.targetLevel||'?'} · 30回合内击败全部六名守军。</p><label>开局誓约 <select id="tower-oath" ${t.blessing?'disabled':''}>${d.blessings.map(o=>`<option value="${esc(o.id)}" ${o.id===t.blessing?'selected':''}>${esc(o.name)}：${esc(o.desc)}</option>`).join('')}</select></label><label>第 ${needed} 个路线节点 <select id="tower-road" ${locked?'disabled':''}>${choices.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}：${esc(o.desc)}</option>`).join('')}</select></label><p>每5层选择一次，仅可前往同路或相邻道路；每50层清空路线加成，誓约保留。每低于推荐等级1级，生命、双攻、双防与开场盾乘${(100*Math.exp(-d.difficulty.pressurePerLevel)).toFixed(1)}%，速度乘${(100*Math.exp(-d.difficulty.pressurePerLevel/2)).toFixed(1)}%；每高1级，主属性增加${(100*Math.expm1(d.difficulty.advantagePerLevel)).toFixed(2)}%。</p></section>`;
}

function towerPreview(team=false){
  if(!towerUI.view||document.body.dataset.page!=='page-tower')return;
  const t=SAVE.tower,stage=towerUI.view.next_stage,ids=t.locked?.squad||SAVE.squad;
  const mechanics={barrier:'护盾：使用破盾、多段攻击或持续输出。',regrowth:'再生：保持持续输出。',reflection:'反射：搭配护盾与稳定治疗。',silence:'沉默：使用净化应对怒气技能封锁。',venom:'毒雾：净化与持续生存尤为重要。',fury:'狂怒：优先控制和集中击杀。'};
  showModal(`<h3>${team?'本轮锁定阵容':`第 ${Math.min(500,t.cleared+1)} 层 · 试炼牢房`}</h3><section class="tower-preview"><p>${esc(mechanics[stage.mechanic]||'基础试炼：安排前排承伤与后排输出。')}</p><div class="tower-team">${ids.map(id=>{const g=GIRLS.find(g=>g.id===id),own=(t.locked?.girls||SAVE.girls)[id];return g?`<figure><img src="${esc(g.img)}" alt=""><figcaption>${esc(g.name)}<small>Lv.${own?.level||1}</small></figcaption></figure>`:'';}).join('')}</div><p>每层独立战斗；本轮首次出战后锁定阵容，失败需重置。已获得的历史奖励保留。</p><div class="fleet-actions">${!t.locked?'<button class="fleet-button" data-nav="page-squad">调整出战编队</button>':''}${towerButton('确认挑战','tower_fight',t.cleared+1,null,t.failed||t.cleared>=500||!ids.length)}</div></section>`);
  const panel=document.querySelector('.tower-preview'),epoch=Store.sessionEpoch,round=t.round;
  panel.insertAdjacentHTML('afterbegin',towerStrategyMarkup());
  const fight=panel.querySelector('[data-tower-action="tower_fight"]');
  if(fight){fight.dataset.towerReady='1';fight.disabled=fight.disabled||ids.length!==6||t.design_version!==towerUI.view.design?.version;}
  panel.onclick=event=>{if(epoch!==Store.sessionEpoch||SAVE.tower.round!==round)return;const button=event.target.closest('button');if(button&&!button.disabled){if(button.dataset.towerAction==='tower_fight')button.dataset.item=`${panel.querySelector('#tower-oath').value}:${panel.querySelector('#tower-road').value}`;closeModal();towerClick(event);}};
}

function towerResource(id){return Store.profile?.items?.items?.[id]?.name||({gold:'金币',trial_coin:'试炼币',effort_stone:'普通努力值',effort_advanced:'高级努力值'})[id]||id;}
function towerRewardRulesMarkup(rules){
  const bands=rules.reinforcement_bands||[];
  return `<p data-tower-reward-rules>${bands.map((band,index)=>`${band.min_floor}–${bands[index+1]?bands[index+1].min_floor-1:rules.floors} 层：${band.tiers.map(tier=>['','初级','中级','高级'][tier]).join('、')}`).join('；')}万能芯片／宝石／奇物强化石。五层宝箱还可能出现普通努力值或高级努力值，首次突破奖励同时包含两种努力值。</p>`;
}
function towerButton(label,action,count,item,disabled=false){const icon=({tower_reset:'reset',tower_sweep:'sweep',tower_fight:'fight',tower_claim:'history'})[action];return `<button type="button" class="fleet-button" data-tower-action="${action}" data-count="${count}" ${item?`data-item="${esc(item)}"`:''} ${disabled||towerUI.busy?'disabled':''}>${icon?towerArt(icon):''}<span>${esc(label)}</span></button>`;}
function towerMarkup(view){return towerSceneMarkup(view);}
function paintTower(){
  const body=document.getElementById('tower-body'),panel=towerUI.panel;
  const kind=panel?.isConnected&&panel.open?panel.dataset.kind:null,scrollTop=panel?.querySelector('.tower-panel-scroll')?.scrollTop;
  towerUI.panel=null;body.innerHTML=towerMarkup(towerUI.view);body.onclick=towerClick;towerMount();
  if(kind)towerOpenPanel(kind,{scrollTop});
}
async function renderTower(){
  if(!requireGame())return;
  const body=document.getElementById('tower-body'),epoch=Store.sessionEpoch,request=++towerUI.request;
  if(towerUI.epoch!==epoch){towerUI.panel?.remove();towerUI.panel=null;towerUI.epoch=epoch;towerUI.tab='climb';towerUI.shopTab='shards';towerUI.view=null;towerUI.busy=false;}
  if(!towerUI.view)body.innerHTML='<p role="status">正在读取试炼进度…</p>';
  try{
    const view=await Store.api(SITE.ep.tower,'GET');
    if(epoch!==Store.sessionEpoch||request!==towerUI.request||document.body.dataset.page!=='page-tower')return;
    Store.applyState(view);towerUI.view=view;paintTower();renderTopbar();
  }catch(e){if(epoch===Store.sessionEpoch&&request===towerUI.request&&document.body.dataset.page==='page-tower'){if(towerUI.view)paintTower();else body.innerHTML='<p>暂未取得试炼记录，请重新进入。</p>';toast(e.message);}}
}
async function towerClick(event){
  const button=event.target.closest('button');if(!button||button.disabled||!Store.ready())return;
  if(button.dataset.nav)return nav(button.dataset.nav);
  if(button.dataset.towerTab)return towerOpenPanel(button.dataset.towerTab);
  if(button.dataset.towerShopTab){towerUI.shopTab=button.dataset.towerShopTab;return towerOpenPanel('shop');}
  if(button.dataset.towerScene){const action=button.dataset.towerScene;if(action==='locate')towerScene?.locate();else if(action==='prev'||action==='next')towerScene?.page(action==='prev'?-1:1);else towerPreview(action==='team');return;}
  if(button.dataset.towerReplay)return replayActivityBattle(button.dataset.towerReplay);
  const action=button.dataset.towerAction;if(!action||towerUI.busy)return;
  if(action==='tower_fight'&&!button.dataset.towerReady){towerPreview();return;}
  const t=SAVE.tower,count=Number(button.dataset.count),fields={choice:String(t.round),count};
  if(action==='tower_reset'){
    const migration=t.design_version!==towerUI.view.design?.version;
    const message=migration?'试炼难度已更新，本次可免费重置。重置后从第1层开始，保留历史突破权益；旧难度进度不提供新版扫荡资格。确认重置？':`重置后回到第1层，可扫荡至${t.cleared}层；扫荡前当前排名成绩为0。每天只能重置一次，确认重置？`;
    if(!window.confirm(message))return;
  }
  if(action==='tower_fight'&&!t.locked){if(!window.confirm('确认以当前编队出战？本轮将锁定全部出战配置，直到重置。'))return;fields.squad=[...SAVE.squad];}
  if(button.dataset.item)fields.item_id=button.dataset.item;
  const epoch=Store.sessionEpoch;towerUI.busy=true;document.querySelectorAll('#tower-body [data-tower-action]').forEach(b=>b.disabled=true);
  try{
    const result=await Store.mutate(action,fields);if(epoch!==Store.sessionEpoch||!result)return;
    if(result.activity_battle){return showActivityBattle(result.activity_battle,result.save?.tower?.last_battle_id);}
    toast(result.drops?.join(' · ')||'试炼进度已更新');
  }finally{if(epoch===Store.sessionEpoch){towerUI.busy=false;if(document.body.dataset.page==='page-tower')await renderTower();}}
}
function showActivityBattle(receipt,id,continuation=null){
  if(typeof setGuildWarReplayContext==='function')setGuildWarReplayContext(continuation);
  lastActivityBattle={receipt,id,epoch:Store.sessionEpoch};
  return resumeBattle({id:id||'activity',activity_battle:receipt,result:receipt.report,ready_at:Store.serverNow()+receipt.report.duration_ms});
}
function finishActivityReplay(battle){
  if(!battleCurrent(battle)||!battle.activityBattle)return;
  battle.settled=true;battleRunning=false;renderBattleControls(battle,'挑战已结算');
  const continuation=typeof finishGuildWarSequence==='function'&&finishGuildWarSequence(battle);
  if(continuation)return;
  showModal(`<h3>${esc(battle.activityBattle.result_label||(battle.report.win?'挑战胜利':'挑战结束'))}</h3><p>${esc(battle.activityBattle.name)}</p><ul>${(battle.activityBattle.drops||[]).map(d=>`<li>${esc(d)}</li>`).join('')}</ul>${typeof guildWarReplayStatsMarkup==='function'?guildWarReplayStatsMarkup(battle.activityBattle):''}<button class="fleet-button" onclick="leaveActivityReplay()">返回玩法</button>`);
}
function leaveActivityReplay(){
  if(typeof cancelGuildWarReplay==='function')cancelGuildWarReplay();
  const mode=BAT?.activityBattle?.mode||lastActivityBattle?.receipt.mode;
  if(BAT?.activityBattle){BAT.abort=true;window.BattleMotion?.cancelBattleMotion(BAT);BAT=null;battleRunning=false;}
  closeModal(true);nav(({tower:'page-tower',bounty:'page-bounty',guildwar:'page-guildwar',awakening:'page-growth',dual:'page-growth'})[mode]||'page-home');
}
async function replayActivityBattle(id){
  const epoch=Store.sessionEpoch;
  try{const receipt=await Store.api(SITE.ep.activityReplay+'?request_id='+encodeURIComponent(id),'GET');if(epoch===Store.sessionEpoch)showActivityBattle(receipt,id);}catch(e){toast(e.message);}
}
