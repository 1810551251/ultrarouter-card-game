const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const {JSDOM} = require("jsdom");
const read = file => fs.readFileSync(path.join(__dirname,"..",file),"utf8");
function fixture(t) {
  const dom = new JSDOM(read("index.html"),{runScripts:"dangerously",url:"http://localhost/"});
  t.after(()=>dom.window.close());
  const w=dom.window, calls=[];
  Object.assign(w,{CULTIVATION_STATS:{},MATS:{},GIRLS:[{id:"c01",name:"领队",sources:["summon"]}],STAGES:[],CHAPTERS:[],battleRunning:false,
    Store:{sessionEpoch:1,profile:{items:{items:{effort_stone:{name:"普通努力值"},effort_advanced:{name:"高级努力值"}}},market:{offers:[{id:"ordinary",resource:"effort_stone",shop:"arena"},{id:"advanced",resource:"effort_advanced",shop:"arena"}]},training:{drops:{campaign:{effort_stone:2},rift:{effort_advanced:1}}}},ready:()=>true},
    SAVE:{gold:0,token:0,mats:{},girls:{c01:{star:1}},squad:["c01"]},esc:value=>String(value).replaceAll("<","&lt;"),requireGame:()=>true,
    showModal:html=>{w.document.querySelector("#modal-mask").classList.remove("hidden");w.document.querySelector("#modal-box").innerHTML=html;},
    closeModal:()=>w.document.querySelector("#modal-mask").classList.add("hidden"),
    nav:page=>{w.document.body.dataset.page=page;calls.push(["page",page]);},
    openGameMarket:shop=>{calls.push(["shop",shop]);w.document.body.dataset.page="page-shop";},
    openVoyage:(port,id)=>calls.push(["voyage",port,id]),pickChapter:id=>calls.push(["chapter",id]),
    selectDrawPool:id=>calls.push(["pool",id]),toast:()=>{},renderTopbar:()=>{},cultivationRules:()=>({artifacts:{}})});
  w.eval(read("js/workshop.js") + ";window.navigationWorkshop={get:()=>workshopView,set:value=>{workshopView=value;}};");
  return {w,doc:w.document,calls};
}
test("material shortage chooser uses current configured sources and clicking a shop opens that shop",t=>{
  const {w,doc,calls}=fixture(t);
  doc.querySelector("#modal-box").innerHTML=w.cultivationCostSources({effort_stone:1,effort_advanced:1,gold:0});
  doc.querySelector('[data-material-source="effort_stone"]').click();
  assert.equal(doc.querySelectorAll("[data-material-destination]").length,2);
  assert.match(doc.querySelector("#modal-box").textContent,/普通努力值/);
  doc.querySelector('[data-material-destination="shop:arena"]').click();
  assert.deepEqual(calls,[["shop","arena"]]);
  assert.equal(w.SAVE.mats.effort_stone,undefined);
  w.openMaterialSources("effort_advanced");
  assert.ok(doc.querySelector('[data-material-destination="mode:rift"]'));
  assert.equal(doc.querySelector('[data-material-destination="mode:campaign"]'),null);
});
test("one material destination navigates directly and unknown destinations cannot redirect",t=>{
  const {w,calls}=fixture(t);
  w.Store.profile.training.drops={};
  w.openMaterialSources("effort_stone");
  assert.deepEqual(calls,[["shop","arena"]]);
  w.followMaterialSource("effort_stone","page:made-up"); assert.equal(calls.length,1);
  w.SAVE.mats.effort_stone=3;
  assert.equal(w.cultivationCostSources({effort_stone:2}),"");
});
test("resource route opens the exact stage and return restores the selected cultivation tab",t=>{
  const {w,doc,calls}=fixture(t);
  w.Store.profile.voyage={resources:["res_ore"],stages:{res_ore:{name:"矿井",prize:[{item:"voyage_material",amount:7}]}}};
  w.openMaterialSources("voyage_material");
  assert.deepEqual(calls,[["voyage","resources","res_ore"]]);
  const view={id:"c01",tab:"gems",slot:4};
  w.currentWorkshop=()=>view;
  doc.querySelector("#modal-mask").classList.remove("hidden");
  doc.querySelector("#modal-box").innerHTML='<div class="hero-workshop"></div>';
  w.paintWorkshop=()=>calls.push(["return",w.currentWorkshop().tab,w.currentWorkshop().slot]);
  w.openMaterialSources("effort_stone");
  [...doc.querySelectorAll("button")].find(button=>button.textContent==="返回培养").click();
  assert.deepEqual(calls.at(-1),["return","gems",4]);
});
test("global tree starts collapsed, expands by keyboard-capable summaries and closes on destination",t=>{
  const {w,doc,calls}=fixture(t);
  w.syncSiteAccount=()=>{};w.doGacha=()=>{};w.BAT=null;
  w.eval(read("js/main.js").replace(/boot\(\);\s*$/,""));
  w.Store.ready=()=>true;
  assert.equal(doc.querySelectorAll("#game-directory details[open]").length,0);
  doc.querySelector("#directory-toggle").click();
  assert.equal(doc.querySelector("#game-directory").hidden,false);
  const first=doc.querySelector("#game-directory summary");first.click();
  assert.equal(first.parentElement.open,true);
  doc.querySelector('#game-directory [data-nav="page-cases"]').click();
  assert.deepEqual(calls.at(-1),["page","page-cases"]);
  w.closeGameDirectory(); assert.equal(doc.querySelector("#game-directory").hidden,true);
  w.toggleGameDirectory(); assert.equal(doc.querySelectorAll("#game-directory details[open]").length,0);
  doc.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
  assert.equal(doc.activeElement.id,"directory-toggle");
});
test("investigation lives outside cultivation and can submit an independent case without any card",async t=>{
  const {w,doc,calls}=fixture(t), rules=JSON.parse(read("backend/model/gacha_cases.json"));
  w.Store.profile.cases=rules;w.SAVE.girls={};w.SAVE.squad=[];
  w.SAVE.casebook={date:"2026-11-29",opened:[],awarded:0,evidence:{},endings:{}};
  w.Store.mutate=async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  w.eval(read("js/cases.js"));doc.body.dataset.page="page-cases";w.renderCases();
  assert.equal(w.workshopTabKeys().includes("cases"),false);
  assert.equal(doc.querySelector("[data-case-leader]").disabled,true);
  doc.querySelector('[data-case-open="silent_bell"]').click();await Promise.resolve();
  assert.deepEqual(calls,[["case_open",{item_id:"silent_bell"}]]);
  assert.equal(w.SAVE.casebook.opened.length,0);
});

test("contract marks read the progression balance and experience drops are navigable",t=>{
  const {w,doc,calls}=fixture(t);
  w.SAVE.progression={marks:7};w.Store.profile.progression={};
  assert.equal(w.cultivationCostSources({contract_mark:5}),"");
  doc.querySelector("#modal-box").innerHTML=w.cultivationCostSources({contract_mark:10});
  doc.querySelector('[data-material-source="contract_mark"]').click();
  assert.deepEqual(calls.at(-1),["page","page-growth"]);
  w.Store.profile.training.experience={drops:{rift:{expedition_atlas:1}}};
  w.openMaterialSources("expedition_atlas");
  assert.deepEqual(calls.slice(-2),[["page","page-stage"],["chapter",4]]);
});
test("opening a source closes the native experience dialog before showing the chooser",t=>{
  const {w,doc}=fixture(t), dialog=doc.createElement("dialog");
  dialog.dataset.upgradePicker="c01";dialog.setAttribute("open","");doc.body.append(dialog);
  let closed=false;dialog.close=()=>{closed=true;};
  w.openMaterialSources("effort_stone");
  assert.equal(closed,true);assert.equal(doc.querySelector("dialog[data-upgrade-picker]"),null);
  assert.equal(doc.querySelectorAll("[data-material-destination]").length,2);
});

test("material links select a later campaign chapter and nightmare rift before opening the exact fight",t=>{
  const {w,calls}=fixture(t), voyage={epoch:1,chapter:0,mode:"hard",rift:0};
  w.STAGES=[{id:"s_boss",name:"后章首领",hasBoss:true},{id:"rift_n",name:"噩梦门",hasBoss:true}];
  w.CHAPTERS=[{stages:[]},{stages:[]},{stages:[]},{stages:[]},{stages:["rift_a"]},{stages:["rift_n"]}];
  w.Store.profile.voyage={resources:[],chapters:[{routes:{story:["first"]}},{routes:{story:["s_boss"]}}]};
  w.voyageSession=()=>voyage;
  w.followMaterialSource("weapon_core","stage:s_boss");
  assert.equal(voyage.chapter,1);assert.equal(voyage.mode,"story");assert.deepEqual(calls.at(-1),["voyage","story","s_boss"]);
  w.followMaterialSource("weapon_core","stage:rift_n");
  assert.equal(voyage.rift,1);assert.deepEqual(calls.at(-1),["voyage","rifts","rift_n"]);
});

test("compact portrait switcher lists owned heroes and preserves the selected training panel",t=>{
  const {w,doc,calls}=fixture(t);
  w.GIRLS=[{id:"c01",name:"先行者",rarity:"SR",img:"first.webp"},{id:"c02",name:"守望者",rarity:"SSR",img:"second.webp"},{id:"c03",name:"未拥有",rarity:"SSR",img:"third.webp"}];
  w.SAVE.girls={c01:{star:2,level:15},c02:{star:5,level:22},c03:{star:0,shards:4}};
  const initial={epoch:1,id:"c01",tab:"training",trainingPanel:"skills",effortMaterial:"effort_advanced"};
  w.navigationWorkshop.set(initial);
  w.paintWorkshop=()=>calls.push(["paint",w.navigationWorkshop.get().id]);
  doc.querySelector("#modal-box").innerHTML=w.workshopHeader(initial,w.GIRLS[0],w.SAVE.girls.c01);
  assert.equal(doc.querySelectorAll(".ws-head select").length,0);
  assert.equal(doc.querySelectorAll("[data-workshop-hero]").length,2);
  assert.equal(doc.querySelector(".ws-character-picker").open,false);
  doc.querySelector('[data-workshop-hero="c02"]').click();
  assert.equal(w.navigationWorkshop.get().id,"c02");assert.equal(w.navigationWorkshop.get().trainingPanel,"skills");
  assert.equal(w.navigationWorkshop.get().effortMaterial,"effort_advanced");
  w.cycleWorkshopHero(1);assert.equal(w.navigationWorkshop.get().id,"c01");
  w.switchWorkshopHero("c03");assert.equal(w.navigationWorkshop.get().id,"c01");
  assert.deepEqual(calls,[["paint","c02"],["paint","c01"]]);
});
