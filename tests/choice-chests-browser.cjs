// DOM/layout/interaction only. Image requests are blocked before any file read.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const ROOT=path.resolve(__dirname,'..');
const DEMO=process.env.ADVENTURE_DEMO_ROOT;
const read=file=>fs.readFileSync(path.join(ROOT,file),'utf8');
const profile=Object.fromEntries(['items','cultivation','equipment','training','artifact_grades','gems','chips_v4','curios','carry','market','cases'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
profile.adventure_rules=JSON.parse(read('backend/model/catalogs/gacha_adventure.json'));
const imagePattern=/\.(png|webp|svg|gif|jpe?g|avif|ico)(\?|$)/i;
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  if(imagePattern.test(pathname)){res.writeHead(204);return res.end();}
  const demo=DEMO&&pathname.startsWith('/demo/'),root=demo?path.resolve(DEMO):ROOT;
  const target=demo?pathname.slice(5):pathname;
  const file=path.resolve(root,'.'+(target==='/'?'/index.html':target));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try {
    let body=fs.readFileSync(file,'utf8');
    if(!demo&&file.endsWith('index.html'))body=body.replace(/<script src="frontend\/js\/core\/main\.js[^>]*><\/script>/,'');
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(body);
  } catch {res.writeHead(404);res.end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,channel:'msedge'}),errors=[],checks=[],base=`http://127.0.0.1:${server.address().port}`;
  try {
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const req=route.request();if(req.resourceType()==='image'||imagePattern.test(req.url()))return route.abort();
      if(new URL(req.url()).hostname!=='127.0.0.1')return route.abort();return route.continue();
    });
    await page.goto(base+'/');
    await page.evaluate(profile=>{
      requireGame=()=>true;Store.profile=profile;Store.ready=()=>true;Store.sessionEpoch=1;renderTopbar=()=>{};
      SAVE={gold:10000,stamina:20,token:50,girls:{c01:{star:2,shards:0,gems:[],chips:[]}},squad:['c01'],mats:Object.fromEntries(Object.entries(profile.items.items).filter(([,i])=>i.choice_chest).map(([id])=>[id,2])),gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},sigils:{},casebook:{evidence:{}},progression:{days:[],weeks:[],permits:0,marks:0},daily:{date:'2026-12-07',adventure:{round:0,cleared:0,turn:0,crew:{}}}};
      window.chestCalls=[];Store.mutate=async(action,fields)=>{window.chestCalls.push({action,fields});return null;};
      document.querySelector('#title-screen')?.remove();document.querySelector('#app').classList.remove('hidden');
      document.body.dataset.page='page-bag';document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-bag'));renderBag();
    },profile);
    for(const width of [1366,768,390]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>{closeModal();renderBag();});
      assert.equal(await page.locator('[data-bag-item] .item-choice-chest-symbol').count(),18);
      assert.equal(await page.locator('#page-bag svg.ui-icon').count(),0);
      await page.evaluate(()=>openChoiceChest('chip_choice_chest_origin'));
      assert.match(await page.locator('#modal-box h3').textContent(),/太初芯片自选宝箱/);
      await page.locator('[data-choice-chest-slot]').selectOption('6');
      await page.locator('[data-choice-chest-option="quantum"]').click();
      const layout=await page.locator('.choice-chest-options').evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth,columns:getComputedStyle(el).gridTemplateColumns}));
      assert.ok(layout.client>0&&layout.scroll<=layout.client+2,JSON.stringify(layout));
      const button=page.locator('[data-choice-chest-confirm]');assert.equal(await button.isEnabled(),true);
      const art=await button.evaluate(el=>getComputedStyle(el,'::after').backgroundImage);assert.match(art,/sunlit-buttons-atlas/);
      await button.click();
      assert.deepEqual(await page.evaluate(()=>window.chestCalls.at(-1)),{action:'choice_chest_open',fields:{item_id:'chip_choice_chest_origin',choice:'quantum',count:6}});
      await page.keyboard.press('Escape');checks.push({view:'choice-chests',width,...layout});
    }
    await page.evaluate(()=>{closeModal();document.body.dataset.page='page-adventure';document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-adventure'));renderAdventure();});
    assert.equal(await page.locator('[data-island-art]').count(),15);assert.equal(await page.locator('#page-adventure svg.ui-icon').count(),0);
    const islands=await page.locator('[data-island-art]').evaluateAll(els=>els.map(el=>({id:el.dataset.islandArt,bg:getComputedStyle(el).backgroundImage})));
    assert.equal(new Set(islands.map(i=>i.id)).size,15);assert.ok(islands.every(i=>i.bg.includes('adventure-islands-atlas')));
    checks.push({view:'full-game-adventure',islands:15});
    if(DEMO) {
      await page.goto(base+'/demo/');
      for(const width of [1366,390]) {
        await page.setViewportSize({width,height:900});
        assert.equal(await page.locator('[data-island-art]').count(),15);
        assert.equal(await page.locator('svg.ui-icon').count(),0);
        const iconBG=await page.locator('.sunlit-icon').first().evaluate(el=>getComputedStyle(el).backgroundImage);assert.match(iconBG,/sunlit-ui-icons-atlas/);
        await page.locator('[data-adv="island"][data-index="0"]').click();
        await page.keyboard.press('Escape');
        const dims=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
        assert.ok(dims.scroll<=dims.width+2,JSON.stringify(dims));checks.push({view:'standalone-adventure',width,...dims});
      }
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors,imageReading:false},null,2));
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
