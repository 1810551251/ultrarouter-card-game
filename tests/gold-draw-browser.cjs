// DOM and interaction checks only. All images blocked; no screenshots or visual inspection.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const ROOT=path.resolve(__dirname,'..');
const catalog=name=>JSON.parse(fs.readFileSync(path.join(ROOT,`backend/model/catalogs/gacha_${name}.json`),'utf8'));
const profile=Object.fromEntries(['items','cultivation','equipment','training','artifact_grades','gold_draw'].map(k=>[k,catalog(k)]));
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),file=path.resolve(ROOT,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end();}
  try{let data=fs.readFileSync(file);if(file.endsWith('index.html'))data=data.toString().replace(/<script src="frontend\/js\/core\/main\.js[^>]*><\/script>/,'');
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(data);
  }catch{res.writeHead(404);res.end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,channel:'msedge'}),errors=[],checks=[],layouts=[];let blocked=0;
  try{
    const page=await browser.newPage({viewport:{width:1366,height:900}});page.setDefaultTimeout(6000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{const r=route.request();if(r.resourceType()==='image'||/\.(png|webp|svg|gif|jpe?g)(\?|$)/i.test(r.url())){blocked++;return route.abort();}if(new URL(r.url()).hostname!=='127.0.0.1')return route.abort();return route.continue();});
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(profile=>{
      window.requireGame=()=>true;Store.profile=profile;Store.sessionEpoch=1;Store.authUserId=12;Store.ready=()=>true;Store.serverNow=()=>Date.UTC(2026,11,6,4);
      SAVE={girls:{c01:{star:1,level:1,gems:[],chips:[]}},squad:['c01'],mats:{},gold:15000,token:0,stamina:20,staminaMax:100,daily:{date:'2026-12-06',gold_draws:0},gold_draw_history:[],gem_inventory:{},chip_inventory:{},cleared:[],stars:{},captain:{level:1},progression:{permits:0}};
      document.querySelector('#title-screen').remove();document.querySelector('#app').classList.remove('hidden');
      document.body.dataset.page='page-gacha';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-gacha'));
      window.goldRequests=[];window.goldApiMode='success';window.goldDeferred=null;window.goldAward=1000;window.goldReplay=null;
      Store.api=async(endpoint,method,body)=>{
        if(body?.action!=='gold_draw')throw Error('Unexpected mock request');
        goldRequests.push(structuredClone(body));
        if(goldApiMode==='deferred')await new Promise(resolve=>window.goldDeferred=resolve);
        if(goldApiMode==='uncertain'){
          goldApiMode='success';const error=new Error('TIMEOUT');throw error;
        }
        const next=structuredClone(SAVE),receipt=goldReplay || {request_id:body.request_id,version:body.item_id,day:body.choice,ordinal:body.count,cost:profile.gold_draw.cost,prize:goldAward,net:goldAward-profile.gold_draw.cost,balance:SAVE.gold+goldAward-profile.gold_draw.cost};
        next.gold=receipt.balance;next.daily.gold_draws=receipt.ordinal;next.gold_draw_history=[receipt,...next.gold_draw_history];
        return {save:next,revision:Store.revision+1,gold_draw:receipt,drops:['ok']};
      };
      drawPoolState().id='gold';renderGacha();
    },profile);
    assert.equal(await page.locator('[data-draw-pool="gold"] .gl-shell').count(),1);
    assert.equal(await page.locator('#gacha-pools').getByText('金币抽奖',{exact:true}).count(),1);
    // Missing unrelated artifact config must not hide this feature.
    await page.evaluate(()=>{delete Store.profile.artifact_grades;renderGacha();});
    assert.equal(await page.locator('[data-gold-draw]').isVisible(),true);checks.push('gold pool independent of artifact reform');
    for(const width of [1366,768,390,320]){
      await page.setViewportSize({width,height:900});
      for(const view of ['machine','rewards','history']){
        await page.evaluate(view=>selectGoldView(view),view);
        const layout=await page.locator('.gl-shell').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,viewport:innerWidth,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right}));
        if(layout.scroll>layout.width+1)console.log(await page.locator('.gl-shell').evaluate(el=>[...el.querySelectorAll('*')].filter(x=>x.getBoundingClientRect().right>el.getBoundingClientRect().right).map(x=>({tag:x.tagName,cls:x.className,right:x.getBoundingClientRect().right,width:x.getBoundingClientRect().width,display:getComputedStyle(x).display})).slice(0,20)));
        assert.ok(layout.scroll<=layout.width+1,`${view} ${width}: ${JSON.stringify(layout)}`);assert.ok(layout.left>=-1&&layout.right<=width+1,JSON.stringify(layout));layouts.push({view,...layout});
      }
    }
    checks.push('all three panels fit 1366 / 768 / 390 / 320 px');
    await page.evaluate(()=>selectGoldView('rewards'));await page.locator('.gl-reward').first().click();
    assert.match(await page.locator('#gold-lottery-dialog').textContent(),/40%/);await page.keyboard.press('Escape');assert.equal(await page.locator('#gold-lottery-dialog').count(),0);checks.push('reward detail, native modal and Escape');
    await page.locator('.gl-rules-link').click();assert.equal(await page.locator('#gold-lottery-dialog tbody tr').count(),7);await page.keyboard.press('Escape');
    await page.evaluate(()=>{selectGoldView('machine');goldApiMode='deferred';drawGold();drawGold();});
    assert.equal(await page.evaluate(()=>goldRequests.length),1);assert.equal(await page.locator('[data-gold-draw]').isDisabled(),true);assert.equal(await page.locator('.is-spinning').count(),0);
    await page.evaluate(()=>{goldApiMode='success';goldDeferred();});await page.locator('.gl-skip').click();
    const text=await page.locator('#gold-lottery-dialog').textContent();assert.match(text,/-4,000/);assert.match(text,/11,000/);assert.equal(await page.evaluate(()=>SAVE.daily.gold_draws),1);
    await page.locator('.gl-dialog-close').click();checks.push('actual Store mutate/retry/applyState pipeline, double click, accepted low reward, skip');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(()=>{goldAward=100000;});await page.locator('[data-gold-draw]').click();await page.locator('#gold-lottery-dialog').waitFor();assert.match(await page.locator('#gold-lottery-dialog').textContent(),/95,000/);assert.equal(await page.locator('.is-spinning').count(),0);await page.keyboard.press('Escape');checks.push('reduced motion and jackpot receipt');
    await page.evaluate(()=>{goldApiMode='uncertain';});await page.locator('[data-gold-draw]').click();
    await page.waitForFunction(()=>Store.pendingAction?.body.action==='gold_draw'&&!currentGoldLottery().busy);
    const pendingId=await page.evaluate(()=>Store.pendingAction.body.request_id);assert.match(await page.locator('[data-gold-draw]').textContent(),/恢复/);
    await page.locator('#modal-box').getByText('重试原操作',{exact:true}).click();await page.locator('#gold-lottery-dialog').waitFor();assert.equal(await page.evaluate(()=>goldRequests.at(-1).request_id),pendingId);assert.equal(await page.evaluate(()=>SAVE.daily.gold_draws),3);await page.keyboard.press('Escape');assert.equal(await page.locator('[data-gold-draw]').isDisabled(),true);checks.push('built-in pending prompt resumes lottery, reuses request_id and daily cap disables draw');
    await page.evaluate(()=>{selectGoldView('history');});assert.equal(await page.locator('.gl-panel:not([hidden]) .gl-history-list li').count(),3);checks.push('accepted history renders three receipts');
    // Late responses after navigation must never reopen the lottery or a dialog.
    await page.evaluate(()=>{SAVE.daily.gold_draws=0;selectGoldView('machine');goldApiMode='deferred';void drawGold();selectDrawPool('heroes');goldApiMode='success';goldDeferred();});
    await page.waitForFunction(()=>!Store.mutationBusy);assert.equal(await page.locator('#gold-lottery-dialog').count(),0);assert.equal(await page.locator('#artifact-draw').getAttribute('data-draw-pool'),'heroes');checks.push('late response after pool change does not reopen UI');
    await page.evaluate(()=>{drawPoolState().id='gold';renderGacha();openGoldRules();stopGoldDrawView();});assert.equal(await page.locator('#gold-lottery-dialog').count(),0);checks.push('leaving clears modal and timers');
    const paths=await page.locator('.gl-shell img').evaluateAll(elements=>elements.map(el=>el.getAttribute('src')));assert.ok(paths.every(src=>fs.existsSync(path.join(ROOT,src))));
    assert.deepEqual(errors,[]);
    const report={passed:true,visualInspection:false,imageRequestsBlocked:blocked,checks,layouts,errors};
    fs.mkdirSync(path.join(ROOT,'docs/金币抽奖优化'),{recursive:true});fs.writeFileSync(path.join(ROOT,'docs/金币抽奖优化/浏览器验证.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
