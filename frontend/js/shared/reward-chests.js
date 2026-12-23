// Presentation only: callers keep their existing claim handlers and eligibility checks.
function rewardChestArt({tier = 1, state = "locked"} = {}) {
  const level = Math.max(1, Math.min(3, Math.trunc(Number(tier)) || 1));
  const appearance = ["ready", "claimed"].includes(state) ? state : "locked";
  return `<span class="reward-chest-art" data-chest-state="${appearance}" aria-hidden="true"><img src="assets/gen/ui-box-${level}${appearance === "claimed" ? "-open" : ""}.webp" alt="" width="84" height="84" decoding="async" draggable="false"></span>`;
}

// rewards: [{name, count}]; attributes: data-* attributes for the claim button.
// disabled may override the visual state when a view is waiting for a response.
function rewardChestCard({title = "奖励宝箱", threshold = "", state = "locked", rewards = [], status, tier = 1, attributes = {}, disabled} = {}) {
  const appearance = ["ready", "claimed"].includes(state) ? state : "locked";
  const label = status ?? {ready:"领取宝箱", locked:"未达成", claimed:"已领取"}[appearance];
  const blocked = disabled ?? appearance !== "ready";
  const data = Object.entries(attributes).filter(([key]) => /^data-[a-z][a-z0-9-]*$/.test(key)).map(([key, value]) => ` ${key}="${esc(String(value))}"`).join("");
  const items = rewards.map(reward => typeof itemToken === "function" && (reward.id || itemIDByName(reward.name)) ? `<li>${itemToken(reward.id || itemIDByName(reward.name),reward.count)}</li>` : `<li><span>${esc(String(reward.name))}</span><b>×${esc(Number.isSafeInteger(reward.count) ? reward.count.toLocaleString("zh-CN") : String(reward.count))}</b></li>`).join("");
  return `<article class="reward-chest-card" data-chest-state="${appearance}"><h4 class="reward-chest-title">${esc(String(title))}</h4>${threshold === "" ? "" : `<p class="reward-chest-threshold">${esc(String(threshold))}</p>`}<button type="button" class="reward-chest-button"${data}${blocked ? " disabled" : ""} aria-label="${esc(`${title}，${label}`)}">${rewardChestArt({tier, state:appearance})}<span class="reward-chest-status">${esc(String(label))}</span></button>${items ? `<ul class="reward-chest-rewards" aria-label="宝箱奖励">${items}</ul>` : ""}</article>`;
}

// Both journals keep the claim target separate from the always available preview.
function journalChest({tier, title, threshold, state, rewards, status, attributes}) {
  const images = ['assets/gen/ui-box-1','assets/gen/ui-box-2','assets/ui/module-replica/port/chest-3',
    'assets/gen/ui-box-3','assets/ui/module-replica/port/chest-5','assets/ui/module-replica/port/chest-6'];
  const [key,value] = Object.entries(attributes)[0];
  const preview = rewards.map(r => `${r.name} ×${r.count}`).join(' · ');
  const label = `${title}，${status}`;
  return `<article class="log-chest" data-state="${state}">
    <button type="button" ${key}="${esc(value)}" ${state === 'ready' ? '' : 'disabled'} aria-label="${esc(label)}">
      <img src="${images[tier-1] || images[0]}.webp" alt=""><span>${esc(title)}<small>${esc(threshold)}</small></span>
      <span class="sr-only">${esc(preview)}</span>
    </button>
    <button type="button" class="chest-preview" aria-label="${esc(label)}，查看奖励" title="${esc(preview)}" onclick="previewJournalChest(this)">${state === 'claimed' ? '✓' : state === 'locked' ? '<img src="assets/ui/module-replica/port/lock.webp" alt="">' : 'i'}</button>
  </article>`;
}

function previewJournalChest(button) {
  const claim = button.previousElementSibling;
  showModal(`<h3>${esc(claim.getAttribute('aria-label'))}</h3><p>${esc(button.title)}</p>`);
}
