(function(root) {
  'use strict';
  // These delivered composites contain extra beasts. Keep them out of effect layers
  // until replacement art is reviewed; filenames alone cannot establish visual intent.
  const heldSlugs=Object.freeze(['dream-well-front','dream-fog-front','dream-road','parade-wave','dream-impact','nightmare-collapse','reclaim-splash']);
  const common=['tongueless-bell','dream-fog-back'];
  function catalog(cardId) {
    return (root.FrostElevenAssetPlans?.[cardId]?.images||[]).filter(item=>item.status==='delivered'&&!heldSlugs.includes(item.slug));
  }
  function create(cardId,skillKey,variant = "",onChange) {
    const followup=variant.endsWith('-followup'),fear=variant.startsWith('fear');
    const selected=skillKey==='skill'
      ? [...common,'moon-mark','sleep-mist',fear?'fear-badge':'hunter-badge','dream-well-back','nightmare-life',
        ...(fear?['fear-emerge','fear-glide']:['hunter-emerge','hunter-crouch']),
        ...(followup?[fear?'fear-wave':'hunter-pounce','reclaim-claw']:['dream-drop'])]
      : [...common,'night-cutin','hunter-crouch','fear-glide','nightmare-life','reclaim-claw',...(variant==='reclaim'?['reclaim-torrent','dream-well-back']:[])];
    const entries=new Map(),drawn=new Set();let destroyed=false;
    const assets=cardId==='xs078'&&skillKey!=='normal'?catalog(cardId).filter(item=>selected.includes(item.slug)):[];
    for(const item of assets)entries.set(item.slug,{item,image:new root.Image(),state:'pending',timer:null});
    for(const entry of entries.values()) {
      const settle=state=>{
        if(destroyed||entry.state!=='pending')return;
        entry.state=state;root.clearTimeout(entry.timer);entry.image.onload=null;entry.image.onerror=null;onChange?.();
      };
      entry.image.onload=()=>settle(entry.image.naturalWidth?'loaded':'failed');
      entry.image.onerror=()=>settle('failed');
      entry.timer=root.setTimeout(()=>settle('failed'),12000);
      entry.image.src=`content/cards/${cardId}/${entry.item.file}`;
    }
    function stats() {
      const values=[...entries.values()];
      return {texturesRequested:values.length,texturesLoaded:values.filter(e=>e.state==='loaded').length,
        texturesFailed:values.filter(e=>e.state==='failed').length,texturesReady:values.every(e=>e.state!=='pending'),drawnTextures:[...drawn]};
    }
    function draw(ctx,slug,x,y,width,height,options={}) {
      const entry=entries.get(slug);if(destroyed||entry?.state!=='loaded')return false;
      const {image,item}=entry,alpha=options.alpha??1;
      if(alpha<=0||width<=0||height<=0)return true;
      const bounds=item.delivery?.bounds||item.bounds||item.visibleBounds||[0,0,image.naturalWidth,image.naturalHeight];
      const [left,top,right,bottom]=bounds,bw=right-left,bh=bottom-top;
      const scale=Math.min(width/Math.max(1,bw),height/Math.max(1,bh));
      const ax=options.anchorX??.5,ay=options.anchorY??.5;
      ctx.save();ctx.globalAlpha*=Math.max(0,Math.min(1,alpha));ctx.translate(x,y);
      if(options.rotation)ctx.rotate(options.rotation);
      ctx.scale(options.flipX?-1:1,options.squashY??1);
      // Fit visible bounds while drawing the complete original texture, without destructive cropping.
      const dx=-bw*scale*ax-left*scale,dy=-bh*scale*ay-top*scale;
      if(options.reveal!=null){ctx.beginPath();ctx.rect(-width*2,-bh*scale*Math.max(0,Math.min(1,options.reveal)),width*4,bh*scale+height);ctx.clip();}
      ctx.drawImage(image,dx,dy,image.naturalWidth*scale,image.naturalHeight*scale);
      ctx.restore();drawn.add(slug);return true;
    }
    return Object.freeze({stats,draw,has:slug=>entries.get(slug)?.state==='loaded',beginFrame:()=>drawn.clear(),
      destroy(){destroyed=true;drawn.clear();for(const e of entries.values()){root.clearTimeout(e.timer);e.image.onload=null;e.image.onerror=null;}}});
  }
  root.FrostDreamTextures=Object.freeze({create,catalog,heldSlugs});
})(typeof window==='undefined'?globalThis:window);
