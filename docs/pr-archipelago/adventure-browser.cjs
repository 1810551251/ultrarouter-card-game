/* Pass the workspace and output directory as arguments. Requires Playwright Chromium. */
(async function(){
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
  const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
  const root=path.resolve(process.argv[2]||path.join(__dirname,"../..")), out=path.resolve(process.argv[3]||path.join(root,"..","archipelago-evidence"));
  const relativeOutput=path.relative(root,out);
  assert(relativeOutput && (relativeOutput===".." || relativeOutput.startsWith(".."+path.sep) || path.isAbsolute(relativeOutput)),"Review screenshots must be outside the source checkout.");
  const read=(name)=>JSON.parse(fs.readFileSync(path.join(root,"backend/model",name),"utf8"));
  const rules=read("gacha_adventure.json"), items=read("gacha_items.json");
  const server=require("node:http").createServer((req,res)=>{
    let name=new URL(req.url,"http://localhost").pathname;
    name=decodeURIComponent(name==="/"?"/index.html":name);
    const file=path.resolve(root,"."+name);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
    const mime={".js":"application/javascript; charset=utf-8",".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".webp":"image/webp",".svg":"image/svg+xml",".png":"image/png"};
    res.setHeader("content-type",mime[path.extname(file)]||"application/octet-stream");fs.createReadStream(file).pipe(res);
  });
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
  const results={scope:"Game UI on a synthetic profile. Action replies are fixtures; Go tests cover authoritative grants and combat.",runs:[]};
  const shots=path.join(out,"screenshots");
  fs.mkdirSync(shots,{recursive:true});
  try{
    for(const width of [1365,390]){
      const height=width===390?844:800,page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.route("**/js/main.js*",async route=>{
        const source=fs.readFileSync(path.join(root,"js/main.js"),"utf8");
        await route.fulfill({contentType:"application/javascript; charset=utf-8",body:source.replace(/^boot\(\);$/m,"")});
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.evaluate(({rules,items})=>{
        const squad=["c08","c11","c24","c05","c17","c23"], girls=Object.fromEntries(squad.map(id=>[id,{level:55,star:4}]));
        const opponents=Array.from({length:15},(_,i)=>{
          const ids=["c06","c12","c18","c14","c26","c04"].slice();
          ids.unshift(...ids.splice(i%6));
          return {rank:90-i,name:["晴帆守卫","银鸥领航员","珊瑚岛长"][i%3],power:13240+i*190,defense:{squad:ids,girls:Object.fromEntries(ids.map(id=>[id,{level:48+i,star:3}]))}};
        });
        const day={round:1,turn:2,cleared:2,first_clear:false,crew:{c08:{hp:7800,max_hp:10000,rage:29},c11:{hp:5500,max_hp:10000,rage:87}},opponents,route:opponents.map((_,i)=>i)};
        SAVE={squad,girls,mats:{adventure_coin:1690},daily:{date:"2026-12-02",adventure:day},gold:8000,token:120,stamina:90,staminaMax:120,multi:0,stars:{},cleared:{},captain:{level:55,xp:230}};
        Store.profile={adventure_rules:rules,items,captain_rules:{xp_base:15,xp_step:5},name:"晴帆船长"};
        Store.serverOK=true;Store.sessionId="ui-fixture";Store.revision=1;
        window.recordedAdventureActions=[];
        Store.api=async function(endpoint,method,body){
          if(endpoint!==SITE.ep.action) throw Error("unexpected request "+endpoint);
          window.recordedAdventureActions.push({...body});
          const s=structuredClone(SAVE),d=s.daily.adventure;
          let other={};
          if(body.action==="adventure_buy"){const o=rules.offers.find(o=>o.id===body.item_id);s.mats.adventure_coin-=o.price;d.bought={[o.id]:1};other.drops=["雨棠碎片 +8"];}
          if(body.action==="adventure_reset"){d.round++;d.turn=0;d.cleared=0;d.crew={};}
          if(body.action==="adventure_sweep"){d.turn++;d.cleared=15;other={adventure:{island:1,count:15},drops:["冒险币 +241"]};}
          if(body.action==="adventure_fight"){d.turn++;other={adventure:{island:3,count:0,report:{rounds:8,total_n:6,alive_n:0,allies:[],waves:[[]],events:[],win:false}},drops:[]};}
          return {save:s,revision:this.revision+1,...other};
        };
        document.querySelector("#app").classList.remove("hidden");document.querySelector("#title-screen").classList.add("hidden");
        document.querySelector(".harbor-route[data-nav='page-adventure']").click();
      },{rules,items});
      const btn=a=>page.locator(`[data-adv="${a}"]:visible`).last();
      await page.locator(".adv-island").first().waitFor({state:"attached"});
      assert.equal(await page.locator(".adv-island").count(),15);
      assert.equal(await btn("confirm-sweep").count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.locator(".adv-island img").first().waitFor({state:"visible"});
      await page.evaluate(()=>Promise.all([...document.querySelectorAll(".adv-marker img")].map(img=>img.decode().catch(()=>{}))));
      await page.screenshot({path:path.join(shots,`adventure-${width}.png`)});
      await btn("island").click();
      assert.match(await page.locator(".adv-dialog").innerText(),/S 碎片 ×2/);
      await btn("fight").click();
      await page.locator("#modal-box h3").filter({hasText:"守军仍在驻防"}).waitFor();
      await btn("close").click();
      await btn("shop").click();
      assert.equal(await page.locator(".adv-stock article").count(),9);
      await page.screenshot({path:path.join(shots,`adventure-shop-${width}.png`)});
      await page.locator('[data-adv="quote"][data-offer="rain"]').click();
      await btn("buy").click();
      assert.equal(await page.locator('[data-adv="quote"][data-offer="rain"]').isDisabled(),true);
      await page.locator("#modal-box .mb-close").click();
      await btn("confirm-reset").click();
      assert.match(await page.locator(".adv-dialog").innerText(),/第二轮需要亲自挑战/);
      await btn("close").click();
      // A completed first route reloaded from the server unlocks the second sweep.
      await page.evaluate(()=>{SAVE.daily.adventure.first_clear=true;SAVE.daily.adventure.cleared=15;renderAdventure();});
      await btn("confirm-reset").click();await btn("reset").click();
      await btn("confirm-sweep").click();await btn("sweep").click();
      await page.locator("#modal-box h3").filter({hasText:"扫荡完成"}).waitFor();
      await btn("close").click();
      assert.equal(await btn("confirm-sweep").count(),0);
      const intents=await page.evaluate(()=>recordedAdventureActions.map(({action,choice,item_id})=>({action,choice,item_id})));
      assert.deepEqual(intents.map(i=>i.action),["adventure_fight","adventure_buy","adventure_reset","adventure_sweep"]);
      assert.deepEqual(errors,[]);
      results.runs.push({viewport:[width,height],islands:15,offers:9,horizontalOverflow:false,errors,intents});
      await page.close();
    }
    fs.writeFileSync(path.join(out,"adventure-browser.json"),JSON.stringify(results,null,2)+"\n");
  }finally{await browser.close();await new Promise(done=>server.close(done));}
})().catch(error=>{console.error(error);process.exitCode=1;});
