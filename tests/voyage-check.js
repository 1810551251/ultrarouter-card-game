const { scriptPath } = require("./helpers/game-source.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {JSDOM} = require("jsdom");
const read = name => fs.readFileSync(path.join(__dirname,"..",name),"utf8");
const legacy = JSON.parse(read("backend/model/catalogs/gacha_catalog.json")).STAGES;

function sampleVoyage(chapterCount = 2) {
  const book = {stages:{}, chapters:[], resources:["res_manifest"], first_clear:[{item:"field_notes",amount:1}], first_three:[{item:"expedition_atlas",amount:1}]};
  for (let chapter = 1; chapter <= chapterCount; chapter++) {
    const region = {id:`c${chapter}`,name:`海域${chapter}`,landmark:`灯塔${chapter}`,routes:{},chests:{}};
    for (const [mode,count] of [["story",8],["hard",3],["nightmare",2]]) {
      const ids = [];
      for (let index=0; index<count; index++) {
        const id = mode === "story" && index === 0 ? legacy[(chapter-1)*3].id : `v${chapter}${mode[0]}${index+1}`;
        ids.push(id);
        book.stages[id] = {...legacy[0], id, name:`${chapter}区${mode}${index+1}`, kind:mode, captain_min:mode === "hard" ? 8 : mode === "nightmare" ? 15 : 0, requires:index ? [ids[index-1]] : [], prize:[{item:"gear_rivet",amount:2}], sweep_prize:mode === "nightmare" ? undefined : [{item:"forge_ore",amount:2}]};
      }
      region.routes[mode] = ids;
      region.chests[mode] = [1,2,3].map(tier => ({id:`c${chapter}-${mode}-${tier}`,stars:count*tier,prize:[{item:"gold",amount:150*tier}]}));
    }
    book.chapters.push(region);
  }
  book.stages.s4.chapter_gate = "v1s8";
  book.stages.res_manifest = {...legacy[0],id:"res_manifest",name:"领航抄录所",kind:"resources",cost:6,requires:["s1"],daily_limit:3,prize:[{item:"field_notes",amount:2}], sweep_prize:[{item:"field_notes",amount:2}]};
  return book;
}

function addMigrationChapters(book, catalog) {
  for (const c of catalog.chapters) {
    const chapter = {id:c.id, name:c.name, landmark:c.landmark, routes:{}, chests:{}};
    for (const mode of ['story','hard','nightmare']) {
      const prefix = 'v' + c.id.slice(1) + mode[0];
      const ids = Object.keys(c.nodes).filter(id => id.startsWith(prefix)).sort();
      chapter.routes[mode] = ids;
      chapter.chests[mode] = [1,2,3].map(step => ({id:c.id+'-'+mode+'-'+step, stars:ids.length*step, prize:[{item:'gold',amount:150*step}]}));
      for (const [index,id] of ids.entries()) {
        const n = c.nodes[id];
        book.stages[id] = {...legacy[0],id,kind:mode,name:n.name,description:n.description,captain_min:c.level,
          requires:index ? [ids[index-1]] : [],waves:1,enemyCount:6,enemyLv:n.level,mapChapter:c.id,img:c.image,
          hasBoss:!!n.boss,monsterTeam:n.team,mainBoss:n.boss,subBoss:n.deputy,prize:[{item:'gold',amount:100}]};
      }
    }
    book.chapters.push(chapter);
  }
}

function voyageHarness(context,chapterCount = 2) {
  const dom = new JSDOM(read("index.html"), {runScripts:"outside-only",url:'https://game.test/gacha/'});
  context.after(() => dom.window.close());
  const doc = dom.window.document, book = sampleVoyage(chapterCount);
  const save = {gold:700, token:20, stamina:120, staminaMax:120, squad:["c08"], girls:{}, mats:{}, daily:{date:"2026-11-27", voyage_attempts:{}}, captain:{level:7}, cleared:{}, stars:{}, voyage_claims:{}};
  dom.window.eval(["config","data","store","ui","item-icon-data","item-icons","reward-chests","voyage-map","voyage","reform"].map(name => read(scriptPath(name))).join("\n;\n") + `\nconst BAT=null;function requireGame(){return Store.ready()} function renderTopbar(){} function toast(){} function closeOnly(){closeModal()} function nav(page){document.body.dataset.page=page;if(page==='page-stage')renderStage()} function startBattle(id){window.started=id} window.mapAPI={Store,openVoyage,openVoyageChests,renderStage,renderVoyage,renderVoyageSummary,voyageLedger,updateStageRunLimits,voyageResultSummary,voyageStage,swapModeSquad,modeSquadPanel,filterModeCrew,selectModeSquadSlot,recommendModeCrew,closeOnly,setup(state){SAVE=state}};`);
  const api = dom.window.mapAPI, find = selector => doc.querySelector(selector), all = selector => [...doc.querySelectorAll(selector)];
  api.Store.ready = () => true; api.Store.profile = {voyage:book,items:JSON.parse(read("backend/model/catalogs/gacha_items.json"))}; api.setup(save);
  api.Store.serverNow = () => Date.parse("2026-11-27T12:00:00+08:00");
  const calls = []; api.Store.mutate = async (action, fields) => {calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  doc.body.dataset.page = "page-stage"; api.renderStage();
  return {dom,doc,api,save,book,calls,find,all};
}

test("voyage draws navigable desktop and portrait routes, independent modes and chapter gates", context => {
  const {dom,save,api,find,all} = voyageHarness(context);
  assert.equal(all("[data-voy-point]").length,8); assert.equal(all("[data-voy-mode]").length,3); assert.equal(all("[data-voy-chest]").length,3);
  assert.ok(find(".map-panel > .map-scroll > #seaMap .voyage-route-plane")); assert.ok(find("#seaMap img.voyage-ocean")); assert.ok(find("#seaMap canvas.voyage-paths"));
  assert.equal(all(".voyage-island").length,8); assert.equal(all(".voyage-route").length,7); assert.equal(all(".voyage-node-portrait img").length,8);
  assert.ok(find(".map-panel > .map-back")); assert.ok(find(".map-panel > #wallet .wallet-plus")); assert.ok(find(".map-bottom-layer > #difficultyNav")); assert.ok(find(".map-bottom-layer > #starRewards"));
  find('[data-voy-step="1"]').click(); assert.match(find(".voy-status").textContent,/完成前章/); assert.match(find(".voy-heading").textContent,/海域1/);
  save.voyage_passes = {s4:true}; find('[data-voy-step="1"]').click(); assert.match(find(".voy-heading").textContent,/海域2/);
  find('[data-voy-step="-1"]').click(); find('[data-voy-mode="hard"]').click(); assert.equal(all("[data-voy-point]").length,3);
  find("[data-voy-point]").click(); assert.equal(find("[data-voy-start]").disabled,true); assert.match(find(".voy-gate").textContent,/Lv\.8/);
  api.closeOnly(); find('[data-voy-mode="nightmare"]').click(); assert.equal(all("[data-voy-point]").length,2);
  find('[data-voy-mode="story"]').click();
  for (const [width,height,layout,box,left,top] of [[390,844,"portrait","0 0 400 640",95/400*100,530/640*100],[844,390,"compact","0 0 820 260",95/820*100,181/260*100],[1366,900,"landscape","0 0 820 510",87/820*100,((345-124)*1.28+94)/510*100]]) {
    dom.window.innerWidth=width; dom.window.innerHeight=height; dom.window.dispatchEvent(new dom.window.Event("resize"));
    assert.equal(find(".voyage-world").dataset.layout,layout); assert.equal(`0 0 ${find('.voyage-paths').width} ${find('.voyage-paths').height}`,box);
    assert.ok(Math.abs(parseFloat(find("[data-voy-point]").style.left)-left)<.0001); assert.ok(Math.abs(parseFloat(find("[data-voy-point]").style.top)-top)<.0001);
  }
});

test('all chapters share one sea map on all three difficulties', context => {
  const {dom,book,save,find,all} = voyageHarness(context,4);
  dom.window.eval(read('frontend/js/data/migration.js'));
  dom.window.eval(read('frontend/js/features/voyage/migration-ui.js'));
  const catalog = dom.window.MigrationCatalog;
  addMigrationChapters(book,catalog);
  save.captain.level = 150;
  save.cleared.v1s8 = true;
  for (const [i,chapter] of book.chapters.entries()) {
    if (i) find('[data-voy-step="1"]').click();
    const c = catalog.chapters.find(c => c.id === chapter.id);
    for (const mode of ['story','hard','nightmare']) {
      find('[data-voy-mode="'+mode+'"]').click();
      const ids = chapter.routes[mode];
      assert.equal(find('.voyage-world').dataset.theme,chapter.id);
      assert.equal(find('.voyage-world').dataset.mode,mode);
      assert.ok(find('#seaMap img.voyage-ocean'));
      assert.equal(find('.migration-journal img')?.getAttribute('src'),c?.image);
      assert.deepEqual(all('.voyage-island').map(el => el.closest('button').dataset.voyPoint),ids);
      assert.deepEqual(all('.voyage-node-label').map(el => el.textContent),ids.map(id => book.stages[id].name));
      assert.equal(all('.voyage-route').length,ids.length-1);
      assert.equal(all('.voyage-node-stars span').length,ids.length*3);
      assert.equal(all('.is-boss .voyage-node-duo img').length,c ? 2 : 0);
      assert.equal(find('.star-track').max,ids.length*3);
      if (c) assert.equal(find('.is-boss.is-locked').dataset.voyPoint,ids.at(-1));
      assert.deepEqual(all('[data-voy-chest]').map(b => b.dataset.voyChest),chapter.chests[mode].map(chest => chest.id));
    }
  }
  assert.equal(find('[data-voy-step="1"]'),null);
});

test('clocktower dossier follows the patrol, both movesets and the confirmed chapter clear', context => {
  const {api,book,save,find,all}=voyageHarness(context,4);
  Object.assign(book.stages.v4s5,{hasBoss:true,bellBoss:'abyss-lord',bellPool:['reef','cinder','wolf'],
    waves:2,enemyCount:2,description:'朝长栈喊出第一个名字。'});
  save.cleared.v1s8=true;
  api.openVoyage('story','v4s5');
  assert.match(find('.bell-tactic').textContent,/先遣队 · 珊瑚执戟使、吞炭炉蜥$/);
  const cards=all('.bell-profile');
  assert.equal(cards.length,4);
  assert.match(cards[0].textContent,/回针.*第十三声钟/s);
  assert.match(cards[1].textContent,/裂刻双刃.*万籁止时/s);
  assert.match(cards[1].querySelector('img').src,/phase-two-cut.webp$/);
  assert.match(find('.bell-story').textContent,/第一个名字/);
  api.closeOnly();save.cleared.v4s5=true;api.openVoyage('story','v4s5');
  assert.match(find('.bell-story').textContent,/天亮了/);
});

test('eight-stage dossier shows the real guards, story, linked bosses and old clear pass', context => {
  const {dom,api,book,save,find,all}=voyageHarness(context,4);
  dom.window.eval(read('frontend/js/data/migration.js'));
  dom.window.eval(read('frontend/js/features/voyage/migration-ui.js'));
  addMigrationChapters(book,dom.window.MigrationCatalog);
  save.captain.level=150;
  Object.assign(book.stages.s1,{hasBoss:true,bellBoss:'kiln',description:'钟声越过船坞。'});
  api.openVoyage('story','s1');
  assert.equal(all('.bell-entry').length,3);assert.match(find('.bell-intel').textContent,/铸钟者·烬角/);
  assert.match(find('.bell-intel').textContent,/折光盾墙/);assert.match(find('.bell-intel').textContent,/裂秒追猎/);
  api.closeOnly();save.cleared.v14s7=true;api.openVoyage('story','v14s8');
  assert.equal(all('.bell-entry').length,6);assert.match(find('.bell-story').textContent,/守泊鲹/);
  assert.match(find('.bell-tactic').textContent,/25%/);assert.equal(find('[data-voy-start]').disabled,false);
  api.closeOnly();book.stages.v15s1.requires=['v14s8'];save.voyage_passes={'requires:v14s8':true};
  api.openVoyage('story','v15s1');assert.equal(find('[data-voy-start]').disabled,false);
  assert.equal(save.cleared.v14s8,undefined);
});

test("migration stage opens with a ready challenge, compact star rules and a single row of reward icons", context => {
  const {dom,api,book,save,find,all}=voyageHarness(context,4);
  dom.window.eval(read('frontend/js/data/migration.js'));
  dom.window.eval(read('frontend/js/features/voyage/migration-ui.js'));
  addMigrationChapters(book,dom.window.MigrationCatalog);
  save.captain.level=150;
  save.cleared.v5s2=true;
  book.stages.v5s3.win_quota=500000;
  api.openVoyage('story','v5s3');
  assert.equal(find('.voy-detail header').style.getPropertyValue('--voy-banner'),'url("https://game.test/gacha/assets/maps/migration/c5.webp")');
  assert.equal(find('.voy-detail .voy-briefing,.voy-detail .voy-waves,.voy-detail .voy-migration-enemies'),null);
  assert.equal(find('[data-stage-skip]').checked,true);assert.equal(find('[data-stage-prep]').hidden,true);
  assert.equal(find('[data-mode-formation]'),null);assert.equal(find('[data-voy-start]'),find('.voy-detail button'));
  assert.match(find('.stage-stars').textContent,/胜利 · 全员存活 · \d+ 回合内/);
  assert.equal(all('.stage-reward-rail').length,1);
  assert.equal(find('.stage-reward-rail .item-token[data-item-tip="site"] b.item-count').textContent,'1 E');
  for(const id of ['gold','battle_xp','field_notes','expedition_atlas'])assert.ok(find(`.stage-reward-rail [data-item-id="${id}"]`));
  find('[data-voy-start]').click();assert.equal(dom.window.started,'v5s3');
});

test('legacy stage opens the formation before its separate battle confirmation', context=>{
  const {dom,api,save,find}=voyageHarness(context);
  delete api.Store.profile.voyage;
  save.girls.c08={star:1};
  api.renderStage();
  find('#stage-detail [data-stage-skip]').click();
  find('#stage-start').click();
  assert.equal(dom.window.started,undefined);
  assert.equal(find('#stage-detail [data-mode-formation]').dataset.modeFormation,'voyage');
  find('#stage-start[data-stage-confirm]').click();
  assert.equal(dom.window.started,'s1');
});

test('formation confirmation is a separate button and backing out preserves the skip preference',context=>{
  const {dom,api,save,find,calls}=voyageHarness(context);
  save.girls.c08={star:1};
  api.openVoyage('story','s1');
  find('[data-stage-skip]').click();
  const challenge=find('[data-voy-start]');
  challenge.click();challenge.click();
  assert.equal(challenge.isConnected,false);
  assert.equal(dom.window.started,undefined);
  assert.equal(find('[data-mode-formation]').dataset.modeFormation,'voyage');
  const confirm=find('[data-stage-confirm]');
  assert.equal(confirm,find('[data-voy-start]'));
  find('[data-stage-back]').click();confirm.click();
  assert.equal(dom.window.started,undefined);
  assert.equal(find('[data-voy-start]'),challenge);
  assert.equal(find('[data-stage-skip]').checked,false);
  assert.equal(find('[data-mode-formation]'),null);
  assert.deepEqual(calls,[]);
  find('[data-stage-skip]').click();challenge.click();
  assert.equal(dom.window.started,'s1');
});

test('unchecking skip prepares without a run, waits for a successful save, and rechecks stamina before confirming',async context=>{
  const {dom,api,save,find}=voyageHarness(context);
  save.squad=['c08','c01']; save.girls={c08:{star:1},c01:{star:1}};
  api.openVoyage('story','s1');find('[data-stage-skip]').click();find('[data-voy-start]').click();
  assert.equal(dom.window.started,undefined);assert.equal(find('[data-stage-prep]').hidden,false);
  assert.match(find('[data-voy-start]').textContent,/确认出战/);
  let resolve;api.Store.mutate=()=>new Promise(done=>{resolve=done});
  const failed=api.swapModeSquad('voyage',0,1);
  assert.equal(find('[data-voy-start]').disabled,true);find('[data-voy-start]').onclick();assert.equal(dom.window.started,undefined);
  resolve(null);await failed;assert.match(find('.voy-gate').textContent,/编队未保存/);assert.equal(find('[data-voy-start]').disabled,true);
  const retry=api.swapModeSquad('voyage',0,1);save.mode_squads={voyage:['c01','c08']};resolve({save});await retry;
  assert.equal(find('[data-voy-start]').disabled,false);
  save.stamina=0;find('[data-voy-start]').onclick();assert.equal(dom.window.started,undefined);
  save.stamina=120;api.updateStageRunLimits();find('[data-voy-start]').click();assert.equal(dom.window.started,'s1');
  api.openVoyage('story','s1');assert.equal(find('[data-stage-skip]').checked,false);assert.equal(find('[data-stage-prep]').hidden,true);
  api.Store.sessionEpoch++;api.openVoyage('story','s1');assert.equal(find('[data-stage-skip]').checked,true);
});

test("home star rewards count unique mainline records and deep-link to a claimable tier without claiming it", context => {
  const {save,book,api,calls,find,all} = voyageHarness(context);
  Object.assign(save.stars,{s1:3,v1h1:3,v2n1:1,res_manifest:3,r1:3,unknown:3});
  Object.assign(save.cleared,{s1:true,v1h1:true,v2n1:true,res_manifest:true,r1:true});
  book.chapters[1].routes.story[0]="s1";
  api.renderVoyageSummary();
  assert.match(find("#home-chest-progress").textContent,/7 \/ 75 星 · 1 档可领取/);
  assert.match(find("#home-campaign-progress").textContent,/2 章/);
  api.openVoyageChests();
  assert.equal(find('[data-voy-mode="hard"]').getAttribute("aria-pressed"),"true");
  assert.equal(find("[data-voy-chest-detail]").dataset.voyChestDetail,"c1-hard-1"); assert.equal(find("[data-voy-claim]").disabled,false);
  assert.match(find('[data-voy-chest="c1-hard-1"]').textContent,/可领取/); assert.match(find('[data-voy-chest="c1-hard-2"]').textContent,/还差 3 星/);
  assert.equal(all('#starRewards .chest-art img[src^="assets/gen/ui-box-"]').length,3); assert.equal(find('#starRewards progress').max,9); assert.deepEqual(calls,[]);
  api.closeOnly(); save.voyage_claims['c1-hard-1']=true; api.openVoyageChests(); assert.equal(find("[data-voy-chest-detail]").dataset.voyChestDetail,"c1-story-1");
  assert.match(find("[data-voy-claim]").textContent,/还差 5 星/); assert.equal(find("[data-voy-claim]").disabled,true);
  api.closeOnly(); delete api.Store.profile.voyage; api.renderVoyageSummary(); api.openVoyageChests();
  assert.match(find("#home-chest-progress").textContent,/待同步/); assert.equal(find("#voyage-unavailable").hidden,false);
  assert.equal(find("#voyage-unavailable a"),null); assert.equal(find("#voyage-map").hidden,true); assert.deepEqual(calls,[]);
});

test("locked resource previews name the fixed loot and direct links issue only the selected stage", context => {
  const {api,find,save,dom} = voyageHarness(context);
  api.openVoyage("resources","res_manifest");
  assert.equal(find("[data-voy-detail]").dataset.voyDetail,"res_manifest"); assert.equal(find("[data-voy-start]").disabled,true); assert.equal(find('.stage-reward-rail .item-token').getAttribute('aria-label'),'斥候札记 ×2');
  save.cleared.s1=true; save.daily.voyage_attempts.res_manifest=3; api.openVoyage("resources","res_manifest"); assert.match(find(".voy-gate").textContent,/零点刷新/);
  save.daily.voyage_attempts.res_manifest=0; api.openVoyage("resources","res_manifest"); find("[data-voy-start]").click(); assert.equal(dom.window.started,"res_manifest");
  assert.equal(save.stamina,120); assert.deepEqual(save.mats,{}); assert.deepEqual(save.stars,{});
  assert.equal(api.voyageStage("res_manifest").name,"领航抄录所");
});

test('daily families expand into server tiers and require both captain level and the preceding clear', context => {
  const {api,book,save,find,all,calls}=voyageHarness(context);
  const base=book.stages.res_manifest;
  const ids=['res_manifest','res_manifest_lv70','res_manifest_lv80'];
  ids.forEach((id,index)=>book.stages[id]={...base,id,name:`领航抄录所 · Lv.${60+10*index}`,captain_min:60+10*index,requires:index?[ids[index-1]]:[],group_id:'res_manifest',attempt_key:'res_manifest',prize:[{item:'field_notes',amount:2+index}],sweep_prize:[{item:'field_notes',amount:2+index}]});
  Object.assign(book.stages.res_manifest,{name:'领航抄录所 · Lv.0–60',captain_min:0,enemyLv:60,scale_to_captain:true});
  book.stages.r1={...legacy.find(point=>point.id==='r1'),kind:'rift',group_id:'r1',captain_min:60,requires:[],unlockStage:''};
  book.daily_groups=[{id:'res_manifest',name:'领航抄录所',kind:'resources',stages:ids},{id:'r1',name:'灼焰地宫',kind:'rift',stages:['r1']}];
  api.openVoyage('resources');
  assert.equal(find('[data-resource-page="rifts"]'),null);
  assert.doesNotMatch(find('#page-home').textContent,/元素裂缝/);
  find('[data-resource-page="daily"]').click();
  assert.ok(find('[data-resource-page="rifts"]'));
  find('[data-resource-group="res_manifest"]').click();
  assert.equal(all('[data-voy-point]').length,3);
  assert.match(find('.menu-subtitle').textContent,/通关上一档/);
  save.captain.level=1;
  find('[data-voy-point="res_manifest"]').click();
  assert.equal(find('[data-voy-detail]'),null);
  assert.equal(find('[data-tier-detail]').dataset.tierDetail,'res_manifest');
  find('[data-tier-detail]').click();
  assert.equal(find('[data-voy-start]').disabled,false);
  assert.match(find('[data-voy-detail] header').textContent,/Lv\.1\b/);
  api.closeOnly();
  save.captain.level=69;save.cleared.res_manifest=true;
  find('[data-voy-point="res_manifest_lv70"]').click();
  assert.equal(find('[data-tier-detail]').dataset.tierDetail,'res_manifest_lv70');
  find('[data-tier-detail]').click();
  assert.equal(find('[data-voy-start]').disabled,true);assert.match(find('.voy-gate').textContent,/Lv\.70/);
  api.closeOnly();save.captain.level=70;delete save.cleared.res_manifest;
  api.openVoyage('resources','res_manifest_lv70');
  assert.equal(find('[data-voy-start]').disabled,true);assert.match(find('.voy-gate').textContent,/通关/);
  save.cleared.res_manifest=true;api.openVoyage('resources','res_manifest_lv70');
  assert.equal(find('[data-voy-start]').disabled,false);assert.equal(find('.stage-reward-rail .item-token').getAttribute('aria-label'),'斥候札记 ×3');
  save.daily.voyage_attempts.res_manifest=3;api.updateStageRunLimits();
  assert.equal(find('[data-voy-start]').disabled,true);assert.match(find('.voy-gate').textContent,/零点刷新/);
  api.closeOnly();find('[data-resource-page="daily"]').click();find('[data-resource-page="rifts"]').click();find('[data-resource-group="r1"]').click();
  assert.equal(find('[data-voy-point]').dataset.voyPoint,'r1');
  api.openVoyage('rifts','r1');assert.equal(find('[data-voy-detail]').dataset.voyDetail,'r1');
  assert.equal(find('[data-voy-sweep]'),null);assert.deepEqual(calls,[]);
});

test('dragging the daily rail suppresses accidental navigation and supports arrow browsing', context => {
  const {dom,api,find}=voyageHarness(context);
  api.openVoyage('resources');const rail=find('.menu-grid');
  Object.defineProperty(rail,'clientWidth',{value:800});rail.setPointerCapture=()=>{};
  const pointer=(type,x)=>{const e=new dom.window.Event(type,{bubbles:true,cancelable:true});Object.assign(e,{pointerId:1,pointerType:'mouse',button:0,clientX:x});rail.dispatchEvent(e);};
  pointer('pointerdown',500);pointer('pointermove',200);pointer('pointerup',200);
  assert.equal(rail.scrollLeft,300);
  find('[data-resource-page="daily"]').click();assert.equal(find('[data-resource-group]'),null);
  find('[data-resource-scroll="1"]').click();assert.equal(rail.scrollLeft,940);
});

test("chest requires stars in the selected chapter and difficulty; posts only its stable claim key", async context => {
  const {save,api,find,calls} = voyageHarness(context);
  Object.assign(save.stars,{s1:3,v1s2:3,v1s3:2,v1h1:3});
  Object.assign(save.cleared,{s1:true,v1s2:true,v1s3:true,v1h1:true});
  api.renderStage(); find('[data-voy-chest="c1-story-1"]').click(); await find("[data-voy-claim]").onclick();
  assert.deepEqual(calls,[["voyage_chest",{item_id:"c1-story-1"}]]); assert.equal(save.gold,700); assert.deepEqual(save.voyage_claims,{});
  save.voyage_claims["c1-story-1"]=true; api.closeOnly(); api.renderStage(); find('[data-voy-chest="c1-story-1"]').click(); assert.equal(find("[data-voy-claim]").disabled,true);
  api.closeOnly(); find('[data-voy-mode="hard"]').click(); find('[data-voy-chest="c1-hard-2"]').click(); assert.equal(find("[data-voy-claim]").disabled,true); assert.match(find("[data-voy-claim]").textContent,/还差 3 星/);
  assert.match(api.voyageResultSummary("s1",{win:true,save}),/8\/24/);
});

test("uncleared stars cannot appear in totals or enable sweeps, and all prerequisites apply", context => {
  const {save,book,api,find} = voyageHarness(context);
  Object.assign(save.stars,{s1:3,v1h1:3,res_manifest:3});
  api.renderVoyageSummary();
  assert.equal(api.voyageLedger().stars,0);
  save.cleared.s1=true;
  book.stages.res_manifest.unlockStage='s5';
  api.openVoyage('resources','res_manifest');
  assert.equal(find('[data-voy-start]').disabled,true);
  assert.match(find('.voy-gate').textContent,/通关/);
  save.cleared.s5=true;
  api.openVoyage('resources','res_manifest');
  assert.equal(find('[data-voy-start]').disabled,false);
  assert.equal(find('[data-voy-sweep="1"]').disabled,true);
  save.cleared.res_manifest=true;
  api.openVoyage('resources','res_manifest');
  assert.equal(find('[data-voy-sweep="1"]').disabled,false);
  assert.equal(api.voyageLedger().stars,3);
});

async function confirmSweep(find, count) {
  find('[data-voy-toggle]').click();
  find(`[data-voy-sweep="${count}"]`).click();
  await find('[data-sweep-confirm]').onclick();
}

test("sweeps require three stars, available attempts and stamina and submit only the dated server intent", async context => {
  const {save,api,find,calls} = voyageHarness(context);
  save.cleared.s1=true; save.cleared.res_manifest=true; save.stars.res_manifest=2; api.openVoyage("resources","res_manifest");
  assert.equal(find('[data-voy-sweep="1"]').disabled,true); assert.ok(find("[data-voy-toggle] [data-art=lock]")); assert.ok(find("[data-voy-toggle]").disabled);
  save.stars.res_manifest=3; save.stamina=12; api.openVoyage("resources","res_manifest"); assert.equal(find('[data-voy-sweep="1"]').disabled,false); assert.equal(find('[data-voy-sweep="3"]').disabled,true);
  save.stamina=120; save.daily.voyage_attempts.res_manifest=1; api.openVoyage("resources","res_manifest"); assert.equal(find('[data-voy-sweep="3"]').disabled,true);
  save.daily.voyage_attempts.res_manifest=0; api.Store.activeRun={id:"in_progress"}; api.openVoyage("resources","res_manifest"); assert.equal(find('[data-voy-sweep="1"]').disabled,true);
  api.Store.activeRun=null; api.openVoyage("resources","res_manifest"); await confirmSweep(find,3);
  assert.deepEqual(calls,[["voyage_sweep",{item_id:"res_manifest",count:3,choice:"2026-11-27"}]]); assert.equal(save.stamina,120); assert.equal(save.daily.voyage_attempts.res_manifest,0);
});

test("signed contracts default to stopping when complete and disclose the full-batch opt-out",async context=>{
  const {save,api,find,calls}=voyageHarness(context);
  api.Store.profile.dispatch=JSON.parse(read('backend/model/catalogs/gacha_dispatch.json'));
  save.daily.dispatch={contract:{id:'courier',progress:1,claimed:false,rule:{target:2}}};
  save.cleared.s1=true;save.stars.s1=3;
  api.openVoyage('story','s1');
  assert.equal(find('[data-voy-contract-stop]').checked,true);
  assert.match(find('.voy-sweep').textContent,/关闭后整批扣费/);
  await confirmSweep(find,3);
  assert.deepEqual(calls.at(-1),['voyage_sweep',{item_id:'s1',count:3,choice:'2026-11-27',stop_on_contract:true}]);
  api.openVoyage('story','s1');find('[data-voy-contract-stop]').checked=false;
  await confirmSweep(find,3);
  assert.equal(calls.at(-1)[1].stop_on_contract,false);
  save.daily.dispatch.contract.progress=2;api.openVoyage('story','s1');
  assert.equal(find('[data-voy-contract-stop]'),null);
  assert.equal(save.stamina,120);
});

test("hard stage packs quote the next price, confirm once and keep daily attempts separate", async context => {
  const {dom,save,book,api,find,calls}=voyageHarness(context);
  Object.assign(book,{attempt_pack_size:3,attempt_purchase_limit:10});
  Object.assign(book.stages.v1h1,{cost:10,daily_limit:3,attempt_purchase_price:20,sweep_enabled:true});
  save.captain.level=60; save.cleared.v1h1=true; save.stars.v1h1=3; save.token=100; save.stamina=0;
  save.daily.voyage_attempts.v1h1=3; api.Store.refresh=async()=>null;
  find('[data-voy-mode="hard"]').click(); find('[data-voy-point="v1h1"]').click();
  assert.equal(find('[data-voy-sweep="max"]'),null); assert.equal(find('[data-voy-toggle] [data-art=lock]'),null);
  const buy=find('[data-voy-buy]');assert.match(find('[data-voy-left]').textContent,/0\/3/);
  const messages=[];dom.window.confirm=text=>{messages.push(text);return false;};
  await buy.onclick();assert.deepEqual(calls,[]);assert.match(messages[0],/20 代币.*3 次/);
  dom.window.confirm=()=>true;await buy.onclick();assert.deepEqual(calls,[['voyage_attempt_buy',{item_id:'v1h1',count:1,choice:'2026-11-27'}]]);
  save.daily.voyage_purchases={v1h1:1};api.updateStageRunLimits();assert.match(buy.title,/40 代币/);assert.match(find('[data-voy-left]').textContent,/3\/6/);
  save.daily.voyage_purchases.v1h1=10;api.updateStageRunLimits();assert.ok(buy.disabled);
  save.daily.voyage_purchases.v1h1=1;api.updateStageRunLimits();api.Store.serverNow=()=>Date.parse('2026-11-27T16:00:00Z');await buy.onclick();assert.equal(calls.length,1);
});

test("story dropdown sits left of challenge and sweeps the affordable count across a rest window", async context => {
  const {dom,save,book,api,find,calls}=voyageHarness(context);
  const point=book.stages.s1;point.sweep_enabled=true;point.cost=5;
  save.cleared.s1=true;save.stars.s1=3;save.stamina=35;
  const clock=api.Store.serverNow();let now=clock;
  api.Store.serverNow=()=>now;api.Store.profile.run_rules={burst_limit:3,burst_window_sec:600};
  api.Store.mutate=async(a,fields)=>{
    calls.push(fields.count);save.stamina-=fields.count*5;
    save.activity={starts:fields.count,window_started_at:now,rest_until:fields.count===3?now+1000:0};
    return {sweep:{count:fields.count},drops:Array(fields.count).fill('金币 x30')};
  };
  const timer=dom.window.setTimeout.bind(dom.window);dom.window.setTimeout=(fn,ms)=>ms===1000?timer(()=>{now+=1000;fn();},0):timer(fn,ms);
  api.openVoyage('story','s1');const toggle=find('[data-voy-toggle]');assert.equal(toggle.nextElementSibling,find('[data-voy-start]'));toggle.click();
  const max=find('[data-voy-sweep="max"]');assert.match(max.textContent,/7 次/);max.click();assert.deepEqual(calls,[]);
  assert.equal(find('.sea-total b').textContent,'35');
  await find('[data-sweep-confirm]').onclick();assert.deepEqual(calls,[3,3,1]);assert.equal(save.stamina,0);
  const receipt=find('[data-voy-receipt]');assert.equal(receipt.hidden,false);
  assert.match(receipt.querySelector('summary').textContent,/7 次/);assert.equal(receipt.querySelector('p').textContent,'金币 x30（7 次）');
});

test("an idle voyage detail crosses Beijing midnight; only the confirmed new attempts unlock actions", async context => {
  const {dom,save,api,find,calls} = voyageHarness(context);
  let now = Date.parse("2026-11-27T15:59:59.900Z"), boundary, finishRefresh, reads = 0;
  api.Store.serverNow = () => now;
  dom.window.setTimeout = (callback, delay) => { if (delay === 150) boundary = callback; return 0; };
  api.Store.refresh = () => { reads++; return new Promise(resolve => { finishRefresh = resolve; }); };
  save.cleared.s1 = true; save.cleared.res_manifest = true; save.stars.res_manifest = 3; save.daily.voyage_attempts.res_manifest = 3;
  api.openVoyage("resources","res_manifest");
  assert.match(find('[data-voy-left]').textContent,/0\/3/);
  const oldStart = find('[data-voy-start]'), oldSweep = find('[data-voy-sweep="1"]');
  now += 150; boundary(); api.updateStageRunLimits();
  assert.equal(find('[data-voy-start]').disabled,true); assert.equal(find('[data-voy-sweep="1"]').disabled,true);
  assert.equal(find('[data-voy-left]').textContent,"今日次数待同步"); assert.match(find('.voy-gate').textContent,/正在同步/);
  await new Promise(done => setImmediate(done)); assert.equal(reads,1);
  save.daily = {date:"2026-11-28",voyage_attempts:{res_manifest:1}}; finishRefresh({save});
  await new Promise(done => setImmediate(done));
  assert.match(find('[data-voy-left]').textContent,/2\/3/); assert.equal(find('[data-voy-start]').disabled,false);
  assert.equal(find('[data-voy-sweep="1"]').disabled,false); assert.equal(find('[data-voy-sweep="3"]').disabled,true);
  oldStart.onclick(); await oldSweep.onclick(); assert.equal(dom.window.started,undefined); assert.deepEqual(calls,[]);
  await confirmSweep(find,1);
  assert.deepEqual(calls,[["voyage_sweep",{item_id:"res_manifest",count:1,choice:"2026-11-28"}]]);
});

test("a click racing the midnight timer cannot start or sweep; failed refresh waits for explicit retry", async context => {
  const {dom,save,api,find,calls} = voyageHarness(context);
  save.cleared.s1 = true; save.cleared.res_manifest = true; save.stars.res_manifest = 3; api.openVoyage("resources","res_manifest");
  let reads = 0;
  api.Store.serverNow = () => Date.parse("2026-11-27T16:00:00Z");
  api.Store.refresh = async () => { reads++; throw Error("offline"); };
  const start = find('[data-voy-start]'), sweep = find('[data-voy-sweep="3"]');
  assert.equal(start.disabled,false); assert.equal(sweep.disabled,false);
  await sweep.onclick(); start.onclick(); await new Promise(done => setImmediate(done));
  api.updateStageRunLimits(); api.renderStage();
  assert.equal(reads,1); assert.equal(start.disabled,true); assert.equal(sweep.disabled,true);
  assert.equal(dom.window.started,undefined); assert.deepEqual(calls,[]);
  assert.match(find('.voy-gate').textContent,/尚未同步/);
  assert.ok(find('.voy-status [data-voy-retry]')); assert.ok(find('.voy-gate [data-voy-retry]'));
  api.Store.refresh = async () => { reads++; save.daily = {date:"2026-11-28",voyage_attempts:{}}; return {save}; };
  find('.voy-gate [data-voy-retry]').click(); await new Promise(done => setImmediate(done));
  assert.equal(reads,2); assert.match(find('[data-voy-left]').textContent,/3\/3/);
  assert.equal(find('.voy-status [data-voy-retry]'),null); assert.equal(find('[data-voy-sweep="3"]').disabled,false);
  find('[data-voy-start]').click(); assert.equal(dom.window.started,"res_manifest");
});

test("a stale challenge click never opens a run and a late refresh cannot reopen a dismissed detail", async context => {
  const {dom,save,api,find} = voyageHarness(context);
  save.cleared.s1 = true; api.openVoyage("resources","res_manifest");
  api.Store.serverNow = () => Date.parse("2026-11-27T16:00:00Z");
  let finishRefresh;
  api.Store.refresh = () => new Promise(resolve => { finishRefresh = resolve; });
  find('[data-voy-start]').click(); await new Promise(done => setImmediate(done));
  assert.equal(dom.window.started,undefined); assert.equal(find('[data-voy-start]').disabled,true);
  assert.match(find('.voy-gate').textContent,/同步/); api.closeOnly();
  save.daily = {date:"2026-11-28",voyage_attempts:{}}; finishRefresh({save}); await new Promise(done => setImmediate(done));
  assert.equal(find('#modal-mask').classList.contains('hidden'),true); assert.equal(dom.window.started,undefined);
});

test('sweep controls preview quantities without submitting until confirmed, and recheck the current allowance', async context => {
  const {save,book,api,find,calls} = voyageHarness(context);
  Object.assign(book.stages.s1,{cost:5,sweep_enabled:true,prize:[{item:'gold',amount:150}]});
  save.cleared.s1=true; save.stars.s1=3; save.stamina=20;
  api.openVoyage('story','s1');
  find('[data-voy-toggle]').click();
  const amount = () => find('.voy-sweep .item-count').textContent;
  assert.equal(amount(),'450');
  find('[data-count="1"]').click();
  assert.equal(amount(),'600');
  assert.equal(find('[data-count="1"]').disabled,true);
  find('[data-count="-1"]').click();
  assert.equal(amount(),'450');
  assert.equal(find('.sea-total b').textContent,'15');
  find('[data-sweep-back]').click();
  assert.equal(find('.voy-sweep').hidden,true);
  assert.equal(save.stamina,20);
  assert.deepEqual(calls,[]);
  find('[data-voy-toggle]').click();
  save.stamina=10;
  await find('[data-sweep-confirm]').onclick();
  assert.deepEqual(calls,[]);
  find('[data-voy-sweep="1"]').click();
  find('[data-count="1"]').click();
  await find('[data-sweep-confirm]').onclick();
  assert.deepEqual(calls,[['voyage_sweep',{item_id:'s1',count:2,choice:save.daily.date}]]);
});

test('deployment reuses owned cards across activities and retains the filtered bench after picking a slot', async context => {
  const {save,api,find,all,doc,calls} = voyageHarness(context);
  save.girls={c01:{level:52,star:2},c02:{level:24,star:2},c08:{level:12,star:2},c06:{level:9,star:0}};
  save.card_power={c01:{total:600},c02:{total:350},c08:{total:120}};
  for (const mode of ['voyage','expedition','weekly_boss']) {
    doc.querySelector('#stage-detail').innerHTML=api.modeSquadPanel(mode);
    assert.equal(all('[data-mode-slot]').length,6);
    assert.equal(all('[data-mode-reserve]').length,3);
    assert.equal(find('[data-mode-reserve="c06"]'),null);
    const search=find('.crew-tools input');
    search.value='灯里';
    api.filterModeCrew(search);
    api.selectModeSquadSlot(mode,0);
    assert.equal(find('.crew-tools input').value,'灯里');
    assert.deepEqual(all('[data-mode-reserve]:not([hidden])').map(node=>node.dataset.modeReserve),['c01']);
    assert.equal(find('.crew-summary b:last-child').textContent,'120');
  }
  await api.recommendModeCrew('weekly_boss');
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].choice,'weekly_boss');
  assert.deepEqual(calls[0][1].squad.sort(),['c01','c02','c08']);
  assert.deepEqual(save.squad,['c08']);
});
