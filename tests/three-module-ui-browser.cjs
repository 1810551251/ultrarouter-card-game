// DOM/interaction acceptance only: image requests are blocked and no screenshots are taken.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '..');
const report = {passed:false,imagesRead:false, method:'DOM rectangles, computed styles and keyboard/pointer interactions; images blocked', views:[], checks:[], buttonText:[], errors:[], blockedImages:0};
const catalog = name => JSON.parse(fs.readFileSync(path.join(root, `backend/model/catalogs/gacha_${name}.json`), 'utf8'));
const profile = Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','vigil','dispatch','cases','market','tower'].map(name => [name,catalog(name)]));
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
  await page.locator(selector).evaluate(async node=>{
    await Promise.allSettled(node.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
  });
  const layout = await page.locator(selector).evaluate((node, context) => {
    const r = node.getBoundingClientRect(), style = getComputedStyle(node);
    const scroll = node.matches('dialog') ? node : node.querySelector('.subm-scroll,.mb-scroll') || node;
    return {...context,bounds:{x:r.x,y:r.y,width:r.width,height:r.height},scrollWidth:scroll.scrollWidth,clientWidth:scroll.clientWidth,
      viewportWidth:innerWidth,viewportHeight:innerHeight,color:style.color,background:style.backgroundColor,
      ancestors:[node,node.parentElement,node.parentElement?.parentElement].filter(Boolean).map(n=>{const s=getComputedStyle(n);return {tag:n.id||n.className,height:s.height,minHeight:s.minHeight,padding:s.padding,display:s.display,flex:s.flex,boxSizing:s.boxSizing,transform:s.transform}}),
      overflow:scroll.scrollWidth>scroll.clientWidth+1?[...scroll.querySelectorAll('*')].map(n=>({n,r:n.getBoundingClientRect()})).filter(({r:b})=>b.width>0&&b.right>r.right).slice(0,12).map(({n,r:b})=>({tag:n.className,width:b.width,right:b.right,min:getComputedStyle(n).minWidth})):[]};
  },{viewport,label});
  report.views.push(layout);
  assert.ok(layout.bounds.x >= -1 && layout.bounds.x + layout.bounds.width <= viewport.width + 1, `${label} exceeds viewport: ${JSON.stringify(layout)}`);
  if (selector !== '#page-squad') assert.ok(layout.bounds.y >= -1 && layout.bounds.y + layout.bounds.height <= viewport.height + 1, `${label} exceeds viewport height: ${JSON.stringify(layout)}`);
  assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `${label} horizontal overflow: ${JSON.stringify(layout)}`);
}
async function checkButtonText(page, viewport, label, selector) {
  const result=await page.locator(selector).evaluate(root=>{
    const issues=[],occluded=[];let checked=0,hitTargets=0;
    for(const button of root.querySelectorAll('button')){
      const r=button.getBoundingClientRect();
      if(!r.width||!r.height||r.bottom<0||r.top>innerHeight)continue;
      checked++;
      let left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
      for(let parent=button.parentElement;parent;parent=parent.parentElement){
        const s=getComputedStyle(parent),p=parent.getBoundingClientRect();
        if(/auto|scroll|hidden|clip/.test(s.overflowX)){left=Math.max(left,p.left);right=Math.min(right,p.right);}
        if(/auto|scroll|hidden|clip/.test(s.overflowY)){top=Math.max(top,p.top);bottom=Math.min(bottom,p.bottom);}
      }
      if(!button.disabled&&right-left>4&&bottom-top>4&&getComputedStyle(button).pointerEvents!=='none'){
        hitTargets++;
        const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
        if(hit&&!button.contains(hit))occluded.push({button:button.className,text:button.textContent.trim(),cover:hit.id||hit.className});
      }
      const walker=document.createTreeWalker(button,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const text=walker.currentNode;if(!text.textContent.trim())continue;
        const parent=text.parentElement,style=getComputedStyle(parent);
        if(style.overflow==='hidden'||style.textOverflow==='ellipsis')continue;
        const range=document.createRange();range.selectNodeContents(text);
        for(const t of range.getClientRects())if(t.width>0&&(t.x<r.x-1||t.right>r.right+1||t.y<r.y-1||t.bottom>r.bottom+1))issues.push({button:button.className,text:text.textContent.trim(),buttonBounds:{x:r.x,y:r.y,width:r.width,height:r.height},textBounds:{x:t.x,y:t.y,width:t.width,height:t.height}});
      }
    }
    return {checked,hitTargets,issues,occluded};
  });
  report.buttonText.push({viewport,label,...result});
  assert.deepEqual(result.issues,[],`${label}: text extends outside an operation button`);
  assert.deepEqual(result.occluded,[],`${label}: another element covers an operation button`);
}
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',args:['--renderer-process-limit=1','--disable-gpu']});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(60000);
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
    await page.evaluate(design=>{
      SAVE.skill_pool={points:20,recovered_at:Date.now(),bought:0};
      SAVE.squad=GIRLS.slice(0,6).map(g=>g.id);
      for(const id of SAVE.squad)SAVE.girls[id]||={star:5,level:60,exp:0,shards:60,gems:[],chips:[]};
      SAVE.tower={design_version:design.version,path:[],round:2,cleared:10,best:110,sweep_target:50,sweep_available:false,failed:false,chests:{},claims:{},bought:{}};
      window.towerFixture={design,rules:Store.profile.tower,board:[],rank:8,next_stage:{mechanic:'mixed_tower'},next_trial:design.floors[10]};
      towerFixture.history_rewards=Store.profile.tower.milestones.map(floor=>({floor,prizes:{effort_stone:floor/25,weapon_core:floor/10},claimed:false}));
      Store.api=async()=>towerFixture;Store.applyState=()=>{};
      window.confirm=()=>{throw Error('Unexpected native confirmation');};
    },catalog('tower_runtime'));
    for (const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844},{width:844,height:390},{width:320,height:640}]) {
      await page.setViewportSize(viewport);
      await page.evaluate(()=>{closeModal();nav('page-bag');});
      await recordLayout(page,viewport,'bag','#page-bag');
      assert.equal(await page.locator('.category-nav > button').count(),6);
      await page.locator('[data-bag-tab="supplies"]').first().click();
      await page.locator('[data-bag-group="packs"]').click();
      await page.locator('[data-bag-item="stamina_pack_30"]').click();
      const detail=viewport.width<=900?'#modal-box':'#item-detail';
      if(viewport.width<=900)await recordLayout(page,viewport,'bag-detail');
      await page.locator(`${detail} [data-pack-step="1"]`).click();
      assert.equal(await page.locator(`${detail} [data-pack-quantity]`).inputValue(),'2');
      assert.equal(await page.locator(`${detail} [data-pack-gain]`).textContent(),'60');
      await page.locator(`${detail} [data-pack-slider]`).fill('3');
      assert.equal(await page.locator(`${detail} [data-pack-quantity]`).inputValue(),'3');
      await checkButtonText(page,viewport,'bag-detail',detail);
      await page.evaluate(()=>{closeModal();openWorkshop('c01');});
      for(const tab of ['overview','upgrade','training','awakening','weapon','carry','curios','potential','gems','chips','skills','archive','talent']){
        await page.evaluate(tab=>selectWorkshopTab(tab),tab);
        await recordLayout(page,viewport,'cultivation-'+tab);
        const bad=await page.locator('.anime-workshop-grid').innerText();
        assert.doesNotMatch(bad,/undefined|NaN/);
        await checkButtonText(page,viewport,'cultivation-'+tab,'.ws-work-pane');
        if(process.env.UI_SCREENSHOTS === '1' && tab === 'weapon' && [390,1440].includes(viewport.width)){
          const filename=`button-text-fixed-${viewport.width}.png`;
          await page.locator('.at-gear-info').scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(root,'docs/pr-bag-cultivation-tower-ui/data',filename)});
          (report.screenshots ||= []).push({file:filename,viewport,imagesBlocked:true,visuallyInspected:false});
        }
      }
      await page.locator('.sanctum-topbar .is-loadout').click();
      await recordLayout(page,viewport,'cultivation-loadout','#ws-submodal');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#ws-submodal-mask').evaluate(el=>el.classList.contains('hidden')),true);
      assert.equal(await page.locator('#modal-mask').evaluate(el=>el.classList.contains('hidden')),false);
      await page.locator('.sanctum-topbar .is-supply').click();
      assert.match(await page.locator('#ws-submodal').textContent(),/培养物资/);
      await page.keyboard.press('Escape');
      await page.evaluate(()=>{closeModal();nav('page-tower');});
      await page.waitForSelector('.tower-command-deck',{state:'attached'});
      await recordLayout(page,viewport,'tower','#page-tower');
      const floorLabels = await page.evaluate(() => {
        const issues = [];
        for (const marker of document.querySelectorAll('.tower-floor-marker')) {
          const rect = marker.getBoundingClientRect();
          let left = 0, right = innerWidth, top = 0, bottom = innerHeight;
          for (let parent = marker.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent), box = parent.getBoundingClientRect();
            if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
              left = Math.max(left, box.left); right = Math.min(right, box.right);
            }
            if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
              top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom);
            }
          }
          if (rect.bottom > top && rect.top < bottom && (rect.left < left - 1 || rect.right > right + 1)) {
            issues.push({floor:marker.dataset.floor,left:rect.left,right:rect.right,clipLeft:left,clipRight:right});
          }
        }
        return issues;
      });
      assert.deepEqual(floorLabels,[],`tower floor labels must not be horizontally clipped at ${viewport.width}px`);
      if(viewport.width<1060)await page.locator('[data-tower-open-prep]').click();
      await recordLayout(page,viewport,'tower-deck','#tower-command-deck');
      await checkButtonText(page,viewport,'tower-deck','#tower-command-deck');
      await page.locator('[data-select-oath="spring"]').click();
      assert.equal(await page.locator('[data-select-oath="spring"]').getAttribute('aria-checked'),'true');
      await page.locator('[data-select-road="ward"]').click();
      await page.locator('#tower-command-deck [data-tower-action="tower_fight"]').click();
      assert.equal(await page.locator('.deck-confirm-card.is-lock').count(),1);
      await page.locator('.deck-confirm-card [data-tower-cancel-confirm]').first().click();
      await page.locator('#tower-command-deck [data-tower-action="tower_reset"]').click();
      assert.equal(await page.locator('.deck-confirm-card.is-reset').count(),1);
      await page.locator('.deck-confirm-card [data-tower-cancel-confirm]').first().click();
      if(viewport.width<1060)await page.locator('.deck-sheet-close').click();
      for(const kind of ['history','shop','ranking']){
        await page.evaluate(kind=>towerOpenPanel(kind),kind);
        await recordLayout(page,viewport,'tower-'+kind,'#tower-panel');
        await page.locator('[data-tower-close]').click();
      }
      report.checks.push({viewport,bag:'filters and quantity controls',cultivation:'13 tabs and two overlays',tower:'oath, route, inline cancel, three panels'});
    }
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  } catch(error) {report.failure=error.stack;throw error;}
  finally {
    fs.mkdirSync(path.join(root,'docs/pr-bag-cultivation-tower-ui/data'),{recursive:true});
    fs.writeFileSync(path.join(root,'docs/pr-bag-cultivation-tower-ui/data/browser-interactions.json'),JSON.stringify(report,null,2)+'\n');
    await browser.close();server.close();
  }
})().catch(error=>{console.error(error.message);process.exitCode=1;server.close();});
