// Browser input and DOM checks only. Every image request is blocked; no screenshots.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'../.local/browser-tools/node_modules/playwright');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {Game}=require('../.local/simulator/game.cjs'),game=new Game(),profile=game.profile();
const tower=require('../.local/simulator/tower.cjs').view(game);
const report={passed:false,checks:[],errors:[],blockedImages:0};
const server=http.createServer((req,res)=>{
  const relative=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const file=path.resolve(root,'.'+(relative==='/'?'/index.html':relative));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  try{let body=fs.readFileSync(file);if(relative==='/frontend/js/core/main.js')body=body.toString().replace(/boot\(\);\s*$/,'');
    res.setHeader('Content-Type',({'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8'})[path.extname(file)]||'application/octet-stream');res.end(body);
  }catch{res.writeHead(404);res.end();}
});
async function mouseDrag(page,source,target){
  await page.locator(source).first().hover();
  const b=await page.locator(target).first().boundingBox();assert(b,'drop target has bounds');
  await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+Math.min(b.height/2,32),{steps:14});await page.mouse.up();
}
async function touchDrag(page,source,target){
  const a=await page.locator(source).first().boundingBox(),b=await page.locator(target).first().boundingBox();assert(a&&b);
  const cdp=await page.context().newCDPSession(page),start={x:a.x+a.width/2,y:a.y+a.height/2},end={x:b.x+b.width/2,y:b.y+b.height/2};
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:1}]});
  for(let i=1;i<=12;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(end.x-start.x)*i/12,y:start.y+(end.y-start.y)*i/12,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
}
async function layout(page,selector){
  const box=await page.locator(selector).evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,sw:n.scrollWidth,cw:n.clientWidth};});
  assert(box.x>=-1&&box.x+box.w<=box.vw+1,`${selector} overflows horizontally: ${JSON.stringify(box)}`);
  assert(box.y>=-1&&box.y+box.h<=box.vh+1,`${selector} overflows vertically: ${JSON.stringify(box)}`);
  assert(box.sw<=box.cw+1,`${selector} has horizontal content overflow`);
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,channel:'msedge',args:['--renderer-process-limit=1','--disable-gpu']});
 try{
  const context=await browser.newContext({hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(10000);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.resourceType()==='image'||/\.(png|webp|svg|gif|jpe?g)$/i.test(url.pathname)){report.blockedImages++;return route.abort();}
    if(url.hostname!=='127.0.0.1'||url.pathname.startsWith('/api/'))return route.abort();return route.continue();
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'load'});
  await page.evaluate(({profile,tower})=>{
    Store.profile=profile;Store.ready=()=>true;Store.sessionEpoch=1;Store.authUserId=7;Store.refresh=async()=>null;
    SAVE=profile.save;SAVE.teams=[SAVE.squad,[],[],[]];window.testIDs=Object.keys(SAVE.girls).slice(0,20);window.testCalls=[];
    window.testTower=tower;Store.api=async()=>testTower;
    Store.applyState=()=>{};toast=()=>{};renderTopbar=()=>{};requireGame=()=>true;
    Store.mutate=async(action,fields)=>{
      testCalls.push([action,structuredClone(fields)]);
      if(action==='squad'){SAVE.squad=[...fields.squad];SAVE.teams[0]=SAVE.squad;}
      if(action==='mode_squad')SAVE.mode_squads[fields.choice]=[...fields.squad];
      if(action==='tower_claim'){SAVE.tower.claims[fields.count]=true;testTower.history_rewards.find(r=>r.floor===fields.count).claimed=true;}
      return {save:structuredClone(SAVE),drops:['已领取']};
    };
    document.querySelector('#app').classList.remove('hidden');document.querySelector('#title-screen').classList.add('hidden');
    window.testPage=id=>{cancelFormationDrag();document.querySelectorAll('dialog[open]').forEach(d=>d.close());document.body.dataset.page=id;document.body.classList.toggle('is-subpage',!PRIMARY_PAGES.has(id));renderSubpageBar(id);document.querySelectorAll('.page').forEach(n=>n.classList.toggle('active',n.id===id));document.querySelector('#pages').scrollTop=0;};
  },{profile,tower});
  for(const viewport of [{width:390,height:844},{width:1440,height:900},{width:844,height:390}]){
    await page.setViewportSize(viewport);
    await page.evaluate(async()=>{testPage('page-tower');await renderTower();});
    const sweep=page.locator('[data-tower-action="tower_sweep"]');assert(await sweep.isVisible());assert(await sweep.isEnabled());
    await layout(page,'.tower-scene .action-dock');
    await page.locator('[data-tower-tab="history"]').click();await layout(page,'#tower-panel');
    assert.equal(await page.locator('.tower-history-chest').count(),10);
    assert.deepEqual(await page.locator('.tower-history-node').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.floor))),[500,450,400,350,300,250,200,150,100,50]);
    assert(!/limited_ticket|限定券/.test(await page.locator('#tower-panel').textContent()));
    await page.keyboard.press('Escape');await page.locator('#tower-panel').waitFor({state:'detached'});
    await page.locator('[data-tower-tab="ranking"]').click();await layout(page,'#tower-panel');
    assert.equal(await page.locator('.tower-rank-tier').count(),8);assert.equal(await page.locator('#tower-panel details').count(),0);
    await page.locator('[data-tower-close]').click();
    report.checks.push(`tower controls, upward 10-chest dialog, ranking rewards, Escape ${viewport.width}x${viewport.height}`);
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>{testPage('page-squad');SAVE.squad=testIDs.slice(0,6);SAVE.teams[0]=SAVE.squad;renderSquad();testCalls.length=0;});
  await mouseDrag(page,'[data-squad-slot="0"] .squad-pick','[data-squad-slot="4"] .squad-pick');
  assert.equal(await page.evaluate(()=>SAVE.squad[4]===testIDs[0]),true);
  await page.evaluate(()=>{SAVE.squad=testIDs.slice(0,6);SAVE.teams[0]=SAVE.squad;renderSquad();});
  await touchDrag(page,'[data-squad-slot="0"] .squad-pick','[data-squad-slot="3"] .squad-pick');
  assert.equal(await page.evaluate(()=>SAVE.squad[3]===testIDs[0]),true);
  assert.equal(await page.locator('.formation-ghost').count(),0);
  report.checks.push('main formation: physical mouse drag and browser touch events swap front/back rows');
  await page.evaluate(()=>{SAVE.squad=testIDs.slice(0,6);SAVE.teams[0]=SAVE.squad;renderSquad();});
  const reserveID=await page.evaluate(()=>testIDs[6]);
  await mouseDrag(page,`#owned-list .card[data-id="${reserveID}"]`,'[data-squad-slot="1"]');
  assert.equal(await page.evaluate(()=>SAVE.squad[1]===testIDs[6]),true);
  await mouseDrag(page,'[data-squad-slot="1"] .squad-pick','#owned-list');
  assert.equal(await page.evaluate(()=>SAVE.squad.includes(testIDs[6])),false);
  report.checks.push('main formation: dragging reserves on and active cards off persists through the server response');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{SAVE.squad=testIDs.slice(0,6);SAVE.teams[0]=SAVE.squad;renderSquad();});
  await page.locator('[data-squad-slot="0"]').scrollIntoViewIfNeeded();
  await touchDrag(page,'[data-squad-slot="0"] .squad-pick','[data-squad-slot="3"] .squad-pick');
  assert.equal(await page.evaluate(()=>SAVE.squad[3]===testIDs[0]),true);
  report.checks.push('390px mobile viewport: touch swaps front/back slots');
  await page.setViewportSize({width:1440,height:1000});
  // Actual tournament picker markup uses native modal dialogs in the top layer.
  for(const kind of ['bounty','guildwar']){
    await page.evaluate(kind=>{
      testPage('page-'+kind);const body=document.getElementById(kind+'-body');
      if(kind==='bounty'){
        bountyEditable=()=>true;bountyDraftCurrent=()=>true;bountyUI.busy=false;bountyUI.view={};
        bountyUI.picker={team:0,slot:0,teams:[testIDs.slice(0,6),testIDs.slice(6,12),testIDs.slice(12,18)],search:'',rarity:'all'};
        body.innerHTML='<dialog class="bounty-dialog"></dialog>';bountyRenderPicker();
      }else{
        guildWarEditable=()=>true;guildWarCurrent=()=>true;guildWarUI.busy=false;guildWarUI.view={next:{start_at:Date.now()+600000}};
        guildWarUI.picker={slot:0,squad:testIDs.slice(0,6)};body.innerHTML='<dialog class="war-team-dialog"></dialog>';guildWarRenderPicker();
      }
    },kind);
    const from=`dialog ${kind==='bounty'?'[data-bounty-slot="0"]':'[data-gw-slot="0"]'}`,to=`dialog ${kind==='bounty'?'[data-bounty-slot="3"]':'[data-gw-slot="3"]'}`;
    await touchDrag(page,from,to);
    assert.equal(await page.evaluate(kind=>(kind==='bounty'?bountyUI.picker.teams[0]:guildWarUI.picker.squad)[3]===testIDs[0],kind),true);
    await mouseDrag(page,to,`dialog [data-formation-bench="${kind}"]`);
    assert.equal(await page.evaluate(kind=>(kind==='bounty'?bountyUI.picker.teams[0]:guildWarUI.picker.squad)[3],kind),'');
    report.checks.push(`${kind}: real picker dialog touch swap and drag off the team`);
  }
  await page.evaluate(()=>{
    testPage('page-growth');const body=document.querySelector('#page-growth');
    body.innerHTML='<div data-formation-selects="dual">'+[0,1].map(t=>'<fieldset>'+Array.from({length:6},(_,i)=>'<label><select>'+['',...testIDs].map(id=>`<option value="${id}" ${id===testIDs[t*6+i]?'selected':''}>${id}</option>`).join('')+'</select></label>').join('')+'</fieldset>').join('')+'</div>';
    rememberDualDraft=()=>{};updateGrowthTeams=()=>{};refreshFormationSelects(body.querySelector('[data-formation-selects]'));
  });
  await mouseDrag(page,'[data-formation-slot="0,0"]','[data-formation-slot="1,1"]');
  assert.equal(await page.locator('[data-formation-selects] select').nth(7).inputValue(),await page.evaluate(()=>testIDs[0]));
  report.checks.push('select-based dual formation: cross-team swap');
  await page.evaluate(()=>{
    testPage('page-adventure');SAVE.mode_squads.adventure=testIDs.slice(0,6);SAVE.daily.adventure.crew={};
    document.getElementById('adventure-body').innerHTML=modeSquadPanel('adventure');
  });
  await mouseDrag(page,'[data-mode-slot="0"]','[data-mode-slot="3"]');
  assert.equal(await page.evaluate(()=>SAVE.mode_squads.adventure[3]===testIDs[0]),true);
  report.checks.push('adventure formation: mouse swaps active front/back slots');
  assert.deepEqual(report.errors,[]);assert(report.blockedImages>0);report.passed=true;
 }finally{
   await browser.close();await new Promise(r=>server.close(r));
   fs.mkdirSync(path.join(root,'.local/reports'),{recursive:true});fs.writeFileSync(path.join(root,'.local/reports/tower-formation-browser.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }
})().catch(e=>{console.error(e.stack);server.close();process.exitCode=1;});
