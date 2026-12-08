// Harbor duty has its own view lifetime; character cultivation never owns this draft.
let harborDutyView = null;
let harborDutySerial = 0;

function harborDutyTabs() {
  const tabs = {};
  if (Store.profile?.vigil && typeof vigilWorkshopPanel === "function") tabs.vigil = "夜巡仪轨";
  if (Store.profile?.dispatch && typeof dispatchWorkshopPanel === "function") tabs.dispatch = "密务厅";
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
  showModal(`<h3>出航 · 港务派遣</h3><section class="harbor-duty" data-harbor-duty="${view.tab}" data-harbor-session="${view.serial}">
    <header class="harbor-duty-toolbar"><button type="button" class="ws-command" onclick="closeModal();nav('page-stage')">‹ 返回出航</button><button type="button" class="ws-command" onclick="closeModal();nav('page-cases')">异闻调查</button></header>
    <nav class="harbor-duty-tabs" aria-label="港务派遣">${Object.entries(harborDutyTabs()).map(([tab,label]) => `<button type="button" class="ws-command" data-harbor-tab="${tab}" aria-pressed="${view.tab === tab}" onclick="selectHarborDutyTab('${tab}')">${label}</button>`).join("")}</nav>
    <div class="harbor-duty-heroes" aria-label="${view.tab === "vigil" ? "夜巡角色" : "密约签约角色"}">${cards.map(card => `<button type="button" data-harbor-hero="${card.id}" aria-pressed="${view.id === card.id}" onclick="selectHarborDutyHero('${card.id}')"><img src="${esc(card.img)}" alt="" loading="lazy"><span>${esc(card.name)}<small>Lv.${SAVE.girls[card.id].level || 1}</small></span></button>`).join("")}</div>
    <div class="harbor-duty-body">${body}</div></section>`);
  const pane = document.querySelector("#modal-box .mb-scroll");
  if (pane) pane.scrollTop = offset;
  const panel = document.querySelector("[data-harbor-duty]");
  const focus = focusSelector ? panel?.querySelector(focusSelector) : null;
  (focus && !focus.disabled ? focus : panel?.querySelector(`[data-harbor-tab="${view.tab}"]`))?.focus({preventScroll:true});
}
