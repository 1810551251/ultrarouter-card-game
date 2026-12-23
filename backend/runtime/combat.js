/* Server native encounter bridge: source actions, persistent multi-wave state. */
(function(root){
  'use strict';
  const C=root.FrostServerCombatCore,copy=x=>JSON.parse(JSON.stringify(x)),live=a=>a.filter(u=>u.alive);
  const stats=['hp','maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield'];
  const carryKeys=['actions','casts','hits','crits','shieldUses','brokenUses','reset40','reset50','extraNormals','extraAction','rescued','uses','curioFirst','curioStarted'];
  function unit(row,side,wave){
    const v=row.unit,card=v.girlId&&root.FrostRoster.getCard(v.girlId);
    if(!v||!Number.isInteger(v.slot)||v.slot<0||v.slot>5||v.girlId&&!card)throw Error('Invalid server unit');
    for(const k of ['hp','maxHp','atk','def','spd','rage','shield'])if(!Number.isFinite(v[k])||v[k]<0)throw Error('Invalid native stat: '+k);
    const u={...C.initial,...copy(v),initialSlot:v.slot,side,pvp:true,native:row,nativeWave:wave};
    u.alive=u.hp>0;
    if(card){u.card={...card,level:v.level,star:row.star||card.star};if(v.girlId.startsWith('c')&&row.skills)u.card.skills=copy(row.skills);}
    return u;
  }
  function simulate(input){
    if(!Array.isArray(input.allies)||!input.allies.length||input.allies.length>6||!Array.isArray(input.waves)||!input.waves.length||input.waves.length>8||!Number.isInteger(input.roundLimit)||input.roundLimit<1||input.roundLimit>60)throw Error('Invalid server encounter');
    const allies=input.allies.map(r=>unit(r,'ally',-1)),waves=input.waves.map((rows,i)=>rows.map(r=>unit(r,'enemy',i))),all=[...allies,...waves.flat()];
    for(const team of [allies,...waves])if(!team.length||team.length>6||new Set(team.map(u=>u.slot)).size!==team.length||new Set(team.map(u=>u.uid)).size!==team.length)throw Error('Invalid native formation');
    // Resolve equipment once per side/wave. Native stats already contain all
    // its flat and percentage growth; restore those values before rule setup.
    for(const team of [allies,...waves]){
      const rows=Object.fromEntries(team.filter(u=>u.card).map(u=>[u.slot,u.native.equipment||{}]));
      if(Object.keys(rows).length)root.FrostEquipment.prepare(team,{[team[0].side]:rows});
      for(const u of team){for(const k of stats)u[k]=u.native.unit[k]??0;u.alive=u.hp>0;}
    }
    const rng=C.seededRandom(input.seed),ctx=C.createCombat(allies,waves,rng),report={version:2,allies:allies.map(C.initialUnit),waves:waves.map(w=>w.map(C.initialUnit)),events:[],win:false,stars:0,rounds:0,alive_n:0,total_n:allies.length,duration_ms:0,material_bonus:0,gold_bonus:0,timed_out:false};
    let current=waves[0],waveIndex=0,derived=false;
    const units=()=>[...allies,...current],team=u=>units().filter(t=>t.side===u.side),foes=u=>live(units().filter(t=>t.side!==u.side));
    const snapshot=u=>{
      const state=C.snapshot(u);
      if(u.bellAwake)state.identity={bellPhase:2};
      return state;
    };
    const record=e=>{report.events.push({seq:report.events.length+1,wave:waveIndex,round:report.rounds,src:'',skill:false,skill_name:'',skipped:false,targets:[],duration_ms:0,...e,units:e.units||units().map(snapshot)});};
    ctx.record=record;
    // The guild silence blocks the cast, while the normal attack still earns a peg.
    const filterAction=ctx.filterAction;
    ctx.filterAction=(actor,key)=>{
      const planned=actor.girlId==='xs039' && actor.silenceT>0 ? 'normal' : key;
      return filterAction?.(actor,planned) || planned;
    };
    for(const u of all){
      const carry=u.native.carry;
      if(carry){u.rescueUsed=!!carry.rescueUsed;if(u.equipment)for(const k of carryKeys)if(carry.equipment?.[k]!=null)u.equipment.state[k]=copy(carry.equipment[k]);}
    }
    const old=Object.fromEntries(['adjustDamage','healingMultiplier','adjustShieldAmount','afterDamage','afterAction','beginAction','startTurn'].map(k=>[k,ctx[k]]));
    ctx.adjustDamage=(a,t,n,o,crit)=>{
      let amount=old.adjustDamage?.(a,t,n,o,crit)??n,s=a.native;
      amount*=1+live(input.pvp?team(a):allies).reduce((sum,u)=>sum+(u.native.matBonus||0),0);
      if(s&&!o.passive&&!o.periodic){if(o.skill)amount*=1+(s.skillBoost||0);if(a.card&&!a.girlId.startsWith('c')&&!o.hostAwakening)amount*=1+(o.skill?s.rageTraining||0:s.normalTraining||0);}
      if (!input.pvp && t.side==='enemy' && t.boss && t.native?.bellUnit) {
        const guards = live(team(t)).filter(u=>!u.boss && u.native?.bellUnit);
        amount *= 1 - .15 * Math.min(2, guards.length);
      }
      return amount;
    };
    ctx.healingMultiplier=(a,t,...args)=>(old.healingMultiplier?.(a,t,...args)??1)*(a.native?.healBoost??1);
    ctx.adjustShieldAmount=(a,t,n)=>(old.adjustShieldAmount?.(a,t,n)??n)*(a.native?.healBoost??1);
    const cut=(u,kind,cap)=>{const s=u.equipment?.state.cuts?.[kind];return s&&s.until>=ctx.round?Math.min(cap,s.value)/100:0;};
    function heal(a,t,n){if(!t.alive)return 0;const value=Math.max(0,Math.min(t.maxHp-t.hp,Math.round(n*(t.healBlockT>0?.5:1)*(1-Math.max(cut(t,'heal_cut',80),...(t.equipment?.state.burns||[]).map(b=>Math.min(80,b.healBlock||0)/100))))));t.hp+=value;return value;}
    function raw(a,t,n){if(!t.alive)return 0;const value=Math.min(t.hp,Math.max(0,Math.round(n)));t.hp-=value;if(t.hp<=0)ctx.rescue(t,false);t.alive=t.hp>0;return value;}
    function vigil(u,trigger){
      const n=u.native,v=n.vigilValue||0,id=n.vigilAspect,targets=[],friends=live(team(u));if(!id||!u.alive)return;
      const low=[...friends].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.slot-b.slot)[0]||u;
      if(id==='wick'&&trigger==='ready'||id==='beacon'&&trigger==='cast'){const t=id==='wick'?u:low;targets.push(C.impact(t,{heal:heal(u,t,t.maxHp*v/100)}));}
      else if(id==='anchor'&&trigger==='ready'){const shield=Math.round(low.maxHp*v/100*(1-cut(low,'shield_cut',80)));low.shield+=shield;targets.push(C.impact(low,{shield}));}
      else if(id==='mirror'&&trigger==='ready'){n.counter=(n.counter||0)+v/100;}
      else if(id==='flare'&&trigger==='strike'){const amount=Math.min(100-u.rage,v);u.rage+=amount;targets.push(C.impact(u,{rageDelta:amount}));}
      else if(id==='undertow'&&trigger==='cast'){for(const t of foes(u)){const amount=Math.min(t.rage,v);const delta=ctx.roleDrain?.(u,t,amount)??-amount;if(!ctx.roleDrain)t.rage-=amount;targets.push(C.impact(t,{rageDelta:delta}));}}
      else return;
      n.vigilAspect='';record({kind:'aura',src:u.uid,skill_name:'守夜共鸣',targets,duration_ms:330});
    }
    const mechanics=input.mechanics||{},guild=input.guildAfflictions||[],sourceAlive=()=>!input.dual||waves[0][0].alive;
    ctx.startTurn=u=>{
      const ok=old.startTurn?.(u)??u.alive;
      // Turn-start burns and bleed resolve before regeneration or the cast.
      if(locked(u))changeForms();
      if(!ok||!u.alive)return false;
      if(!input.pvp&&u.side==='enemy'&&!u.card){
        if(mechanics.fury&&(!input.dual||ctx.round>=3)){u.atkUp=Math.round(Math.min(150,ctx.round*12)*mechanics.fury);u.atkUpT=2;}
        if(mechanics.regrowth&&sourceAlive()){
          let amount=u.maxHp*.08*mechanics.regrowth;if(guild.length)amount=Math.min(amount,u.atk*2);if(u.dotT>0)amount/=4;
          const actual=heal(u,u,amount);if(actual)record({kind:'aura',src:u.uid,skill:true,skill_name:'复苏',targets:[C.impact(u,{heal:actual})],duration_ms:350});
        }
        if(mechanics.barrier&&ctx.round%3===0){let shield=Math.max(0,Math.min(u.maxHp-u.shield,Math.round(u.maxHp*.12*mechanics.barrier*(1-cut(u,'shield_cut',80)))));if(guild.length)shield=Math.max(0,Math.min(shield,u.atk*8-u.shield));u.shield+=shield;record({kind:'aura',src:u.uid,skill:true,skill_name:'结界',targets:[C.impact(u,{shield})],duration_ms:350});}
      }
      vigil(u,'ready');return u.alive;
    };
    ctx.afterDamage=(a,t,h,o={})=>{
      old.afterDamage?.(a,t,h,o);if(derived||h.blocked||!(h.damage+h.absorbed))return;
      const n=a.native||{};
      // The hit is recorded after afterDamage returns. Keep its life-steal
      // delta on that same hit so no snapshot can precede the damage it shows.
      if(a.alive&&h.damage&&n.lifeSteal&&!root.FrostStarGrowth?.combinesLifeSteal(a)){const rate=Math.min(n.lifeSteal,Math.max(0,.3*(n.starGrowth?.cap||1)-(a.equipment?.bonus.leech||0)/100));h.self_heal=(h.self_heal||0)+heal(a,a,h.damage*rate);}
      let reflect=t.alive&&h.damage?t.def*(t.native?.counter||0):0;
      if(!input.pvp&&t.side==='enemy'&&mechanics.reflection){let amount=h.damage*.12*mechanics.reflection;if(guild.length)amount=Math.min(amount,Math.max(1,a.maxHp*.06));reflect+=amount;}
      if(reflect&&a.alive&&!o.passive){derived=true;try{h.reflected=(h.reflected||0)+raw(t,a,reflect*(1-cut(t,'counter_cut',70)));}finally{derived=false;}}
      if(a.alive&&t.alive&&n.dotChance&&!o.passive&&rng()<Math.min(1,Math.max(0,n.dotChance+(a.ehr-t.res)/200))){t.dot=Math.max(t.dot,Math.round(Math.min(t.maxHp*n.dotPct,C.effectiveAttack(a)*n.dotCap)));t.dotT=Math.max(t.dotT,2);}
      if(!input.pvp&&a.side==='enemy'&&!a.card&&t.alive&&!o.passive){
        const allowed=()=>rng()*100>=(t.equipment?.chip.bonus.debuff_immune||0);
        if(guild.length&&a.boss)for(const effect of guild){if(rng()>=Math.min(1,Math.max(.1,.8+(a.ehr-t.res)/200)))continue;if(effect==='silence')t.silenceT=Math.max(t.silenceT||0,1);if(effect==='armor_break'){t.defBreak=Math.max(t.defBreak,30);t.defBreakT=Math.max(t.defBreakT,2);}if(effect==='slow'){t.slow=Math.max(t.slow,20);t.slowT=Math.max(t.slowT,2);}if(effect==='venom'){t.dot=Math.max(t.dot,Math.max(1,Math.round(Math.min(t.maxHp*.02,C.effectiveAttack(a)*.35))));t.dotT=Math.max(t.dotT,2);}}
        if(!guild.length&&mechanics.venom&&rng()<Math.max(.1,.8-t.res/150)&&allowed()){if(input.dual)t.poison_layers=Math.min(10,(t.poison_layers||0)+1);t.dot=Math.max(t.dot,Math.max(1,Math.round(Math.min(t.maxHp*.02,C.effectiveAttack(a)*.75)*mechanics.venom)*(input.dual?t.poison_layers:1)));t.dotT=2;}
        if(!guild.length&&mechanics.silence&&sourceAlive()&&ctx.round%2===0){const loss=Math.min(t.rage,Math.round(15*mechanics.silence));const delta=ctx.roleDrain?.(a,t,loss)??-loss;if(!ctx.roleDrain)t.rage-=loss;h.rageDelta=(h.rageDelta||0)+delta;}
      }
    };
    ctx.afterAction=(u,event)=>{
      old.afterAction?.(u,event);if(!u.alive||event.skipped||event.passive)return;
      const gain=event.skill?u.native.castRefund||0:u.native.rageBonus||0;if(gain)ctx.changeRage(u,gain,'cultivation');
      vigil(u,event.skill?'cast':'strike');
      if(u.side==='ally'&&event.skill&&u.card?.skills.skill.goldBonus)report.gold_bonus=Math.max(report.gold_bonus,u.card.skills.skill.goldBonus);
    };
    root.FrostRoleAwakening.install(ctx,allies,waves,rng);
    // Only the scripted clockkeeper has a phase boundary. Keep the entire
    // triggering action (including follow-ups) in the outgoing form.
    const clockkeeper=u=>!input.pvp && u.side==='enemy' && u.boss && !u.card &&
      u.native?.bellUnit==='abyss-lord' && u.native.bellPhase;
    const locked=u=>clockkeeper(u) && !u.bellAwake;
    const boundary=u=>Math.max(1,Math.floor(u.maxHp/2));
    // Counters, bleed and true damage can write HP directly. Enforce the
    // floor only on this encounter's outgoing form, after shield absorption.
    for(const u of all.filter(clockkeeper)){
      let hp=u.hp;
      Object.defineProperty(u,'hp',{configurable:true,enumerable:true,
        get(){return hp;},
        set(value){
          if(value<=boundary(u))u.bellPending=true;
          hp=Math.max(boundary(u),value);
        }
      });
    }
    function ward(u,t,pct,event){
      if(!t?.alive)return;
      const raw=ctx.adjustShieldAmount(u,t,t.maxHp*pct);
      const shield=Math.max(0,Math.min(Math.floor(t.maxHp*.5)-t.shield,Math.round(raw)));
      if(!shield)return;
      t.shield+=shield;
      ctx.onActualShield?.(u,t,shield,false);
      event.targets.push(C.impact(t,{shield}));
    }
    function changeForms(){
      for(const u of current){
        if(!locked(u)||!u.alive||(!u.bellPending && u.hp>boundary(u)))continue;
        Object.defineProperty(u,'hp',{value:u.hp,configurable:true,enumerable:true,writable:true});
        u.bellAwake=true;
        const event={kind:'aura',src:u.uid,skill:true,skill_key:'bell-unwind',variant:'fracture',
          skill_name:'钟盘碎裂 · 黑日降临',targets:[],duration_ms:1000};
        const rageDelta=100-u.rage;
        u.rage=100;
        event.targets.push(C.impact(u,{rageDelta}));
        ward(u,u,.12,event);
        // Steal the next beat only if her regular turn is still in the queue.
        // No additional turn or cleanse. Existing control still applies.
        ctx.promote?.(u);
        record(event);
      }
    }
    const highestRage=(a,b)=>b.rage-a.rage||a.slot-b.slot;
    function drainRage(u,t,hit,n){
      if(!n || hit.blocked || !t.alive)return;
      const taken=Math.min(t.rage,n);
      const delta=ctx.roleDrain?.(u,t,taken)??-taken;
      if(!ctx.roleDrain)t.rage-=taken;
      hit.rageDelta=(hit.rageDelta||0)+delta;
    }
    function clockAttack(u){
      const legal=foes(u).filter(t=>ctx.formation?ctx.formation.targetable(u,t):!t.s?.hidden);
      const target=ctx.formation?.taunter(u)||C.normalTarget(u,legal);
      const second=u.bellAwake;
      const event={kind:'action',src:u.uid,skill:false,targets:[],duration_ms:second?800:540,
        skill_key:second?'bell-split':'bell-needle',skill_name:second?u.native.bellPhase.normalName:u.native.bellNormal};
      ctx.beginAction(u,'normal',target?[target]:[]);
      ctx.changeRage(u,80,'action');
      for(let i=0;i<(second?2:1)&&u.alive&&target?.alive;i++){
        const hit=C.damage(u,target,second?.75:1,rng,0,ctx,{ignoreDefense:second?.2:0});
        if(!second)drainRage(u,target,hit,10);
        event.targets.push(hit);
      }
      C.tickStatuses(u);
      return event;
    }
    // Run after ordinary control checks. Basic attacks and blocked casts
    // continue through the shared engine, including their normal rage gain.
    const replaceAction=ctx.replaceAction;
    ctx.replaceAction=u=>{
      const existing=replaceAction?.(u);
      const id=u.native?.bellUnit;
      if(existing || input.pvp || u.side!=='enemy' || !id || u.card) return existing;
      const ready=u.rage>=100 && !(u.silenceT>0 || u.boundT>0 || u.suppressedT>0);
      if(!ready && !clockkeeper(u))return;
      const action=ctx.filterAction(u,ready?'ultimate':'normal');
      if(!u.alive)return {kind:'action',src:u.uid,skipped:true,reason:'backlash'};
      if(!ready || action==='normal')return clockkeeper(u)?clockAttack(u):undefined;
      const allies=live(team(u)), enemies=foes(u), guards=allies.filter(t=>t!==u && !t.boss && t.native?.bellUnit);
      let targets=enemies, mult=1, drain=0, pierce=0, strip=0, silence;
      const row=front=>{
        const selected=enemies.filter(t=>(t.slot<3)===front);
        return selected.length?selected:enemies;
      };
      switch(id){
        case 'wolf': case 'mage': case 'quill': case 'cinder': {
          const legal=enemies.filter(t=>ctx.formation?ctx.formation.targetable(u,t):!t.s?.hidden);
          const forced=ctx.formation?.taunter(u)||legal.find(t=>t.taunt>0);
          const score=t=>id==='wolf'?t.hp/t.maxHp:id==='quill'?-t.shield:-t.rage;
          targets=[forced||(id==='cinder'?C.normalTarget(u,legal):legal.sort((a,b)=>score(a)-score(b)||a.slot-b.slot)[0])].filter(Boolean);
          if(!targets.length)return;
          mult=id==='wolf'?1.55:id==='mage'?1.15:1.35;
          if(id==='mage')drain=25;
          if(id==='quill')strip=.4;
          break;
        }
        case 'golem': case 'lantern-wisp': targets=[]; break;
        case 'hart': mult=.85; break;
        case 'siren': mult=.95; break;
        case 'kiln': targets=row(true);mult=1.4;pierce=.30;break;
        case 'reef': targets=row(true);mult=1.05;break;
        case 'moth-queen': targets=row(false);mult=1.35;strip=.5;break;
        case 'frost-whale': mult=1.1;break;
        case 'eclipse-colossus': mult=u.hp*2<=u.maxHp?1.45:1.15;pierce=.25;break;
        case 'abyss-lord':
          if(u.bellAwake){mult=1.4;silence=[...enemies].sort(highestRage)[0];}
          else {mult=u.hp*2<=u.maxHp?1.35:1.05;drain=20;}
          break;
        default: return;
      }
      const event={kind:'action',src:u.uid,skill:true,skill_name:u.native.bellSkill,skill_key:'bell-'+id,targets:[],duration_ms:u.boss?1050:750};
      if(u.bellAwake)Object.assign(event,{skill_key:'bell-stillness',skill_name:u.native.bellPhase.skillName,variant:'fracture'});
      const frozen=id==='frost-whale'?new Set(targets.filter(t=>t.slowT>0)):null;
      ctx.beginAction(u,'ultimate',targets);
      u.rage=0;
      for(const t of targets){
        if(!u.alive)break;
        if(!t.alive)continue;
        const hit=C.damage(u,t,frozen?.has(t)?1.6:mult,rng,0,ctx,{skill:true,ignoreDefense:pierce});
        drainRage(u,t,hit,drain);
        if(!hit.blocked && t.alive){
          if(strip && t.shield>0){
            const removed=Math.round(t.shield*strip);
            t.shield-=removed;hit.shieldRemoved=(hit.shieldRemoved||0)+removed;
          }
          if(id==='cinder'){
            // The specialist adapter starts the timer but omits its potency.
            const prior=t.defBreakT, potency=Math.max(t.defBreak,25);
            const applied=ctx.debuff(t,'defBreakT',2,potency);
            if(t.defBreakT>0 && (applied || t.defBreakT>prior))t.defBreak=potency;
          }
          if(id==='reef'||frozen)ctx.debuff(t,'slowT',2,Math.max(t.slow,frozen?25:20));
          if(t===silence){
            const dst=ctx.controlTarget?ctx.controlTarget(u,t,'silenceT'):t;
            if(dst?.alive && !dst.boss && !dst.controlImmune && !dst.controlProtection && !dst.s?.immune &&
               !(dst.s?.protectionUntil>dst.s?.turns) && rng()<Math.min(1,Math.max(.1,1+(u.ehr-(ctx.roleResistance?.(u,dst)??dst.res))/100)))
              ctx.debuff(dst,'silenceT',1);
          }
        }
        event.targets.push(hit);
      }
      if(u.alive && id==='golem'){
        u.taunt=2; ward(u,u,.12,event); ward(u,allies.find(t=>t.boss),.12,event);
      }else if(u.alive && id==='lantern-wisp'){
        const t=allies.sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.slot-b.slot)[0];
        const actual=heal(u,t,t.maxHp*.10*(ctx.receivedHealing?.(t)??1));
        if(actual){event.targets.push(C.impact(t,{heal:actual}));ctx.onActualHeal?.(u,t,actual);}
        ward(u,t,.08,event);
      }else if(u.alive && id==='hart'){
        const actual=heal(u,u,u.maxHp*.05*live(guards).length);
        if(actual)event.targets.push(C.impact(u,{heal:actual}));
      }else if(u.alive && id==='siren'){
        for(const guard of guards)ward(u,guard,.2,event);
      }
      C.tickStatuses(u);
      return event;
    };
    function step(u){
      if(!u.alive||!live(allies).length||!live(current).length||!ctx.startTurn(u))return;
      const friends=live(team(u)),targets=foes(u);if(!targets.length)return;
      ctx.beginAction(u);const e=C.act(u,friends,targets,rng,0,ctx);ctx.afterAction(u,e);ctx.expireTurn(u);ctx.roleReplay?.(e);record(e);ctx.flush();ctx.finishTurn(u);ctx.flush();
    }
    for(waveIndex=0;waveIndex<waves.length;waveIndex++){
      current=waves[waveIndex];ctx.setWave(current);record({kind:'wave',duration_ms:600});ctx.flush();changeForms();
      while(live(allies).length&&live(current).length&&report.rounds<input.roundLimit){
        ctx.round=++report.rounds;ctx.startRound?.();changeForms();
        const tie=new Map(units().map(u=>[u.uid,input.pvp?rng():u.slot+(u.side==='enemy'?6:0)]));
        const order=live(units()).sort((a,b)=>ctx.speed(b)-ctx.speed(a)||tie.get(a.uid)-tie.get(b.uid)),remaining=[...order];record({kind:'round',order:order.map(u=>u.uid)});
        ctx.promote=u=>{const i=remaining.indexOf(u);if(i>=0){remaining.splice(i,1);remaining.unshift(u);}};ctx.requestOrdered=ctx.promote;
        ctx.reorderFriendly=list=>{const ordered=[...list.filter(u=>remaining.includes(u)),...remaining.filter(u=>u.side===list[0]?.side&&!list.includes(u))];let i=0;for(let k=0;k<remaining.length;k++)if(remaining[k].side===list[0]?.side)remaining[k]=ordered[i++];};
        ctx.roleOrder?.(remaining);
        ctx.orderRound?.();
        while(remaining.length){
          step(remaining.shift());changeForms();
          for(const recipient of live(units()).filter(u=>u.extra)){
            recipient.extra=false;
            ctx.extraAction=true;
            step(recipient);changeForms();
            ctx.extraAction=false;
          }
          if(!live(allies).length || !live(current).length)break;
        }
        ctx.endRound();ctx.flush();changeForms();
      }
      record({kind:'state'});
      if(!live(allies).length)break;
      if(live(current).length){report.timed_out=true;break;}
    }
    report.alive_n=live(allies).length;report.win=!!report.alive_n&&waves.every(w=>!live(w).length)&&!report.timed_out;report.stars=report.win?1+Number(report.alive_n===allies.length)+Number(report.rounds<=input.starRound):0;
    report.material_bonus=live(allies).reduce((sum,u)=>sum+(u.native.matBonus||0),0);
    const final=all.map(u=>({uid:u.uid,wave:u.nativeWave,maxHp:Math.round(u.maxHp),state:root.FrostBattleReport.snapshot(snapshot(u),ctx.round),carry:{continuing:true,...ctx.serverEquipmentCarry?.(u),...ctx.serverRoleCarry?.(u),rescueUsed:!!u.rescueUsed,equipment:Object.fromEntries(carryKeys.filter(k=>u.equipment?.state[k]!==undefined).map(k=>[k,copy(u.equipment.state[k])]))}}));
    for(const u of [...report.allies,...report.waves.flat()]){delete u.native;delete u.nativeWave;delete u.equipment;}
    return {report:root.FrostBattleReport.normalize(report),final};
  }
  root.FrostNativeBattle=Object.freeze({simulate});
})(typeof window==='undefined'?globalThis:window);
