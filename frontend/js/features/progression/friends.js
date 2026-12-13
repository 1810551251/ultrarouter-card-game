let friendsUI={epoch:-1};
function friendContext(){
 if(friendsUI.epoch!==Store.sessionEpoch)friendsUI={epoch:Store.sessionEpoch,request:0,busy:false,view:null,board:null,read:null,queued:null,dialog:null,key:'',draft:{},error:''};
 return friendsUI;
}
function stopFriendsView(){
 const ctx=friendContext();
 if(ctx.dialog?.isConnected)document.getElementById('modal-mask')?.classList.add('hidden');
 ctx.request++;ctx.dialog=null;ctx.queued=null;
}
function friendViewCurrent(ctx,dialog=ctx.dialog){
 return ctx===friendContext()&&Store.ready()&&Store.profile?.friends_enabled&&dialog===ctx.dialog&&!!dialog?.isConnected&&!document.getElementById('modal-mask')?.classList.contains('hidden');
}
function rememberFriendDraft(ctx){
 if(!friendViewCurrent(ctx)||ctx.key!=='friends')return;
 const id=ctx.dialog.querySelector('[data-friend-id]'),support=ctx.dialog.querySelector('[data-friend-support]');
 if(id)ctx.draft.id=id.value;if(support)ctx.draft.support=support.value;
}
function paintFriendsView(ctx){
 const content=ctx.key==='friends'&&ctx.view?friendsMarkup(ctx.view):ctx.key!=='friends'&&ctx.board?dualFriendsMarkup(ctx.board):`<section class="hero-workshop friend-dialog"><h3>${ctx.key==='friends'?'好友与助战':'双翼好友榜'}</h3><p role="status">${ctx.error?'暂时无法读取，请重试。':'正在读取…'}</p></section>`;
 showModal(content);
 const dialog=document.querySelector('.friend-dialog');ctx.dialog=dialog;
 if(ctx.error){const status=document.createElement('p');status.setAttribute('role','alert');status.textContent=ctx.error;dialog.appendChild(status);const retry=document.createElement('button');retry.className='ws-command';retry.dataset.friendRetry='';retry.textContent='重新读取';dialog.appendChild(retry);}
 const id=dialog.querySelector('[data-friend-id]'),support=dialog.querySelector('[data-friend-support]');
 if(id)id.value=ctx.draft.id||'';if(support&&ctx.draft.support!==undefined)support.value=ctx.draft.support;
 dialog.oninput=dialog.onchange=()=>{if(friendViewCurrent(ctx,dialog))rememberFriendDraft(ctx);};
 dialog.onclick=event=>{
  const b=event.target.closest('button');if(!b||!dialog.contains(b)||b.disabled||!friendViewCurrent(ctx,dialog)||ctx.busy)return;
  if(b.hasAttribute('data-friend-action'))return gameFriendAction(b.dataset.friendAction,Number(b.dataset.friendTarget||0),b.dataset.friendGirl||'');
  if(b.hasAttribute('data-friend-open'))return openFriendsView(b.dataset.friendOpen);
  if(b.hasAttribute('data-friend-retry'))return openFriendsView(ctx.key);
 };
 if(ctx.busy)dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
}
function friendsMarkup(v){
 const own=SAVE.friends||{},borrow=own.borrow||own.lease,names=id=>GIRLS.find(g=>g.id===id)?.name||id;
 const button=(action,id,label,ready=true,girl='')=>`<button class="ws-command" data-friend-action="${action}" data-friend-target="${id}" data-friend-girl="${esc(girl)}" ${ready&&!friendsUI.busy?'':'disabled'}>${esc(label)}</button>`;
 return `<section class="hero-workshop friend-dialog"><h3>好友与助战</h3><p>我的游戏账号ID：${v.self}。好友上限100（含待处理申请）。</p><label>好友账号ID<input data-friend-id type="number" min="1" inputmode="numeric"></label>${button('request',0,'申请添加')}<label>我的助战角色<select data-friend-support><option value="">不设置助战</option>${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<option value="${g.id}" ${own.support===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>${button('support',0,'保存助战角色')}<p>每日可借一名好友，开局冻结属性并绑定本份密约，可完成该密约所需的多场手动战斗。替换航线队首位，不能与其他队员同名。等级最多为原队平均等级＋5，最终属性也按该幅度封顶。扫荡和试算只用本人队伍。</p><p>借出奖励200万金币，每日最多5次，经邮箱领取。觉醒后受登记限制的奇物角色不可借出。</p>${borrow?`<p>已选助战：${esc(names(borrow.girl_id))}（好友${borrow.friend_id}）${own.lease?' · 已锁定本份密约':' · 待手动开局锁定'}</p>${button('borrow_cancel',0,'取消助战')}`:''}${v.entries.map(e=>`<article><b>${esc(e.name||'玩家')} · ${e.id}</b>${e.accepted?`<p>助战：${e.girl?`${esc(names(e.girl.id))} · Lv.${e.girl.level} / ${e.girl.star}星`:'尚未设置'}</p>${button('borrow',e.id,v.borrow_used?'今日已使用借将':e.borrowable?'选择为密约领队':'当前不可借出',!!e.borrowable&&!v.borrow_used&&Store.profile?.progression?.features?.borrow!==false,e.girl?.id||'')}`:e.incoming?button('accept',e.id,'接受申请'):'<p>等待对方接受</p>'}${button('remove',e.id,e.accepted?'移除好友':'取消／拒绝申请')}</article>`).join('')||'<p>暂无好友或申请。</p>'}<button class="ws-command" data-friend-open="dual">双翼好友榜</button>${own.frame?button('frame',0,own.frame_active?'卸下双翼头像框':'使用双翼头像框'):''}</section>`;
}
function openGameFriends(){return openFriendsView('friends');}
function openFriendsView(key){
 if(!Store.ready()||!Store.profile?.friends_enabled||!['friends','dual','previous'].includes(key))return;
 const ctx=friendContext();if(ctx.busy)return;
 rememberFriendDraft(ctx);
 if(!friendViewCurrent(ctx)||ctx.key!==key){ctx.request++;ctx.key=key;ctx.error='';ctx.board=null;paintFriendsView(ctx);}
 if(ctx.read){
  if(ctx.read.request!==ctx.request||ctx.read.key!==key){ctx.request++;ctx.queued=key;}
  return ctx.read.promise;
 }
 const read={request:++ctx.request,key};ctx.read=read;
 const current=()=>friendViewCurrent(ctx)&&read.request===ctx.request&&ctx.key===key;
 read.promise=(async()=>{
  try{
   const url=key==='friends'?SITE.ep.friends:SITE.ep.dualFriends+(key==='previous'?'?week=previous':'');
   const v=await Store.api(url,'GET');if(!current())return;
   rememberFriendDraft(ctx);Store.applyState(v);ctx.error='';
   if(key==='friends')ctx.view=v;else ctx.board=v;
   paintFriendsView(ctx);
  }catch(e){if(current()){rememberFriendDraft(ctx);ctx.error=e.message||'读取失败';paintFriendsView(ctx);}}
  finally{
   if(ctx.read===read){ctx.read=null;const queued=ctx.queued;ctx.queued=null;if(queued&&friendViewCurrent(ctx)&&!ctx.busy)return openFriendsView(queued);}
  }
 })();
 return read.promise;
}
async function gameFriendAction(action,id=0,girl=''){
 const ctx=friendContext();if(ctx.busy||!ctx.view||ctx.key!=='friends'||!friendViewCurrent(ctx)||!['request','accept','remove','support','borrow','borrow_cancel','frame'].includes(action))return;let fields={};
 if(action==='request')id=Number(document.querySelector('[data-friend-id]')?.value);
 if(['request','accept','remove','borrow'].includes(action)){if(!Number.isSafeInteger(id)||id<1||id===ctx.view.self)return;fields.opponent_id=id;}
 if(action==='support')fields.girl_id=document.querySelector('[data-friend-support]')?.value||'';
 if(action==='borrow'){const peer=ctx.view.entries.find(v=>v.id===id);if(Store.profile?.progression?.features?.borrow===false||ctx.view.borrow_used||!peer?.accepted||!peer.borrowable||peer.girl?.id!==girl)return;fields.girl_id=girl;fields.item_id=SAVE.daily.date;}
 if(action==='frame')fields.enabled=!SAVE.friends?.frame_active;
 if(action==='remove'&&!window.confirm('确认移除好友或撤销这份申请？已开局的助战快照保持原样。'))return;
 rememberFriendDraft(ctx);ctx.busy=true;ctx.request++;ctx.queued=null;ctx.error='';paintFriendsView(ctx);
 const dialog=ctx.dialog;
 let success=false;
 try{
  const result=await Store.mutate('friend_'+action,fields);if(!friendViewCurrent(ctx,dialog)||!result)return;
  success=true;ctx.view=null;if(action==='request')delete ctx.draft.id;if(action==='support')delete ctx.draft.support;
  if(typeof applyContractAppearance==='function')applyContractAppearance();
 }catch(e){if(friendViewCurrent(ctx,dialog))ctx.error=e.message||'操作失败，请重试';}
 finally{
  ctx.busy=false;
  if(friendViewCurrent(ctx,dialog)){
   paintFriendsView(ctx);
   if(success)await openGameFriends();
  }
 }
}
function dualFriendsMarkup(v){
 const tierName={bronze:'铜',silver:'银',gold:'金'};
 return `<section class="hero-workshop friend-dialog"><h3>双翼好友榜 · ${esc(v.week)}</h3><p>只显示自己与当前好友，三档分别排名；仅展示完赛成绩。每周首场完赛冻结奖励比较名单，删好友不会改变奖励资格。</p><p>同档至少两人完赛，回合最少或评级分最高的第一名获得永久双翼头像框；相同成绩按账号ID排序。周结束后打开榜单结算，无额外资源奖励。</p>${['bronze','silver','gold'].map(tier=>{const rows=v.rows.filter(r=>r.tier===tier);return `<h4>${tierName[tier]}档</h4>${['rounds','score'].map(kind=>{const sorted=[...rows].sort((a,b)=>(kind==='rounds'?a.rounds-b.rounds:b.score-a.score)||a.user_id-b.user_id);return `<h5>${kind==='rounds'?'回合榜':'评级榜'}</h5>${sorted.length?`<table><thead><tr><th>名次</th><th>玩家</th><th>回合</th><th>评级分</th></tr></thead><tbody>${sorted.map((r,n)=>`<tr><td>${n+1}</td><td>${esc(r.name||'玩家')} · ${r.user_id}</td><td>${r.rounds}</td><td>${r.score}</td></tr>`).join('')}</tbody></table>`:'<p>暂无完赛成绩</p>'}`}).join('')}`}).join('')}<button class="ws-command" data-friend-open="dual">本周</button><button class="ws-command" data-friend-open="previous">上周</button><button class="ws-command" data-friend-open="friends">管理好友与头像框</button></section>`;
}
function openDualFriends(period=''){return openFriendsView(period==='previous'?'previous':'dual');}
