/* Twelve-star role awakening. Installed after the encounter's own rules, once per battle. */
(function (root) {
  'use strict';

  const names = {
    nova: '星辉', pierce: '锐锋', echo: '急弦', ember: '炽心', hunt: '疾猎', seal: '明察',
    mirror: '坚壁', array: '磐石', rewind: '恒心', garden: '繁花', encore: '轻灵', puppet: '巧匠'
  };
  const hardControl = ['stunT', 'sleepT', 'confusedT', 'boundT', 'frozen'];
  const negative = [...hardControl, 'slowT', 'silenceT', 'healBlockT', 'heavyT', 'suppressedT', 'defBreakT', 'dotT'];
  const buffs = ['atkUp', 'atkUpT', 'defUp', 'defUpT', 'skillNullify', 'controlImmune', 'reflectT', 'reflectPct'];
  const role = u => u?.native?.roleAwakening;
  function has(u, path, tier = 1) {
    const r = role(u);
    return !!r && ((r.path === path && r.tier >= tier) || (tier === 1 && r.tier === 5 && r.secondary === path));
  }
  const front = u => u.slot < 3;
  const lowest = team => team.sort((a,b) => a.hp/a.maxHp - b.hp/b.maxHp || a.slot-b.slot)[0];
  const control = (u, key) => (key === 'frozen' ? u.s?.frozen : u[key]) || 0;

  function install(ctx, allies, waves, rng) {
    const participants = [...allies, ...waves.flat()];
    if (!participants.some(role)) return;

    const C = root.FrostServerCombatCore, hit = C.impact;
    const old = {...ctx};
    let current = [...allies, ...(waves[0] || [])], remaining = [], action;
    const live = () => current.filter(u => u.alive);
    const friends = u => live().filter(t => t.side === u.side);
    const alliesOf = u => friends(u).filter(t => t !== u);
    const foes = u => live().filter(t => t.side !== u.side);
    const allyWith = (u, path, tier) => friends(u).find(t => has(t, path, tier));
    const power = u => u.atkType === 'magic' ? C.effectiveSpecial(u) : C.effectiveAttack(u);
    const highest = team => team.sort((a,b) => power(b)-power(a) || a.slot-b.slot)[0];
    const states = new WeakMap();
    const blockedDrain = new Set(), revived = new Set(), pending = [];
    function state(u) {
      if (!states.has(u)) {
        const carry = u.native?.carry?.role || {};
        states.set(u, {casts:0, energy:0, combo:0, crits:0, assists:0, charge:0, bloom:0,
          dolls:0, nextPierce:0, ...carry});
        if (carry.revived) revived.add(u.side);
      }
      return states.get(u);
    }
    for (const u of participants) {
      state(u);
      if (has(u,'mirror',4)) u.roleShieldCap = .85;
    }
    ctx.serverRoleCarry = u => {
      const {saved, fireSpent, dolls} = state(u);
      return {role:{saved, fireSpent, dolls, revived:revived.has(u.side)}};
    };
    ctx.setWave = wave => {
      current = [...allies, ...wave];
      old.setWave?.(wave);
    };
    ctx.roleOrder = order => { remaining = order; };
    ctx.leaveUnit = u => { states.delete(u); old.leaveUnit?.(u); };
    function emit(u, name, targets = []) {
      const event = {kind:'aura', src:u.uid, passive:true, skill_name:name, targets:targets.filter(Boolean), duration_ms:280};
      // A hit is recorded by the host after it returns. Queue any nested responses
      // behind that action, but take independent snapshots for each opening aura.
      if (action) pending.push(event);
      else ctx.record(event);
    }
    // The damage engine resolves reactive effects before it records the attack.
    // Walk their exact deltas backwards so each replay frame shows that hit only.
    ctx.roleReplay = event => {
      if (!action || !pending.length) return;
      let frame = current.map(C.snapshot);
      for (let i=pending.length-1; i>=0; i--) {
        const reaction = pending[i];
        reaction.units = frame;
        frame = frame.map(u => ({...u}));
        for (const delta of reaction.targets) {
          const target = frame.find(u => u.uid === delta.uid);
          if (!target) continue;
          target.hp = Math.max(0,Math.min(current.find(u => u.uid === delta.uid).maxHp, target.hp + delta.damage - delta.heal));
          target.alive = target.hp > 0;
          target.shield = Math.max(0,target.shield + delta.absorbed - delta.shield);
          target.rage = Math.max(0,target.rage - (delta.rageDelta || 0));
        }
      }
      event.units = frame;
      action.recorded = true;
    };
    function flush() {
      if (action && !action.recorded) return;
      for (const event of pending.splice(0)) ctx.record?.(event);
    }
    ctx.flush = () => { old.flush?.(); flush(); };
    function updateAttack(u) {
      const st = state(u);
      const dolls = has(u,'puppet',5) ? st.dolls : 0;
      u.roleAttack = (1 + .15*dolls) * (1 + .1*st.bloom) * (st.weakened >= ctx.round ? .8 : 1);
    }
    function charge(u, n) {
      return hit(u,{rageDelta:ctx.changeRage(u,n,'role')});
    }
    function shield(a, t, n) {
      const value = ctx.adjustShieldAmount(a,t,n);
      const gain = Math.max(0,Math.min(Math.round(value), Math.floor(t.maxHp*(t.roleShieldCap ?? .5))-t.shield));
      t.shield += gain;
      if (gain) ctx.onActualShield?.(a,t,gain,true);
      return hit(t,{shield:gain});
    }
    function heal(a, t, amount) {
      const factor = (t.healBlockT > 0 ? .5 : 1) * (ctx.receivedHealing?.(t) ?? 1) * ctx.healingMultiplier(a,t,true);
      const full = Math.max(0,Math.round(amount*factor));
      const gain = Math.min(t.maxHp-t.hp,full);
      t.hp += gain;
      if (gain) ctx.onActualHeal(a,t,gain,true);
      ctx.equipmentOverflow(a,t,full,gain);
      return hit(t,{heal:gain});
    }
    function direct(a, t, n, throughShield = true) {
      if (!t.alive || t.invulnerableT > 0) return hit(t,{blocked:true});
      const amount = Math.max(0, Math.round(n)), before = t.hp;
      const absorbed = throughShield ? 0 : Math.min(t.shield,amount);
      t.shield -= absorbed;
      t.hp = Math.max(0, t.hp-amount+absorbed);
      if (!t.hp) ctx.rescue(t,false);
      t.alive = t.hp > 0;
      const result = hit(t,{damage:Math.max(0,before-t.hp), absorbed});
      if (t.hp > before) result.hpSet = t.hp;
      if (t.alive) emergency(t,before);
      else transferMark(t);
      return result;
    }
    function strike(a, t, mult, options = {}) {
      if (!a.alive || !t?.alive) return;
      return C.damage(a,t,mult,rng,0,ctx,{passive:true,noFollowups:true,roleFollow:true,...options});
    }
    function mark(a) {
      const st = state(a), next = highest(foes(a));
      if (st.mark !== next && next && has(a,'hunt',3)) emit(a,'猎印',[hit(next)]);
      st.mark = next;
    }
    function marked(t) {
      return foes(t).some(u => has(u,'hunt',3) && state(u).mark === t);
    }
    function transferMark(t) {
      for (const u of foes(t)) {
        if (!has(u,'hunt',5) || state(u).mark !== t) continue;
        mark(u);
        if (!state(u).mark) continue;
        if (remaining.includes(u)) ctx.promote(u);
        else u.extra = true;
        refund(u,'星冕·影猎收割',60);
      }
    }
    function burn(a,t) {
      if (!t?.alive || t.invulnerableT > 0) return;
      const layers = t.s.burns;
      if (layers.filter(b => b.owner === a.uid).length >= 2) layers.splice(layers.findIndex(b => b.owner === a.uid),1);
      layers.push({owner:a.uid, power:power(a)*.3, turns:2});
      return hit(t);
    }
    function dots(t) {
      return [...(t.s?.burns || []), ...(t.s?.bleeds || []), ...(t.companyView?.().dots || [])];
    }
    function ignite(a,t) {
      const layers = dots(t).reduce((n,d) => n + (d.power || 0)*Math.max(0,d.turns),0);
      const burns = (t.equipment?.state.burns || []).reduce((n,b) => n +
        (b.damage + t.maxHp*(b.targetHP || 0)/100)*Math.max(0,b.until-ctx.round+1),0);
      const total = layers + burns + (t.dot || 0)*(t.dotT || 0);
      if (total > 0) emit(a,'薪火引爆',[direct(a,t,total,has(a,'ember',4))]);
    }
    function emergency(t,before) {
      if (before < .3*t.maxHp || t.hp >= .3*t.maxHp || state(t).saved) return;
      const support = allyWith(t,'rewind',3);
      if (support) {
        state(t).saved = true;
        emit(support,'瞬时回溯',[heal(support,t,.25*t.maxHp)]);
      }
    }
    function spendDoll(t,lethal = false) {
      if (!has(t,'puppet',4) || !state(t).dolls) return false;
      state(t).dolls--;
      if (lethal) {
        t.alive = true;
        t.hp = 1;
      }
      updateAttack(t);
      emit(t,'星偶替身',[hit(t,lethal ? {hpSet:1,rescued:true} : {})]);
      return true;
    }
    ctx.rescue = (t,...args) => {
      if (t.hp > 0) return true;
      if (spendDoll(t,true)) return true;
      if (has(t,'ember',5) && !state(t).fireSpent) {
        state(t).fireSpent = true;
        t.hp = Math.max(1,Math.round(t.maxHp*.15));
        t.alive = true;
        t.skillCooldown = 0;
        if (t.fstate) t.fstate.cooldown = 0;
        const rageDelta = 100-t.rage;
        t.rage = 100;
        emit(t,'星冕·不灭薪火',[{...shield(t,t,.4*t.maxHp),hpSet:t.hp,rescued:true,rageDelta}]);
        return true;
      }
      if (old.rescue?.(t,...args) || t.hp > 0) return true;
      const support = allyWith(t,'rewind',5);
      if (!support || revived.has(t.side)) return false;
      revived.add(t.side);
      t.alive = true;
      t.hp = Math.max(1,Math.round(.5*t.maxHp));
      const rageDelta = 50-t.rage;
      t.rage = 50;
      t.invulnerableT = Math.max(t.invulnerableT || 0,1);
      emit(support,'星冕·逆拨生时',[hit(t,{hpSet:t.hp,rescued:true,rageDelta})]);
      return true;
    };

    function opening(u, path, name) {
      const st = state(u), targets = [], target = foes(u).find(t => t.slot === u.slot) || C.normalTarget(u,foes(u));
      if (path === 'nova' || path === 'rewind') targets.push(charge(u,25));
      if (path === 'pierce') targets.push(charge(u,20));
      if (path === 'ember') targets.push(shield(u,u,.1*u.maxHp), burn(u,target));
      if (path === 'hunt') mark(u);
      if (path === 'mirror') targets.push(shield(u,u,.2*u.maxHp));
      if (path === 'array') for (const t of friends(u).filter(t => front(t) === front(u))) targets.push(shield(u,t,.08*t.maxHp));
      if (path === 'garden') for (const t of friends(u)) targets.push(shield(u,t,.06*t.maxHp));
      if (path === 'encore' && has(u,'encore',5)) targets.push(charge(u,25));
      if (path === 'puppet') {
        st.dolls = 1;
        updateAttack(u);
        targets.push(shield(u,u,.08*u.maxHp));
      }
      emit(u,name,targets);
    }
    ctx.startRound = () => {
      blockedDrain.clear();
      for (const u of live()) {
        const st = state(u);
        st.combo = st.assists = 0;
        if (st.disorder < ctx.round) u.roleDisorder = false;
        updateAttack(u);
      }
      old.startRound?.();
      for (const u of live()) {
        const st = state(u), r = role(u);
        if (!r) continue;
        if (st.opened) {
          if (has(u,'hunt') && !foes(u).includes(st.mark)) mark(u);
          continue;
        }
        st.opened = true;
        if (has(u,'hunt',5)) u.ehr = Math.min(100,u.ehr+25);
        const name = (r.tier === 5 ? '星冕·' : '初照·') + names[r.path];
        if (u.native.carry?.continuing) {
          if (has(u,'hunt')) mark(u);
          emit(u,name);
          continue;
        }
        opening(u,r.path,name);
        if (r.tier === 5 && r.secondary) opening(u,r.secondary,'副轨微光·'+names[r.secondary]);
      }
      flush();
    };
    ctx.speed = u => {
      const st = state(u);
      let rate = .06*st.crits + .08*st.bloom;
      if (allyWith(u,'encore',4)) rate += .12;
      if (ctx.round === 1) {
        if (has(u,'echo')) rate += .2;
        if (has(u,'hunt')) rate += .2;
        if (allyWith(u,'encore',1)) rate += .1;
      }
      return (old.speed?.(u) ?? u.spd*100)*(1+rate);
    };
    ctx.equipmentDefense = (a,t,o,crit,d) => {
      let defense = old.equipmentDefense?.(a,t,o,crit,d) ?? d;
      if (has(a,'pierce',4)) defense *= .65;
      if (has(a,'pierce',5)) defense *= .75;
      if (has(t,'puppet',5)) defense *= 1 + state(t).dolls*.15;
      if (friends(t).some(u => has(u,'array',3) && front(u) === front(t))) defense *= 1.25;
      return defense;
    };
    ctx.equipmentCrit = (a,t,o) => {
      let chance = old.equipmentCrit?.(a,t,o) || 0;
      if (o.skill && has(a,'nova',4) && state(a).energy === 4) chance += 100;
      if (marked(t)) chance += 20;
      return chance;
    };
    ctx.roleShieldDamage = (a,t,n,o) => {
      if (o.periodic && has(a,'ember',4)) return 0;
      return has(a,'pierce',3) ? Math.round(n*.65) : n;
    };
    ctx.adjustDamage = (a,t,n,o,crit) => {
      let value = old.adjustDamage?.(a,t,n,o,crit) ?? n;
      if (value <= 0 || t.side === a.side) return value;
      const st = state(a), area = o.aoe || o.roleArea || (!o.passive && action?.targets.length > 1);
      if (o.skill) {
        value *= 1 + st.energy*.08;
        if (has(a,'nova',5)) value *= 1.2;
      }
      if (has(a,'pierce',3)) value *= 1 + Math.floor((t.maxHp-t.hp)*10/t.maxHp)*.06;
      if (marked(t)) value *= 1.25;
      if (has(a,'hunt',4)) value *= 1 + .04*Math.min(10,Math.max(0,Math.floor((ctx.speed(a)-ctx.speed(t))/1000)));
      if (o.periodic && has(a,'ember',4)) value = Math.min(value,power(a)*1.8*(has(a,'ember',5) ? 1.4 : 1));
      if (!o.periodic && has(a,'echo',5)) {
        if (o.roleFollow || o.equipmentDerived || o.formationDerived) value *= 1.25;
        value *= 1 + .18*st.combo++;
      }
      if (st.boost && !o.periodic) {
        st.boost = false;
        value *= 1.25;
      }
      value *= 1 + .05*st.charge;
      if (allyWith(t,'array',5)) {
        value *= .88;
        if (crit && ctx.round <= 3) value *= .65;
      }
      if (area && allyWith(t,'array',4)) value *= .8;
      if (!area && !o.periodic) {
        const guard = alliesOf(t).find(u => has(u,'mirror',5));
        if (guard) {
          const part = Math.round(value*.3);
          const share = direct(a,guard,part,false);
          value -= part;
          emit(guard,'星冕·星垒天幕',[share]);
          reflect(guard,a,share.absorbed);
        }
      }
      return Math.max(0,value);
    };
    function reflect(t,a,absorbed) {
      if (!absorbed || !has(t,'mirror',3)) return;
      const targets = [];
      if (a.alive) targets.push(direct(t,a,absorbed*.65));
      if (t.alive) targets.push(heal(t,t,absorbed*.2));
      emit(t,'坚壁反震',targets);
      if (!t.shield && has(t,'mirror',5)) {
        const wave = foes(t).map(u => direct(t,u,absorbed*.65));
        emit(t,'星冕·星垒天幕',[...wave,...friends(t).map(u => charge(u,20))]);
      }
    }
    function refund(u,name,n) {
      // Some character profiles pay the rage cost after settling all their hits.
      if (action?.actor === u) action.refunds.push({name,n});
      else emit(u,name,[charge(u,n)]);
    }
    ctx.afterDamage = (a,t,h,o = {}) => {
      old.afterDamage?.(a,t,h,o);
      if (a.side === t.side || h.blocked || !(h.damage || h.absorbed)) return;
      const st = state(a);
      if (action?.actor === a && !o.passive) action.hit.add(t);
      if (has(a,'echo',4) && h.crit && st.crits < 5) {
        st.crits++;
        a.cd += 10;
        emit(a,'急弦·疾奏',[hit(a)]);
      }
      if (has(a,'echo',5) && st.combo >= 3 && !o.periodic && t.alive) {
        emit(a,'星冕·千弦叠浪',[direct(a,t,(h.damage+h.absorbed)*.25)]);
      }
      if (t.alive && has(a,'pierce',4) && t.hp*2 < t.maxHp) state(t).crack = ctx.round+1;
      if (has(a,'pierce',5) && a.alive && ctx.round >= st.nextPierce && (!t.alive || (h.absorbed && !t.shield))) {
        a.extra = true;
        st.nextPierce = ctx.round+2;
        refund(a,'星冕·贯日追斩',50);
      }
      if (front(t) && allyWith(t,'array',3)) {
        for (const u of friends(t).filter(u => !front(u))) state(u).charge = Math.min(5,state(u).charge+1);
      }
      reflect(t,a,h.absorbed);
      if (t.alive) emergency(t,t.hp+h.damage);
      else transferMark(t);
    };

    ctx.adjustShieldAmount = (a,t,n) => {
      if (t.roleDisorder) return 0;
      return (old.adjustShieldAmount?.(a,t,n) ?? n)*(has(a,'mirror',5) ? 1.3 : 1);
    };
    ctx.healingMultiplier = (a,t,...args) => {
      let factor = old.healingMultiplier?.(a,t,...args) ?? 1;
      if (has(a,'garden',5) || has(a,'rewind',5)) factor *= 1.3;
      const crack = state(t).crack >= ctx.round ? .6 : 1;
      if (!has(a,'garden',4)) return factor*crack;
      const cut = Math.min(80,Math.max(t.healCut || 0,...(t.equipment?.state.burns || []).map(b => b.healBlock || 0)));
      const original = (1-cut/100)*(t.healBlockT > 0 ? .5 : 1);
      return factor*(1+original*crack)/(2*original);
    };
    ctx.roleOverflow = (a,t,raw,actual) => {
      if (has(a,'garden',4) && raw > actual) emit(a,'溢疗生盾',[shield(a,t,raw-actual)]);
    };
    ctx.equipmentOverflow = (a,t,raw,actual) => {
      old.equipmentOverflow?.(a,t,raw,actual);
      ctx.roleOverflow(a,t,raw,actual);
    };
    ctx.onActualHeal = (a,t,n,...args) => {
      old.onActualHeal?.(a,t,n,...args);
      if (n <= 0) return;
      if (has(a,'garden',3)) {
        const cleansed = ctx.cleanse(t,1);
        if (!t.roleDisorder) state(t).bloom = Math.min(3,state(t).bloom+1);
        updateAttack(t);
        emit(a,'盛放',[hit(t,{cleansed})]);
      }
      if (has(a,'rewind',4)) emit(a,'回溯净化',[{...charge(t,20),cleansed:ctx.cleanse(t,2)}]);
    };
    ctx.cleanse = (u,count = 1) => {
      const removed = old.cleanse?.(u,count) || [], st = state(u);
      for (const key of ['disorder','crack','weakened']) {
        if (removed.length >= count || !(st[key] >= ctx.round)) continue;
        delete st[key];
        if (key === 'disorder') u.roleDisorder = false;
        if (key === 'weakened') updateAttack(u);
        removed.push(key);
      }
      return removed;
    };
    function disorder(a,t) {
      if (!has(a,'seal',3) || a.side === t.side || !t.alive || t.invulnerableT > 0) return;
      if (state(t).disorder !== ctx.round+1) emit(a,'失律',[hit(t)]);
      state(t).disorder = ctx.round+1;
      t.roleDisorder = true;
    }
    function protectRage(t) {
      if (blockedDrain.has(t.side)) return false;
      const guard = allyWith(t,'array',4);
      if (!guard) return false;
      blockedDrain.add(t.side);
      emit(guard,'磐石·守心',[hit(t)]);
      return true;
    }
    ctx.roleDrain = (a,t,n) => {
      if (!n || protectRage(t)) return 0;
      const delta = -Math.min(t.rage,n);
      t.rage += delta;
      if (delta < 0) disorder(a,t);
      return delta;
    };
    ctx.changeRage = (u,n,...args) => {
      if (n < 0 && protectRage(u)) return 0;
      const delta = old.changeRage(u,n,...args);
      if (delta < 0) disorder(action?.actor,u);
      return delta;
    };
    ctx.roleResistance = (a,t) => (t.res || 0)*(has(a,'seal',4) ? .7 : 1);
    const protectedFromControl = u => (has(u,'mirror',4) && u.shield > 0) || (has(u,'seal') && ctx.round === 1);
    function counterImmunity(a,t) {
      if (!has(a,'seal',4) || !t?.alive || t.invulnerableT > 0) return;
      state(t).weakened = ctx.round+1;
      updateAttack(t);
      emit(a,'明察·破律',[hit(t,{rageDelta:ctx.roleDrain(a,t,35)})]);
    }
    ctx.controlTarget = (a,t,key) => {
      const target = old.controlTarget ? old.controlTarget(a,t,key) : t;
      if (!target || target.boss || target.controlProtection || target.controlImmune || target.s?.immune ||
          target.s?.protectionUntil > target.s?.turns || protectedFromControl(target)) {
        counterImmunity(a,target || t);
        if (!target || protectedFromControl(target) || has(a,'seal',4)) return null;
      }
      return target;
    };
    ctx.debuff = (t,key,...args) => {
      if (hardControl.includes(key) && protectedFromControl(t)) {
        counterImmunity(action?.actor,t);
        return false;
      }
      return old.debuff?.(t,key,...args);
    };
    function observe(t) {
      const values = {};
      for (const key of [...hardControl,'silenceT',...buffs]) values[key] = control(t,key);
      return values;
    }
    function checkStatuses(a,t,before) {
      if (!t.alive) return;
      if (t.roleDisorder) for (const key of buffs) if (t[key] > before[key]) t[key] = before[key];
      for (const key of [...hardControl,'silenceT']) {
        if (control(t,key) <= before[key]) continue;
        if (key !== 'silenceT' && (protectedFromControl(t) || spendDoll(t))) {
          if (key === 'frozen') t.s.frozen = before[key];
          else t[key] = before[key];
        } else disorder(a,t);
      }
    }
    function debuffCount(t) {
      const st = state(t);
      return negative.filter(key => control(t,key) > 0).length + dots(t).length +
        (t.fstate?.marks || []).filter(m => m.debuff).length + (t.equipment?.state.burns || []).length +
        Object.values(t.equipment?.state.cuts || {}).filter(c => c.until >= ctx.round).length +
        ['crack','disorder','weakened'].filter(key => st[key] >= ctx.round).length;
    }
    ctx.startTurn = u => {
      const st = state(u);
      for (const judge of foes(u).filter(a => has(a,'seal',5))) {
        const count = debuffCount(u);
        if (!count || u.invulnerableT > 0) continue;
        const loss = direct(judge,u,Math.min(u.maxHp*.06*count,power(judge)*1.8));
        if (u.alive) loss.rageDelta = ctx.roleDrain(judge,u,12*count);
        emit(judge,'星冕·星律裁决',[loss]);
        if (!u.alive) break;
      }
      if (u.alive && st.garden && st.gardenUntil >= ctx.round) {
        emit(st.garden,'生机回响',[heal(st.garden,u,.08*u.maxHp),charge(u,15)]);
      }
      flush();
      if (!u.alive) return false;
      const started = old.startTurn?.(u) ?? u.alive;
      flush();
      return started && u.alive;
    };
    ctx.beginAction = (u,key,targets = []) => {
      if (!action || action.actor !== u) {
        action = {actor:u, hit:new Set(), refunds:[], before:new Map(live().map(t => [t,observe(t)]))};
      }
      action.targets = targets;
      old.beginAction?.(u,key,targets);
    };
    ctx.setActionTargets = targets => {
      if (action) action.targets = targets;
      old.setActionTargets?.(targets);
    };
    ctx.afterAction = (u,event,...args) => {
      old.afterAction?.(u,event,...args);
      if (!action) return;
      for (const [t,prior] of action.before) checkStatuses(u,t,prior);
      if (u.alive) for (const {name,n} of action.refunds) emit(u,name,[charge(u,n)]);
      if (event.skipped || event.passive || event.waited) return;
      const key = event.skill_key;
      action.ultimate = event.skill && (!key || key === 'ultimate' || key.endsWith('-skill-2'));
      action.normal = !event.skill;
      action.acted = true;
    };
    function afterNormal(u,target) {
      const weak = lowest(friends(u));
      if (has(u,'nova',2)) emit(u,'星辉·引潮',[charge(u,15)]);
      if (has(u,'pierce',2) && target?.alive) emit(u,'锐锋追击',[strike(u,target,.4)]);
      if (has(u,'echo',2) && target?.alive) emit(u,'急弦追击',[strike(u,target,.35)]);
      if (has(u,'hunt',2) && state(u).mark?.alive) emit(u,'疾猎追击',[strike(u,state(u).mark,.4)]);
      if (has(u,'ember',2) && target?.alive) emit(u,'炽心灼烧',[burn(u,target)]);
      if (has(u,'seal',2) && target?.alive) emit(u,'明察·削怒',[hit(target,{rageDelta:ctx.roleDrain(u,target,15)})]);
      if (has(u,'mirror',2)) emit(u,'坚壁护幕',[shield(u,u,.1*u.maxHp)]);
      if (has(u,'array',2)) emit(u,'磐石护幕',[shield(u,weak,.08*weak.maxHp)]);
      if (has(u,'rewind',2)) emit(u,'恒心回溯',[heal(u,weak,.08*weak.maxHp)]);
      if (has(u,'garden',2)) emit(u,'繁花回春',[heal(u,weak,.1*weak.maxHp)]);
      if (has(u,'encore',2) && alliesOf(u).length) emit(u,'轻灵充能',[charge(highest(alliesOf(u)),15)]);
      if (has(u,'puppet',2) && state(u).dolls < 2) {
        state(u).dolls++;
        updateAttack(u);
        emit(u,'补充星偶',[hit(u)]);
      }
    }
    function accelerate(u) {
      const t = highest(alliesOf(u));
      if (!t || t.roleDisorder) return;
      state(t).boost = true;
      if (has(u,'encore',5) && state(u).casts%2 === 1) {
        t.extra = true;
        emit(u,'星冕·双拍协奏',[hit(t),charge(u,35)]);
      } else {
        const index = remaining.indexOf(t);
        if (index > 0) {
          remaining.splice(index,1);
          remaining.splice(Math.floor(index*.6),0,t);
        }
        emit(u,'轻灵·协奏',[hit(t)]);
      }
    }
    function afterCast(u,targets) {
      state(u).casts++;
      if (has(u,'ember',3)) for (const t of targets) if (t.alive) ignite(u,t);
      if (has(u,'encore',3)) accelerate(u);
      if (has(u,'garden',5)) {
        const team = friends(u).filter(t => !t.roleDisorder);
        for (const t of team) Object.assign(state(t),{garden:u,gardenUntil:ctx.round+1});
        emit(u,'星冕·百花极境',team.map(t => hit(t)));
      }
      for (const a of friends(u)) {
        const st = state(a);
        if (has(a,'nova',3) && st.energy < 4 && !a.roleDisorder) {
          st.energy++;
          emit(a,'星能·'+st.energy+'层',[hit(a)]);
        }
        if (a !== u && has(a,'echo',3) && st.assists < 2 && foes(a).length) {
          st.assists++;
          emit(a,'弦影协战',[strike(a,C.normalTarget(a,foes(a)),.75)]);
        }
      }
    }
    function afterTurn(u,turn) {
      const st = state(u);
      if (turn.normal) afterNormal(u,[...turn.hit][0] || turn.targets.find(t => t.side !== u.side));
      if (turn.ultimate) afterCast(u,turn.hit);
      if (!u.alive) return;
      if (has(u,'hunt',3)) mark(u);
      if (has(u,'encore',4) && alliesOf(u).length) {
        const t = alliesOf(u).sort((a,b) => a.rage-b.rage || a.slot-b.slot)[0];
        emit(u,'轻灵·充能',[charge(t,15)]);
      }
      if (has(u,'nova',5) && ((ctx.round === 1 && !st.burst) || (turn.ultimate && st.casts%2 === 0))) {
        st.burst = true;
        emit(u,'星冕·极昼连发',foes(u).map(t => strike(u,t,.55,{ignoreDefense:1,roleArea:true})));
      }
      if (has(u,'puppet',3) && st.dolls && foes(u).length) {
        const rate = has(u,'puppet',5) ? 1.35 : 1;
        emit(u,'星偶炮击',[strike(u,C.normalTarget(u,foes(u)),.8*rate,{ignoreDefense:1})]);
        if (turn.ultimate && has(u,'puppet',5) && st.dolls === 2) {
          const amount = power(u)*rate;
          st.dolls = 0;
          updateAttack(u);
          emit(u,'星冕·天工合阵',foes(u).map(t => direct(u,t,amount)));
        }
      }
    }
    ctx.finishTurn = (u,...args) => {
      const turn = action;
      action = null;
      old.finishTurn?.(u,...args);
      if (turn?.acted && u.alive && turn.actor === u) afterTurn(u,turn);
      flush();
    };
    ctx.endRound = () => {
      old.endRound?.();
      for (const u of live()) {
        if (has(u,'array',5) && ctx.round <= 3) {
          emit(u,'星冕·不动如山',friends(u).map(t => hit(t,{cleansed:ctx.cleanse(t,1)})));
        }
      }
      flush();
    };
  }
  root.FrostRoleAwakening = Object.freeze({install});
})(typeof window === 'undefined' ? globalThis : window);
