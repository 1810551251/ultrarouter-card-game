const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const game = new URL(process.env.SHOP_TEST_URL);
assert.ok(['127.0.0.1','localhost'].includes(game.hostname));
const out = path.resolve(process.env.SHOP_EVIDENCE_DIR || path.join(__dirname,'..'));
const data = {viewports:[], battles:[], rewards:{}};
const detail = '#modal-mask:not(.hidden) [data-voy-detail]';
const clickStart = page => page.locator(`${detail} [data-voy-start]`).click();
const shot = (page,name) => page.screenshot({path:path.join(out,'images',`${name}.jpg`),type:'jpeg',quality:85,animations:'disabled'});

async function bounds(page) {
  return page.locator(detail).evaluate(el => {
    const box = el.querySelector('[data-voy-start]').getBoundingClientRect();
    const scroll = el.closest('.mb-scroll'), clip = scroll.getBoundingClientRect();
    const rail = el.querySelector('.stage-reward-rail');
    return {width:innerWidth,height:innerHeight,challenge:[box.x,box.y,box.width,box.height].map(Math.round),
      inView:box.top >= Math.max(0,clip.top) && box.bottom <= Math.min(innerHeight,clip.bottom) && box.left >= 0 && box.right <= innerWidth,
      hittable:!!document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('[data-voy-start]'),
      initialScroll:scroll.scrollTop,railWidth:rail.clientWidth,rewardsWidth:rail.scrollWidth};
  });
}

async function battle(page,stage,expectedSquad) {
  const wallet = await page.evaluate(() => SITE_ACCOUNT.quota);
  const response = suffix => page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(suffix),{timeout:120000});
  const start = response('/run/start'), finish = response('/run/finish');
  await clickStart(page);
  const run = (await (await start).json()).data;
  assert.equal(run.stage,stage);
  const squad = run.result.allies.map(unit => unit.girlId);
  assert.deepEqual(squad,expectedSquad);
  await page.locator('#page-battle.active').waitFor();
  if (await page.locator('#battle-skip').isEnabled()) await page.locator('#battle-skip').click();
  const settled = (await (await finish).json()).data;
  assert.equal(settled.win,true);
  const e = stage === 's1' ? 1 : 2;
  assert.equal(settled.quota,e*500000); assert.equal(settled.wallet_quota-wallet,settled.quota);
  await page.locator('.battle-result-scroll').waitFor();
  data.battles.push({stage,squad,stars:settled.stars,e,walletDelta:settled.wallet_quota-wallet});
}

(async () => {
  fs.mkdirSync(path.join(out,'images'),{recursive:true});fs.mkdirSync(path.join(out,'data'),{recursive:true});
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',args:['--renderer-process-limit=1','--disable-gpu']});
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}), page = await ctx.newPage();
    const errors = [], requested = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {if (new URL(request.url()).pathname.endsWith('/run/start')) requested.push(request.postDataJSON().stage);});
    await page.goto(game.href); await page.locator('[data-home-campaign]').click();
    for (const [width,height] of [[320,568],[390,844],[568,320],[844,390],[768,1024],[1440,900]]) {
      await page.setViewportSize({width,height}); await page.locator('[data-voy-point="s1"]').click();
      const entry = await bounds(page); data.viewports.push(entry);
      assert.ok(entry.inView && entry.hittable && !entry.initialScroll,JSON.stringify(entry));
      assert.equal(await page.locator(`${detail} [data-stage-skip]`).isChecked(),true);
      assert.equal(await page.locator(`${detail} [data-mode-formation]`).count(),0);
      assert.ok(entry.rewardsWidth > entry.railWidth);
      if (width === 390 || width === 844) await shot(page,`stage-${width}`);
      await page.locator('#modal-box .mb-close').click();
    }
    await page.setViewportSize({width:390,height:844}); await page.locator('[data-voy-point="s1"]').click();
    const rail = page.locator(`${detail} > .stage-reward-rail`), site = rail.locator('.item-token[data-item-tip="site"]');
    assert.equal(await site.locator('.item-count').innerText(),'1 E');
    await site.hover();const tip = page.locator('#item-hover-details');await tip.waitFor();
    assert.match(await tip.innerText(),/站点额度[\s\S]*兑换游戏代币/);
    await site.focus();assert.match(await site.getAttribute('aria-describedby'),/item-hover-details/);
    const r = await rail.boundingBox(), y = Math.round(r.y+r.height/2);
    const right = Math.round(r.x+r.width-25), left = Math.round(r.x+24);
    await page.mouse.move(right,y);await page.mouse.down();await page.mouse.move(left,y,{steps:10});await page.mouse.up();
    data.rewards.mouseDrag = await rail.evaluate(el => el.scrollLeft); assert.ok(data.rewards.mouseDrag > 40);
    await rail.evaluate(el => {el.scrollLeft=0;});await site.tap();assert.match(await tip.innerText(),/站点额度/);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type,x) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    await touch('touchStart',right);
    for(let step=1;step<=8;step++)await touch('touchMove',Math.round(right+(left-right)*step/8));
    await touch('touchEnd');await page.waitForFunction(() => document.querySelector('[data-voy-detail] > .stage-reward-rail').scrollLeft > 40);
    data.rewards.touchDrag = await rail.evaluate(el => el.scrollLeft);
    assert.deepEqual(requested,[]);

    const squad = await page.evaluate(() => [...modeSquadIds('voyage')]);
    await battle(page,'s1',squad);
    await page.getByRole('button',{name:'返回副本',exact:true}).click();
    await page.locator('[data-voy-mode="hard"]').click();await page.locator('[data-voy-point="v1h1"]').click();
    assert.equal(await page.locator(`${detail} .item-token[data-item-tip="site"] .item-count`).innerText(),'2 E');
    await page.locator(`${detail} [data-stage-skip]`).uncheck();await clickStart(page);
    const prep = page.locator(`${detail} [data-mode-formation="voyage"]`);
    assert.equal(await prep.locator('[data-mode-slot]').count(),6);assert.deepEqual(requested,['s1']);
    await shot(page,'stage-formation-390');
    const save = page.waitForResponse(r => r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/action') && r.request().postDataJSON().action==='mode_squad');
    await prep.locator('[data-mode-slot="0"]').click();await prep.locator('[data-mode-slot="1"]').click();
    const saved = (await (await save).json()).data.save.mode_squads.voyage;
    const swapped = [...squad];[swapped[0],swapped[1]]=[swapped[1],swapped[0]];assert.deepEqual(saved,swapped);
    await page.waitForFunction(() => !modeSquadUI.busy);assert.deepEqual(requested,['s1']);
    await battle(page,'v1h1',swapped);
    await page.getByRole('button',{name:'再次挑战',exact:true}).click();await prep.waitFor();
    assert.deepEqual(requested,['s1','v1h1']);
    await page.locator('#modal-box .mb-close').click();
    await page.locator('[data-voy-mode="nightmare"]').click();await page.locator('[data-voy-point="v1n1"]').click();
    assert.equal(await page.locator(`${detail} .item-token[data-item-tip="site"] .item-count`).innerText(),'2 E');
    await page.locator(`${detail} [data-stage-skip]`).check();await battle(page,'v1n1',swapped);
    assert.deepEqual(requested,['s1','v1h1','v1n1']); assert.deepEqual(errors,[]);
    data.browser=browser.version();fs.writeFileSync(path.join(out,'data/stages.json'),JSON.stringify(data,null,2)+'\n');
    console.log(`${data.viewports.length} first-screen checks, mouse/touch drags and ${data.battles.length} wallet receipts passed`);
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
