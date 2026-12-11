// Run against scripts/preview.py. Only the browser fixture supplies account and tournament responses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const preview = new URL(process.env.BOUNTY_PREVIEW || 'http://127.0.0.1:8080/gacha/');
assert.ok(['127.0.0.1','localhost'].includes(preview.hostname));
const output = path.resolve(__dirname, '../images');
const root = path.resolve(__dirname, '../../..');

function seed(items) {
  const day = '2026-12-10';
  const now = Date.parse(`${day}T10:00:00+08:00`);
  const ids = GIRLS.slice(0, 28).map(g => g.id);
  const squads = [ids.slice(0,6), ids.slice(6,12), ids.slice(12,18)];
  const save = {squad:squads[0], girls:{}, card_power:{}, gold:10000, token:100, stamina:60,
    cleared:{}, stars:{}, daily:{}, captain:{level:60}, activity:{}, mats:{bounty_coin:7600}, bounty:{squads,bought:{}}};
  ids.forEach((id,i) => {save.girls[id]={star:3+i%3,level:50,shards:12+i}; save.card_power[id]={total:8600+i*201};});
  const dayBefore = '2026-12-09';
  const board = ['云帆','海雾','星港船长'].map((name,i)=>({user_id:i+5,name,day:dayBefore,rank:i+1,round:4-i,wins:4-i,byes:0,status:i?'eliminated':'champion'}));
  const view = {day:{day,round:0,status:'open',wait_seconds:300},cutoff:now+34200000,start:now+36000000,lock_at:now+35970000,
    can_edit:true,intent_choice:day+':0',me:{name:'星港船长',user_id:7,squads,version:1,status:'active',power:squads.map(t=>t.reduce((n,id)=>n+save.card_power[id].total,0))},
    board_day:dayBefore, board, history:[{day:dayBefore,round:2,status:'played',left_id:5,right_id:7,left_name:'云帆',right_name:'星港船长',left_score:0,right_score:2}],
    rewards:[[1,10,1000],[2,8,800],[3,6,650],[10,5,500],[50,4,350],[100,3,250],[500,2,150],[0,1,80]].map(([max_rank,tickets,coins])=>({max_rank,tickets,coins})),
    offers:[{id:'bounty_gem_purple',resource:'gem_choice_chest_purple',price:3000,limit:1,amount:1},
      ...['c03','c04','c05','c08'].map(id=>({id:'bounty:'+id,resource:'shard:'+id,price:100,limit:4,amount:5}))],save,revision:1};
  function unit(id,slot,side) {
    const g=GIRLS.find(g=>g.id===id);
    return {uid:side+slot,girlId:id,slot,name:g.name,img:g.img,battleImg:g.battleImg,elem:g.elem,atkType:g.atkType,hp:5000,maxHp:5000,rage:0,alive:true};
  }
  const allies=squads[0].map((id,i)=>unit(id,i,'a')), enemies=squads[1].map((id,i)=>unit(id,i,'e'));
  const events=[{kind:'round',wave:0,round:1,order:[...allies,...enemies].map(u=>u.uid),duration_ms:0},
    ...allies.map((u,i)=>({kind:'action',src:u.uid,wave:0,round:1,duration_ms:3000,targets:[{uid:enemies[i].uid,damage:200}],units:[{uid:enemies[i].uid,hp:4800,alive:true}]}))];
  const receipt={mode:'bounty',name:'12 月 9 日 · 第 2 轮 · 第 1 局',drops:[],report:{version:2,allies,waves:[enemies],events,duration_ms:18000,win:true,rounds:1,stars:3}};
  Store.sessionEpoch=1; Store.authUserId=7; Store.profile={name:'星港船长',items}; Store.ready=()=>true; Store.serverNow=()=>now;
  SAVE=structuredClone(save); window.arenaIntents=[];
  Store.api=async (url,method,fields)=>{
    if(url===SITE.ep.bounty) return structuredClone(view);
    if(url.startsWith(SITE.ep.bountyReplay+'?')) return structuredClone(receipt);
    if(url===SITE.ep.action && method==='POST') {
      window.arenaIntents.push(fields.action);
      if(fields.action==='bounty_shop') { const o=view.offers.find(o=>o.id===fields.item_id); save.bounty.bought[o.id]=(save.bounty.bought[o.id]||0)+1;save.mats.bounty_coin-=o.price; }
      if(fields.action==='bounty_save') { view.me.version++;view.me.squads=[0,6,12].map(i=>fields.squad.slice(i,i+6)); }
      return {save:structuredClone(save),revision:++view.revision,drops:['已确认']};
    }
    throw Error('Unexpected fixture endpoint '+url);
  };
  // This capture exercises the standalone arena HUD and the game's navigation / replay player.
  renderTopbar=()=>{};
  document.querySelector('#title-screen').remove(); document.querySelector('#app').classList.remove('hidden');
  document.body.dataset.page='page-stage';
  document.querySelector('.ql-tile[data-nav="page-bounty"]').click();
}

async function layout(page) {
  return page.locator('#bounty-body .arena-shell').evaluate(shell=>{
    const card=shell.querySelector('.card-row .unit-card');
    const cols=selector=>getComputedStyle(shell.querySelector(selector)).gridTemplateColumns.split(' ').length;
    const measure=el=>Math.round(el.getBoundingClientRect().width*10)/10;
    return {shell:measure(shell),card:measure(card),teams:shell.querySelectorAll('.team-card').length, slots:shell.querySelectorAll('.teams-list [data-bounty-slot]').length,
      workspace:cols('.arena-workspace'),row:cols('.card-row'),roster:cols('.roster-grid'),overflow:shell.scrollWidth-shell.clientWidth};
  });
}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:process.env.BOUNTY_BROWSER || undefined});
  const errors=[],failedAssets=[],metrics=[];
  try {
    const page=await browser.newPage({reducedMotion:'reduce',hasTouch:true}); page.setDefaultTimeout(9000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400 && /\.(?:png|webp)(?:\?|$)/.test(r.url())) failedAssets.push(r.url());});
    await page.route('**/frontend/js/core/main.js*',async route=>{
      const response=await route.fetch(); await route.fulfill({response,body:(await response.text()).replace(/boot\(\);\s*$/,'')});
    });
    await page.goto(preview.href); await page.evaluate(seed,JSON.parse(fs.readFileSync(path.join(root,'backend/model/catalogs/gacha_items.json'),'utf8')));
    const ref=process.env.BOUNTY_REFERENCE ? await browser.newPage() : null;
    if(ref) await ref.goto(pathToFileURL(path.resolve(process.env.BOUNTY_REFERENCE)).href);
    const tab=key=>page.locator(`.arena-nav [data-bounty-tab="${key}"]`).click();
    const shot=async name=>{
      await page.mouse.move(0,0); await page.locator('.page.active img').evaluateAll(imgs=>Promise.all(imgs.filter(i=>i.getBoundingClientRect().top<innerHeight && i.getBoundingClientRect().bottom>0).map(i=>i.decode().catch(()=>{}))));
      await page.screenshot({path:path.join(output,name+'.jpg'),quality:84,animations:'disabled'});
    };
    for(const [width,height] of [[1440,900],[768,1024],[390,844]]) {
      await page.setViewportSize({width,height}); await tab('arena');
      const actual=await layout(page); const record={width,height,actual};
      if(ref){ await ref.setViewportSize({width,height});record.reference=await layout(ref); }
      metrics.push(record);console.log(JSON.stringify(record));
      assert.equal(actual.slots,18);assert.equal(actual.teams,3);assert.equal(actual.overflow,0);
      if(ref){for(const key of ['shell','workspace','row','roster'])assert.equal(actual[key],record.reference[key],key);assert.ok(Math.abs(actual.card-record.reference.card)<1,'card width');}
      if(width!==768) await shot('formation-'+width);
      if(width===390){
        const cards=page.locator('.teams-list .card-row').first().locator('button');
        await cards.first().scrollIntoViewIfNeeded();
        const points=await cards.evaluateAll(nodes=>nodes.slice(0,2).map(n=>{const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}));
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[points[0]]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[points[1]]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await cdp.detach();assert.equal(await page.evaluate(()=>bountyUI.draft[0][0]),'c02');
        await page.locator('.tactics-bar [data-bounty-undo]').click();
      }
      await page.locator('[data-bounty-edit="0,0"]').first().click();
      assert.equal(await page.locator('dialog[open] .modal-team .unit-card').count(),6);
      await page.locator('.dialog-close-btn[data-bounty-close]').click();
      for(const key of ['ranking','rewards','shop','history']){
        await tab(key);assert.equal(await page.locator('.tab-panel').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,`${width} ${key} overflows`);
        if(width===1440 && ['ranking','shop'].includes(key)) await shot(key);
      }
    }
    await page.setViewportSize({width:1440,height:900});await tab('arena');
    const slot=(team,pos)=>page.locator(`.teams-list [data-bounty-team="${team}"][data-bounty-slot="${pos}"]`);
    await slot(0,0).click();await slot(1,0).click();assert.equal(await page.evaluate(()=>bountyUI.draft[0][0]),'c07');
    await slot(0,0).dragTo(slot(1,0));assert.equal(await page.evaluate(()=>bountyUI.draft[0][0]),'c01');
    await page.locator('[data-bounty-auto="balanced"]').click();await page.locator('.hero-cta-row [data-bounty-save]').click();
    await page.waitForFunction(()=>!bountyUI.dirty&&!bountyUI.busy&&bountyUI.version===2);
    await tab('shop');await page.locator('[data-bounty-shop-filter="chests"]').click();
    assert.equal(await page.locator('.shop-card .item-choice-chest-symbol').count(),1);await page.locator('[data-bounty-buy="bounty_gem_purple"]').click();
    await page.waitForFunction(()=>SAVE.mats.bounty_coin===4600&&!bountyUI.busy);
    await tab('history');await page.locator('body > .ui-toast').first().waitFor({state:'detached'});assert.match(await page.locator('.mc-result-pill').textContent(),/胜利/);
    assert.ok(await page.locator('[data-bounty-replay="3"]').isDisabled());await page.locator('[data-bounty-replay="1"]').click();
    await page.locator('#bounty-replay-bar').waitFor();await page.locator('#battle-speed-cycle').click();
    await page.locator('#battle-menu-open').click();await page.locator('#battle-menu-resume').click();await shot('replay');
    await page.locator('.rfb-actions button').first().click();await page.locator('.replay-return').click();await page.locator('#bounty-history').waitFor();
    await page.locator('[data-bounty-replay="1"]').click();await page.locator('.rfb-exit').click();await page.locator('#bounty-history').waitFor();
    assert.deepEqual(await page.evaluate(()=>arenaIntents),['bounty_save','bounty_shop']);
    assert.deepEqual(errors,[]);assert.deepEqual(failedAssets,[]);
    fs.writeFileSync(path.join(__dirname,'../layout.json'),JSON.stringify(metrics,null,2)+'\n');
    console.log('Five tabs at three widths, mouse and touch drag, save, chest exchange, skip, pause and both replay returns passed.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
