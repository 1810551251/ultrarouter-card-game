const fleetTabs = { crew: "公会总览", growth: "公会成长", raid: "协力副本", shop: "公会商店", members: "成员", directory: "招募名录" };
const fleetScreen = { tab: "directory", epoch: -1, request: 0, pages: [0], next: 0, raidStage: 0, raidOwner: "" };

// The harbor chrome is shared by the real guild and guild-war pages. It only
// reads the authenticated profile; selecting a building uses the existing route.
function renderGuildChrome() {
  const page = document.getElementById(document.body.dataset.page);
  if (!page || !["page-fleet", "page-guildwar"].includes(page.id)) return;
  const content = page.querySelector(page.id === "page-fleet" ? "#fleet-body" : "#guildwar-body");
  if (!content) return;
  let shell = page.querySelector(".guild-harbor-shell");
  if (!shell) {
    shell = document.createElement("div");
    shell.className = "guild-harbor-shell";
    shell.innerHTML = '<header class="guild-topbar" aria-label="母港状态栏"></header><div class="guild-stage-layout"><nav class="guild-dock" aria-label="公会建筑导航"></nav><div class="guild-viewport"></div></div>';
    content.before(shell);
    shell.querySelector(".guild-viewport").append(content);
    shell.querySelector(".guild-dock").onclick = event => {
      const button = event.target.closest("[data-guild-target]");
      if (!button || button.disabled) return;
      const target = button.dataset.guildTarget;
      if (target === "war") return nav("page-guildwar");
      if (!Object.hasOwn(fleetTabs, target)) return;
      // Preserve the clicked destination when first entering from guild war.
      fleetScreen.epoch = Store.sessionEpoch;
      fleetScreen.tab = target;
      fleetScreen.pages = [0];
      return document.body.dataset.page === "page-fleet" ? fleetLoad() : nav("page-fleet");
    };
    shell.querySelector(".guild-dock").onkeydown = event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      const buttons = [...event.currentTarget.querySelectorAll("[data-guild-target]")];
      const index = buttons.indexOf(event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
        (index + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
    };
  }
  const guild = Store.profile?.guild;
  const current = page.id === "page-guildwar" ? "war" : fleetScreen.tab;
  const topbar = shell.querySelector(".guild-topbar"), dock = shell.querySelector(".guild-dock");
  topbar.innerHTML = `<button type="button" class="guild-harbor-back" onclick="nav('page-home')" aria-label="返回主页" title="返回主页">‹</button><div class="guild-port-title"><span>STARFROST HARBOR</span><strong>星霜港 · 公会母港</strong></div><div class="guild-port-status"><span>${guild ? `${esc(guild.name)} · Lv.${guild.level || 1}` : '等待伙伴归航'}</span><small>${guild ? `${(guild.members || []).filter(member => member.online).length} 位伙伴在线` : '加入公会，共同启航'}</small></div>${guild ? `<div class="guild-port-wallet"><small>我的公会币</small><strong>${fleetNumber(guild.coins)}</strong></div>` : ''}<button type="button" class="guild-harbor-rules" onclick="openCurrentPageRules(this)" aria-label="查看公会玩法规则" title="玩法规则"><span class="competition-icon" data-competition-icon="0" aria-hidden="true"></span></button>`;
  if (!dock.childElementCount) {
    const icons = { crew: 'guild', growth: 'growth', raid: 'dragon', shop: 'coin', members: 'pact', directory: 'ship-log', war: 'shield-badge' };
    dock.innerHTML = Object.entries({ ...fleetTabs, war: '公会战' }).map(([key, label]) => `<button type="button" class="guild-dock-button" data-guild-target="${key}" aria-controls="${key === 'war' ? 'page-guildwar' : 'page-fleet'}"><img src="assets/gen/ui-${icons[key]}.webp" alt="" width="36" height="36"><span>${label}</span></button>`).join('');
  }
  dock.querySelectorAll("[data-guild-target]").forEach(button => {
    if (button.dataset.guildTarget === current) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function fleetNumber(value) {
  return (Number.isSafeInteger(value) && value >= 0 ? value : 0).toLocaleString("zh-CN");
}

function fleetButton(label, command, value = "", disabled = false) {
  return `<button type="button" class="fleet-button" data-fleet-act="${command}" ${command==="tab"?`data-fleet-tab="${esc(value)}"`:""} data-value="${esc(value)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
}

function fleetEnrollment() {
  return `<div class="fleet-enroll"><details><summary>持邀请码入会</summary><form data-fleet-form="join"><label>邀请码<input name="code" placeholder="8 位邀请码" minlength="8" maxlength="8" pattern="[a-fA-F0-9]{8}" autocapitalize="characters" required></label><button class="fleet-button" type="submit">加入公会</button></form></details>
    <details><summary>创建公会</summary><form data-fleet-form="create"><label>公会名称<input name="name" minlength="2" maxlength="12" required></label><label class="fleet-check"><input name="listed" type="checkbox" checked> 公开招募并参加公会榜</label><button class="fleet-button" type="submit">成立公会</button></form></details></div>`;
}

function fleetNoGuild() {
  return `<section class="guild-welcome"><img class="guild-hero-art" src="assets/gen/ui-guild-hall.webp" alt="等待伙伴归航的公会母港"><span class="guild-kicker">一起建港 · 一起成长</span><h3>让每一次出航，都留下共同的积累</h3><p>加入公会可获得每日公会币、协力首领首通奖励，以及每日三次补货的培养物资。你的原有副本与养成照常开放。</p><div class="guild-benefits"><article><b>十阶讨伐</b><small>公会每级开放一个副本<br>已开放副本保留，独立推进</small></article><article><b>每日 2 次</b><small>协力挑战积累个人公会币<br>伤害共同推进首领进度</small></article><article><b>培养补给</b><small>公会币兑换书卷、晋阶章<br>星屑、核心与训练材料</small></article></div>${fleetButton("查看招募名录", "tab", "directory")}</section>${fleetEnrollment()}`;
}
function fleetGuildHeader(guild) {
  const level=guild.level||1,members=guild.members||[],online=members.filter(m=>m.online).length;
  return `<header class="guild-banner"><img class="guild-banner-art" src="assets/gen/ui-guild-hall.webp" alt="星月下亮着灯的公会母港"><div class="guild-banner-content"><span class="guild-eyebrow">星霜港 · 第 ${esc(guild.code)} 号公会</span><div class="guild-name"><span class="guild-crest">⚓</span><div><h2>${esc(guild.name)} <span class="guild-level-badge">Lv.${level}</span></h2><p>星海为途，同伴为岸。</p></div></div><div class="guild-banner-meta"><span>${members.length} / ${guild.member_limit||10} 位船员</span><span class="guild-online"><i></i>${online} 人在线</span><span class="guild-my-role">${esc(fleetRoleName(guild.role||(Store.profile.user_id===guild.leader_id?'leader':'member')))}</span></div></div><div class="guild-banner-bottom"><div class="guild-experience"><div><span>母港成长 <b>Lv.${level}${guild.next_xp?' → Lv.'+(level+1):' · 满级'}</b></span><span>${fleetNumber(guild.xp)} <small>${guild.next_xp?' / '+fleetNumber(guild.next_xp):''}</small></span></div><progress value="${guild.xp||0}" max="${guild.next_xp||guild.xp||1}" aria-label="母港成长经验"></progress><small>${guild.next_xp?`再获 ${fleetNumber(Math.max(0,guild.next_xp-guild.xp))} 经验，开放新副本与 5 个成员席位`:'母港已达最高等级，船员上限 55 人'}</small></div><div class="guild-currency guild-wallet"><span>◈</span><div><small>我的公会币</small><strong>${fleetNumber(guild.coins)}</strong></div></div></div></header>`;
}
function fleetRoleName(role) { return ({ leader: "会长", deputy: "副会长", elder: "长老", member: "成员" })[role] || "成员"; }
function fleetResourceName(id) { return Store.profile?.items?.items?.[id]?.name || ({token:"代币",gold:"金币",mat_sr:"元素结晶",mat_ssr:"星屑",forge_ore:"星锻矿",training_manual:"训练手册",expedition_atlas:"远征图鉴",training_ink:"研训墨",break_seal:"晋阶章",weapon_core:"觉醒核心",gem_ticket:"宝石券",chip_ticket:"芯片券"})[id] || id; }
function fleetPrizeIcon(id) {
  if (typeof itemIcon === "function") return itemIcon(id);
  if (typeof atelierIcon === "function" && typeof atelierItem === "function" && atelierItem(id)) return atelierIcon(id);
  const icon=["token","gold","guild_coin"].includes(id) ? "coin" : id.includes("gem") ? "gem" : id.includes("chip") ? "chip" : id.startsWith("effort_") ? "effort" : "growth";
  return `<img class="harbor-resource-icon" src="assets/gen/ui-${icon}.webp" alt="" loading="lazy">`;
}
function fleetPrizes(resources, coins = 0) {
  if (typeof itemRewards === "function") return `<div class="guild-materials">${itemRewards({...resources,...(coins ? {guild_coin:coins} : {})})}</div>`;
  return `<div class="guild-materials">${coins ? `<span class="guild-coin-prize">${fleetPrizeIcon("guild_coin")}公会币 <b>×${fleetNumber(coins)}</b></span>` : ""}${Object.entries(resources || {}).filter(([,amount])=>amount>0).map(([id,amount])=>`<span>${fleetPrizeIcon(id)}${esc(fleetResourceName(id))} <b>×${fleetNumber(amount)}</b></span>`).join("")}</div>`;
}
function fleetGrowth(guild) {
  if (!guild) return fleetNoGuild();
  const activity = guild.activity;
  if (!activity) return `${fleetGuildHeader(guild)}<p class="fleet-empty">成长任务正在同步，请刷新公会资料。</p>`;
  return `${fleetGuildHeader(guild)}<section class="fleet-section"><div class="fleet-section-title"><h3>每日协力</h3><small>${esc(activity.day)} · 北京时间零点更新</small></div><p class="fleet-note">完成下列任务领取经验与公会币；换会不重置次数。</p><div class="guild-daily-grid">${activity.tasks.map(task=>`<article class="guild-task"><div class="guild-task-heading"><img src="assets/gen/ui-${task.id === "checkin" ? "guild" : task.id === "training" ? "growth" : "quest"}.webp" alt=""><div><small>${task.claimed ? "今日已领取" : `${task.progress} / ${task.target}`}</small><h4>${esc(task.name)}</h4><p>${esc(task.goal)}</p></div></div><progress value="${task.progress}" max="${task.target}" aria-label="${esc(task.name)}进度"></progress><b>公会经验 +${task.xp} · 公会币 +${task.coins}</b>${fleetButton(task.claimed ? "已领取" : task.can_claim ? task.id === "checkin" ? "签到领取" : "领取贡献" : "未达成", task.id === "checkin" ? "checkin" : "activityClaim",task.id,!task.can_claim)}</article>`).join("")}</div></section>
  <section class="fleet-section"><div class="fleet-section-title"><h3>全会周目标</h3><small>${esc(activity.week)} · 我的贡献 ${fleetNumber(activity.contribution)}</small></div><p class="fleet-note">全会达标自动获得经验。本周参与过的成员，每档可领一次材料。</p><div class="guild-mission-grid">${activity.missions.map(task=>`<article class="guild-task"><div><small>${task.progress} / ${task.target} · 公会经验 +${task.xp}</small><h4>${esc(task.name)}</h4><p>${esc(task.goal)}</p></div><progress value="${task.progress}" max="${task.target}" aria-label="${esc(task.name)}进度"></progress>${fleetPrizes(task.resources,task.coins)}${fleetButton(task.claimed ? "本周已领取" : task.can_claim ? "领取协力奖励" : activity.contribution ? "等待全会达标" : "参与公会后可领取","missionClaim",task.id,!task.can_claim)}</article>`).join("")}</div></section>
  <details class="fleet-section activity-details"><summary>经验来源与阶段奖励</summary><div class="guild-xp-sources">${activity.sources.map(source=>`<article><b>${esc(source.name)}</b><span>${esc(source.detail)}</span><small>经验 +${source.xp}${source.coins ? ` · 公会币 +${source.coins}` : ""}</small></article>`).join("")}</div><p class="fleet-note">每级开放一个新副本，每个副本每周首次通关额外获得公会经验。升级经验沿用原有规则，已有等级不会因成员减少或本次更新而降低。</p></details>`;
}
function fleetOverviewColumns(guild) {
  const members=guild.members||[],online=members.filter(m=>m.online);
  return `<div class="guild-overview-grid"><div class="guild-main-column">${fleetNotice(guild)}<button type="button" class="guild-war-entry" data-nav="page-guildwar"><span class="guild-war-entry-mark">⚑</span><span><small>每周一 20:00 · 自动开战</small><strong>公会战 · 群岛争夺</strong><em>集结伙伴，争夺一周资源岛权益</em></span><b>前往备战 →</b></button><section class="guild-destinations"><button type="button" class="guild-destination raid-destination" data-fleet-act="tab" data-value="raid"><span class="g-icon-tile">⚑</span><span><small>一起迎战深海</small><strong>公会副本</strong><em>${guild.raid_stages?.filter(s=>s.unlocked).length||0} 个副本已开放</em></span><b>→</b></button><button type="button" class="guild-destination" data-fleet-act="tab" data-value="members"><span class="g-icon-tile">♧</span><span><small>每次归航都有伙伴</small><strong>成员与职位</strong><em>${online.length} 位伙伴在线</em></span><b>→</b></button></section><div class="guild-support-links">${fleetButton('每日任务与公会成长 ↗','tab','growth')}${fleetButton('公会商店 ↗','tab','shop')}</div></div><aside class="guild-side-column"><section class="g-panel guild-crew-preview"><header class="g-panel-heading"><h3>此刻在港</h3><span class="g-live-label"><i></i>在线 ${online.length}</span></header><div id="online-preview">${online.slice(0,5).map(m=>`<div class="guild-online-member"><span class="guild-member-avatar">${esc(Array.from(m.name)[0]||'帆')}</span><div><b>${esc(m.name)}</b><small>${esc(fleetRoleName(m.role))}</small></div><i></i></div>`).join('')||'<p class="fleet-empty">伙伴正在远航，稍后归港。</p>'}</div><button type="button" class="guild-all-members" data-fleet-act="tab" data-value="members">查看全部 ${members.length} 位成员 →</button></section><section class="guild-invite-card"><span class="g-overline">SAIL TOGETHER</span><h3>为新的同伴留一个席位</h3><p>分享邀请码，一起点亮这片星海。</p>${fleetButton(`${guild.code} · 复制`,'copy',guild.code)}${fleetButton('前往招募名录 ↗','tab','directory')}</section></aside></div>`;
}

function fleetFilterMembers(filter) {
  const root=document.getElementById('guild-members'),guild=Store.profile?.guild;
  if(!root||!guild)return;
  if(filter)root.dataset.filter=filter;
  const selected=root.dataset.filter||'all',query=document.getElementById('member-search')?.value.trim().toLowerCase()||'',sort=document.getElementById('member-sort')?.value||'role';
  const rows=[...root.querySelectorAll('[data-member-row]')],get=row=>guild.members.find(m=>m.user_id===Number(row.dataset.memberRow));
  const roles={leader:0,deputy:1,elder:2,member:3};
  rows.sort((a,b)=>{const x=get(a),y=get(b);return sort==='active'?Number(y.online)-Number(x.online)||(y.last_seen_at||0)-(x.last_seen_at||0):sort==='contribution'?(y.contribution||0)-(x.contribution||0):(roles[x.role]??3)-(roles[y.role]??3);});
  for(const row of rows){const m=get(row);row.hidden=!m.name.toLowerCase().includes(query)||selected==='online'&&!m.online;root.append(row);}
  document.querySelectorAll('[data-member-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.memberFilter===selected)));
  const empty=document.querySelector('[data-member-empty]');if(empty)empty.hidden=rows.some(row=>!row.hidden);
}

function fleetManageMember(id) {
  const guild=Store.profile?.guild,member=guild?.members.find(m=>m.user_id===id);
  if(!member||!guild.can_assign&&!member.can_kick)return;
  const epoch=Store.sessionEpoch,code=guild.code;
  showModal(`<h3>管理成员</h3><section class="guild-manage-panel"><p>${esc(member.name)} · ${esc(fleetRoleName(member.role))}</p><div class="guild-role-controls">${guild.can_assign&&id!==guild.leader_id?['deputy','elder','member'].map(role=>fleetButton(role==='member'?'设为成员':'任命'+fleetRoleName(role),'role',`${id}:${role}`,member.role===role)).join(''):''}</div>${member.can_kick?fleetButton('移出公会','kick',String(id)):''}<button type="button" class="fleet-button" onclick="closeModal()">完成</button></section>`);
  document.querySelector('.guild-manage-panel').onclick=async event=>{
    if(epoch!==Store.sessionEpoch||Store.profile?.guild?.code!==code)return;
    const act=event.target.closest('[data-fleet-act]')?.dataset.fleetAct;
    if(!act)return;
    await fleetClick(event);
    if(act==='role'&&epoch===Store.sessionEpoch&&Store.profile?.guild?.code===code)fleetManageMember(id);
  };
}

function fleetCrew(guild) {
  if (!guild) return fleetNoGuild();
  const harbor = guild.harbor;
  const beacons = harbor?.beacons.map(beacon => rewardChestCard({
    title:beacon.name, threshold:`三个工位各 ${beacon.goal} 份`, tier:beacon.tier,
    state:beacon.claimed ? "claimed" : beacon.eligible ? "ready" : "locked",
    status:beacon.claimed ? "已领取" : beacon.eligible ? "领取物资" : "未达成",
    rewards:[{name:fleetResourceName("gold"), count:beacon.gold}, {name:fleetResourceName("forge_ore"), count:beacon.ore}],
    attributes:{"data-fleet-act":"claim", "data-value":String(beacon.tier)}, disabled:!beacon.eligible
  })).join("") || "";
  return `${fleetGuildHeader(guild)}${fleetOverviewColumns(guild)}
    ${harbor ? `<section class="fleet-section"><div class="fleet-section-title"><h3>母港共建</h3><small>本周交付 ${fleetNumber(harbor.my_cargo)} 次 · ${harbor.supplied ? "今日已交付" : "今日任选一项"}</small></div><p class="fleet-note">每日交付：经验 +40 · 公会币 +35。公会成长与个人币保留。</p><div class="fleet-lanes">${harbor.lines.map((line, index) => `<article><small>工位 0${index + 1}</small><h4>${esc(line.name)}</h4><progress aria-label="${esc(line.name)}进度" value="${line.done}" max="${harbor.line_limit}"></progress><small>${fleetNumber(line.done)} / ${fleetNumber(harbor.line_limit)} 份</small>${fleetButton(`${line.cost} · 交付`, "supply", line.id, !line.eligible)}</article>`).join("")}</div>
    <h4 class="fleet-minor-title">共建里程</h4><p class="fleet-note">三个工位同时达标后，本周在本会交付过的成员可领取。每档每账号每周一次，奖励直接入库。</p><div class="reward-chest-grid" tabindex="0" role="group" aria-label="公会共建里程宝箱">${beacons}</div></section>` : ""}
    <details class="fleet-section activity-details"><summary>公会成长路线 · Lv.1—10</summary><div class="guild-roadmap">${Array.from({length:10},(_,index)=>{
      const level=index+1, stage=guild.raid_stages?.find(entry=>entry.required_level===level);
      return `<span><b>Lv.${level}</b>${10+index*5} 位成员 · ${stage ? esc(stage.name) : "开放该级副本"}</span>`;
    }).join("")}</div><p class="fleet-note">每级开放一个新副本，已开放副本可继续选择，生命与伤害榜独立记录。公会副本与商店提供额外成长资源。</p>${guild.can_manage || Store.profile.user_id === guild.leader_id ? fleetButton(guild.listed ? "停止公开招募" : "开启公开招募", "listing", guild.listed ? "off" : "on") : ""}</details>`;
}
function fleetRaidRanking(guild, stage) {
  const ranking = Array.isArray(stage?.damage_ranking)
    ? {week:guild.boss_week,stage:stage.stage,stage_name:stage.name,all_cleared:stage.cleared,entries:stage.damage_ranking}
    : guild.raid_damage_ranking;
  if (!ranking) return "";
  const entries = ranking.entries || [], total = entries.reduce((sum, entry) => sum + entry.damage, 0);
  return `<details class="guild-damage-board" open><summary><span>当前首领 · 成员伤害榜</span><small>${esc(ranking.stage_name)}${ranking.all_cleared ? " · 本周已通关" : ""}</small></summary><p class="fleet-note">${esc(ranking.week)} · 统计本副本实际扣除的生命，包含本周已离会成员。每周一 00:00（北京时间）随副本重置。</p>${entries.length ? `<ol class="guild-damage-list" aria-label="当前首领成员累计伤害">${entries.map(entry => `<li class="${entry.user_id === Store.profile.user_id ? "is-mine" : ""}"><span class="guild-damage-rank">${fleetNumber(entry.rank)}</span><div><b>${esc(entry.name)}${entry.user_id === Store.profile.user_id ? " · 我" : ""}</b><small>${fleetNumber(entry.attempts)} 次挑战${entry.member === false ? " · 已离会" : ""}</small></div><div class="guild-damage-score"><strong>${fleetNumber(entry.damage)}</strong><small>${total ? (100 * entry.damage / total).toFixed(1) : "0.0"}% 贡献</small></div></li>`).join("")}</ol>` : '<p class="fleet-empty">本阶段还没有讨伐记录，出战后在这里查看贡献。</p>'}</details>`;
}
function fleetSelectedRaid(guild) {
  const owner = `${Store.sessionEpoch}:${guild.code || guild.leader_id}`;
  if (fleetScreen.raidOwner !== owner) { fleetScreen.raidOwner=owner; fleetScreen.raidStage=0; }
  const stages = guild.raid_stages || [];
  const selected = stages.find(stage=>stage.stage===fleetScreen.raidStage) || stages.find(stage=>stage.active) || stages.find(stage=>stage.unlocked&&!stage.cleared) || stages[0];
  fleetScreen.raidStage = selected?.stage || 0;
  return selected;
}
function fleetRaidCanAttack(guild, stage) {
  return Boolean(stage?.unlocked && !stage.cleared && (guild.attempts_today || 0) < (guild.attempt_limit || 2) && SAVE.stamina >= 10 && SAVE.squad?.length);
}
function fleetRaidAfflictions(stage) {
  const labels = {silence:"禁魔",armor_break:"破甲",slow:"迟滞",venom:"侵蚀"};
  return (stage.afflictions || []).map(id=>labels[id] ? `<span data-guild-affliction="${id}">${labels[id]}</span>` : "").join("");
}
function fleetRaid(guild) {
  if(!guild)return fleetNoGuild();
  const stages=guild.raid_stages||[],active=fleetSelectedRaid(guild),attempts=guild.attempts_today||0,limit=guild.attempt_limit||2;
  if(!active)return `${fleetGuildHeader(guild)}<p class="fleet-empty">副本资料正在同步，请刷新公会。</p>`;
  const canAttack=fleetRaidCanAttack(guild,active),ranking=active.damage_ranking||guild.raid_damage_ranking?.entries||[],mine=ranking.find(e=>e.user_id===Store.profile.user_id),total=ranking.reduce((n,e)=>n+e.damage,0),reward=Store.profile?.market?.guild;
  const label=active.cleared?'本周已通关':!active.unlocked?`公会 Lv.${active.required_level} 解锁`:attempts>=limit?'今日次数已用完':!SAVE.squad.length?'请先编队':SAVE.stamina<10?'体力不足':'进入战斗 · 10 体力';
  return `${fleetGuildHeader(guild)}<section class="fleet-section raid-hall"><div class="raid-head"><h3>公会副本</h3><span class="raid-week">${esc(guild.boss_week)}</span><div class="raid-chances"><span>今日挑战</span>${Array.from({length:limit},(_,i)=>`<i class="${i>=attempts?'is-left':''}"></i>`).join('')}<b>${attempts} / ${limit}</b></div></div><ul class="raid-rules"><li>已开放副本均可选，每日次数共用</li><li>每周一 00:00（北京时间）重置</li><li>自动战斗最多 20 回合</li><li>伤害保留至本周结束</li></ul><div class="raid-stage"><section class="guild-raid-focus raid-hero" data-guild-raid-focus="${active.stage}"><div class="raid-hero-top"><div><span class="raid-eyebrow">第 ${String(active.required_level).padStart(2,'0')} 关 · 公会 Lv.${active.required_level}</span><h3>${esc(active.name)}</h3></div><div class="guild-afflictions">${fleetRaidAfflictions(active)}</div></div><p class="raid-intel">${esc(active.description||'全体成员共同推进阶段首领')}</p><div class="raid-hp"><p class="guild-raid-hp">剩余生命 <b>${fleetNumber(active.hp)}</b> / ${fleetNumber(active.max_hp)}</p><progress value="${active.hp}" max="${active.max_hp}" aria-label="${esc(active.name)}剩余生命"></progress><small>已击破 ${(100*(1-active.hp/Math.max(1,active.max_hp))).toFixed(1)}%</small></div><dl class="raid-stats"><div><dt>我的本周伤害</dt><dd>${fleetNumber(guild.my_damage)}</dd></div><div><dt>本首领排名</dt><dd>${mine?.rank||'未上榜'}</dd></div><div><dt>参战船员</dt><dd>${ranking.length}</dd></div></dl><div class="guild-raid-action raid-action"><div class="raid-action-info"><strong>${active.cleared?'本周已击败':active.unlocked?'已开放 · 可独立挑战':'尚未开放'}</strong><span class="raid-gain">${reward?`每次 公会币 ${reward.raid}、公会经验 ${reward.raid_xp}、研训墨 ${reward.raid_ink||0}`:'每次参战均有奖励'}</span></div>${fleetButton(label,'attack',String(active.stage),!canAttack)}</div><details class="raid-rewards" open><summary>本周阶段首通奖励</summary>${fleetPrizes(active.resources||(active.material?{[active.material]:active.material_count}:{}),active.coins)}${fleetButton(active.claimed?'本周已领取':active.can_claim?'领取阶段首通':!active.participated?'参战后可领取首通':'等待通关','bossClaim',String(active.stage),!active.can_claim)}</details></section><aside class="raid-rank guild-damage-board" data-guild-raid-rank="${active.stage}"><header class="raid-rank-head"><div><span class="raid-eyebrow">本周伤害榜</span><h4>${esc(active.name)}</h4></div><span class="raid-rank-total">总伤害 <b>${fleetNumber(total)}</b></span></header><ol class="raid-rank-list guild-damage-list">${ranking.map((e,n)=>`<li class="is-top${n+1} ${e.user_id===Store.profile.user_id?'is-mine':''}" style="--pct:${Math.round(100*e.damage/Math.max(1,ranking[0]?.damage))};--h:${38+n*38}"><span class="rank-no">${e.rank||n+1}</span><span class="rank-avatar">${esc(Array.from(e.name)[0]||'帆')}</span><div class="rank-who"><b>${esc(e.name)}</b><small>${e.attempts||0} 次挑战${e.member===false?' · 已离会':''}</small></div><div class="rank-dmg"><b>${fleetNumber(e.damage)}</b><small>${total?(e.damage/total*100).toFixed(1):0}%</small></div></li>`).join('')}</ol><p class="fleet-note">${ranking.length?'仅统计本首领实际扣除生命；包含本周已离会成员。':'本阶段还没有讨伐记录。'}每周一 00:00（北京时间）随副本重置。</p></aside></div><div class="raid-catalog-heading"><h4>全部副本</h4><span>已开放 ${stages.filter(e=>e.unlocked).length} / ${stages.length}</span></div><div class="guild-raid-grid raid-catalog">${stages.map(e=>`<article data-guild-raid-stage="${e.stage}" class="guild-raid-card ${e.stage===active.stage?'is-active':''} ${!e.unlocked?'is-locked':''}"><div class="guild-raid-number"><b>${String(e.required_level).padStart(2,'0')}</b></div><div><small>公会 Lv.${e.required_level} · ${e.cleared?'已通关':e.unlocked?'已开放':'未解锁'}</small><h4>${esc(e.name)}</h4><progress value="${e.hp}" max="${e.max_hp}" aria-label="${esc(e.name)}剩余生命"></progress><p>${fleetNumber(e.hp)} / ${fleetNumber(e.max_hp)}</p>${fleetButton(e.stage===active.stage?'正在查看':'选择副本','raidSelect',String(e.stage),e.stage===active.stage)}${e.can_claim?fleetButton('领取阶段首通','bossClaim',String(e.stage)):''}</div></article>`).join('')}</div></section>`;
}
function fleetShop(guild) {
  if (!guild) return fleetNoGuild();
  const items = guild.shop || [], price = Store.profile.market?.refresh_price;
  if (typeof scheduleMarketRestock === "function") scheduleMarketRestock("page-fleet", () => fleetScreen.tab === "shop" && fleetLoad(true));
  const refresh = price ? `<button type="button" class="fleet-button" onclick="confirmMarketRefresh('guild')" ${SAVE.token >= price && items.some(item => item.remaining < item.limit) ? "" : "disabled"}>${price} 代币刷新本店</button>` : "";
  return `${fleetGuildHeader(guild)}<section class="fleet-section"><div class="fleet-section-title"><h3>公会补给商店</h3><small>北京时间 09:00 / 14:00 / 21:00 补货</small></div><p class="fleet-note">签到、每日协力任务、共建、讨伐和周目标均可获得公会币。物资直接入库；个人库存不因更换公会重置。</p>${refresh}<div class="guild-shop-grid">${items.map(item => `<article class="guild-shop-card"><span class="guild-shop-icon">${fleetPrizeIcon(item.resource)}</span><small>公会 Lv.${item.level}</small><h4>${esc(item.name)}</h4><p>${esc(fleetResourceName(item.resource))} × ${item.amount}</p><strong>${item.cost} <small>公会币</small></strong><span>本期剩余 ${item.remaining} / ${item.limit}</span>${fleetButton(!item.unlocked ? `Lv.${item.level} 解锁` : item.remaining === 0 ? "本期已售罄" : guild.coins < item.cost ? "公会币不足" : "兑换", "shop", item.id, !item.can_buy)}</article>`).join("")}</div></section>`;
}
function fleetPresenceLabel(member, now) {
  if(member.online) return '在线';
  if(!Number.isFinite(member.last_seen_at) || member.last_seen_at<=0 || !Number.isFinite(now)) return '暂无记录';
  const seconds=Math.max(0,Math.floor((now-member.last_seen_at)/1000));
  if(seconds<60)return '刚刚';
  if(seconds<3600)return `${Math.floor(seconds/60)} 分钟前`;
  if(seconds<86400)return `${Math.floor(seconds/3600)} 小时前`;
  return `${Math.floor(seconds/86400)} 天前`;
}
function fleetNotice(guild) {
  const n=guild.notice;
  const updated=n?.updated_at?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'short'}).format(n.updated_at):'';
  return `<section class="g-panel guild-notice guild-announcement"><header class="g-panel-heading"><div class="g-title-with-icon"><span class="g-icon-tile">♧</span><div><span class="g-overline">GUILD NOTICE</span><h3>公会公告</h3></div></div>${guild.can_manage?fleetButton(n?.text?'编辑公告':'发布公告','notice'):''}</header><div class="announcement-paper"><span class="announcement-pin" aria-hidden="true"></span><p id="guild-announcement-text" class="guild-notice-text announcement-text">${esc(n?.text||'暂无公会公告')}</p>${n?.text?'<button type="button" class="g-text-button" data-fleet-act="noticeExpand" aria-controls="guild-announcement-text" aria-expanded="false">展开全文 ↓</button>':''}</div><footer class="announcement-footer"><span class="author-mark">✦</span>${n?`${esc(n.editor_name)} · ${esc(fleetRoleName(n.editor_role))} · ${esc(updated)}（北京时间）`:'把活动安排与想说的话，留给每一位伙伴。'}</footer></section>`;
}
async function refreshFleetPresence() {
  const epoch=Store.sessionEpoch, request=fleetScreen.request;
  if(!await Store.refresh() || !fleetCurrent(request,epoch)) return;
  const guild=Store.profile?.guild;
  if(!guild)return fleetLoad();
  const nodes=[...document.querySelectorAll('[data-member-presence]')];
  if(nodes.length && (nodes.length!==guild.members.length || nodes.some(node=>!guild.members.some(m=>String(m.user_id)===node.dataset.memberPresence)))) {
    const pane=document.getElementById('fleet-pane'), top=window.scrollY, scroll=pane.scrollTop;
    pane.innerHTML=fleetMembers(guild);pane.scrollTop=scroll;window.scrollTo(0,top);
  } else for(const node of nodes) {
    const member=guild.members.find(m=>String(m.user_id)===node.dataset.memberPresence);
    if(member)node.textContent=fleetPresenceLabel(member,guild.server_now);
  }
  const notice=document.querySelector('#fleet-pane .guild-notice');
  if(notice)notice.outerHTML=fleetNotice(guild);
}
function openGuildNotice() {
  const guild=Store.profile?.guild;
  if(!Store.ready() || !guild?.can_manage || document.getElementById('guild-notice-editor'))return;
  const epoch=Store.sessionEpoch, code=guild.code;
  let version=guild.notice?.version||0, original=guild.notice?.text||'', busy=false;
  const dialog=document.createElement('dialog');dialog.id='guild-notice-editor';dialog.className='guild-notice-editor guild-dialog';dialog.setAttribute('aria-labelledby','guild-editor-heading');
  dialog.innerHTML='<form><header class="g-dialog-heading"><div><span class="g-overline">A LETTER TO THE CREW</span><h2 id="guild-editor-heading">编辑公会公告</h2></div></header><p class="g-subtitle">将活动安排与想说的话，留给每一位归港的伙伴。</p><label class="guild-field-label" for="guild-notice-input">公告内容</label><textarea id="guild-notice-input" rows="8" aria-describedby="guild-notice-count"></textarea><p id="guild-notice-count"></p><p data-notice-status role="status"></p><section data-notice-conflict hidden><h4>最新公告</h4><p class="guild-notice-text"></p><button type="button" class="fleet-button" data-notice-review>已查看，继续提交我的草稿</button></section><div class="fleet-actions"><button type="button" class="fleet-button" data-notice-clear>清空公告</button><button type="button" class="fleet-button" data-notice-cancel>取消</button><button class="fleet-button" type="submit">保存</button></div></form>';
  (document.getElementById('page-fleet')||document.body).append(dialog);
  const text=dialog.querySelector('textarea'), count=dialog.querySelector('#guild-notice-count'), status=dialog.querySelector('[data-notice-status]'), conflict=dialog.querySelector('[data-notice-conflict]'), save=dialog.querySelector('[type=submit]');
  text.value=original;
  function updateCount(){const n=Array.from(text.value).length;count.textContent=`${n} / 500 个字符（按 Unicode 码点计数）`;save.disabled=busy||n>500||!text.value.trim()||!conflict.hidden;}
  function close(){if(busy)return;if(text.value!==original&&!window.confirm('公告尚未保存，确定放弃修改？'))return;dialog.close();dialog.remove();}
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.querySelector('[data-notice-cancel]').onclick=close;text.oninput=updateCount;
  async function submit(clear=false) {
    if(busy||epoch!==Store.sessionEpoch||!Store.ready()||code!==Store.profile?.guild?.code)return;
    if(!Store.profile.guild.can_manage){status.textContent='你的公会职务已变更，暂时无法编辑公告';return;}
    if(!clear&&(!text.value.trim()||Array.from(text.value).length>500))return;
    busy=true;updateCount();status.textContent='正在保存…';
    try {
      const fields={item_id:clear?'':text.value,count:version};if(clear)fields.enabled=true;
      const result=await Store.mutate('guild_notice',fields);
      if(epoch!==Store.sessionEpoch){dialog.close();dialog.remove();return;}
      if(result){dialog.close();dialog.remove();toast('公会公告已更新');await fleetLoad();return;}
      status.textContent='保存未完成，本次输入已保留。';
      if(await Store.refresh()) {
        const latest=Store.profile?.guild;
        if(latest?.code!==code||!latest?.can_manage){status.textContent='你的公会职务已变更，暂时无法编辑公告';return;}
        if((latest.notice?.version||0)!==version){
          conflict.hidden=false;conflict.querySelector('p').textContent=latest.notice?.text||'暂无公会公告';
          status.textContent='公告已更新，请查看最新内容后再保存。';
          dialog.querySelector('[data-notice-review]').onclick=()=>{version=latest.notice?.version||0;conflict.hidden=true;status.textContent='已采用最新版本，请检查草稿后保存。';updateCount();};
        }
      }
    } finally {busy=false;if(dialog.isConnected)updateCount();}
  }
  dialog.querySelector('form').onsubmit=event=>{event.preventDefault();submit();};
  dialog.querySelector('[data-notice-clear]').onclick=()=>{if(!busy&&window.confirm('确定清空当前公会公告？'))submit(true);};
  updateCount();dialog.showModal();text.focus();
}

function fleetMembers(guild) {
  if(!guild)return fleetNoGuild();
  const members=guild.members||[],leader=Store.profile.user_id===guild.leader_id;
  return `${fleetGuildHeader(guild)}<section class="g-panel guild-roster"><header class="g-panel-heading"><div><span class="g-overline">OUR CREW</span><h3>同行的伙伴 <span class="g-count">${members.length}</span></h3><p class="g-subtitle">每一份贡献，都让母港更进一步。</p></div>${fleetButton('邀请同伴','copy',guild.code)}</header><div class="guild-member-toolbar"><label class="guild-search"><input type="search" id="member-search" aria-label="搜索成员名称" placeholder="搜索成员名称" oninput="fleetFilterMembers()"></label><div class="guild-filter"><button type="button" onclick="fleetFilterMembers('all')" data-member-filter="all" aria-pressed="true">全部 ${members.length}</button><button type="button" onclick="fleetFilterMembers('online')" data-member-filter="online" aria-pressed="false">在线 ${members.filter(m=>m.online).length}</button></div><label class="guild-sort">排序<select id="member-sort" onchange="fleetFilterMembers()"><option value="role">职位优先</option><option value="active">最近活跃</option><option value="contribution">贡献优先</option></select></label></div><div class="guild-list-header"><span>船员 / 等级</span><span>公会职位</span><span>累计贡献</span><span>活跃状态</span><span>操作</span></div><div id="guild-members" class="guild-member-list" role="list">${members.map(m=>`<article class="guild-member-row" role="listitem" data-member-row="${m.user_id}"><div class="guild-member-identity"><span class="guild-member-avatar">${esc(Array.from(m.name)[0]||'帆')}</span><div><b>${esc(m.name)}${m.user_id===Store.profile.user_id?' · 我':''}</b><small>${m.level?'Lv.'+m.level:'船员'}</small></div></div><span class="guild-role guild-role-${esc(m.role||'member')}">${esc(fleetRoleName(m.role))}</span><span>${fleetNumber(m.contribution)}</span><small class="guild-presence" data-member-presence="${m.user_id}">${esc(fleetPresenceLabel(m,guild.server_now))}</small>${guild.can_assign&&m.user_id!==guild.leader_id||m.can_kick?fleetButton('管理','member',String(m.user_id)):'<span>—</span>'}</article>`).join('')}</div><p data-member-empty hidden>没有符合条件的成员。</p></section><details class="guild-rules"><summary>职位与权限说明</summary><p>会长任免职位；副会长最多 2 位、长老最多 4 位。会长和副会长管理招募与公告，移出权限以当前职位为准。</p>${guild.can_manage?fleetButton(guild.listed?'停止公开招募':'开启公开招募','listing',guild.listed?'off':'on'):''}</details><details class="guild-rules guild-leave"><summary>退出公会</summary><p>退出后本公会贡献清零；公会币、日挑战次数、本周领取和购买记录均保留。</p>${fleetButton('确认退出','leave','',leader&&members.length>1)}</details>`;
}
function fleetBoardMarkup(view) {
  const guild=Store.profile?.guild,member=Boolean(guild);
  const list = view.entries.map(entry => {
    const limit = entry.member_limit || view.member_limit || 10;
    const canJoin = !member && entry.members < limit && /^[0-9A-F]{8}$/.test(entry.code || "");
    return `<article class="guild-recruit-card${entry.mine ? " is-mine" : ""}"><span class="guild-crest" aria-hidden="true">⚓</span><div><span class="g-overline">${entry.level?'Lv.'+fleetNumber(entry.level)+' · ':''}星霜港</span><h4>${esc(entry.name)}${entry.mine ? '<span class="g-chip">我的公会</span>' : ''}</h4><p>${esc(entry.description||'星海为途，同伴为岸。欢迎每一位热爱冒险的船员。')}</p><span>${fleetNumber(entry.members)} / ${fleetNumber(limit)} 位成员 · ${fleetNumber(entry.value)} 航绩</span></div>${canJoin ? fleetButton("加入公会", "recruit", entry.code) : entry.mine&&guild ? fleetButton('分享邀请码','copy',guild.code) : '<span class="g-chip">公开招募</span>'}</article>`;
  }).join("");
  return `${guild?fleetGuildHeader(guild):''}<section class="g-panel guild-directory"><header class="g-panel-heading"><div><span class="g-overline">FIND YOUR HARBOR</span><h3>招募名录</h3><p class="g-subtitle">寻一处归港，与志同道合的伙伴同行。</p></div><span class="g-chip">公开招募 · 未满员</span></header>
    ${list || '<div class="guild-empty"><h4>暂无公开招募的公会</h4><p>稍后再来看看，或凭邀请码加入伙伴的母港。</p></div>'}
    <footer class="guild-list-footer"><span>第 ${fleetScreen.pages.length} 页</span>${guild?.can_manage?fleetButton(guild.listed?'关闭公开招募':'开启公开招募','listing',guild.listed?'off':'on'):''}<div class="fleet-pager">${fleetButton("‹ 上一页", "previous", "", fleetScreen.pages.length < 2)}${fleetButton("下一页 ›", "next", "", !view.next)}</div></footer></section>${!member ? fleetNoGuild() : ""}`;
}

function fleetCurrent(request, epoch) {
  return request === fleetScreen.request && Store.sessionEpoch === epoch && Store.ready() && document.body.dataset.page === "page-fleet";
}

async function fleetLoad(syncProfile = false) {
  const pane = document.getElementById("fleet-pane"), tab = fleetScreen.tab;
  if (!pane) return;
  renderGuildChrome();
  const epoch = Store.sessionEpoch, request = ++fleetScreen.request;
  document.querySelectorAll("#fleet-body [data-fleet-tab]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.fleetTab === tab)));
  const prior = pane.dataset.loadedTab === tab ? pane.innerHTML : '', scroll = pane.scrollTop;
  if (!prior) pane.innerHTML = '<p class="fleet-empty" role="status">正在读取港务记录…</p>';
  try {
    if (syncProfile || tab !== "directory") {
      if (!await Store.refresh()) throw new Error("暂未取得最新公会记录");
      if (!fleetCurrent(request, epoch)) return;
      renderTopbar();
      renderGuildChrome();
    }
    if (tab !== "directory") { pane.innerHTML = ({crew:fleetCrew,growth:fleetGrowth,raid:fleetRaid,shop:fleetShop,members:fleetMembers})[tab](Store.profile?.guild); pane.dataset.loadedTab=tab; pane.scrollTop=scroll; return; }
    const after = tab === "directory" ? fleetScreen.pages.at(-1) : 0;
    const data = await Store.api(`${SITE.ep.fleet}?board=${tab}&after=${after}`, "GET");
    if (!fleetCurrent(request, epoch)) return;
    if (data?.board !== tab || !Array.isArray(data.entries)) throw new Error("榜单记录暂不可用");
    fleetScreen.next = data.next || 0;
    pane.innerHTML = fleetBoardMarkup(data);
    pane.dataset.loadedTab=tab;
  } catch (error) {
    if (fleetCurrent(request, epoch)) {
      if(prior){pane.innerHTML=prior;pane.scrollTop=scroll;toast(error.message);}
      else pane.innerHTML = `<div class="fleet-empty"><p>${esc(error.message)}</p>${fleetButton("重新读取", "refresh")}</div>`;
    }
  }
}

async function fleetMutate(action, fields, message) {
  const epoch = Store.sessionEpoch, request = fleetScreen.request;
  if (fleetScreen.mutationEpoch === epoch) return;
  fleetScreen.mutationEpoch = epoch;
  try {
    const result = await Store.mutate(action, fields);
    if (!result || !fleetCurrent(request, epoch)) return;
    if (["guild_join", "guild_create", "guild_leave"].includes(action)) {
      fleetScreen.tab = action === "guild_leave" ? "directory" : "crew";
      fleetScreen.pages = [0];
    }
    renderTopbar();
    toast((result.drops || []).join(" · ") || message);
    if (action === "guild_attack" && result.guild_battle?.report) {
      const receipt = result.guild_battle;
      return await resumeBattle({ id: "guild-" + Date.now(), stage: "guild_raid", guild_battle: receipt, result: receipt.report, ready_at: Store.serverNow() + receipt.report.duration_ms }, false);
    }
    await fleetLoad();
  } finally { if (fleetScreen.mutationEpoch === epoch) fleetScreen.mutationEpoch = null; }
}
function finishGuildReplay(battle) {
  if (!battleCurrent(battle) || !battle.guildBattle) return;
  battle.settled = true; battleRunning = false;
  renderBattleControls(battle, "协力挑战已结算");
  const receipt = battle.guildBattle;
  showModal(`<h3>${receipt.cleared ? "阶段首领已击败" : "协力挑战完成"}</h3><p style="text-align:center">${esc(receipt.stage_name)} · 本次伤害 ${fleetNumber(receipt.damage)}</p><p style="text-align:center">首领生命 ${fleetNumber(receipt.boss_hp)} / ${fleetNumber(receipt.boss_max_hp)}</p><ul class="drop-list">${(receipt.drops || []).map(line => `<li>${esc(line)}</li>`).join("")}</ul><div class="modal-btns"><button class="gbtn gbtn-primary" onclick="leaveGuildReplay()"><span>返回公会副本</span></button></div>`);
}
function leaveGuildReplay() {
  if (!BAT?.guildBattle) return;
  const previous = BAT; previous.abort = true;
  if (typeof dismissBattleMenu === "function") dismissBattleMenu(previous, false);
  window.BattleMotion?.cancelBattleMotion(previous);
  BAT = null; battleRunning = false; closeModal(true);
  fleetScreen.tab = "raid"; nav("page-fleet");
}

function fleetClick(event) {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  const command = button.dataset.fleetAct, value = button.dataset.value || "";
  if(button.dataset.nav)return nav(button.dataset.nav);
  const tab = button.dataset.fleetTab || (command === "tab" && value);
  if (tab && Object.hasOwn(fleetTabs, tab)) {
    fleetScreen.tab = tab; fleetScreen.pages = [0]; return fleetLoad();
  }
  switch (command) {
    case "noticeExpand": {
      const text=button.closest('.guild-notice')?.querySelector('.announcement-text');
      if(!text)return;
      const expanded=text.classList.toggle('is-expanded');
      button.setAttribute('aria-expanded',String(expanded));button.textContent=expanded?'收起公告 ↑':'展开全文 ↓';
      break;
    }
    case "member": return fleetManageMember(Number(value));
    case "notice": return openGuildNotice();
    case "refresh": return fleetLoad(true);
    case "previous": if (fleetScreen.pages.length > 1) { fleetScreen.pages.pop(); return fleetLoad(); } break;
    case "next": if (fleetScreen.next) { fleetScreen.pages.push(fleetScreen.next); return fleetLoad(); } break;
    case "recruit": if (/^[0-9A-F]{8}$/.test(value)) return fleetMutate("guild_join", { item_id: value }, "已加入公会"); break;
    case "supply": return fleetMutate("guild_supply", { item_id: value }, "交付完成");
    case "claim": return fleetMutate("guild_supply_claim", { count: Number(value) }, "里程奖励已领取");
    case "listing": return fleetMutate("guild_listing", { enabled: value === "on" }, "招募状态已更新");
    case "raidSelect": {
      const guild=Store.profile?.guild, stage=guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (!stage || !Number.isSafeInteger(stage.stage)) return;
      fleetSelectedRaid(guild); fleetScreen.raidStage=stage.stage;
      return fleetLoad();
    }
    case "attack": {
      const guild=Store.profile?.guild, stage=guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (stage && Number.isSafeInteger(stage.stage) && fleetRaidCanAttack(guild,stage)) return fleetMutate("guild_attack", {count:stage.stage}, "讨伐完成");
      break;
    }
    case "bossClaim": {
      const stage=Store.profile?.guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (stage?.can_claim && Number.isSafeInteger(stage.stage)) return fleetMutate("guild_claim", {count:stage.stage}, "讨伐奖励已领取");
      break;
    }
    case "checkin": if (Store.profile?.guild?.activity?.tasks?.some(task=>task.id === "checkin" && task.can_claim)) return fleetMutate("guild_checkin", {}, "签到奖励已到账"); break;
    case "activityClaim": if (["sortie","training","arena"].includes(value) && Store.profile?.guild?.activity?.tasks?.some(task=>task.id === value && task.can_claim)) return fleetMutate("guild_activity_claim", {item_id:value}, "成长贡献已到账"); break;
    case "missionClaim": if (["supply","raid","active"].includes(value) && Store.profile?.guild?.activity?.missions?.some(task=>task.id === value && task.can_claim)) return fleetMutate("guild_mission_claim", {item_id:value}, "协力奖励已到账"); break;
    case "kick": return confirmFleetKick(Number(value));
    case "shop": return fleetMutate("guild_shop", {item_id:value}, "物资已入库");
    case "role": {
      const [id,role]=value.split(":"),guild=Store.profile?.guild,target=guild?.members.find(member=>member.user_id===Number(id));
      if(guild?.can_assign && target && target.user_id!==guild.leader_id && /^[1-9][0-9]*$/.test(id) && ["deputy","elder","member"].includes(role) && target.role!==role) return fleetMutate("guild_role", {opponent_id:Number(id),item_id:role}, "职位已更新");
      break;
    }
    case "leave": return fleetMutate("guild_leave", {}, "已退出公会");
    case "copy": return copyGuildCode(value);
  }
}

function confirmFleetKick(id) {
  const member = Store.profile?.guild?.members?.find(entry=>entry.user_id === id);
  if (!member?.can_kick || !Store.ready() || document.body.dataset.page !== "page-fleet") return;
  const epoch=Store.sessionEpoch, code=Store.profile.guild.code;
  showModal(`<h3>移出公会成员</h3><p>确定将 <b>${esc(member.name)}</b>（${esc(fleetRoleName(member.role))} · ID ${id}）移出公会？</p><p class="fleet-note">对方的公会币和已获得物资保留，移出后不再属于本会。</p><div class="modal-btns"><button class="fleet-button" data-fleet-kick-cancel>取消</button><button class="fleet-button guild-danger" data-fleet-kick-confirm>确认移出</button></div>`);
  document.querySelector('[data-fleet-kick-cancel]').onclick=()=>closeModal();
  const confirm=document.querySelector('[data-fleet-kick-confirm]');
  confirm.onclick=async()=>{
    if(confirm.disabled || !confirm.isConnected || epoch!==Store.sessionEpoch || !Store.ready() || document.body.dataset.page!=="page-fleet" || code!==Store.profile?.guild?.code || !Store.profile.guild.members.some(entry=>entry.user_id===id&&entry.can_kick))return;
    confirm.disabled=true;
    closeModal();
    await fleetMutate("guild_kick",{opponent_id:id},"成员已移出公会");
  };
}

function fleetSubmit(event) {
  const form = event.target;
  if (!form.dataset.fleetForm) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.dataset.fleetForm === "join") {
    const code = String(data.get("code") || "").trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(code)) return toast("请输入 8 位邀请码");
    return fleetMutate("guild_join", { item_id: code }, "已加入公会");
  }
  const name = String(data.get("name") || "").trim();
  if (Array.from(name).length < 2 || Array.from(name).length > 12) return toast("公会名称需为 2 至 12 个字");
  return fleetMutate("guild_create", { item_id: name, enabled: data.has("listed") }, "公会已成立");
}

function renderFleet() {
  if (!requireGame()) return;
  if (fleetScreen.epoch !== Store.sessionEpoch) {
    fleetScreen.epoch = Store.sessionEpoch;
    fleetScreen.tab = Store.profile?.guild ? "crew" : "directory";
    fleetScreen.pages = [0];
  }
  renderGuildChrome();
  const root = document.getElementById("fleet-body");
  root.innerHTML = `<div class="fleet-nav guild-tabs"><div role="group" aria-label="港务厅栏目">${Object.entries(fleetTabs).map(([tab, name]) => `<button type="button" data-fleet-tab="${tab}">${name}</button>`).join("")}<button type="button" data-nav="page-guildwar">公会战</button></div><button type="button" class="fleet-reload" data-fleet-act="refresh" aria-label="刷新港务厅" title="刷新港务厅">↻</button></div><div id="fleet-pane"></div>`;
  root.onclick = fleetClick;
  root.onsubmit = fleetSubmit;
  return fleetLoad();
}

