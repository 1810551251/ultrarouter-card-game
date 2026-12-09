const test=require('node:test'),assert=require('node:assert/strict');
const {selectTests}=require('../scripts/test-ui.cjs');
test('documentation changes select no UI tests and tower changes select only tower UI',()=>{
 assert.deepEqual(selectTests(['docs/pr-bag-cultivation-tower-ui/README.md']),[]);
 assert.deepEqual(selectTests(['frontend/js/features/activities/tower.js']),['tests/tower-check.js']);
});
test('bag and cultivation changes include their interactions without unrelated modules',()=>{
 const bag=selectTests(['frontend/js/features/collection/bag-reference.js']);
 assert.ok(bag.includes('tests/bag-reference-check.js'));
 assert.ok(!bag.some(p=>/guild|battle|tower/.test(p)));
 const cultivation=selectTests(['frontend/js/features/progression/workshop.js']);
 assert.ok(cultivation.includes('tests/formation-cultivation-reference-check.js'));
 assert.ok(!cultivation.some(p=>/guild|battle|tower/.test(p)));
});
test('combat suites are excluded even when explicitly changed or all UI is requested',()=>{
 assert.deepEqual(selectTests(['tests/battle-motion-check.js','frontend/js/features/battle/battle.js','tests/tower-runtime-check.js']),[]);
 assert.ok(selectTests([],true).length>10);
 assert.ok(!selectTests([],true).some(p=>/battle-|tower-runtime|counterplay|economy|server-(?:ui|authority)/.test(p)));
});
test('manual all UI planning works in a CI container without git',()=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path');
 const result=JSON.parse(execFileSync(process.execPath,[path.resolve(__dirname,'../scripts/test-ui.cjs'),'--all','--list'],{encoding:'utf8',env:{...process.env,PATH:''}}));
 assert.equal(result.mode,'all-ui');assert.ok(result.tests.length>10);assert.equal(result.combat,false);
});
test('fixed dungeon drops select dungeon and codex checks without combat',()=>{
 assert.deepEqual(selectTests(['backend/model/catalogs/gacha_voyage_shards.json']),['tests/codex-check.js','tests/voyage-check.js','tests/voyage-shards-check.js']);
});
