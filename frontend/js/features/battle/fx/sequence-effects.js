(function(root){
  'use strict';
  // Grid, keyframes and GIF timing are authoring contracts; supports sheet / keyframes / gif modes.
  const entries=new Map(),defaults=new Map();
  function register(entry){
    if(!entry||!entry.cardId||!entry.skillKey)return;
    const variant=entry.variant||'default';
    const key=entry.cardId+'/'+entry.skillKey;
    const normalized=Object.freeze({...entry,variant,mode:entry.mode||'sheet'});
    entries.set(key+'/'+variant,normalized);
    if(normalized.defaultVariant||!defaults.has(key))defaults.set(key,normalized);
  }
  for(const entry of root.FrostCardFxOverrides||[])register(entry);
  function get(cardId,key,variant){
    const token=cardId+'/'+key;
    const found=variant?entries.get(token+'/'+variant)||entries.get(token+'/default'):defaults.get(token);
    return found||defaults.get(token)||null;
  }
  function draw(ctx,frame){
    const sequence=get(frame.cardId,frame.skillKey,frame.variant),pool=frame.textures;
    if(!sequence||!pool?.stats().sequenceReady)return false;
    if(frame.blocked)return true;
    const targets=(frame.scene.targets||[]).filter(u=>u&&u.alive!==false);
    const mode=sequence.mode||'sheet';
    if(mode==='keyframes'){
      if(!targets.length&&!(sequence.keyframes||[]).some(k=>k.anchor==='caster'||k.anchor==='stage'))return true;
      return pool.drawKeyframes(ctx,frame.elapsed,frame.duration,frame.scene.caster,targets,frame.worldWidth,frame.layer,frame.scale||1);
    }
    if(!targets.length)return true;
    if(mode==='gif'){
      // Native GIF playback is rendered via DOM <img> overlay in FrostSequenceBattle / preview;
      // on canvas fallback (e.g. static seek), draw the loaded image cleanly.
      if(frame.gifDomHandled)return true;
      const scale=frame.scale||1;
      if(sequence.scope==='shared'){
        const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
        const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
        const size=Math.min(frame.worldWidth*.82,Math.max(380,spread+250))*scale;
        pool.drawSequence(ctx,frame.elapsed,frame.duration,x,y,size,frame.layer);
      }else for(const u of targets)pool.drawSequence(ctx,frame.elapsed,frame.duration,u.x,u.y,Math.min(340,Math.max(220,u.h*1.65))*scale,frame.layer);
      return true;
    }
    const scale=frame.scale||1;
    const sizeFactor=sequence.sizeFactor||1;
    if(sequence.scope==='flank'){
      const caster=frame.scene.caster,sign=caster.side==='enemy'?-1:1;
      const x=Math.max(130,Math.min(frame.worldWidth-130,caster.x+sign*150));
      pool.drawSequence(ctx,frame.elapsed,frame.duration,x,caster.y,280*sizeFactor*scale,frame.layer);
    }else if(sequence.scope==='shared'){
      // One scene effect per action, anchored to the actual eligible group.
      const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
      const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
      const size=Math.min(frame.worldWidth*.82,Math.max(380,spread+250))*sizeFactor*scale;
      pool.drawSequence(ctx,frame.elapsed,frame.duration,x,y,size,frame.layer);
    }else for(const u of targets)pool.drawSequence(ctx,frame.elapsed,frame.duration,u.x,u.y,Math.min(340,Math.max(220,u.h*1.65))*sizeFactor*scale,frame.layer);
    return true;
  }
  root.FrostSequenceEffects=Object.freeze({get,draw,register});
})(typeof window==='undefined'?globalThis:window);
