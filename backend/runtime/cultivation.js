/* Existing game awakening routes. Source normal/small/passive actions remain
 * intact; a paid, selected awakening route replaces the full-rage action. */
(function(root){
  'use strict';
  const equipment=root.FrostEquipment,extend=equipment.extend;
  equipment.extend=function(ctx,all,waves,rng,H){
    ctx=extend(ctx,all,waves,rng,H);
    // Empty equipment loadouts can return the legacy context without a rage
    // hook. Cultivation still earns rage; retain an existing formation hook.
    ctx.changeRage ||= (u,n)=>{const before=u.rage;u.rage=Math.max(0,Math.min(100,before+n));return u.rage-before;};
    let enemies=waves[0]||[];
    const oldWave=ctx.setWave,oldReplace=ctx.replaceAction,oldHit=ctx.afterDamage,oldAction=ctx.afterAction;
    ctx.setWave=wave=>{enemies=wave;oldWave?.(wave);};
    const units=()=>[...new Set([...all,...enemies])],alive=a=>a.filter(u=>u.alive),power=u=>u.spAtk>0&&u.atkType==='magic'?root.FrostServerCombatCore.effectiveSpecial(u):H.effectiveAttack(u);
    ctx.afterDamage=(a,t,hit,o={})=>{oldHit?.(a,t,hit,o);if(t.alive&&a.alive&&hit.absorbed>0&&t.reflectT>0&&t.reflectPct>0&&!o.passive){const reflected=Math.min(a.hp,Math.round(hit.absorbed*t.reflectPct/100*(ctx.equipmentCounterFactor?.(t)??1)));a.hp-=reflected;if(a.hp<=0)ctx.rescue(a,false);a.alive=a.hp>0;hit.reflected=(hit.reflected||0)+reflected;}};
    ctx.afterAction=(u,event,...args)=>{oldAction?.(u,event,...args);if(u.reflectT>0&&!event.passive){u.reflectT--;if(!u.reflectT)u.reflectPct=0;}};
    ctx.replaceAction=u=>{
      const replaced=oldReplace?.(u);if(replaced)return replaced;
      const native=u.native,rank=native?.unit.awakening,cost=ctx.rageCost?.(u)||100,skill=native?.skills?.skill;
      if(!rank||!native.unit.branch||!skill||u.rage<cost||!u.alive||u.stunT>0||u.sleepT>0||u.confusedT>0||u.suppressedT>0||u.silenceT>0||u.boundT>0||u.s?.frozen)return;
      const friends=alive(units().filter(t=>t.side===u.side)),foes=alive(units().filter(t=>t.side!==u.side));
      const legal=ctx.formation?foes.filter(t=>ctx.formation.targetable(u,t)):foes;
      const low=a=>[...a].sort((x,y)=>x.hp/x.maxHp-y.hp/y.maxHp||x.slot-y.slot)[0];
      let targets=skill.target==='team'?friends:skill.target==='self'?[u]:skill.target==='ally'?[low(friends)]:skill.target==='allEnemies'?legal:[ctx.formation?.taunter(u)||[...legal].sort((a,b)=>a.hp-b.hp||a.slot-b.slot)[0]];
      targets=targets.filter(Boolean);if(!targets.length)return;
      if(ctx.filterAction?.(u,'ultimate')==='normal')return;
      u.rage=Math.max(0,u.rage-cost);ctx.beginAction?.(u,'ultimate',targets);ctx.setActionTargets?.(targets);
      const event={kind:'action',src:u.uid,skill:true,skill_key:'awakening:'+native.unit.branch,skill_name:skill.name,targets:[],duration_ms:750};
      const support=['team','self','ally'].includes(skill.target);
      for(const t of targets){
        if(!u.alive)break;
        if(support){
          const lowHP=t.hp*2<t.maxHp,base=power(u),raw=base*(skill.healMult||0)*(ctx.healingMultiplier?.(u,t)??1)*(ctx.receivedHealing?.(t)??1)*(t.healBlockT>0?.5:1);
          const heal=Math.max(0,Math.min(t.maxHp-t.hp,Math.round(raw)));t.hp+=heal;if(heal)ctx.onActualHeal?.(u,t,heal,false);
          const shieldBase=base*((skill.shieldMult||0)+(lowHP?skill.lowHPShield||0:0)),shield=Math.max(0,Math.min(Math.floor(t.maxHp*.5)-t.shield,Math.round(ctx.adjustShieldAmount?.(u,t,shieldBase)??shieldBase)));
          t.shield+=shield;if(shield)ctx.onActualShield?.(u,t,shield,false);
          if(skill.shieldReflect){t.reflectPct=Math.round(skill.shieldReflect*100);t.reflectT=2;}
          if(skill.teamAtkUp){t.atkUp=skill.teamAtkUp;t.atkUpT=Math.max(1,skill.buffTurns||0);}
          const rage=skill.rageGain?(ctx.changeRage?.(t,skill.rageGain,'awakening')||0):0;
          const cleansed=skill.cleanse?ctx.cleanse?.(t,skill.cleanse)||[]:[];
          event.targets.push(H.impact(t,{heal,shield,rageDelta:rage,cleansed}));
          if(skill.extraTurn)t.extra=true;
        }else{
          const hits=Math.max(1,skill.hits||1);
          for(let i=0;i<hits&&u.alive&&t.alive;i++){
            const hit=H.damage(u,t,(skill.mult||0)*(1+(t.hp*2<t.maxHp?skill.lowHPBonus||0:0))/hits,rng,0,ctx,{skill:true,hostAwakening:true,ignoreDefense:(skill.ignoreDefPct||0)/100});event.targets.push(hit);
            if(hit.blocked||!t.alive)continue;
            if(skill.rageDrain){const loss=Math.min(t.rage,skill.rageDrain);t.rage-=loss;hit.rageDelta=(hit.rageDelta||0)-loss;}
            if(skill.dotPct&&rng()<Math.min(1,Math.max(0,1+(u.ehr-t.res)/200))){t.dot=Math.max(t.dot,Math.round(Math.min(t.maxHp*skill.dotPct,H.effectiveAttack(u)*skill.dotCap)));t.dotT=Math.max(t.dotT,2);}
          }
          if(t.alive&&!event.targets.at(-1)?.blocked){
            if(skill.slow)ctx.debuff?.(t,'slowT',Math.max(1,skill.slowTurns),skill.slow);
            if(skill.defBreak)ctx.debuff?.(t,'defBreakT',Math.max(1,skill.defBreakTurns),skill.defBreak);
            if(skill.stunChance&&rng()<Math.min(1,Math.max(0,skill.stunChance+(u.ehr-t.res)/200)))ctx.debuff?.(t,'stunT',Math.max(1,skill.stunTurns));
          }
        }
      }
      if(skill.taunt)u.taunt=2;if(skill.selfDefUp){u.defUp=skill.selfDefUp;u.defUpT=2;}
      root.FrostServerCombatCore.tickStatuses(u);
      return event;
    };
    return ctx;
  };
})(typeof window==='undefined'?globalThis:window);
