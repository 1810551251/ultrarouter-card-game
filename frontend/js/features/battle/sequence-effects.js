(function(root){
  'use strict';
  // The battle clock owns every frame. Supports sheet, keyframes, and native animated GIF overlays.
  let gifNonce=0;
  function begin(state,source,event,recipe,sequence){
    const host=state.scene;
    const canvases=['back','front'].map(layer=>{
      const canvas=document.createElement('canvas');canvas.className='specialist-action-canvas specialist-'+layer;
      canvas.dataset.card=source.girlId;canvas.dataset.variant=event.variant||sequence.variant||'';
      canvas.dataset.sequenceRate=String(sequence.playbackRate||1);canvas.setAttribute('aria-hidden','true');host.append(canvas);return canvas;
    });
    const gifNodes=[];
    let closed=false,gifMounted=false;
    const persistent=source.girlId==='xs078'?host.querySelector('.dream-live-canvas'):source.girlId==='xs082'?host.querySelector('.specialist-live-canvas'):null;
    const oldVisibility=persistent?.style.visibility;
    if(persistent)persistent.style.visibility='hidden';
    const textures=root.FrostDeliveredTextures.create(source.girlId,event.skill_key,event.variant);
    const priorMarks=new Map([...state.allies,...state.enemies].map(u=>[u.uid,(u.formation?.marks||[]).map(m=>JSON.stringify(m))]));
    const priorCopy=JSON.stringify(source.formation?.copy);
    function mountGif(targets,caster,stageBox,scale){
      if(gifMounted||closed)return;
      gifMounted=true;
      const playId=++gifNonce;
      const url=`content/cards/${source.girlId}/${sequence.file}?play=${playId}`;
      const sizeScale=(recipe?.tuning?.scale||1)*(sequence.sizeFactor||1.65);
      const ax=sequence.anchor?.x??.5,ay=sequence.anchor?.y??.72;
      const addNode=(x,y,size)=>{
        const img=document.createElement('img');
        img.className='fx-gif-overlay';
        img.alt='';
        img.setAttribute('aria-hidden','true');
        img.src=url;
        img.style.left=(x*scale)+'px';
        img.style.top=(y*scale)+'px';
        img.style.width=(size*scale)+'px';
        img.style.height=(size*scale)+'px';
        img.style.transform=`translate(${-ax*100}%, ${-ay*100}%)`;
        if(sequence.blend==='screen'||sequence.blend==='lighter')img.style.mixBlendMode='screen';
        host.append(img);
        gifNodes.push(img);
      };
      if(sequence.scope==='flank'&&caster){
        const sign=caster.side==='enemy'?-1:1;
        const x=Math.max(130,Math.min(870,caster.x+sign*150));
        addNode(x,caster.y,280*(recipe?.tuning?.scale||1));
      }else if(sequence.scope==='shared'&&targets.length){
        const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
        const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
        addNode(x,y,Math.min(820,Math.max(380,spread+250))*(recipe?.tuning?.scale||1));
      }else{
        for(const u of targets)addNode(u.x,u.y,Math.min(340,Math.max(220,u.h*sizeScale)));
      }
    }
    function draw(elapsed){
      if(closed)return;
      const stage=host.getBoundingClientRect(),scale=stage.width/1000;
      if(!scale||!stage.height)return;
      const view=u=>{const actor=[...host.querySelectorAll('.bm-swap-actor')].find(n=>n.dataset.sequenceUnit===u.uid)||state.nodes.get(u.uid)?.button.querySelector('.u-body');const box=actor?.getBoundingClientRect();return box?{...u,id:u.uid,x:(box.left+box.width/2-stage.left)/scale,y:(box.bottom-stage.top)/scale,h:box.height/scale}:null;};
      const units=[...state.allies,...state.enemies].map(view).filter(Boolean),caster=units.find(u=>u.uid===source.uid);
      if(!caster)return;
      const targets=(event.targets||[]).filter(t=>!t.blocked).map(t=>units.find(u=>u.uid===t.uid)).filter(Boolean);
      const base=root.FrostCardDesigns?.[source.girlId]?.profiles?.[event.skill_key]||{};
      const profile={...base,...base.variants?.[event.variant]};
      const card=source.girl;
      const skill=root.FrostFxSkills?.list(card)?.find(s=>s.key===event.skill_key);
      const outcome=event.units?.find(u=>u.uid===source.uid)?.formation;
      const exchange=outcome?.exchange;
      const registeredExchange=source.girlId==='xs270'&&event.skill_key==='skill'&&Number.isFinite(exchange)&&exchange===event.round;
      const friendly=registeredExchange||/己方|友方|全队|自身|队友/.test(skill?.target||'')||['self','ally','team'].includes(profile.targetMode);
      if(!targets.length&&!(event.targets||[]).length&&event.skill&&!event.skipped&&!event.waited){
        for(const registration of event.fxRegistrations||[]){
          const unit=units.find(u=>u.uid===registration.uid);
          if(unit&&unit.alive!==false&&!targets.includes(unit))targets.push(unit);
        }
        for(const after of event.units||[]){
          const unit=units.find(u=>u.uid===after.uid);
          if(!unit||unit.alive===false)continue;
          const before=priorMarks.get(unit.uid)||[];
          if(!targets.includes(unit)&&after.formation?.marks?.some(m=>m.owner===source.uid&&m.born===event.round&&!before.includes(JSON.stringify(m))))targets.push(unit);
        }
        const registered=Number.isFinite(outcome?.setupUntil)&&outcome.setupUntil>=event.round;
        const copied=outcome?.copy&&JSON.stringify(outcome.copy)!==priorCopy;
        const beat=outcome?.beat&&outcome.beat.round===event.round;
        const bet=outcome?.bet&&outcome.bet.round===event.round;
        if(!targets.length&&source.girlId==='xs219'&&event.skill_key==='skill'&&outcome?.castRound===event.round){
          const aimed=units.find(u=>u.uid===outcome.aim&&u.alive!==false);if(aimed)targets.push(aimed);
        }
        if(!targets.length&&(friendly||registered||copied||beat||bet))targets.push(caster);
      }
      const isGif=sequence.mode==='gif';
      if(isGif&&elapsed>0&&elapsed<sequence.baseDuration&&targets.length)mountGif(targets,caster,stage,scale);
      if(isGif&&gifNodes.length){
        const vis=elapsed>0&&elapsed<sequence.baseDuration;
        for(const node of gifNodes)node.style.opacity=vis?'1':'0';
      }
      textures.beginFrame();
      for(const [i,canvas]of canvases.entries()){
        const dpr=Math.min(2,root.devicePixelRatio||1),w=Math.round(stage.width*dpr),h=Math.round(stage.height*dpr);
        if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
        const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.setTransform(dpr*scale,0,0,dpr*scale,0,0);
        root.FrostSequenceEffects.draw(ctx,{cardId:source.girlId,skillKey:event.skill_key,variant:event.variant,elapsed,duration:sequence.baseDuration,textures,
          scene:{caster,targets},worldWidth:1000,layer:i?'front':'back',scale:recipe?.tuning.scale||1,actual:true,gifDomHandled:isGif&&gifMounted});
      }
      const stats=textures.stats();
      for(const canvas of canvases){canvas.dataset.elapsed=String(Math.round(elapsed));canvas.dataset.textures=stats.drawnTextures.join(',');canvas.dataset.sequenceFrame=stats.sequenceFrame==null?'':String(stats.sequenceFrame);canvas.dataset.targets=targets.map(u=>u.uid).join(',');}
    }
    return {
      draw,
      ready:()=>textures.stats().texturesReady,
      loaded:()=>textures.stats().sequenceReady,
      stats:()=>textures.stats(),
      destroy(){
        if(closed)return;
        closed=true;
        textures.destroy();
        canvases.forEach(c=>c.remove());
        gifNodes.forEach(n=>n.remove());
        if(persistent)persistent.style.visibility=oldVisibility;
        state.dreamEffects?.draw();
        state.specialistEffects?.draw();
      }
    };
  }
  root.FrostSequenceBattle=Object.freeze({begin});
})(window);
