"""Asserted v3 star-growth patches shared by runtime sync/import tools."""


def replace(source, before, after):
    if after in source:
        return source
    if source.count(before) != 1:
        raise ValueError('Star-growth runtime anchor changed: ' + before[:100])
    return source.replace(before, after)


def patch(scripts):
    scripts[11] = scripts[11].replace("i.quality==='genesis'", "i.quality==='origin'").replace('特殊模块需要曜光', '特殊模块需要星辉')
    scripts[12] = scripts[12].replace('芯片 · 神谕', '芯片 · 天启').replace('创世追加', '太初追加')
    scripts[17] = scripts[17].replace('曜光研究档', '星辉研究档')
    for old, new in [('radiant', 'stellar'), ('oracle', 'apocalypse'), ('genesis', 'origin')]:
        scripts[17] = scripts[17].replace("'"+old+"'", "'"+new+"'")
    s = scripts[11]
    s = replace(s, "'chipProtocols'].includes(k)", "'chipProtocols','starGrowth'].includes(k)")
    s = replace(s, 'const row={};', '''const row={};
        if(raw.starGrowth){const {b,cap}=raw.starGrowth;if(!Number.isFinite(b)||b<1||b>20||!Number.isFinite(cap)||cap<1||cap>1.3)throw Error('Invalid server star growth');row.starGrowth={b,cap};}''')
    s = replace(s, 'function chips(row={}){', '''const starBonus=(values,factor)=>Object.fromEntries(Object.entries(values).map(([key,value])=>[key,value>0&&!/_duration$|_limit$|_turns$|_every$/.test(key)&&!key.includes('cost')&&!['cast_reset40','cast_reset50','first_cast_crit','rescue_one','double_crit_leech','double_counter','low_double_leech','immortal','heal_cleanse','extra_action','burn_layers'].includes(key)?value*factor:value]));
  function chips(row={}){''')
    s = replace(s, 'const v=chipItem(i);add(flat,v.flat);add(bonus,v.bonus);', 'const v=chipItem(i);add(flat,v.flat,row.starGrowth?.b||1);add(bonus,starBonus(v.bonus,row.starGrowth?.b||1));')
    s = replace(s, 'const v=gemItem(i);add(flat,v.flat);add(bonus,v.bonus);', 'const v=gemItem(i);add(flat,v.flat,row.starGrowth?.b||1);add(bonus,starBonus(v.bonus,row.starGrowth?.b||1));')
    s = replace(s, "r.conversion[f.theme]});", "r.conversion[f.theme]},row.starGrowth?.b||1);")
    s = replace(s, 'if(rank>=(n+1)*15)add(bonus,v);', 'if(rank>=(n+1)*15)add(bonus,starBonus(v,row.starGrowth?.b||1));')
    s = replace(s, "add(bonus,{[k]:value},['burn_duration','cast_reset50','first_cast_crit','rescue_one'].includes(k)?1:power);", "add(bonus,starBonus({[k]:value*(['burn_duration','cast_reset50','first_cast_crit','rescue_one'].includes(k)?1:power)},row.starGrowth?.b||1));")
    s = replace(s, 'if(q>=4)add(bonus,{rage:4*power});if(q>=10)add(bonus,{first_cast:30*power});', 'if(q>=4)add(bonus,{rage:4*power},row.starGrowth?.b||1);if(q>=10)add(bonus,{first_cast:30*power},row.starGrowth?.b||1);')
    s = replace(s, 'add(curio.bonus,team);', 'curio.flat=add({},curio.flat,row.starGrowth?.b||1);curio.bonus=starBonus(curio.bonus,row.starGrowth?.b||1);add(curio.bonus,team);')
    s = replace(s, 'Math.min(cap,curio.bonus[k])', 'Math.min(cap*(row.starGrowth?.cap||1),curio.bonus[k])')
    scripts[11] = s
    s = scripts[12]
    s = replace(s, 'const state=()=>', 'const starCap=(u,value)=>value*(u.equipment?.loadout.starGrowth?.cap||1);\n  const state=()=>')
    s = replace(s, 'Math.min(60,p[key]||0)', 'Math.min(60*(rows[n].starGrowth?.cap||1),p[key]||0)')
    for before, after in [
        ('Math.min(60,rate)', 'Math.min(starCap(u,60),rate)'),
        ('clamp(guard(dst),0,45)', 'clamp(guard(dst),0,starCap(dst,45))'),
        ('clamp(reduction,0,45)', 'clamp(reduction,0,starCap(t,45))'),
        ('Math.min(30,leech)', 'Math.min(starCap(a,30),leech)'),
        ("let leech=b(a,'leech')", "const cultivation=root.FrostStarGrowth?.combinesLifeSteal(a)?(a.native?.lifeSteal||0)*100:0;let leech=cultivation+b(a,'leech')"),
        ("Math.min(150,b(t,'counter'))", "Math.min(starCap(t,150),b(t,'counter'))"),
        ("Math.min(150,b(t,'shield_counter'))", "Math.min(starCap(t,150),b(t,'shield_counter'))"),
        ('Math.min(reflect*2,t.def*1.5)', 'Math.min(reflect*2,t.def*starCap(t,1.5))'),
        ("let scale=[1,1.25,1.5][q-7]", "let scale=(u.equipment?.loadout.starGrowth?.b||1)*[1,1.25,1.5][q-7]"),
    ]:
        s = replace(s, before, after)
    scripts[12] = s
    scripts[18] = replace(scripts[18], 'const stats=root.FrostGrowth.statsWithProfile(original,p);', 'const stats=!ally&&input.starGrowthRules?root.FrostStarGrowth.stats(original,p,input.starGrowthRules):root.FrostGrowth.statsWithProfile(original,p);')
    scripts[18] = replace(scripts[18], 'if(a.native?.lifeSteal&&a.alive&&hit.damage)', 'if(a.native?.lifeSteal&&a.alive&&hit.damage&&!root.FrostStarGrowth?.combinesLifeSteal(a))')
    patch_role_awakening(scripts)


def patch_role_awakening(scripts):
    # Preserve the source defaults when no role has broken through a nexus.
    for index, name, expression in [(4, 'u', 'u.maxHp*.5'), (5, 't', 't.maxHp * 0.5'),
                                    (9, 't', 't.maxHp*.5'), (13, 'target', 'target.maxHp * .5')]:
        scripts[index] = replace(scripts[index], expression+')', f'{name}.maxHp*({name}.roleShieldCap??.5))')
    for index, before, after in [
        (6, 'Math.round(t.maxHp*0.5)', 'Math.round(t.maxHp*(t.roleShieldCap??.5))'),
        (6, 'Math.floor(t.maxHp*.5)', 'Math.floor(t.maxHp*(t.roleShieldCap??.5))'),
        # A lethal reflection can happen during a multi-step cast. Its next
        # self-cost must never give the defeated caster one phantom HP.
        (5, 'a.hp = Math.max(1, a.hp - Math.floor((a.hp * n) / 100));',
         'if (a.alive) a.hp = Math.max(1, a.hp - Math.floor((a.hp * n) / 100));'),
        (4, '(target.res||0)', '(ctx.roleResistance?.(source,target)??target.res??0)'),
        (5, '1 - t.res / 100', '1 - (ctx.roleResistance?.(a,t)??t.res) / 100'),
        (9, '1-t.res/100', '1-(ctx.roleResistance?.(a,t)??t.res)/100'),
        (9, 'function mark(a,t,key,turns=2,data={}){', 'function mark(a,t,key,turns=2,data={}){\n      if(t?.roleDisorder&&!data.debuff&&a.side===t.side)return null;'),
        (13, '1-controlled.res/100', '1-(context.roleResistance?.(actor,controlled)??controlled.res)/100'),
        (13, '1-(target.res||0)/100', '1-(base.roleResistance?.(owner,target)??target.res??0)/100'),
        (13, 'return (unit.atk ?? 0) * (statFactor(unit)', 'return (unit.atk ?? 0) * (unit.roleAttack??1) * (statFactor(unit)'),
        (13, 'unit.atk ?? 0) * statFactor(unit);', 'unit.atk ?? 0) * (unit.roleAttack??1) * statFactor(unit);'),
        (13, 'const absorbed = Math.min(target.shield, amount);', 'const absorbed = Math.min(target.shield, context?.roleShieldDamage?.(actor,target,amount,options)??amount);'),
        (13, 'encounter?.extend?.(context,all,rng,{impact,damage,snapshot,normalTarget,effectiveAttack,effectiveSpecial});',
         'encounter?.extend?.(context,all,rng,{impact,damage,snapshot,normalTarget,effectiveAttack,effectiveSpecial});\n    host.FrostRoleAwakening.install(context,all,[],rng);'),
        (13, 'context.requestOrdered=context.promote;', 'context.requestOrdered=context.promote;\n      context.roleOrder?.(remaining);'),
        (13, 'context.expireTurn(unit);context.record(event);', 'context.expireTurn(unit);context.roleReplay?.(event);context.record(event);'),
    ]:
        scripts[index] = replace(scripts[index], before, after)
