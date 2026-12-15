(function(root){
  'use strict';
  function mount(state){
    if(![...state.allies,...state.enemies].some(u=>u.card?.combatProfile==='specialist'||u.girl?.combatProfile==='specialist'))return null;
    const live=document.createElement('canvas');live.className='specialist-live-canvas';live.setAttribute('aria-hidden','true');state.scene.append(live);
    const pools=new Map();let dead=false,acting=null;
    function pool(id,key,variant){const token=id+'/'+key+'/'+variant;if(!pools.has(token))pools.set(token,root.FrostDeliveredTextures.create(id,key,variant,()=>{if(!dead)draw();}));return pools.get(token);}
    function geometry(){const r=state.scene.getBoundingClientRect(),scale=r.width/1000||1;const unitView=u=>{const rect=state.nodes.get(u.uid)?.button.querySelector('.u-body')?.getBoundingClientRect();return rect?{...u,id:u.uid,x:(rect.left+rect.width/2-r.left)/scale,y:(rect.bottom-r.top)/scale,h:rect.height/scale}:null;};return {r,scale,unitView,height:r.height/scale};}
    function setup(canvas){const {r,scale}=geometry();if(!r.width||!r.height)return null;const dpr=Math.min(2,root.devicePixelRatio||1),w=Math.round(r.width*dpr),h=Math.round(r.height*dpr);if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.setTransform(dpr*scale,0,0,dpr*scale,0,0);return ctx;}
    const flank=(slot,height,side='ally')=>({x:side==='ally'?330+slot*145:670-slot*145,y:Math.min(height-45,height*.89)-40});
    function draw(){if(dead)return;const ctx=setup(live);if(!ctx)return;const {unitView,height}=geometry();
      for(const owner of [...state.allies,...state.enemies].filter(u=>u.alive)){
        if(owner.s?.orb&&acting!==owner.uid){const orb=owner.s.orb,p=flank(orb.flankSlot,height,owner.side),textures=pool(owner.girlId,'skill','create');textures.beginFrame();root.FrostElevenMotifs.drawOrb(ctx,textures,p.x,p.y,34,0,Math.min(1,orb.record/Math.max(1,(owner.spAtk>0?owner.spAtk:owner.atk??0)*2)));}
        if(owner.s?.link){const a=unitView(owner),b=unitView([...state.allies,...state.enemies].find(u=>u.uid===owner.s.link.target)||{});if(a&&b){ctx.strokeStyle='#83bdce';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(a.x,a.y-a.h*.5);ctx.quadraticCurveTo((a.x+b.x)/2,Math.max(a.y,b.y)+25,b.x,b.y-b.h*.5);ctx.stroke();}}
      }
      live.dataset.orbs=String([...state.allies,...state.enemies].filter(u=>u.s?.orb).length);
    }
    function begin(source,event,recipe){
      const back=document.createElement('canvas'),front=document.createElement('canvas');back.className='specialist-action-canvas specialist-back';front.className='specialist-action-canvas specialist-front';
      for(const canvas of [back,front]){canvas.dataset.card=source.girlId;canvas.dataset.variant=event.variant||'';canvas.setAttribute('aria-hidden','true');state.scene.append(canvas);}
      acting=source.uid;draw();const texture=pool(source.girlId,event.skill_key,event.variant||'');let closed=false;
      const authored=root.FrostCardDesigns[source.girlId].profiles[event.skill_key],profile={...authored,...authored.variants?.[event.variant]};
      function paint(time){if(closed||dead)return;const b=setup(back),c=setup(front),{unitView,height}=geometry(),caster=unitView(source);if(!b||!c||!caster)return;
        const units=[...state.allies,...state.enemies].map(unitView).filter(Boolean),lookup=id=>units.find(u=>u.uid===id),hits=event.targets||[];
        const offensive=hits.filter(h=>lookup(h.uid)?.side!==source.side&&!h.blocked),support=hits.filter(h=>lookup(h.uid)?.side===source.side);
        let targets=(offensive.length?offensive:support).map(h=>lookup(h.uid)).filter(Boolean);
        if(event.variant==='charge')targets=[caster];
        const f={cardId:source.girlId,skillKey:event.skill_key,variant:event.variant,elapsed:time,duration:profile.durationMs,profile,flags:event.fxFlags,outcomes:event.fxOutcomes,marked:event.fxMarked,healTargets:event.fxHeals,
          scene:{caster,allies:(source.side==='ally'?state.allies:state.enemies).map(unitView).filter(Boolean),enemies:(source.side==='ally'?state.enemies:state.allies).map(unitView).filter(Boolean),targets},source:{x:caster.x+15,y:caster.y-caster.h*.62},worldWidth:1000,motionScale:1,intensity:1,flash:recipe?.tuning.flash??.2,textures:texture,
          blocked:hits.length>0&&hits.every(h=>h.blocked),orbLoc:flank(source.s?.orb?.flankSlot??event.units?.find(u=>u.uid===source.uid)?.s?.orb?.flankSlot??0,height,source.side),cutinEnabled:!!recipe?.tuning.cutin,actual:true};
        texture.beginFrame();root.FrostElevenMotifs.draw(b,{...f,layer:'back'});root.FrostElevenMotifs.draw(c,{...f,layer:'front'});
        for(const canvas of [back,front]){const stats=texture.stats();canvas.dataset.elapsed=String(Math.round(time));canvas.dataset.textures=stats.drawnTextures.join(',');canvas.dataset.sequenceFrame=stats.sequenceFrame==null?'':String(stats.sequenceFrame);canvas.dataset.sequenceRate=String(root.FrostSequenceEffects?.get(source.girlId,event.skill_key)?.playbackRate||1);}
      }
      return {draw:paint,ready:()=>texture.stats().texturesReady,destroy(){if(closed)return;closed=true;back.remove();front.remove();acting=null;draw();}};
    }
    const observer=root.ResizeObserver?new ResizeObserver(draw):null;observer?.observe(state.scene);
    return {draw,begin,destroy(){dead=true;observer?.disconnect();live.remove();for(const p of pools.values())p.destroy();}};
  }
  root.FrostSpecialistBattle=Object.freeze({mount});
})(window);
