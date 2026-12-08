/* Original monster action sheets. CSS uses metadata only; no pixel reads. */
(function(root){
  'use strict';
  function frameAt(track,elapsed){
    const time=track.loop?Math.max(0,elapsed)%track.duration:Math.min(track.duration,Math.max(0,elapsed));
    if(track.frameTimes){let f=0;for(let i=1;i<track.frames;i++)if(time>=track.frameTimes[i])f=i;return f;}
    return Math.min(track.frames-1,Math.floor(time/track.duration*track.frames));
  }
  function create(id,key){
    const spec=root.FrostMonsterSequences?.[id],track=spec?.tracks[key];if(!track)return null;
    const node=document.createElement('span');node.className='monster-sequence';node.setAttribute('aria-hidden','true');node.dataset.monster=id;node.dataset.track=key;
    const texture=new root.Image();let disposed=false,ready=false,readyCallback=null;
    node.style.opacity='0';
    texture.onload=()=>{if(disposed)return;ready=true;node.style.opacity='1';readyCallback?.();};
    texture.onerror=()=>{node.style.opacity='0';};
    texture.src=spec.file;
    node.style.backgroundImage=`url("${spec.file}")`;node.style.backgroundSize=`${spec.columns*100}% ${spec.rows*100}%`;
    function draw(elapsed){const frame=frameAt(track,elapsed);node.dataset.frame=String(frame);node.style.backgroundPosition=`${spec.columns>1?frame/(spec.columns-1)*100:0}% ${spec.rows>1?track.row/(spec.rows-1)*100:0}%`;}
    draw(0);return {node,duration:track.duration,draw,onReady(callback){readyCallback=callback;if(ready)callback();},destroy(){disposed=true;texture.onload=texture.onerror=null;readyCallback=null;node.remove();}};
  }
  root.MonsterMotion=Object.freeze({create,frameAt});
})(window);
