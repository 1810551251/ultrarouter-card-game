const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const ROOT=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(ROOT,file),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const profile=Object.fromEntries(['items','cultivation','equipment','training','artifact_grades','gems','chips_v4','curios','carry','market','cases'].map(name=>[name,JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`))]));
const chests=Object.entries(profile.items.items).filter(([,item])=>item.choice_chest && ['gems','chips','curios'].includes(item.choice_chest.kind));
function fixture(t) {
  // outside-only jsdom never requests, opens or decodes image resources.
  const dom=new JSDOM(read('index.html'),{url:'https://game.test/gacha/',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[],pending=[],messages=[];
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(f=>!f.endsWith('/main.js')).map(read).join('\n;\n')+`
    requireGame=()=>Store.ready();renderTopbar=()=>{};
    window.chestTest={Store,openChoiceChest,confirmChoiceChest,renderBag,closeModal,choiceChestSpec,choiceChestOption,setSave(value){SAVE=value},get save(){return SAVE}};`);
  const a=w.chestTest;a.Store.profile=plain(profile);a.Store.ready=()=>true;a.Store.sessionEpoch=1;
  const save={gold:10000,stamina:20,token:50,girls:{c01:{star:2,shards:0}},squad:['c01'],mats:Object.fromEntries(chests.map(([id])=>[id,2])),gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},sigils:{},casebook:{evidence:{}},progression:{days:[],weeks:[],permits:0,marks:0}};
  a.setSave(save);a.Store.mutate=(action,fields)=>{calls.push([action,plain(fields)]);return new Promise(resolve=>pending.push(resolve));};
  w.toast=message=>messages.push(message);d.body.dataset.page='page-bag';a.renderBag();
  return {a,w,d,calls,pending,messages,save};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('all-card chest includes released partners across prefixes and rarities',t=>{
  const {a}=fixture(t),catalog=JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));
  assert.deepEqual(plain(a.choiceChestSpec('all_card_choice_chest').choices),catalog.GIRLS.map(g=>g.id));
});

for (const [chest,card,name] of [['ssr_choice_chest','c16','织星'],['sr_choice_chest','c24','雨棠'],['s_choice_chest','xs220','陶投子']]) {
  test(`${chest} previews and grants one ${name} shard`, async t=>{
    const {a,d,save,calls,pending}=fixture(t);
    save.mats[chest]=2;
    if (card==='c16') save.girls[card]={star:3,level:1,shards:7,copies:2};
    assert.deepEqual(plain(a.choiceChestSpec(chest).choices),[card]);
    a.renderBag();
    d.querySelector(`[data-bag-item="${chest}"]`).click();
    assert.ok(d.querySelector('#item-detail').textContent.includes(name+'碎片'));
    d.querySelector(`[data-choice-chest-open="${chest}"]`).click();
    assert.ok(d.querySelector('.choice-chest-intro img').getAttribute('src').endsWith(chest+'.webp'));
    assert.equal(d.querySelector('[data-choice-chest-search], [data-choice-chest-option], [data-choice-chest-quantity]'),null);
    const reward=name+'碎片 ×1';
    assert.equal(d.querySelector('.choice-chest-loot .item-token').getAttribute('aria-label'),reward);
    const before=plain(save),request=a.confirmChoiceChest();
    a.confirmChoiceChest();
    assert.deepEqual(calls,[['choice_chest_open',{item_id:chest,choice:card}]]);
    assert.deepEqual(plain(save),before);
    pending.shift()({results:[{girl_id:card,is_new:false,dup:false,shards:1}],drops:[reward]});
    await request;
    const tokens=d.querySelectorAll('.choice-chest-result .item-token');
    assert.equal(tokens.length,1);
    assert.equal(tokens[0].getAttribute('aria-label'),reward);
  });
}

test('cultivation choices expose all configured materials and batch only server-authorized quantities',async t=>{
  const {a,d,w,save,calls,pending}=fixture(t);save.mats.cultivation_choice_chest=50;
  a.openChoiceChest('cultivation_choice_chest');
  const choices=profile.items.items.cultivation_choice_chest.choice_chest.choices;
  assert.equal(d.querySelectorAll('[data-choice-chest-option]').length,choices.length);
  for(const id of ['marks','mat_ssr','break_red_core','iv_solvent','effort_advanced','astral_treatise','chip_core_origin','curio_xp_3','ember']) assert.ok(choices.includes(id),id);
  assert.ok(!choices.includes('cultivation_choice_chest'));assert.ok(!choices.includes('ssr_choice_chest'));
  const search=d.querySelector('[data-choice-chest-search]');search.value='forge_ore';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(d.querySelectorAll('[data-choice-chest-option]:not([hidden])').length,1);
  d.querySelector('[data-choice-chest-option="forge_ore"]').click();
  let amount=d.querySelector('[data-choice-chest-quantity]');amount.value='51';amount.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(d.querySelector('[data-choice-chest-quantity]').value,'1');
  amount=d.querySelector('[data-choice-chest-quantity]');amount.value='50';amount.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match(d.querySelector('[data-choice-chest-confirm]').textContent,/50/);
  const before=plain(save), request=a.confirmChoiceChest();a.confirmChoiceChest();
  assert.deepEqual(calls,[['choice_chest_open',{item_id:'cultivation_choice_chest',choice:'forge_ore',count:50}]]);
  assert.deepEqual(plain(save),before);assert.equal(d.querySelector('[data-choice-chest-quantity]').disabled,true);
  pending.shift()(null);await request;assert.equal(d.querySelector('[data-choice-chest-quantity]').disabled,false);
});

test('all 20 equipment chests have valid choices, matching atlas cells and only authorized grants',()=>{
  const expected={gems:['purple','gold','orange','red','stellar'],chips:['gold','orange','red','stellar','galaxy','apocalypse','chaos','origin','purple'],curios:['orange','red','stellar','galaxy','apocalypse','purple']};
  assert.equal(chests.length,20);
  const manifest=JSON.parse(read('assets/ui/items/manifest.json'));
  for(const [kind,qualities] of Object.entries(expected))assert.deepEqual(chests.filter(([,v])=>v.choice_chest.kind===kind).map(([,v])=>v.quality),qualities);
  for(const [i,[id,item]] of chests.entries()) {
    const rulesName={gems:'gems',chips:'chips_v4',curios:'curios'}[item.choice_chest.kind];
    const qualityName=profile[rulesName].qualities.find(q=>q.id===item.quality).name;
    assert.equal(item.name,qualityName+{gems:'宝石',chips:'芯片',curios:'奇物'}[item.choice_chest.kind]+'自选宝箱');
    assert.equal(item.choice_chest.minimum_quality,undefined,id);
    assert.match(item.use,/自选1件/);assert.match(item.effect,/奖励品质固定/);
    assert.equal([item.name,item.use,item.effect].some(text=>text.includes('?')),false,id+' corrupted Chinese text');
    assert.deepEqual(manifest.sprites[id],i < 18 ? {sheet:'choice-chests',cell:i} : {sheet:'standalone',cell:i-12});
    assert.ok(item.choice_chest.choices.length>0);
    const rules=profile[{gems:'gems',chips:'chips_v4',curios:'curios'}[item.choice_chest.kind]];
    for(const choice of item.choice_chest.choices)assert.ok((rules.families||rules.templates)[choice]);
    for(const file of fs.readdirSync(path.join(ROOT,'backend/model/catalogs')).filter(f=>f.endsWith('.json')&&!['gacha_items.json','gacha_mail.json','gacha_limited_codes.json'].includes(f))){
      const allowed=file==='gacha_almanac.json' && /_(purple|red|stellar|origin|apocalypse)$/.test(id) && !['chip_choice_chest_stellar','chip_choice_chest_apocalypse','curio_choice_chest_stellar'].includes(id)
        || file==='gacha_tower.json'&&['curio_choice_chest_orange','curio_choice_chest_red'].includes(id)
        || file==='gacha_seven_day.json'&&['gem_choice_chest_purple','gem_choice_chest_gold','gem_choice_chest_red','chip_choice_chest_purple','chip_choice_chest_gold','chip_choice_chest_red','curio_choice_chest_purple','curio_choice_chest_orange','curio_choice_chest_red'].includes(id);
      assert.equal(read('backend/model/catalogs/'+file).includes(id),allowed,`${id} unexpected acquisition source in ${file}`);
    }
  }
  assert.deepEqual(profile.items.items.curio_choice_chest_apocalypse.choice_chest.choices,Object.entries(profile.curios.templates).filter(([,v])=>!v.annex).map(([id])=>id).sort());
});

test('equipment chest previews show the actual reward grade for each chosen family',t=>{
  const {a,d,save}=fixture(t),before=plain(save);
  assert.equal(d.querySelectorAll('[data-bag-item] .item-choice-chest-symbol').length,18);
  for(const [id,item] of chests) {
    a.openChoiceChest(id);
    assert.equal(d.querySelector('[data-choice-chest-confirm]').disabled,true);
    const options=[...d.querySelectorAll('[data-choice-chest-option]')];assert.equal(options.length,item.choice_chest.choices.length);
    const qualityName=a.choiceChestSpec(id).rules.qualities.find(q=>q.id===item.quality).name;
    assert.ok(d.querySelector('.choice-chest-intro').textContent.includes(qualityName+'品质'),id);
    for (const option of options) {
      assert.equal(option.querySelector('.item-icon').dataset.itemQuality,item.quality,id+' '+option.dataset.choiceChestOption);
    }
    options[0].click();assert.equal(d.querySelector('[data-choice-chest-confirm]').disabled,false);
  }
  assert.deepEqual(plain(save),before);
});

test('opening sends one server intent; repeated clicks and client inventory mutation are suppressed',async t=>{
  const {a,d,save,calls,pending}=fixture(t),id='gem_choice_chest_purple',before=plain(save);
  a.openChoiceChest(id);d.querySelector('[data-choice-chest-option="ruby"]').click();
  const request=a.confirmChoiceChest();a.confirmChoiceChest();
  assert.deepEqual(calls,[['choice_chest_open',{item_id:id,choice:'ruby'}]]);
  assert.deepEqual(plain(save),before);assert.equal(d.querySelector('[data-choice-chest-confirm]').disabled,true);
  pending.shift()(null);await request;
  assert.equal(d.querySelector('[data-choice-chest-confirm]').disabled,false);assert.deepEqual(plain(save),before);
});

test('chip self-choice includes its selected slot and invalid slot changes are ignored',async t=>{
  const {a,d,w,calls,pending}=fixture(t),id='chip_choice_chest_origin';a.openChoiceChest(id);
  let select=d.querySelector('[data-choice-chest-slot]');select.value='6';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.ok([...d.querySelectorAll('.choice-chest-options .item-icon')].every(el=>el.dataset.itemId.split(':')[3]==='6'));
  select=d.querySelector('[data-choice-chest-slot]');select.value='99';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  d.querySelector('[data-choice-chest-option="quantum"]').click();
  assert.match(d.querySelector('.choice-chest-footer').textContent,/太初/);
  const request=a.confirmChoiceChest();assert.deepEqual(calls,[['choice_chest_open',{item_id:id,choice:'quantum',count:6}]]);
  pending.shift()(null);await request;
});

test('closed dialogs and account changes cannot be reopened by a delayed reward response',async t=>{
  const {a,d,calls,pending}=fixture(t);a.openChoiceChest('curio_choice_chest_orange');d.querySelector('[data-choice-chest-option]').click();
  const request=a.confirmChoiceChest();a.closeModal();
  pending.shift()({artifact_loot:[],drops:['test']});await request;
  assert.equal(calls.length,1);assert.equal(d.querySelector('.choice-chest-result'),null);assert.ok(d.querySelector('#modal-mask').classList.contains('hidden'));
  a.openChoiceChest('gem_choice_chest_gold');d.querySelector('[data-choice-chest-option]').click();
  const next=a.confirmChoiceChest();a.Store.sessionEpoch++;
  pending.shift()({artifact_loot:[],drops:['test']});await next;
  assert.equal(d.querySelector('.choice-chest-result'),null);
});

test('missing inventory, forged choices and failed requests grant nothing and release pending controls',async t=>{
  const {a,d,w,save,calls,messages}=fixture(t);save.mats.gem_choice_chest_red=0;a.openChoiceChest('gem_choice_chest_red');
  d.querySelector('[data-choice-chest-option]').click();await a.confirmChoiceChest();assert.equal(calls.length,0);
  a.openChoiceChest('gem_choice_chest_gold');
  const option=d.querySelector('[data-choice-chest-option]');option.dataset.choiceChestOption='ruby:red';option.click();await a.confirmChoiceChest();assert.equal(calls.length,0);
  d.querySelector('[data-choice-chest-option="ruby"]').click();
  a.Store.mutate=async()=>{throw Error('test network failure');};const before=plain(save);await a.confirmChoiceChest();
  assert.deepEqual(plain(save),before);assert.equal(d.querySelector('[data-choice-chest-confirm]').disabled,false);assert.equal(messages.length,1);
});

test('adventure uses its 15 atlas cells and sunlit interface icons',()=>{
  for(const file of ['frontend/js/features/activities/adventure.js']) {
    const source=read(file);assert.match(source,/sunlitIcon/);assert.equal(source.includes('<svg class="ui-icon'),false);
  }
  assert.match(read('frontend/js/features/activities/adventure.js'),/data-island-art="\$\{i\}"/);
  assert.equal(fs.existsSync(path.join(ROOT,'assets/gen/adventure-islands-atlas.webp')),true);
  assert.equal(fs.existsSync(path.join(ROOT,'assets/gen/sunlit-ui-icons-atlas.webp')),true);
  assert.equal(fs.existsSync(path.join(ROOT,'assets/gen/sunlit-buttons-atlas.webp')),true);
});
