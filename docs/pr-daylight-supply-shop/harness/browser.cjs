const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const origin = new URL(process.env.SHOP_TEST_URL);
assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use a disposable local game account');
const out = path.resolve(process.env.SHOP_EVIDENCE_DIR || path.join(__dirname, '..'));
const shops = ['token', 'card', 'arena', 'dungeon', 'expedition'];
const sizes = [[1440, 900], [1024, 768], [768, 1024], [844, 390], [390, 844], [320, 640]];
const report = {viewports: [], actions: [], checks: []};
const images = path.join(out, 'images');
fs.mkdirSync(images, {recursive: true});
fs.mkdirSync(path.join(out, 'data'), {recursive: true});

async function enter(page) {
  await page.goto(origin.href);
  await page.locator('#home-tools [data-nav="page-shop"]').click();
  await page.locator('#market-grid').waitFor();
}
async function select(page, tab) {
  await page.locator(`[data-shop-tab="${tab}"]`).click();
  await page.locator(`[data-shop-tab="${tab}"][aria-pressed="true"]`).waitFor();
  await page.evaluate(() => document.getElementById('pages').scrollTop = 0);
}
async function shot(page, filename) {
  await page.mouse.move(0, 0);
  await page.screenshot({path: path.join(images, filename + '.jpg'), type: 'jpeg', quality: 85, animations: 'disabled'});
}
async function layout(page) {
  return page.evaluate(() => {
    const rect = selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    };
    const grid = document.querySelector('.shop-grid');
    return {
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      offers: grid.querySelectorAll('article').length,
      overflow: Math.max(0, grid.scrollWidth - grid.clientWidth, document.documentElement.scrollWidth - innerWidth),
      hud: rect('.game-hud'), tabs: rect('.shop-tabs'), hero: rect('.shop-hero'), utility: rect('.utility-row'), tile: rect('.shop-item'),
    };
  });
}

async function compareLayouts(page, reference) {
  const sample = await page.evaluate(() => ({
    gold: SAVE.gold, token: SAVE.token, stamina: SAVE.stamina, staminaMax: SAVE.staminaMax,
    multi: SAVE.multi, mats: SAVE.mats, site: Number(quotaToE(SITE_ACCOUNT.quota)),
    girls: Object.fromEntries(Object.entries(SAVE.girls).filter(([, girl]) => girl.star > 0)),
  }));
  if (reference) {
    await reference.goto(pathToFileURL(path.resolve(process.env.SHOP_REFERENCE_HTML)).href);
    // Match only the standalone reference's displayed balances. The game keeps its server profile.
    await reference.evaluate(snapshot => { Object.assign(Demo.state, snapshot); Demo.render(); }, sample);
  }
  const failedImages = [];
  page.on('response', r => { if (r.request().resourceType() === 'image' && r.status() >= 400) failedImages.push(new URL(r.url()).pathname); });
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    if (reference) await reference.setViewportSize({width, height});
    for (const tab of shops) {
      await select(page, tab);
      const game = await layout(page);
      assert.equal(game.overflow, 0, `${width} ${tab} catalog overflow`);
      assert.ok(game.offers > 0);
      const row = {width, height, tab, game};
      if (reference) {
        await reference.locator(`[data-tab="${tab}"]`).click();
        await reference.evaluate(() => window.scrollTo(0, 0));
        row.reference = await layout(reference);
        assert.equal(game.offers, row.reference.offers, `${tab} roster`);
        assert.equal(game.columns, row.reference.columns, `${width} ${tab} columns`);
        for (const part of ['hud', 'tabs', 'hero', 'utility', 'tile']) {
          assert.deepEqual(game[part], row.reference[part], `${width} ${tab} ${part} rounded bounds`);
        }
      }
      report.viewports.push(row);
      if (width === 1440 && ['token', 'card'].includes(tab)) await shot(page, `${tab}-${width}`);
      if (width === 390 && tab === 'token') await shot(page, 'token-390');
      if (width === 390 && tab === 'card') {
        await page.locator('#market-grid').evaluate(el => el.scrollIntoView({block: 'start'}));
        await shot(page, 'cards-390');
      }
    }
  }
  assert.deepEqual(failedImages, []);
  report.checks.push('Five catalogs at six sizes, image requests, grid widths and column counts');
}

async function receipt(page, action, click) {
  const pending = page.waitForResponse(response => {
    const req = response.request();
    return req.method() === 'POST' && new URL(response.url()).pathname.endsWith('/action') && req.postDataJSON()?.action === action;
  });
  await click();
  const response = await pending;
  assert.equal(response.status(), 200, action);
  const payload = await response.json();
  assert.ok(payload.data?.save && Number.isSafeInteger(payload.data.revision), action);
  await page.waitForFunction(revision => Store.revision >= revision && !Store.mutationBusy, payload.data.revision);
  // Record action names and field names. Session and request IDs are not evidence.
  report.actions.push({action, fields: Object.keys(response.request().postDataJSON()).sort(), revision: payload.data.revision});
}
async function snapshot(page) {
  return page.evaluate(() => ({
    gold: SAVE.gold, token: SAVE.token, quota: SITE_ACCOUNT.quota, used: tokenShopUsed(),
    stamina: SAVE.stamina, pack: SAVE.mats.stamina_pack_30, quotaRate: Store.profile.token_exchange.quota_per_token,
  }));
}

async function transactions(page) {
  await page.setViewportSize({width: 390, height: 844});
  await select(page, 'token');
  const initial = await snapshot(page);
  const gold = await page.evaluate(() => Store.profile.market.offers.find(item => item.id === 'gold'));
  const box = page.locator('#modal-mask:not(.hidden) .market-dialog');
  const confirm = () => box.locator('.modal-btns .gbtn-primary').click();
  const buttons = page.locator('[data-buy="gold"]');
  await page.locator('[data-shop-offer="gold"]').focus();
  await page.locator('#market-item-tip').waitFor();
  await page.keyboard.press('Enter');
  assert.match(await box.innerText(), /获取途径|货币|补给/);
  await page.keyboard.press('Escape');
  await buttons.click();
  await shot(page, 'confirm-390');
  await box.getByRole('button', {name: '取消'}).click();
  assert.deepEqual(await snapshot(page), initial);
  await buttons.click();
  await receipt(page, 'shop', confirm);
  let after = await snapshot(page);
  assert.equal(after.gold, initial.gold + gold.amount);
  assert.equal(after.token, initial.token - gold.price);
  assert.equal(after.used, initial.used + 1);
  await page.locator('[data-market-action="fast-buy"]').click();
  await receipt(page, 'shop', () => buttons.click());
  assert.equal(await box.count(), 0);
  assert.equal((await snapshot(page)).used, initial.used + 2);
  await page.locator('[data-market-action="fast-buy"]').click();
  report.checks.push('Keyboard tooltip and detail, Escape, cancel, confirmed purchase, direct purchase, daily allowance');

  const count = page.locator('#token-exchange-count'), submit = page.locator('#token-exchange-submit');
  await count.fill('1.5'); assert.ok(await submit.isDisabled());
  await count.fill('0'); assert.ok(await submit.isDisabled());
  await page.locator('[data-quick-exchange="max"]').click();
  assert.equal(await count.inputValue(), await count.getAttribute('max'));
  await page.locator('[data-quick-exchange="50"]').click();
  const beforeExchange = await snapshot(page);
  await submit.click(); await receipt(page, 'token_exchange', confirm);
  after = await snapshot(page);
  assert.equal(after.quota, beforeExchange.quota - 50 * after.quotaRate);
  assert.equal(after.token, beforeExchange.token + 50);
  assert.equal(after.used, beforeExchange.used);
  await receipt(page, 'use_stamina_pack', () => page.locator('[data-pack="stamina_pack_30"]').click());
  const replenished = await snapshot(page);
  assert.equal(replenished.stamina, after.stamina + 30);
  assert.equal(replenished.pack, after.pack - 1);
  report.checks.push('Exchange input and maximum, server wallet debit, allowance preserved, stamina overflow');

  await select(page, 'card');
  const girl = await page.evaluate(() => {
    const item = Store.profile.market.offers.find(o => o.shop === 'card' && SAVE.girls[o.resource]?.star > 0 && !shopBlockReason(o));
    const girl = GIRLS.find(g => g.id === item.resource);
    return {id: girl.id, name: girl.name, offer: item.id, dup: girl.dupGain, shards: SAVE.girls[girl.id].shards || 0, stone: item.currency, balance: SAVE.mats[item.currency], price: item.price};
  });
  const search = page.locator('#market-card-search');
  await search.fill('没有这个角色');
  await page.locator('[data-market-action="reset-search"]').click();
  await search.fill(girl.name);
  await page.locator('[data-card-filter="owned"]').click();
  await page.locator(`[data-buy="${girl.offer}"]`).click();
  await receipt(page, 'shop', confirm);
  assert.ok(await page.locator(`[data-buy="${girl.offer}"]`).isDisabled());
  const signed = await page.evaluate(g => [SAVE.girls[g.id].shards, SAVE.mats[g.stone], SAVE.token, SAVE.market.bought[g.offer]], girl);
  assert.deepEqual(signed, [girl.shards + girl.dup, girl.balance - girl.price, replenished.token, 1]);
  await page.locator('[data-market-action="restock"]').click();
  await receipt(page, 'shop_refresh', confirm);
  const stock = await page.evaluate(g => [SAVE.market.bought[g.offer] || 0, SAVE.token, Store.profile.market.refresh_price, tokenShopUsed()], girl);
  assert.deepEqual([stock[0], stock[1], stock[3]], [0, signed[2] - stock[2], replenished.used]);
  assert.ok(await page.locator(`[data-buy="${girl.offer}"]`).isEnabled());
  report.checks.push('Search, ownership filter, same-quality stones, duplicate shards, sold out and paid restock');

  await page.locator('[data-market-action="bag"]').click();
  await box.locator('[data-bag-tab="girls"]').click();
  assert.match(await box.innerText(), /同卡碎片/);
  await box.locator('[data-bag-tab="items"]').click();
  assert.match(await box.innerText(), /体力礼包/);
  await box.getByRole('button', {name: '打开完整背包'}).click();
  await page.locator('#page-bag.active').waitFor();
  await page.evaluate(() => navigateBackFromSubpage());
  await page.locator('#market-grid').waitFor();
  await page.locator('[data-market-action="goto-exchange"]').click();
  await page.waitForFunction(() => document.activeElement.id === 'token-exchange-count');
  const saved = await snapshot(page);
  await page.locator('.hud-brand').click();
  await page.locator('#page-home.active').waitFor();
  await enter(page);
  assert.deepEqual(await snapshot(page), saved);
  report.checks.push('Bag tabs, full inventory and return, currency shortcut, home navigation, persisted balances after reload');
}

async function maintenanceMail(page) {
  const id = 'system:maintenance:2026-12-10:shop-ui';
  const expected = {limited_ticket: 5, permits: 10, stamina_pack_120: 3, gem_xp_1: 10, chip_xp_1: 10, curio_xp_1: 10};
  const balances = () => page.evaluate(keys => Object.fromEntries(keys.map(k => [k, k === 'permits' ? SAVE.progression.permits : SAVE.mats[k] || 0])), Object.keys(expected));
  await page.setViewportSize({width: 1440, height: 900});
  await page.locator('.hud-brand').click();
  await page.locator('#home-tools [data-home-mail]').click();
  const row = page.locator(`[data-mail-open="${id}"]`);
  await row.click();
  await page.waitForFunction(() => !harborMailView.busy);
  const mail = await page.evaluate(id => SAVE.mailbox.messages.filter(m => m.id === id), id);
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].resources, expected);
  assert.match(await page.locator('.mail-letter').innerText(), /初级万能奇物强化石各10个/);
  await shot(page, 'maintenance-mail');
  const before = await balances();
  await receipt(page, 'mail_claim', () => page.locator(`[data-mail-claim="${id}"]`).click());
  const after = await balances();
  for (const [item, count] of Object.entries(expected)) assert.equal(after[item] - before[item], count, item);
  await page.reload();
  await page.locator('#home-tools [data-home-mail]').click();
  await page.locator('[data-mail-tab="all"]').click();
  assert.equal(await row.count(), 1);
  assert.match(await row.innerText(), /已领取/);
  assert.deepEqual(await balances(), after);
  report.checks.push('Maintenance mail delivered once, six attachment deltas verified after claiming, persisted after reload');
}

(async () => {
  const browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', args: ['--renderer-process-limit=1', '--disable-gpu']});
  try {
    const page = await browser.newPage({reducedMotion: 'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await enter(page);
    const reference = process.env.SHOP_REFERENCE_HTML ? await browser.newPage({reducedMotion: 'reduce'}) : null;
    await compareLayouts(page, reference);
    await transactions(page);
    await maintenanceMail(page);
    assert.deepEqual(errors, []);
    report.browser = browser.version();
    fs.writeFileSync(path.join(out, 'data/browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`${report.viewports.length} layouts, ${report.actions.length} server receipts; all checks passed`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
