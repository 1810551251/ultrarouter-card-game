(function(root){
  'use strict';
  function mount(state){
    if(![...state.allies,...state.enemies].some(unit=>unit.girlId==='xs078'))return null;
    const canvas=document.createElement('canvas');canvas.className='dream-live-canvas';canvas.setAttribute('aria-hidden','true');state.scene.append(canvas);
    const ctx=canvas.getContext('2d'),pools=new Map();let gone=false,action=false;
    const poolsFor=(key,variant)=>{
      const id=key+'/'+variant;
      if(!pools.has(id))pools.set(id,root.FrostDreamTextures.create('xs078',key,variant,()=>{if(!gone)draw();}));
      return pools.get(id);
    };
    poolsFor('skill','hunt');poolsFor('skill','fear');
    function geometry(){
      const r=state.scene.getBoundingClientRect(),scale=r.width/1000||1;
      const unitView=unit=>{const rect=state.nodes.get(unit.uid)?.button.querySelector('.u-body').getBoundingClientRect();return rect?{...unit,x:(rect.left+rect.width/2-r.left)/scale,y:(rect.bottom-r.top)/scale,h:rect.height/scale}:null;};
      return {r,scale,unitView,height:r.height/scale};
    }
    const flank=(index,height,side='ally')=>({x:side==='ally'?330+index*145:670-index*145,y:Math.min(height-45,height*.89)});
    function frame(source,event,time){
      const {unitView,height}=geometry(),caster=unitView(source);if(!caster)return null;
      const enemies=(source.side==='ally'?state.enemies:state.allies).map(unitView).filter(Boolean);
      const targets=(event.targets||[]).map(hit=>{const unit=enemies.find(unit=>unit.uid===hit.uid);return unit?{...unit,blocked:hit.blocked}:null;}).filter(Boolean);
      const key=event.skill_key||'skill',variant=event.variant||'hunt';
      const authored=root.FrostCardDesigns.xs078.profiles[key],profile={...authored,...authored.variants[variant]};
      const list=event.consumedNightmares?.length?event.consumedNightmares:source.nightmares||[];
      const index=event.nightmare?.flankSlot??0;
      return {cardId:'xs078',skillKey:key,variant,elapsed:time,duration:profile.durationMs,profile,
        scene:{caster,enemies,targets,allies:(source.side==='ally'?state.allies:state.enemies).map(unitView).filter(Boolean)},source:{x:caster.x+15,y:caster.y-caster.h*.62},
        worldWidth:1000,motionScale:1,intensity:1,flash:.2,beastLoc:flank(index,height,source.side),
        beastRounds:event.nightmare?Math.max(0,event.nightmare.expiresRound-state.round+1):2,
        liveSummons:list.map((beast,i)=>({...beast,loc:flank(beast.flankSlot??i,height,source.side)})),
        blocked:event.targets?.length>0&&event.targets.every(hit=>hit.blocked),cutinEnabled:false,textures:poolsFor(key,variant)};
    }
    function setup(target){
      const {r,scale}=geometry(),dpr=Math.min(2,root.devicePixelRatio||1);
      if(!r.width||!r.height)return null;
      const width=Math.round(r.width*dpr),height=Math.round(r.height*dpr);
      if(target.width!==width)target.width=width;if(target.height!==height)target.height=height;
      const c=target.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,width,height);c.setTransform(dpr*scale,0,0,dpr*scale,0,0);return c;
    }
    function draw(){
      if(gone)return;
      const c=setup(canvas);if(!c)return;
      canvas.hidden=action;
      for(const owner of [...state.allies,...state.enemies].filter(unit=>unit.girlId==='xs078'&&unit.alive))for(const beast of owner.nightmares||[]){
        const f=frame(owner,{skill_key:'skill',variant:beast.form,nightmare:beast,targets:[{uid:beast.target}]},2600);
        if(!f?.scene.targets.length)continue;
        f.liveIdle=true;f.textures.beginFrame();root.FrostDreamMotifs.draw(c,{...f,layer:'back'});root.FrostDreamMotifs.draw(c,{...f,layer:'front'});
      }
      canvas.dataset.nightmares=String([...state.allies,...state.enemies].reduce((sum,unit)=>sum+(unit.nightmares?.length||0),0));
    }
    const observer=root.ResizeObserver?new ResizeObserver(draw):null;observer?.observe(state.scene);
    function begin(source,event,recipe){
      action=true;canvas.hidden=true;
      const overlay=document.createElement('canvas');overlay.className='dream-action-canvas';overlay.dataset.variant=event.variant;state.scene.append(overlay);
      let time=0,closed=false;const pool=poolsFor(event.skill_key,event.variant);
      const paint=ms=>{if(closed||gone)return;time=ms;const c=setup(overlay),f=frame(source,event,time);if(!c||!f)return;
        if(event.skill_key==='skill')for(const beast of source.nightmares||[]){
          if(beast.id===event.nightmare?.id)continue;
          const idle=frame(source,{kind:'summon',skill_key:'skill',variant:beast.form,nightmare:beast,targets:[{uid:beast.target}]},time);
          if(!idle?.scene.targets.length)continue;
          idle.liveIdle=true;idle.textures.beginFrame();root.FrostDreamMotifs.draw(c,{...idle,layer:'back'});root.FrostDreamMotifs.draw(c,{...idle,layer:'front'});
        }
        pool.beginFrame();f.cutinEnabled=!!recipe?.tuning.cutin;f.flash=recipe?.tuning.flash??.2;
        root.FrostDreamMotifs.draw(c,{...f,layer:'back'});root.FrostDreamMotifs.draw(c,{...f,layer:'front'});
        overlay.dataset.elapsed=String(Math.round(ms));overlay.dataset.textures=pool.stats().drawnTextures.join(',');
      };
      return {draw:paint,ready:()=>pool.stats().texturesReady,destroy(){if(closed)return;closed=true;overlay.remove();action=false;draw();}};
    }
    return {draw,begin,destroy(){gone=true;observer?.disconnect();canvas.remove();for(const pool of pools.values())pool.destroy();}};
  }
  root.FrostDreamBattle=Object.freeze({mount});
})(window);
