(function(root){
  'use strict';
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const easeOut=t=>1-Math.pow(1-t,3);
  function catalog(cardId){return (root.FrostElevenAssetPlans?.[cardId]?.images||[]).filter(i=>i.status==='delivered');}
  function create(cardId,skillKey,variant = "",onChange){
    const sequence=root.FrostSequenceEffects?.get(cardId,skillKey,variant);
    if(cardId==='xs078'&&!sequence)return root.FrostDreamTextures.create(cardId,skillKey,variant,onChange);
    const entries=new Map(),drawn=new Set();let destroyed=false,sequenceFrame=null;
    const fallback=cardId==='xs078'?root.FrostDreamTextures.create(cardId,skillKey,variant,onChange):null;
    const assets=skillKey==='normal'||fallback?[]:catalog(cardId); // Old materials remain available on load failure.
    const seqMode=sequence?.mode||'sheet';
    const keyframeSlugs=[];
    if(sequence){
      if(seqMode==='keyframes'&&Array.isArray(sequence.keyframes)){
        sequence.keyframes.forEach((kf,idx)=>{
          const slug=(sequence.slug||'kf')+'#'+(kf.id||idx);
          keyframeSlugs.push(slug);
          assets.push({...kf,slug});
        });
      }else{
        assets.push(sequence);
      }
    }
    for(const item of assets)entries.set(item.slug,{item,image:new root.Image(),state:'pending',timer:null});
    for(const entry of entries.values()){
      const settle=state=>{if(destroyed||entry.state!=='pending')return;entry.state=state;root.clearTimeout(entry.timer);entry.image.onload=entry.image.onerror=null;onChange?.();};
      entry.image.onload=()=>settle(entry.image.naturalWidth?'loaded':'failed');entry.image.onerror=()=>settle('failed');
      entry.timer=root.setTimeout(()=>settle('failed'),12000);entry.image.src=`content/cards/${cardId}/${entry.item.file}`;
    }
    function draw(ctx,slug,x,y,width,height,options={}){
      const entry=entries.get(slug);if(destroyed)return false;if(entry?.state!=='loaded')return fallback?.draw(ctx,slug,x,y,width,height,options)||false;
      if((options.alpha??1)<=0||width<=0||height<=0)return true;
      const {image,item}=entry,[left,top,right,bottom]=item.delivery?.bounds||[0,0,image.naturalWidth,image.naturalHeight];
      const bw=right-left,bh=bottom-top,scale=Math.min(width/Math.max(1,bw),height/Math.max(1,bh));
      const ax=options.anchorX??.5,ay=options.anchorY??.5;
      ctx.save();ctx.translate(x,y);ctx.globalAlpha*=Math.min(1,Math.max(0,options.alpha??1));
      if(options.rotation)ctx.rotate(options.rotation);
      ctx.scale((options.flipX?-1:1)*(options.scaleX??1),options.scaleY??1);
      const dx=options.assetAnchor?-image.naturalWidth*scale*item.anchor.x:-bw*scale*ax-left*scale,dy=options.assetAnchor?-image.naturalHeight*scale*item.anchor.y:-bh*scale*ay-top*scale;
      if(options.reveal!=null){ctx.beginPath();ctx.rect(-bw*scale*ax,-bh*scale*ay,bw*scale*Math.max(0,Math.min(1,options.reveal)),bh*scale);ctx.clip();}
      ctx.drawImage(image,dx,dy,image.naturalWidth*scale,image.naturalHeight*scale);ctx.restore();drawn.add(slug);return true;
    }
    function drawSequence(ctx,elapsed,duration,x,y,size,layer){
      const entry=sequence&&entries.get(sequence.slug);
      if(destroyed||entry?.state!=='loaded')return false;
      const layerPref=sequence.layer==='both'?null:sequence.layer;
      if(layerPref&&layer!==layerPref)return true;
      // Successful playback owns both passes, including its empty endpoints.
      if(elapsed<=0||elapsed>=duration)return true;
      const cols=Math.max(1,sequence.columns||1),rows=Math.max(1,sequence.rows||1),total=Math.max(1,sequence.frames||1);
      const frame=Math.min(total-1,Math.floor(Math.max(0,elapsed)/duration*total));
      const sw=entry.image.naturalWidth/cols,sh=entry.image.naturalHeight/rows;
      const ax=sequence.anchor?.x??.5,ay=sequence.anchor?.y??.72;
      const top=y-size*ay,left=x-size*ax;
      // Split the same frame at the floor: actors stand in front of the upper
      // effect and behind the foreground ground fragments, without double drawing.
      ctx.save();
      if(sequence.blend==='screen'||sequence.blend==='lighter')ctx.globalCompositeOperation=sequence.blend;
      if(!layerPref){ctx.beginPath();if(layer==='back')ctx.rect(left,top,size,size*ay);else ctx.rect(left,y,size,size*(1-ay));ctx.clip();}
      ctx.drawImage(entry.image,(frame%cols)*sw,Math.floor(frame/cols)*sh,sw,sh,left,top,size,size);ctx.restore();
      sequenceFrame=frame;drawn.add(sequence.slug);return true;
    }
    function drawKeyframes(ctx,elapsed,duration,caster,targets,worldWidth,layer,scale=1){
      if(destroyed||!sequence||seqMode!=='keyframes')return false;
      if(!keyframeSlugs.length||!keyframeSlugs.every(s=>entries.get(s)?.state==='loaded'))return false;
      if(elapsed<=0||elapsed>=duration)return true;
      const list=sequence.keyframes||[];
      list.forEach((kf,idx)=>{
        const kfLayer=kf.layer||'front';
        if(kfLayer!=='both'&&kfLayer!==layer)return;
        const start=kf.start??0,end=kf.end??duration;
        if(elapsed<start||elapsed>end)return;
        const t=clamp((elapsed-start)/Math.max(1,end-start),0,1);
        const fadeIn=kf.alphaIn>0?clamp(t/kf.alphaIn,0,1):1;
        const fadeOut=kf.alphaOut>0?clamp((1-t)/kf.alphaOut,0,1):1;
        const alpha=Math.min(fadeIn,fadeOut)*(kf.alphaPeak??1);
        if(alpha<=0.005)return;
        const slug=keyframeSlugs[idx],entry=entries.get(slug);
        if(!entry||entry.state!=='loaded')return;
        const sFrom=kf.scaleFrom??.75,sTo=kf.scaleTo??1.15;
        const curve=kf.ease==='inOut'?(t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2):kf.ease==='punch'?(t<.22?easeOut(t/.22)*1.08:1.08-(t-.22)/.78*.08):easeOut(t);
        const pulse=kf.pulseAmp?1+Math.sin(t*Math.PI*2*(kf.pulseFreq||2))*kf.pulseAmp:1;
        const curScale=(sFrom+(sTo-sFrom)*curve)*pulse;
        const rFrom=kf.rotFrom??0,rTo=kf.rotTo??0;
        const rot=rFrom+(rTo-rFrom)*t;
        const sizeFactor=kf.sizeFactor??1.65;
        const offsetY=kf.offsetYFrom!=null&&kf.offsetYTo!=null?(kf.offsetYFrom+(kf.offsetYTo-kf.offsetYFrom)*curve):(kf.offsetY??-.45);
        const offsetX=kf.offsetXFrom!=null&&kf.offsetXTo!=null?(kf.offsetXFrom+(kf.offsetXTo-kf.offsetXFrom)*curve):(kf.offsetX??0);
        const drawAt=(px,py,baseSize,flip)=>{
          const sz=baseSize*curScale*scale;
          const aspect=entry.image.naturalWidth/Math.max(1,entry.image.naturalHeight);
          const w=aspect>=1?sz:sz*aspect,h=aspect>=1?sz/aspect:sz;
          ctx.save();
          ctx.translate(px,py);
          ctx.globalAlpha*=alpha;
          if(kf.blend==='screen'||kf.blend==='lighter')ctx.globalCompositeOperation=kf.blend;
          if(kf.glowColor&&kf.glowBlur){ctx.shadowColor=kf.glowColor;ctx.shadowBlur=kf.glowBlur*scale;}
          if(rot)ctx.rotate(rot*(flip?-1:1));
          if(flip&&kf.flipForEnemy!==false)ctx.scale(-1,1);
          ctx.drawImage(entry.image,-w/2,-h/2,w,h);
          ctx.restore();
          drawn.add(slug);
        };
        const anchor=kf.anchor||'targets';
        if(anchor==='caster'&&caster){
          const flip=caster.side==='enemy';
          drawAt(caster.x+offsetX*caster.h*(flip?-1:1),caster.y+offsetY*caster.h,Math.max(160,caster.h*sizeFactor),flip);
        }else if(anchor==='shared'&&targets.length){
          const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
          const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
          const base=Math.min(worldWidth*.78,Math.max(300,spread+220))*(sizeFactor/1.65);
          drawAt(x+offsetX*base,y+offsetY*base*.5,base,caster?.side==='enemy');
        }else if(anchor==='stage'){
          drawAt(worldWidth*(kf.x??.5),270*(kf.y??.5)*2,worldWidth*(kf.widthRatio??.55),false);
        }else if(anchor==='flank'&&caster){
          const sign=caster.side==='enemy'?-1:1;
          const x=Math.max(130,Math.min(worldWidth-130,caster.x+sign*150));
          drawAt(x,caster.y+offsetY*caster.h,260*(sizeFactor/1.65),caster.side==='enemy');
        }else{
          for(const u of targets){
            const base=Math.min(340,Math.max(200,u.h*sizeFactor));
            drawAt(u.x+offsetX*u.h,u.y+offsetY*u.h,base,caster?.side==='enemy');
          }
        }
        sequenceFrame=idx;
      });
      return true;
    }
    function sequenceReady(){
      if(!sequence)return false;
      if(seqMode==='keyframes')return keyframeSlugs.length>0&&keyframeSlugs.every(s=>entries.get(s)?.state==='loaded');
      return entries.get(sequence.slug)?.state==='loaded';
    }
    function sequenceStatus(){
      if(!sequence)return 'absent';
      if(seqMode==='keyframes'){
        if(!keyframeSlugs.length)return 'absent';
        if(keyframeSlugs.some(s=>entries.get(s)?.state==='failed'))return 'failed';
        if(keyframeSlugs.every(s=>entries.get(s)?.state==='loaded'))return 'loaded';
        return 'pending';
      }
      return entries.get(sequence.slug)?.state||'absent';
    }
    function stats(){const list=[...entries.values()],extra=fallback?.stats();return {texturesRequested:list.length+(extra?.texturesRequested||0),texturesLoaded:list.filter(e=>e.state==='loaded').length+(extra?.texturesLoaded||0),texturesFailed:list.filter(e=>e.state==='failed').length+(extra?.texturesFailed||0),texturesReady:list.every(e=>e.state!=='pending')&&(extra?.texturesReady??true),drawnTextures:[...drawn,...(extra?.drawnTextures||[])],sequenceFrame,sequenceStatus:sequenceStatus(),sequenceReady:sequenceReady()};}
    return {draw,drawSequence,drawKeyframes,stats,has:slug=>entries.get(slug)?.state==='loaded'||fallback?.has(slug)||false,beginFrame:()=>{drawn.clear();sequenceFrame=null;fallback?.beginFrame();},destroy(){destroyed=true;drawn.clear();fallback?.destroy();for(const e of entries.values()){root.clearTimeout(e.timer);e.image.onload=e.image.onerror=null;}}};
  }
  root.FrostDeliveredTextures=Object.freeze({create,catalog});
})(typeof window==='undefined'?globalThis:window);
