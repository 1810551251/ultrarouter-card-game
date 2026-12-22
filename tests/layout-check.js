const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { scriptPath } = require("./helpers/game-source.cjs");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const manifest = require("../frontend/manifest.json");

test("entry point and release manifest agree, and every CSS image resolves after migration", t => {
  const dom = new JSDOM(read("index.html"));
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  assert.deepEqual([...doc.querySelectorAll('link[rel="stylesheet"]')].map(el => el.getAttribute("href").split("?")[0]), manifest.styles);
  assert.deepEqual([...doc.querySelectorAll("script[src]")].map(el => el.getAttribute("src").split("?")[0]), manifest.scripts);
  for (const file of [...manifest.styles, ...manifest.scripts]) assert.ok(fs.existsSync(path.join(root, file)), file);
  assert.equal(new Set([...manifest.styles, ...manifest.scripts]).size, manifest.styles.length + manifest.scripts.length);
  for (const file of manifest.styles) {
    for (const match of read(file).matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g)) {
      if (/^(?:data:|https?:|#)/.test(match[1])) continue;
      const target = path.resolve(root, path.dirname(file), match[1].split(/[?#]/)[0]);
      assert.ok(target.startsWith(root + path.sep), `${file}: ${match[1]}`);
      assert.ok(fs.existsSync(target), `${file}: missing ${match[1]}`);
    }
  }
  assert.deepEqual(fs.readdirSync(root).filter(name => name.endsWith(".css")), []);
});

test("home tools are ordered, uniquely placed, labelled and dispatch independently", async t => {
  const dom = new JSDOM(read("index.html"), { runScripts: "dangerously", url: "http://localhost/gacha/" });
  t.after(() => dom.window.close());
  const w = dom.window, doc = w.document, calls = [];
  Object.assign(w, {
    Store: { ready: () => true, connecting: false }, BAT: null, battleRunning: false, pageReturnTrail: [],
    nav: page => calls.push(page), syncSiteAccount() {}, doGacha() {}, toast() {},
    openFleetRanking: async (board, opener) => calls.push([board, opener.getAttribute("aria-label")]),
    openCheckinCalendar: () => calls.push('checkin'),
    openHarborMail: tab => calls.push(["mail", tab]),
    openGameFriends: opener => calls.push(["friends", opener.getAttribute("aria-label")]),
  });
  w.eval(read(scriptPath("main")).replace(/boot\(\);\s*$/, ""));
  const strip = [...doc.querySelectorAll('#home-tools > button')];
  const activities = [...doc.querySelectorAll('#event-shelf button[data-nav]')];
  const buttons = [...strip,...activities];
  assert.deepEqual(strip.map(button=>button.querySelector('b').textContent),['签到','商店','公会','排行榜','好友']);
  assert.deepEqual(activities.map(button=>button.dataset.nav),['page-almanac','page-whale','page-worldboss','page-seven-day']);
  assert.equal(doc.querySelector('#event-drawer').hidden,true);
  doc.querySelector('#event-toggle').click();
  assert.equal(doc.querySelector('#event-drawer').hidden,false);
  doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(doc.querySelector('#event-drawer').hidden,true);
  for(const button of buttons){
    assert.ok(fs.existsSync(path.join(root,button.querySelector('img').getAttribute('src'))));
    button.click();
  }
  assert.deepEqual(calls,['checkin','page-shop','page-fleet',['power','排行榜'],['friends','好友'],'page-almanac','page-whale','page-worldboss','page-seven-day']);
  const mail = doc.querySelector('#page-home [data-home-mail]');
  assert.ok(mail.querySelector('[data-harbor-mail-badge]'));
  mail.click();
  assert.deepEqual(calls.pop(), ['mail', 'inbox']);
  for (const page of ["page-shop", "page-fleet"]) assert.equal(doc.querySelectorAll(`#home-tools [data-nav="${page}"]`).length, 1);
  assert.equal(doc.querySelectorAll("[data-home-ranking]").length, 1);
  assert.equal(doc.querySelector("#page-home > #home-tools")?.id, "home-tools", "home tools belong exclusively to the home page");
  assert.doesNotMatch(doc.querySelector("#page-fleet").textContent, /排行榜|风云榜/);
  w.battleRunning = true;
  doc.querySelector('[data-home-ranking]').click();
  assert.equal(calls.length, buttons.length);
  w.battleRunning = false;
  w.Store.ready = () => false;
  doc.querySelector('[data-home-ranking]').click();
  assert.equal(calls.length, buttons.length);
  assert.ok(doc.querySelector("#app").classList.contains("hidden"));
});

test("home currency uses four-digit units and preserves the full amount", t => {
  const dom = new JSDOM(read("index.html"), { runScripts: "outside-only" });
  t.after(() => dom.window.close());
  const w = dom.window, doc = w.document;
  Object.assign(w, {
    SAVE: { stamina: 10, staminaMax: 60, token: 12345, gold: 100000000, multi: 1, daily: {tokenGained: 99999999} },
    Store: { serverOK: true }, SITE_ACCOUNT: { quota: 1 }, quotaToE: () => "1000000000000.0000",
  });
  w.eval(read(scriptPath("ui")));
  assert.deepEqual([9999, 10000, 12345, 99999999, 100000000, 1e12, 1e16].map(w.formatCurrency),
    ["9999", "1万", "1.23万", "9999.99万", "1亿", "1兆", "1京"]);
  w.renderTopbar();
  for (const [id, amount, title] of [["token", "1.23万", "代币 12345"], ["gold", "1亿", "金币 100000000"],
    ["budget", "9999.99万", "今日战斗代币 99999999"], ["site", "1兆 E", "站点余额 1000000000000.0000 E"]]) {
    const value = doc.getElementById(`res-${id}`);
    assert.equal(value.textContent, amount);
    assert.equal(value.parentElement.title, title);
  }
  assert.equal(w.SAVE.gold, 100000000);
});

test("leaderboards run without loading the guild module and restore toolbar focus", async t => {
  const dom = new JSDOM('<button id="ranking">排行榜</button>', { runScripts: "outside-only", url: "http://localhost/gacha/" });
  t.after(() => dom.window.close());
  const w = dom.window, calls = [];
  Object.assign(w, {
    esc: value => String(value), GIRLS: [],
    SITE: { ep: { fleet: "/api/user/gacha/fleet" } },
    Store: { ready: () => true, sessionEpoch: 1, api: async url => {
      calls.push(url);
      return { board: "power", entries: [{ name: "测试船长", value: 1234 }], my_value: 1234, my_rank: 1 };
    } },
  });
  w.eval(read(scriptPath("rankings")));
  const opener = w.document.getElementById("ranking");
  await w.openFleetRanking("power", opener);
  assert.equal(calls.length, 1);
  assert.match(w.document.querySelector(".rank-list").textContent, /测试船长/);
  w.closeFleetRanking();
  assert.equal(w.document.querySelector("#fleet-rank-hall"), null);
  assert.equal(w.document.activeElement, opener);
});
