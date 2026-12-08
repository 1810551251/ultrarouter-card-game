/* Server combat extension shared by tower and campaign. No account mutations. */
(function(root){
  'use strict';
  const equipment=root.FrostEquipment,extend=equipment.extend;
  const fields={heal_cut:['healCut','healCutT',80],shield_cut:['shieldCut','shieldCutT',80],counter_cut:['counterCut','counterCutT',70]};
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  equipment.extend=function(ctx,all,waves,rng,H){
    ctx=extend(ctx,all,waves,rng,H);
    // Current workbench equipment owns cuts itself. Expose the historical
    // server hook names and replay fields without applying the effect twice.
    if(ctx.equipmentCounterplayHit){
      ctx.equipmentBeforeHit=ctx.equipmentCounterplayHit;
      for(const u of [...new Set([...all,...waves.flat()])])for(const [kind,[key,clock]]of Object.entries(fields)){
        const active=()=>{const cut=u.equipment?.state.cuts?.[kind];return cut&&cut.until>=ctx.round?cut:null;};
        Object.defineProperty(u,key,{configurable:true,enumerable:true,get:()=>active()?.value||0});
        Object.defineProperty(u,clock,{configurable:true,enumerable:true,get:()=>active()?active().until-ctx.round+1:0});
      }
      return ctx;
    }
    let enemies=waves[0]||[];
    const units=()=>[...new Set([...all,...enemies])];
    const old={startRound:ctx.startRound,setWave:ctx.setWave};
    const bonus=(u,key)=>(u.equipment?.gem?.bonus[key]||0)+(u.equipment?.chip?.bonus[key]||0);
    const allowed=u=>{const rate=u.equipment?.chip?.bonus.debuff_immune||0;return rate<=0||rng()*100>=Math.min(100,rate);};
    ctx.setWave=wave=>{enemies=wave;old.setWave?.(wave);};
    ctx.equipmentCut=(u,kind,value,turns=2)=>{
      const f=fields[kind];if(!f||!u.alive||!(value>0)||!allowed(u))return false;
      const [key,clock,cap]=f,n=clamp(Math.round(value),0,cap),duration=clamp(turns,1,3);
      if(!n)return false;
      if(!(u[clock]>0)||n>u[key]){u[key]=n;u[clock]=duration;}
      else if(n===u[key])u[clock]=Math.max(u[clock],duration);
      return true;
    };
    ctx.equipmentStrip=(u,percent)=>{
      if(!u.alive||!(u.shield>0)||!(percent>0)||!allowed(u))return 0;
      const n=Math.min(u.shield,Math.round(u.shield*Math.min(40,percent)/100));u.shield-=n;return n;
    };
    ctx.equipmentBeforeHit=(a,t,o)=>{
      if(!a.alive||!t.alive||a.side===t.side||o.passive||o.equipmentDerived||o.periodic)return 0;
      const hits=a.counterplayHits||(a.counterplayHits={});
      if(hits[t.uid]===ctx.round+1)return 0;hits[t.uid]=ctx.round+1;
      for(const kind of Object.keys(fields))ctx.equipmentCut(t,kind,bonus(a,kind),2);
      return ctx.equipmentStrip(t,bonus(a,'shield_strip'));
    };
    ctx.equipmentHealingReceived=u=>{
      const burn=Math.max(0,...(u.equipment?.state.burns||[]).map(x=>x.healBlock||0));
      const cut=u.healCutT>0?u.healCut||0:0;
      return 1-clamp(Math.max(burn,cut),0,80)/100;
    };
    ctx.equipmentShieldReceived=u=>1-(u.shieldCutT>0?clamp(u.shieldCut||0,0,80):0)/100;
    ctx.equipmentCounterFactor=u=>1-(u.counterCutT>0?clamp(u.counterCut||0,0,70):0)/100;
    ctx.equipmentCleanse=u=>{
      for(const [kind,[key,clock]] of Object.entries(fields))if(u[clock]>0){u[key]=u[clock]=0;return kind;}
      return '';
    };
    ctx.startRound=()=>{
      for(const u of units())for(const [key,clock] of Object.values(fields)){
        u[clock]=Math.max(0,(u[clock]||0)-1);if(!u[clock])u[key]=0;
      }
      old.startRound?.();
    };
    return ctx;
  };
})(typeof window==='undefined'?globalThis:window);
