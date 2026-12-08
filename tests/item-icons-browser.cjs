// DOM-only browser checks. Image requests are blocked; no screenshots or visual inspection.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const ROOT=path.resolve(__dirname,'..');
const catalog=name=>JSON.parse(fs.readFileSync(path.join(ROOT,`backend/model/catalogs/gacha_${name}.json`),'utf8'));
const profile=Object.fromEntries(['items','cultivation','equipment','training','artifact_grades','gems','chips_v4','curios','carry','market','cases'].map(k=>[k,catalog(k)]));
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),file=path.resolve(ROOT,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end();}
  try{let body=fs.readFileSync(file);if(file.endsWith('index.html'))body=body.toString().replace(/<script src="frontend\/js\/core\/main\.js[^>]*><\/script>/,'');
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(body);
  }catch{res.writeHead(404);res.end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,channel:'msedge'}),errors=[],layouts=[],checks=[];let blocked=0;
  try{
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{const request=route.request();if(request.resourceType()==='image'||/\.(png|webp|svg|gif|jpe?g)(\?|$)/i.test(request.url())){blocked++;return route.abort();}if(new URL(request.url()).hostname!=='127.0.0.1')return route.abort();return route.continue();});
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    page.setDefaultTimeout(7000);
    await page.evaluate(profile=>{
      window.requireGame=()=>true;Store.profile=profile;Store.sessionEpoch=1;Store.ready=()=>true;Store.serverNow=()=>Date.UTC(2026,11,6,4);Store.mutate=async()=>null;
      SAVE={girls:{c01:{star:12,level:60,shards:12,awakening:2,training:{grade:6,plus:3},gems:[],chips:[]}},squad:['c01'],mats:Object.fromEntries(Object.keys(profile.items.items).map(id=>[id,999])),gold:100000,token:100000,stamina:20,staminaMax:100,daily:{shopBought:{},artifact_free:{}},market:{bought:{},slot:1,token_slot:1,next:Date.UTC(2026,11,7),token_next:Date.UTC(2026,11,7)},gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{}};
      document.querySelector('#title-screen').remove();document.querySelector('#app').classList.remove('hidden');
      document.body.dataset.page='page-bag';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-bag'));
      renderBag();renderItemTopbar();
    },profile);
    for(const width of [1366,390]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>{document.body.dataset.page='page-bag';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-bag'));renderBag();});
      const tile=page.locator('[data-bag-material="forge_ore"]');await tile.waitFor();await tile.hover();
      const tip=page.locator('#item-hover-details');
      await tip.waitFor({state:'visible'});
      assert.match(await tip.textContent(),/星锻矿/);
      const box=await tip.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=901,JSON.stringify(box));
      assert.equal(await tile.locator('.at-item-notes').isVisible(),false);
      const layout=await page.locator('#bag-body').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,items:el.querySelectorAll('[data-item-compact]').length}));
      assert.ok(layout.scroll<=layout.width+1,JSON.stringify(layout));layouts.push({viewport:width,...layout});
      await page.keyboard.press('Escape');await tip.waitFor({state:'hidden'});
      await tile.focus();await tip.waitFor({state:'visible'});checks.push(`hover/focus/escape/viewport ${width}`);
    }
    // Native modal dialogs require the tooltip in the browser top layer.
    await page.evaluate(()=>{const dialog=document.createElement('dialog');dialog.id='item-test-dialog';dialog.innerHTML=`<button type="button">${itemToken('training_manual',1,{detail:'很长的说明\n'.repeat(120)})}</button>`;document.body.append(dialog);dialog.showModal();});
    await page.locator('#item-test-dialog button').hover();await page.locator('#item-hover-details').waitFor({state:'visible'});
    assert.equal(await page.locator('#item-hover-details').evaluate(el=>el.matches(':popover-open')),true);
    assert.ok((await page.locator('#item-hover-details').boundingBox()).height<=880);checks.push('modal top layer and long tooltip');
    await page.evaluate(()=>document.querySelector('#item-test-dialog').remove());
    await page.evaluate(()=>{const root=document.querySelector('#bag-body');root.innerHTML=`<div class="team-slot" ${trainingFrame(SAVE.girls.c01)} style="width:100px;height:140px"></div>`;});
    for(const grade of profile.training.grades){
      await page.locator('.team-slot[data-break-quality]').evaluate((el,quality)=>el.dataset.breakQuality=quality,grade.id);
      await page.waitForFunction(quality=>document.querySelector('.team-slot .item-card-border')&&getComputedStyle(document.querySelector('.team-slot .item-card-border')).borderImageSource.includes(`frame-${quality}.webp`),grade.id);
    }
    checks.push('all ten generated border images update in place');
    await page.evaluate(()=>{document.body.dataset.page='page-shop';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-shop'));marketTab='token';paintShop();});
    const buy=page.locator('.shop-item .gbtn:not(:disabled)').first();await buy.waitFor();await buy.click();
    assert.equal(await page.locator('#modal-mask').evaluate(el=>el.classList.contains('hidden')),false);
    assert.match(await page.locator('#modal-box').textContent(),/确认兑换/);checks.push('compact shop still opens purchase confirmation');
    // Real touch input: first tap inspects; second tap invokes the existing action.
    const touchPage=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await touchPage.route('**/*',route=>route.request().resourceType()==='image'?route.abort():route.continue());
    touchPage.on('pageerror',error=>errors.push(error.message));
    await touchPage.goto(page.url());
    await touchPage.evaluate(()=>{window.touchActions=0;document.body.innerHTML=`<button id="touch-item" style="margin:30px" onclick="window.touchActions++">${itemToken('gold',10)}</button>`;});
    await touchPage.locator('#touch-item .item-icon').tap();assert.equal(await touchPage.evaluate(()=>touchActions),0);assert.equal(await touchPage.locator('#item-hover-details').isVisible(),true);
    await touchPage.locator('#touch-item .item-icon').tap();assert.equal(await touchPage.evaluate(()=>touchActions),1);await touchPage.close();checks.push('real touchscreen first tap inspects, second tap acts');
    const resources=await page.evaluate(()=>[...document.querySelectorAll('.item-icon')].map(el=>el.querySelector('img')?.getAttribute('src')).filter(Boolean));
    assert.ok(resources.every(src=>fs.existsSync(path.join(ROOT,src))));
    assert.deepEqual(errors,[]);
    const report={passed:true,visualInspection:false,imageRequestsBlocked:blocked,checks,layouts,errors};
    fs.writeFileSync(path.join(ROOT,'docs/物品图标优化/浏览器验证.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
