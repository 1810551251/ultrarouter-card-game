// DOM/interaction acceptance only: image requests are blocked and no screenshots are taken.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const report = {passed:false, method:'DOM rectangles, computed styles and keyboard/pointer interactions; images blocked', views:[], checks:[], errors:[], blockedImages:0};
const catalog = name => JSON.parse(fs.readFileSync(path.join(root, `backend/model/catalogs/gacha_${name}.json`), 'utf8'));
const profile = Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','vigil','dispatch','cases'].map(name => [name,catalog(name)]));
profile.progression = {rules:{awakening_costs:[80,120,200]},branches:Object.fromEntries(['c01','c04'].map(id => [id,[
  {id:'focus',name:'专注路线',description:'强化单体伤害'}, {id:'sweep',name:'扩散路线',description:'强化群体伤害'},
]]))};
const server = http.createServer((req,res) => {
  const relative = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const file = path.resolve(root, '.' + (relative === '/' ? '/index.html' : relative));
  if (!file.startsWith(root + path.sep)) {res.writeHead(403);return res.end();}
  if (relative.startsWith('/api/')) {res.writeHead(401,{'Content-Type':'application/json'});return res.end('{"success":false}');}
  try {
    let body = fs.readFileSync(file);
    if (relative === '/frontend/js/core/main.js') body = body.toString().replace(/boot\(\);\s*$/,'');
    res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'})[path.extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch {res.writeHead(404);res.end();}
});
async function waitForModalEntry(page) {
  await page.locator('#modal-box').evaluate(async node => {
    await Promise.allSettled(node.getAnimations({subtree:false}).map(animation => animation.finished));
  });
}
async function recordLayout(page, viewport, label, selector = '#modal-box') {
  await waitForModalEntry(page);
  const layout = await page.locator(selector).evaluate((node, context) => {
    const r = node.getBoundingClientRect(), style = getComputedStyle(node);
    const scroll = node.matches('dialog') ? node : node.querySelector('.mb-scroll') || node;
    return {...context,bounds:{x:r.x,y:r.y,width:r.width,height:r.height},scrollWidth:scroll.scrollWidth,clientWidth:scroll.clientWidth,
      viewportWidth:innerWidth,viewportHeight:innerHeight,color:style.color,background:style.backgroundColor};
  },{viewport,label});
  report.views.push(layout);
  assert.ok(layout.bounds.x >= -1 && layout.bounds.x + layout.bounds.width <= viewport.width + 1, `${label} exceeds viewport: ${JSON.stringify(layout)}`);
  assert.ok(layout.bounds.y >= -1 && layout.bounds.y + layout.bounds.height <= viewport.height + 1, `${label} exceeds viewport height: ${JSON.stringify(layout)}`);
  assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `${label} horizontal overflow: ${JSON.stringify(layout)}`);
}
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',args:['--renderer-process-limit=1','--disable-gpu']});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror',error => report.errors.push(error.message));
    await page.route('**/*',route => {
      const request = route.request(), url = new URL(request.url());
      if (request.resourceType() === 'image' || /\.(png|webp|svg|gif|jpe?g)(\?|$)/i.test(url.pathname)) { report.blockedImages++; return route.abort(); }
      if (url.hostname !== '127.0.0.1') return route.abort();
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'load'});
    await page.evaluate(profile => {
      Store.profile=profile;Store.ready=()=>true;Store.sessionEpoch=1;Store.authUserId=7;Store.serverOK=false;
      Store.refresh=async()=>null;window.browserMutationCalls=[];Store.mutate=async(action,fields)=>{browserMutationCalls.push([action,fields]);return null;};
      const own = level => ({star:5,level,exp:0,shards:0,gems:[],chips:[]});
      const rating = total => ({total,offense:400,survival:350,initiative:150,utility:100,
        stats:{hp:3000,atk:200,def:120,spAtk:180,spDef:110,spd:95,cr:10,cd:150,ehr:5,res:5}});
      SAVE={gold:100000,token:10000,stamina:100,staminaMax:120,multi:2,multiOn:false,pity:12,totalPull:42,
        girls:{c01:own(60),c04:own(50)},squad:['c01'],captain:{level:100,xp:0},
        card_power:{c01:rating(1000),c04:rating(2000)},
        mats:Object.fromEntries(Object.keys(profile.items.items).map(id=>[id,20])),sigils:{},
        gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},cleared:{s1:true},stars:{s1:3},history:[],activity:{},voyage_claims:{},
        daily:{date:'2026-12-06',tokenGained:0,dispatch:{clock:{hints:[],guesses:[],solved:false},route:{tiles:[],track:[],status:'open',light:5,cargo:0},mirror:{roster:profile.dispatch.mirrors[0].pool,scene:0,attempts:0,won:false}}},
        dispatch:{relics:{},mosaic:{week:'2026-W49',cleared:0,marks:[0,4,8]}},casebook:{evidence:{ember:2,echo:2,key:2},endings:{}},
        progression:{marks:400,permits:20,days:[],weeks:[],reserve_squad:[],dual:{},trial_wins:{c01:3,c04:3}},summon_chests:0,summon_points:0};
      document.querySelector('#app').classList.remove('hidden');document.querySelector('#title-screen').classList.add('hidden');
      document.body.dataset.page='page-stage';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-stage'));
      window.browserInitialSave=JSON.stringify(SAVE);
    },profile);
    for (const viewport of [{width:390,height:844},{width:1440,height:900},{width:844,height:390}]) {
      await page.setViewportSize(viewport);
      await page.evaluate(()=>openWorkshop('c01'));
      assert.deepEqual(await page.locator('[data-workshop-module]').allTextContents(),['养成','觉醒','装备','星盘','档案']);
      assert.equal(await page.locator('[data-workshop-tab="vigil"],[data-workshop-tab="dispatch"]').count(),0);
      for (const module of ['growth','awakening','equipment','astrolabe','archive']) {
        await page.locator(`[data-workshop-module="${module}"]`).click();
        assert.equal(await page.locator(`[data-workshop-module="${module}"]`).getAttribute('aria-pressed'),'true');
        await waitForModalEntry(page);
        const taps = await page.locator('.ws-modules button,.ws-module-sections button,.ws-return,.ws-partner-arrow').evaluateAll(nodes=>nodes.map(node=>({label:node.textContent.trim(),height:node.getBoundingClientRect().height,width:node.getBoundingClientRect().width})));
        assert.ok(taps.every(tap=>tap.height>=43.5&&tap.width>=43.5),`44px touch targets: ${JSON.stringify(taps)}`);
        await recordLayout(page,viewport,`module-${module}`);
      }
      assert.ok((await page.locator('.ws-archive .ws-skills').textContent()).includes('普攻'));
      await page.locator('[data-workshop-cycle="1"]').click();
      assert.equal(await page.locator('.hero-workshop').getAttribute('data-cultivation-card'),'c04');
      assert.equal(await page.locator('[data-workshop-module="archive"]').getAttribute('aria-pressed'),'true');
      await page.locator('[data-workshop-module="archive"]').focus();await page.keyboard.press('Home');
      assert.equal(await page.locator('[data-workshop-module="growth"]').getAttribute('aria-pressed'),'true');
      await page.locator('[data-workshop-tab="upgrade"]').click();await page.locator('[data-upgrade-open]').click();
      await page.locator('.xp-picker').waitFor({state:'visible'});
      assert.equal(await page.locator('.xp-picker select,.xp-picker input[type="number"]').count(),0);
      await page.locator('[data-feed-levels="1"]').click();
      assert.match(await page.locator('[data-feed-preview]').textContent(),/Lv\.50 → Lv\.51/);
      const slider=page.locator('[data-feed-material]').first();await slider.focus();await page.keyboard.press('ArrowRight');
      assert.ok(await slider.getAttribute('aria-valuetext'));
      await recordLayout(page,viewport,'material-picker','.xp-picker');
      await page.locator('[data-feed-close]').click();
      await page.locator('[data-workshop-module="awakening"]').click();
      await page.locator('.growth-branch button').first().click();
      await page.locator('.ws-growth-confirm').waitFor({state:'visible'});
      await recordLayout(page,viewport,'awakening-confirm','.ws-growth-confirm');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.hero-workshop').getAttribute('data-cultivation-card'),'c04');
      await page.evaluate(()=>{closeModal();openHarborDuty('vigil','c01');});
      assert.equal(await page.locator('.hero-workshop').count(),0);
      await recordLayout(page,viewport,'harbor-vigil');
      await page.locator('[data-harbor-hero="c04"]').click();
      assert.equal(await page.locator('[data-harbor-hero="c04"]').getAttribute('aria-pressed'),'true');
      await page.locator('[data-harbor-tab="dispatch"]').click();
      assert.equal(await page.locator('[data-harbor-duty]').getAttribute('data-harbor-duty'),'dispatch');
      await recordLayout(page,viewport,'harbor-dispatch');
      await page.evaluate(()=>closeModal());
      report.checks.push(`five modules, keyboard, character switch, archive, material slider, native confirmation, harbor separation ${viewport.width}x${viewport.height}`);
    }
    assert.deepEqual(await page.evaluate(()=>browserMutationCalls),[],'navigation and preview never submit gameplay mutations');
    assert.equal(await page.evaluate(()=>JSON.stringify(SAVE)===browserInitialSave),true,'preview preserves account snapshot');
    assert.deepEqual(report.errors,[]);
    assert.ok(report.blockedImages>0);
    report.passed=true;
  } finally {
    await browser.close();await new Promise(resolve=>server.close(resolve));
    const destination=process.env.WORKSHOP_BROWSER_REPORT;
    if(destination)fs.writeFileSync(path.resolve(destination),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }
})().catch(error=>{console.error(error.stack || error.message);server.close();process.exitCode=1;});
