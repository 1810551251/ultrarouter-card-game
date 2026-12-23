// Harbor duty has its own view lifetime; character cultivation never owns this draft.
let harborDutyView = null;
let harborDutySerial = 0;

function harborDutyTabs() {
  const tabs = {};
  if (window.HarborAccess?.feature("vigil") !== false && Store.profile?.vigil && typeof vigilWorkshopPanel === "function") tabs.vigil = "夜巡仪轨";
  if (window.HarborAccess?.feature("dispatch") !== false && Store.profile?.dispatch && typeof dispatchWorkshopPanel === "function") tabs.dispatch = "密务厅";
  return tabs;
}

function currentHarborDuty() {
  const view = harborDutyView;
  if (!Store.ready() || !view || view.epoch !== Store.sessionEpoch || view.account !== Store.authUserId || view.page !== document.body.dataset.page || !SAVE.girls?.[view.id]?.star || !Object.hasOwn(harborDutyTabs(), view.tab)) return null;
  const panel = document.querySelector("#modal-mask:not(.hidden) [data-harbor-duty]");
  return panel?.dataset.harborSession === String(view.serial) ? view : null;
}

function openHarborDuty(tab = "vigil", id) {
  if (!requireGame() || !Object.hasOwn(harborDutyTabs(), tab)) return;
  const cards = GIRLS.filter(card => SAVE.girls?.[card.id]?.star > 0);
  const selected = id === undefined ? cards.find(card => card.id === SAVE.squad?.[0]) || cards[0] : cards.find(card => card.id === id);
  if (!selected) return;
  harborDutyView = {epoch:Store.sessionEpoch, account:Store.authUserId, page:document.body.dataset.page, serial:++harborDutySerial, tab, id:selected.id};
  renderHarborDuty(harborDutyView, `[data-harbor-tab="${tab}"]`);
}

function selectHarborDutyTab(tab) {
  const view = currentHarborDuty();
  if (!view || !Object.hasOwn(harborDutyTabs(), tab)) return;
  openHarborDuty(tab, view.id);
}

function selectHarborDutyHero(id) {
  const view = currentHarborDuty();
  if (!view || id === view.id || !GIRLS.some(card => card.id === id && SAVE.girls?.[id]?.star > 0)) return;
  const room = view.dispatchRoom;
  openHarborDuty(view.tab, id);
  if (room && view.tab === "dispatch") {
    harborDutyView.dispatchRoom = room;
    paintHarborDuty(`[data-harbor-hero="${id}"]`);
  }
}

function paintHarborDuty(focusSelector) {
  const view = currentHarborDuty();
  if (view) renderHarborDuty(view, focusSelector);
}

function renderHarborDuty(view, focusSelector) {
  const cards = GIRLS.filter(card => SAVE.girls?.[card.id]?.star > 0);
  const previous = document.querySelector("#modal-mask:not(.hidden) [data-harbor-duty]");
  const scroll = document.querySelector("#modal-box .mb-scroll");
  const offset = previous?.dataset.harborSession === String(view.serial) ? scroll?.scrollTop || 0 : 0;
  const active = document.activeElement;
  if (!focusSelector && previous?.contains(active)) {
    for (const key of ["data-harbor-tab", "data-harbor-hero", "data-dispatch-tab", "data-desk-input", "data-desk-action", "data-vigil-path", "data-vigil-aspect", "data-vigil-action", "data-vigil-stance", "data-clock-mark", "data-route-cell", "data-mosaic-cell", "data-cipher-slot", "data-cipher-symbol", "data-cipher-action"]) {
      const value = active.getAttribute(key);
      if (value && /^[a-z0-9_:-]+$/i.test(value)) { focusSelector = `[${key}="${value}"]`; break; }
    }
  }
  const body = view.tab === "vigil" ? vigilWorkshopPanel(view.id, view.vigilChoice) : dispatchWorkshopPanel(view);
  const hero = cards.find(card => card.id === view.id);
  const activeDetail = previous?.dataset.harborSession === String(view.serial) ? previous.querySelector('details[open][data-duty-detail]')?.dataset.dutyDetail : '';
  showModal(`<section class="harbor-duty" data-harbor-duty="${view.tab}" data-harbor-session="${view.serial}">
    <header class="duty-bar"><button type="button" class="duty-back" aria-label="返回出航" onclick="closeModal();nav('page-stage')"></button>
      ${Object.entries(harborDutyTabs()).map(([tab,label]) => `<button type="button" data-harbor-tab="${tab}" aria-pressed="${view.tab === tab}" onclick="selectHarborDutyTab('${tab}')">${label}</button>`).join("")}
      <details class="duty-switch"><summary><img src="${esc(hero.img)}" alt="">${esc(hero.name)}　⇄</summary>
      <div class="harbor-duty-heroes duty-paper" aria-label="切换角色">${cards.map(card => `<button type="button" data-harbor-hero="${card.id}" aria-pressed="${view.id === card.id}" onclick="selectHarborDutyHero('${card.id}')"><img src="${esc(card.img)}" alt="" loading="lazy"><span>${esc(card.name)}<small>Lv.${SAVE.girls[card.id].level || 1}</small></span></button>`).join("")}</div></details>
      <details class="duty-help"><summary>?</summary><div class="duty-paper">点击头像切换角色。调查获得的证物可以用于夜巡与封存。<p><button onclick="closeModal();nav('page-cases')">异闻调查 ›</button></p></div></details>
    </header>
    ${view.tab==='vigil' ? `<img class="vigil-portrait" alt="${esc(hero.name)}" src="${esc(hero.battleImg || hero.img)}">` : ''}
    <div class="harbor-duty-body">${body}</div></section>`);
  if (activeDetail) {
    const details = document.querySelector(`[data-harbor-duty] [data-duty-detail="${activeDetail}"]`);
    if (details) details.open = true;
  }
  const pane = document.querySelector("#modal-box .mb-scroll");
  if (pane) pane.scrollTop = offset;
  const panel = document.querySelector("[data-harbor-duty]");
  const focus = focusSelector ? panel?.querySelector(focusSelector) : null;
  (focus && !focus.disabled ? focus : panel?.querySelector(`[data-harbor-tab="${view.tab}"]`))?.focus({preventScroll:true});
}
