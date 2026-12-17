function checkinToday() {
  const now = Store.serverNow?.();
  return Number.isFinite(now) ? new Date(now + 8 * 3600000).toISOString().slice(0, 10) : SAVE?.daily?.date;
}

function renderCheckinBadge() {
  const badge = document.querySelector('[data-checkin-badge]');
  if (!badge) return;
  const day = checkinToday();
  badge.hidden = !day || !Store.ready() || Boolean(SAVE?.checkins?.[day]);
  const panel = document.querySelector('#modal-mask:not(.hidden) #checkin-calendar');
  if (panel && Store.ready() && panel.dataset.epoch === String(Store.sessionEpoch) && !panel.busy &&
      (panel.dataset.day !== day || panel.dataset.savedDay !== SAVE.daily.date || panel.dataset.claimed !== String(Boolean(SAVE.checkins?.[day])))) {
    renderCheckinCalendar(panel);
  }
}

function goldRebateBanner(active) {
  const spent = SAVE?.daily?.gold_spent || 0;
  const status = active ? `今日消耗 ${spent.toLocaleString('zh-CN')} · 已返还 ${Math.floor(spent / 2).toLocaleString('zh-CN')} 金币` : '每周三 00:00 至 24:00 开放';
  return `<section class="rebate-banner${active ? ' is-active' : ''}" aria-label="消耗有礼">
    <img src="assets/ui/items/gold.webp" alt="" width="38" height="38">
    <div><strong>消耗有礼</strong><span>周三累计消耗的金币自动返还 50%</span><small>${status}</small></div>
  </section>`;
}

function openCheckinCalendar() {
  if (!requireGame() || battleRunning) return;
  showModal(`<h3>每日签到</h3><section id="checkin-calendar" data-epoch="${Store.sessionEpoch}"></section>`);
  const panel = document.getElementById('checkin-calendar');
  panel.onclick = event => {
    const control = event.target.closest('[data-checkin-day], [data-checkin-sync]');
    if (!control || control.disabled || panel.busy) return;
    const key = control.dataset.checkinDay;
    if (!key) return submitCheckin(panel);
    if (SAVE.checkins?.[key]) return showCheckinReward(panel, key);
    if (key === checkinToday()) return submitCheckin(panel, key);
    renderCheckinCalendar(panel);
  };
  renderCheckinCalendar(panel);
  if (SAVE.daily.date !== checkinToday()) return submitCheckin(panel);
}

function showCheckinReward(panel, key) {
  const detail = panel.querySelector('[data-checkin-detail]');
  const reward = SAVE.checkins?.[key];
  if (!reward || !detail) return;
  detail.innerHTML = `<b>${Number(key.slice(-2))} 日已签到</b>${itemRewards(reward)}`;
}

function renderCheckinCalendar(panel) {
  const day = checkinToday();
  panel.dataset.day = day;
  panel.dataset.savedDay = SAVE.daily.date;
  panel.dataset.claimed = String(Boolean(SAVE.checkins?.[day]));
  if (!day || day !== SAVE.daily.date) {
    panel.innerHTML = '<p role="status">新一天的宝箱待同步</p><button type="button" class="harbor-link" data-checkin-sync>同步日历</button>';
    return;
  }
  const [year, month] = day.split('-').map(Number);
  const start = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let signed = 0;
  const cells = Array.from({length:count}, (_, index) => {
    const key = `${day.slice(0, 8)}${String(index + 1).padStart(2, '0')}`;
    const claimed = Boolean(SAVE.checkins?.[key]), today = key === day;
    if (claimed) signed++;
    const status = claimed ? '已签到' : today ? '点击签到' : key < day ? '已错过' : '未开放';
    const state = claimed ? 'claimed' : today ? 'ready' : 'locked';
    return `<button type="button" data-checkin-day="${key}" data-state="${state}" aria-label="${month}月${index + 1}日，${status}" title="${status}"
      ${index === 0 ? `style="grid-column-start:${start + 1}"` : ''} ${today ? 'aria-current="date"' : ''} ${today || claimed ? '' : 'disabled'}>
      <span>${today ? '今天' : index + 1}</span>${rewardChestArt({tier:2, state})}${claimed ? '<i aria-hidden="true">✓</i>' : ''}
    </button>`;
  }).join('');
  panel.innerHTML = `<header><strong>${year} 年 ${month} 月</strong><span>已签 ${signed} 天</span></header>
    <div class="checkin-grid" role="group" aria-label="签到宝箱">${[...'一二三四五六日'].map(label => `<b>${label}</b>`).join('')}${cells}</div>
    <div class="checkin-detail" role="status" data-checkin-detail>领取金币、培养材料或召唤券。10% 概率暴击，奖励翻倍</div>
    <footer><span>北京时间每日 00:00 刷新</span><button type="button" class="harbor-link" data-checkin-sync>同步日历</button></footer>
    ${goldRebateBanner(SAVE.festival?.day === 2)}`;
  showCheckinReward(panel, day);
}

async function submitCheckin(panel, day) {
  const current = () => panel.isConnected && panel.dataset.epoch === String(Store.sessionEpoch) && Store.ready();
  if (!current() || panel.busy || Store.mutationBusy) return;
  panel.busy = true;
  panel.setAttribute('aria-busy', 'true');
  panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    if (day) {
      const receipt = await Store.mutate('checkin_claim', {item_id:day});
      if (receipt || !current() || Store.pendingAction) return;
    }
    await Store.refresh();
  } finally {
    panel.busy = false;
    panel.removeAttribute('aria-busy');
    if (current()) {
      renderCheckinCalendar(panel);
      renderTopbar();
    }
  }
}
