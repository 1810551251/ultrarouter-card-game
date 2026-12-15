'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{spawnSync}=require('node:child_process'),{JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8'),catalog=JSON.parse(read('backend/model/catalogs/gacha_migration.json'));
test('19 chapters preserve 152 IDs, six unique monsters, difficulty finales and ranked dual bosses',()=>{
  const ids=new Set();let bosses=0;
  for(const [i,c]of catalog.chapters.entries()){
    assert.equal(c.id,`c${i+5}`);assert.equal(c.level,60+i*5);assert.equal(Object.keys(c.nodes).length,8);
    assert(['daylight','wetland','night','open'].includes(c.environment),c.environment);
    for(const [id,n]of Object.entries(c.nodes)){
      assert(!ids.has(id));ids.add(id);assert.equal(new Set(n.team).size,6);assert(n.description.length>10);
      assert(n.level>=c.level&&n.level<=150);
      for(const m of n.team){assert(catalog.monsters[m]);assert(!['m002','m003','m031','m058'].includes(m),'Do not issue monsters with known native-card bridge gaps');}
      if(n.boss){bosses++;assert.equal(n.team[1],n.boss);assert.equal(n.team[4],n.deputy);assert.notEqual(n.boss,n.deputy);assert(catalog.monsters[n.boss].rank<catalog.monsters[n.deputy].rank);}
    }
    if(i)assert(c.bossRank<catalog.chapters[i-1].bossRank);
  }
  assert.equal(ids.size,152);assert.equal(bosses,57);
});
test('every used portrait and skill sequence resolves without loading any image',()=>{
  const h={};h.window=h;vm.runInNewContext(read('frontend/js/data/monster-sequences.js'),h);
  const used=new Set(catalog.chapters.flatMap(c=>Object.values(c.nodes).flatMap(n=>n.team)));
  for(const id of used){const m=catalog.monsters[id],seq=h.FrostMonsterSequences[id];assert(fs.existsSync(m.portrait),m.portrait);assert(fs.existsSync(seq.file),seq.file);for(const sk of m.skills.filter(s=>['普攻','主动'].includes(s.type))){assert(seq.tracks[sk.id],sk.id);assert(seq.tracks[sk.id].frames>1);}}
  assert(fs.existsSync(catalog.atlas));
  for(const c of catalog.chapters)assert(fs.existsSync(c.image),c.image);
});
test('campaign subprocess produces typed six-unit replay with real monster skill keys (functional smoke, no balance assertions)',()=>{
  const bundle=JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json')),go=read('backend/model/gacha_battle_runtime.go');
  const bootstrap=go.match(/const battleNodeBootstrap\s*=\s*`([^`]+)`/)[1];
  const team=['c01','c02','c03','c04','c05','c06'],node=catalog.chapters[0].nodes.v5n2;
  const unit=(girlId,slot,enemy=false)=>({girlId,slot,level:60,hp:50000,maxHp:50000,atk:1400,spAtk:1300,def:600,spDef:500,spd:100+slot,cr:0,cd:0,ehr:0,res:10,rage:0,shield:0,img:enemy?catalog.monsters[girlId].portrait:'assets/test.webp',monsterId:enemy?girlId:'',boss:enemy&&[1,4].includes(slot),bossRole:enemy?(slot===1?'main':slot===4?'deputy':''):''});
  const request={team,seed:196613,environment:'daylight',starRound:20,equipment:{},nativeUnits:team.map((id,slot)=>({star:8,unit:unit(id,slot)})),enemies:node.team.map((id,slot)=>({star:8,unit:unit(id,slot,true)}))};
  const result=spawnSync(process.execPath,['--v8-pool-size=1','--max-old-space-size=256','-e',bootstrap,'migration'],{input:JSON.stringify({scripts:bundle.scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
  assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);
  assert.equal(report.version,2);assert.equal(report.waves.length,1);assert.equal(report.waves[0].length,6);assert.equal(report.waves[0].filter(u=>u.boss).length,2);assert.equal(report.total_n,6);
  assert(report.events.some(e=>/^m\d+-s\d+$/.test(e.skill_key||'')),'monster abilities were not executed');
  for(const u of [...report.allies,...report.waves[0]])for(const k of ['level','hp','maxHp','atk','spAtk','def','spDef','spd','rage','shield'])assert(Number.isInteger(u[k]),`${u.name}.${k}`);
  for(const e of report.events)for(const hit of e.targets||[])for(const k of ['damage','heal','shield','absorbed','hp_set','rage_delta'])if(hit[k]!==undefined)assert(Number.isInteger(hit[k]),k);
  assert(report.events.some(e=>e.units.some(u=>u.monsterStates?.length)),'monster statuses missing');
});
test('maps, dual portraits, enemy details and frame metadata work with image loading disabled',t=>{
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});t.after(()=>dom.window.close());const w=dom.window;
  for(const f of ['frontend/js/data/migration.js','frontend/js/data/monster-sequences.js','frontend/js/features/voyage/migration-ui.js','frontend/js/features/voyage/voyage-map.js','frontend/js/features/battle/monster-motion.js'])w.eval(read(f));
  const c=catalog.chapters[18],n=c.nodes.v23n2,point={...n,id:'v23n2',mapChapter:c.id,monsterTeam:n.team,mainBoss:n.boss,subBoss:n.deputy};
  const roster=w.MigrationUI.enemies(point);assert.equal(roster.length,6);assert.equal(roster[1].role,'正 Boss');assert.equal(roster[4].role,'副 Boss');
  for(const layout of ['landscape','portrait','compact']){
    const html=w.VoyageMap.render({chapter:{id:c.id,region:22,number:23,name:c.name,migration:c},mode:{id:'nightmare'},layout,stages:[{...point,number:1,hasBoss:true,portrait:roster[1].img,deputyPortrait:roster[4].img}],selectedId:point.id,getGate:()=>({open:true}),getProgress:()=>({stars:0})});
    w.document.querySelector('main').innerHTML=html;assert(w.document.querySelector('.is-migration'));assert.equal(w.document.querySelectorAll('.voyage-node-duo img').length,2);assert.match(w.document.querySelector('.migration-journal').textContent,/百骸迁居录/);
  }
  const sheet=w.MonsterMotion.create(n.boss,n.boss+'-s1');assert(sheet);sheet.draw(900);assert(+sheet.node.dataset.frame>0);const frame=sheet.node.dataset.frame;sheet.draw(900);assert.equal(sheet.node.dataset.frame,frame);sheet.destroy();assert(!sheet.node.isConnected);
});
