const WhaleMarket = (() => {
  'use strict';
  const Q=WhaleQuotes, {ports,icons,tales}=Q;
  const names=ports.map(p=>p.name), phase=['去程','中程','回程'];
  const modeNames={guide:'教学航单',daily:'每日航单',free:'自由试航'};
  const page=()=>document.getElementById('page-whale');
  const signed=n=>n>0?'+'+n:String(n);
  const number=n=>n.toLocaleString('zh-CN');
  const stamp=ms=>new Date(ms+28800000).toISOString().slice(5,16).replace('T',' ');
  const routeName=(s,to)=>names[s.at]+' → '+names[to];
  const cargo=(p,k)=>ports[p].goods[k];
  const shop=(p,k)=>ports[p].shops[k];
  const relay=b=>b.relay?icons[b.relay-1]+'系连灯 +13':'同系连灯 +5';
  const eligible=()=>SAVE.captain?.level>=90 && SAVE.cleared?.res_caravan;
  const order=b=>b.order.map(k=>icons[k]).join(' ＋ ');
  const image=(p,k)=>`<i aria-hidden="true" class="wm-item${p>=4?' outer':''}" style="background-position:${(3*p+k)%4*100/3}% ${Math.floor((3*(p%4)+k)/4)*50}%"></i>`;
  const btn=(key,label,cls='',attrs='')=>`<button type="button" data-wm="${key}" class="${cls}" ${attrs}>${label}</button>`;
  const hit=(key,label,cls)=>btn(key,`<span>${label}</span>`,'wm-hit '+cls,`aria-label="${label}"`);
  const back=(action='back')=>hit(action,'返回','wm-back');
  const row=(label,value)=>`<div class="wm-row"><span>${label}</span><b>${value}</b></div>`;
  const pressed=b=>`aria-pressed="${!!b}"`;
  const keyOf=w=>w?.active ? w.active.id+':'+w.active.legs.length+':'+!!w.active.landing : w?.last?.id;
  const lit=(w,id)=>!!(w?.lamps & 1<<id);
  const total=q=>(q||[]).reduce((sum,a)=>sum+a.left,0);
  const merchant=run=>run?.version>=8;
  const coin=run=>run.mode==='daily'?'金币':'试航金';
  const goldOf=run=>run.mode==='daily'?SAVE.gold:240*Q.scale(run.board)+run.paid;
  const ticketLimit=30;
  const defaultTradeScale=10;
  function bundles(boxes){
    const groups=new Map();
    boxes.forEach(({port,kind,cost},i)=>{
      const key=port+'-'+kind;
      if(!groups.has(key))groups.set(key,{port,kind,cost,ids:[]});
      groups.get(key).ids.push(i);
    });
    return [...groups.values()];
  }
  function listCargo(boxes){return bundles(boxes).map(g=>cargo(g.port,g.kind)+' ×'+g.ids.length).join('、')||'空舱';}
  function balance(run){return `${coin(run)} ${number(goldOf(run))}`;}
  function amount(cmd,id,n,minus,plus,name){
    const label=name+(cmd==='buy'?'进货量':'卖出量');
    return `<div class="wm-step">${btn(cmd+'Less:'+id,'−','',`aria-label="减少${label}" ${minus?'':'disabled'}`)}<b>${n}</b>${btn(cmd+'More:'+id,'＋','',`aria-label="增加${label}" ${plus?'':'disabled'}`)}</div>`;
  }
  function quoteRange(q){return signed(q.low.profit)+(q.low.profit===q.high.profit?'':' 至 '+signed(q.high.profit));}
  function merchantDeck(run,s){
    const b=run.board,scale=Q.scale(b),to=v.to,r=Q.route(b,s,to),q=Q.shipment(run,to,v.cargo,v.lock,SAVE.gold);
    const lights=run.legs.at(-1)?.light,market=b.market[s.at];
    const lots=r.buy.map((buy,k)=>{
      const qty=v.cargo.filter(x=>x===k).length,slots=b.weights[s.at][k];
      const canAdd=q.stock[k]>0&&q.weight+slots<=8&&q.purchase+q.freight+buy+slots*r.freight<=q.cash;
      const bid=r.sell[k]+(lights===k?4*scale:0)+(!to&&b.order.includes(k)?3*scale:0);
      return `<article class="wm-lot ${!market.stock[k]?'empty':''}">
        <div>${image(s.at,k)}<strong>${cargo(s.at,k)}</strong><small>${market.stock[k]?'余 '+q.stock[k]+' 箱':'售罄'} · ${slots} 格</small></div>
        <div><b>买 ${buy}　卖 ${bid}</b><small>${r.hot===k?'随潮 · ':''}${demand(b.market[to].demand[k])} · ${s.leg?trend(market.change[k]):icons[k]+'系'}</small></div>
        ${amount('buy',k,qty,qty>0,canAdd,cargo(s.at,k))}
      </article>`;
    }).join('');
    const label=!q.manifest.length?'请先装货':q.purchase+q.freight>q.cash?'余额不足，请减货或换港':'开船';
    return `${back()}${btn('map',routeName(s,to),'wm-routehead')}${btn('prices','八港比价','wm-money')}
      <section class="wm-stall">
        <header><b>${names[s.at]}货栈</b><span>${Q.eventName(market)}</span></header>
        ${lots}
        <div class="wm-space"><b>船舱 ${q.weight} / 8 格</b><div>${Array.from({length:8},(_,i)=>'<i class="'+(i<q.weight?'full':'')+'"></i>').join('')}</div></div>
        <p>${run.hold?.length?'留舱　'+listCargo(run.hold):'轻货占 1 格，重货占 2 格。可单箱启航。'}</p>
      </section>
      <section class="wm-account">
        <h2>${names[to]} · 预计全卖</h2><p>${Q.eventName(b.market[to])}</p>
        ${row('可用'+coin(run),number(q.cash))}${row('进货 '+v.cargo.length+' 箱','−'+q.purchase)}${row('运费 '+r.freight+' 金 / 格','−'+q.freight)}
        ${row('预计货款',q.low.sales===q.high.sales?q.high.sales:q.low.sales+' ~ '+q.high.sales)}
        <p>${icons[r.hot]}系随潮 · 晴 ${r.chance}%　+${r.up} / −${r.down}</p>
        ${btn('insure',!s.lock?'定潮已用':v.lock?'✓ 锁定晴潮 · 撤销':'定潮 · 锁定晴潮','',pressed(v.lock)+(!s.lock||!q.hits?' disabled':''))}
        <strong class="${q.high.profit<0?'loss':''}">${q.manifest.length?'净利 '+quoteRange(q):'等待装货'}</strong>
        <small>${q.ready?'已计成本、运费与同系压价':label}</small>
      </section>
      <div class="wm-actions">${btn('suggest','稳运建议','wm-steady')}${btn('ship','开船','wm-sail',q.ready?'':'disabled')}</div>`;
  }
  function saleQuote(run){
    const t=run.legs.at(-1).trade;
    return Q.sale(t.manifest,t.bids,t.demand,v.sold,t.freight,Q.scale(run.board));
  }
  function resale(run,t,q){
    const at=run.legs.at(-1).to,b=run.board,scale=Q.scale(b),targets=Q.destinations(Q.current(run.legs),b);
    const lines=bundles(t.manifest).map(({port,kind,ids})=>{
      const offers=targets.map(to=>{
        const leg=b.routes[at+'-'+to],freight=leg.freight*b.weights[port][kind];
        const bid=port===to?b.routes[to+'-'+at].buy[kind]-4*scale:b.routes[port+'-'+to].sell[kind];
        return {to,value:bid+(!to&&b.order.includes(kind)?3*scale:0)-freight};
      }).sort((a,b)=>b.value-a.value);
      const offer=offers[0],now=q.lines[ids.filter(i=>v.sold.includes(i)).at(-1)??ids[0]];
      return `<div>${cargo(port,kind)}　现卖 ${now}　·　${names[offer.to]} ${offer.value}　${margin(offer.value-now)}</div>`;
    });
    return `<div class="wm-resale"><strong>留一箱转卖？</strong>${lines.join('')}<small>对比当前末箱与下港首箱，已扣下程运费。行情会变，未计下程潮价。</small></div>`;
  }
  function landing(run){
    const leg=run.legs.at(-1),t=leg.trade,to=leg.to,scale=Q.scale(run.board),q=saleQuote(run),left=t.manifest.length-v.sold.length;
    const rows=bundles(t.manifest).map(({port,kind,cost,ids})=>{
      const selected=ids.filter(i=>v.sold.includes(i)),qty=selected.length,prices=selected.map(i=>q.lines[i]);
      const bid=qty?prices[0]+(qty>1?' → '+prices.at(-1):''):q.lines[ids[0]];
      return `<div class="wm-sale-row">${image(port,kind)}<span><b>${cargo(port,kind)} ×${ids.length}</b><small>${names[port]}进价 ${cost}</small></span>
        <span>${bid}<small>每箱递减 ${(4-t.demand[kind])*scale}</small></span>
        ${to?amount('sell',ids[0],qty,qty>0,qty<ids.length,cargo(port,kind)):'<b>全卖 ×'+qty+'</b>'}
        <b>${prices.reduce((n,x)=>n+x,0)} 金</b></div>`;
    }).join('');
    return `${btn('home','‹ 灯市','wm-back')}<div class="wm-quay">
      <header><h2>${names[to]} · 到港交货</h2><span>${leg.lock?'定潮':leg.sun?'晴潮':'雾潮'} · ${icons[t.route.hot]}系每箱 ${leg.sun?'+'+t.route.up:'−'+t.route.down}</span></header>
      <div class="wm-unload"><section class="wm-manifest"><div class="wm-sale-row tablehead"><b>船货</b><b>成交单价</b><b>卖出量</b><b>货款</b></div>${rows}
        <p>${to?'同系货越卖越便宜。可留一部分转运，下程按重量再收运费。':'长栈收齐全船货物。夜单 '+order(run.board)+' 每箱加 '+(3*scale)+' 金。'}</p>
        ${to?resale(run,t,q)+btn('all',left?'全部卖出':'全部留舱','wm-all'):''}
      </section><aside class="wm-pay">
        <b>${balance(run)}</b>${row('货款 · '+v.sold.length+' 箱','+'+q.sales)}${row('已售货物成本','−'+q.basis)}${row('本程运费','−'+t.freight)}
        <strong>本程净利　${margin(q.profit)}</strong><small>留舱 ${left} 箱 · 成本留到卖出时计</small>
        ${to?`<div class="wm-lightpick"><small>点亮店铺 · 下程该店进货每箱多卖 ${4*scale} 金</small><div>${q.filled.map((n,k)=>n?btn('shop:'+k,shop(to,k),'',pressed(v.light===k)):'').join('')}</div></div>`:'<p>结清后归航</p>'}
        ${btn('sell',v.sold.length?'收款 '+q.sales+' 金':'留舱续航','wm-confirm')}
      </aside></div></div>`;
  }
  function merchantBill(run){
    const sum=key=>run.legs.reduce((n,l)=>n+l.trade[key],0);
    return `${hit('home','返回灯市','wm-seal')}<section class="wm-billpaper">
      ${row('售出',run.legs.reduce((n,l)=>n+l.trade.sold.length,0)+' 箱')}${row('货款','+'+sum('sales'))}${row('进货','−'+sum('purchase'))}${row('运费','−'+sum('freight'))}
      <hr><strong>净利 ${signed(run.total)} 金</strong><small>${run.mode==='daily'?'已逐程结清 · 计入账号金币':'模拟交易 · 不影响账号金币'}</small>
    </section>${hit('review','复盘','wm-review')}${hit('train','去培养','wm-train')}`;
  }
  function merchantReview(run){
    return run.legs.map((leg,i)=>{
      const t=leg.trade,from=i?run.legs[i-1].to:0,q=Q.sale(t.manifest,t.bids,t.demand,t.sold,t.freight,Q.scale(run.board));
      return `<h3>${phase[i]} · ${names[from]} → ${names[leg.to]}　${leg.sun?'晴潮':'雾潮'}　净利 ${margin(leg.profit)}</h3>
        <p>进货 −${t.purchase}　运费 −${t.freight}　收款 +${t.sales}　现金变动 ${signed(t.sales-t.purchase-t.freight)}</p>
        ${t.manifest.map((x,j)=>row(names[x.port]+' · '+cargo(x.port,x.kind)+'　成本 '+x.cost,t.sold.includes(j)?'成交 '+q.lines[j]+' 金':'留舱转运')).join('')}`;
    }).join('')+'<p>净利按已售货物的原始成本计算。留舱货物只在首次进货时扣款。</p>';
  }
  let v;
  function resetCargo(run){
    const s=Q.current(run.legs);
    v.sold=(run.hold||[]).map((_,i)=>i);
    const targets=Q.destinations(s,run.board);
    v.to=targets.includes(3)&&s.leg===1 ? 3 : targets[0];
    v.cargo=[];v.light=-1;v.lock=false;v.mission=false;
  }
  function state(w){
    if(!v || v.epoch!==Store.sessionEpoch){
      v={epoch:Store.sessionEpoch,scene:'home',panel:'',lamp:0,tab:0};
    }
    if(v.key!==keyOf(w) || v.day!==w?.day || !v.mode){
      const changed=v.key!==keyOf(w);
      v.mode=!w?.taught?'free':w.tickets?.length?'daily':'free';
      v.day=w?.day;v.key=keyOf(w);
      if(changed){
        v.scene=w?.active ? (w.active.landing?'landing':w.active.legs.length?'port':'map') : (w?.last && ['deck','landing'].includes(v.scene)?'bill':'home');
        v.panel='';
        if(w?.active)resetCargo(w.active);
      }
    }
  }
  function clear(){v=null;page()?.replaceChildren();}
  function navTools(){
    return `<nav class="wm-tools">${v.scene!=='home'?btn('home','灯市'):''}${v.scene!=='home'&&v.scene!=='album'?btn('album','灯册'):''}${btn('rules','航规说明')}</nav>`;
  }
  function home(w){
    const run=w?.active, daily=w?.tickets?.[0],t=run||(v.mode==='daily'?daily:null);
    const mode=run?.mode||v.mode;
    const num=w?.tickets?.length||0;
    const credit=Math.floor(total(w?.costs)/4);
    const trialCash=240*(t?Q.scale(t.board):defaultTradeScale);
    let info;
    if(!w)info=`<b>开市条件</b><p>船长达到 90 级</p><p>通关「星砂护商线」基础档</p><small>当前 Lv.${SAVE.captain?.level||1}</small>`;
    else info=`<b>${run?(run.landing?'到港待售':phase[run.legs.length]+' · 续航'):modeNames[mode]}</b>
      ${t||mode==='guide'?`<strong>夜单　${t?order(t.board):'火 ＋ 丝'}</strong>`:'<strong>八港随机行情</strong>'}
      <span>${run?stamp(t.until)+' 截航':mode==='daily'?stamp(t.until-1)+' 到期':mode==='guide'?'费红绡带你跑一趟':'24 种特产 · 不耗单'}</span>
      ${merchant(t)||!t&&mode==='free'?`<b>${mode==='daily'?'实金跑商':'模拟跑商'}</b><span>${mode==='daily'?'逐程收付 · 可能亏损':`本金 ${trialCash} · 不扣金币`}</span>`:t?.cap?`<b>上限 ${number(t.cap)} 金</b><span>归港 +${t.bonus||0} · 可再兑 ${number(Math.min(t.cap-(t.bonus||0),credit))}</span>`:'<b>灯册试航</b><span>本期无金币</span>'}`;
    return `${back('exit')}${btn('tickets',`航单 ${num}/${ticketLimit}`,'wm-count')}
      <button class="wm-ticket" data-wm="tickets" aria-label="查看航单与金币">${info}</button>
      ${hit('prices','海图','wm-chart')}
      ${hit('album','灯册','wm-book')}
      <div class="wm-modes">${w&&!run?Object.keys(modeNames).filter(k=>k!=='daily'||daily).map(k=>btn('mode:'+k,modeNames[k],'',pressed(v.mode===k))).join(''):''}
      ${run?btn('abandon','弃航'):''}${w?.last?btn('bill','上次账单'):''}</div>${hit('start',run?'继续航行':!w?'前往护商线':'登船','wm-embark')}`;
  }
  const tradePoints=[[13,73],[37,30],[63,30],[54,50],[42,73],[12,30],[23,50],[67,69]];
  const trend=n=>n>0?'▲'+n:n<0?'▼'+(-n):'持平';
  const demand=n=>['积压','饱和','平稳','紧俏','急缺'][n+2];
  const margin=n=>`<b class="wm-margin ${n<0?'loss':''}">${signed(n)}</b>`;
  function tradeMap(run,s,to,r,dest){
    const b=run.board,scale=Q.scale(b),src=b.market[s.at],dst=b.market[to],cash=merchant(run)?goldOf(run):Q.cash(b,s,r);
    const carry=merchant(run)&&run.hold?.length?Q.shipment(run,to,[],false,SAVE.gold):null;
    const foot=merchant(run)?`${coin(run)} ${number(cash)}　·　运费 ${r.freight} 金 / 格　·　累计净利 ${signed(s.total)}<br>${carry?'留舱 '+run.hold.length+' 箱　转卖净利 '+quoteRange(carry):'夜单 '+order(b)+' 每箱 +'+(3*scale)}`:`行钱 ${cash}　·　商利 ${signed(s.total)}<br>夜单 ${order(b)} +15　·　${relay(b)}`;
    const path=[0,...run.legs.map(l=>l.to),to].map(i=>tradePoints[i].join(',')).join(' ');
    return `${btn('home','‹ 灯市','wm-back')}
      <div class="wm-progress">${phase[s.leg]}　·　${routeName(s,to)}</div>
      <svg class="wm-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${path}"/></svg>
      ${tradePoints.map(([x,y],i)=>btn('dest:'+i,`<span>${s.at===i?'⚓ ':''}${names[i]}</span>`,'wm-node '+(s.at===i?'here':''),`style="left:${x}%;top:${y}%;--y:${y};--x:${x}" aria-label="${names[i]}" ${pressed(i===to)} ${dest.includes(i)?'':'disabled'}`)).join('')}
      <section class="wm-exchange">
        <h2>${names[to]}收货行</h2><strong>${Q.eventName(dst)}</strong>
        <div class="wm-bids"><span>出货</span><span>买 → 卖</span><span>差价</span></div>
        ${r.buy.map((buy,k)=>`<div class="wm-bids">${image(s.at,k)}<span>${cargo(s.at,k)}<small>${src.stock[k]?'余 '+src.stock[k]+' 箱':'已售罄'}</small></span><span>${buy} → ${r.sell[k]}<small>${demand(dst.demand[k])} · ${icons[k]}系</small></span>${src.stock[k]?margin(r.sell[k]-buy):'—'}</div>`).join('')}
        <p>${merchant(run)?icons[r.hot]+'系':cargo(s.at,r.hot)}随潮　晴 ${r.chance}%<br>每箱晴 +${r.up} ／ 雾 −${r.down}</p>
        ${btn('prices','八港比价','wm-compare')}
      </section>
      <aside class="wm-mapnote"><b>${names[s.at]} · ${Q.eventName(src)}</b>　${foot}</aside>
      ${btn('deck','去配货　›','wm-equip')}`;
  }
  const points=[[18.3,69.6],[28.4,33.7],[65,30.4],[60,55]];
  function map(run,s){
    const b=run.board,to=v.to,r=Q.route(b,s,to),dest=Q.destinations(s,b);
    if(b.market)return tradeMap(run,s,to,r,dest);
    const path=[0,...run.legs.map(l=>l.to),to].map(i=>points[i].join(',')).join(' ');
    return `${back('home')}
      <div class="wm-progress">${phase.map((name,i)=>i===s.leg?`<em>◆ ${name}</em>`:name).join('　·　')}</div>
      <svg class="wm-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${path}"/></svg>
      ${points.map(([x,y],i)=>btn('dest:'+i,`<span>${names[i]}</span>`,'wm-node '+(s.at===i?'here':''),`style="left:${x}%;top:${y}%;--y:${y};--x:${x}" aria-label="${names[i]}" ${pressed(i===to)} ${dest.includes(i)?'':'disabled'}`)).join('')}
      <section class="wm-route"><b>${names[to]}</b><span>晴潮 ${r.chance}%</span>${image(s.at,r.hot)}<b>${cargo(s.at,r.hot)}</b>
        <span>晴 +${r.up}　雾 −${r.down}</span><hr>${r.sell.map((price,k)=>row(cargo(s.at,k),r.buy[k]+'→'+price)).join('')}</section>
      <aside class="wm-mapnote">${run.mode==='guide'?['首程去白礁，给潜铺送盏灯。','推荐炉京，带上月珠和云帆。','回长栈，铜灯和锦缎正好凑齐夜单。'][s.leg]:ports[to].note}<br>${routeName(s,to)}　·　夜单 ${order(b)} +15　·　${relay(b)}</aside>
      ${btn('prices','全程报价','wm-prices')}${hit('deck','去配货','wm-equip')}`;
  }
  function preview(b,s,lock=v.lock){return Q.quote(b,s,v.to,v.cargo[0],v.cargo[1],v.light,lock,v.mission);}
  function breakdown(a){
    if(!a)return '';
    return [['售差',a.sales-a.cost],['压价',-a.dump],['让利',-a.fee],['上港',a.boost],['连灯',a.relay],['夜单',a.basket],['委托',a.missionBonus]].filter(([,n])=>n).map(([k,n])=>k+signed(n)).join(' ');
  }
  function goods(b,s,r,k){
    const src=b.market?.[s.at],qty=v.cargo.filter(x=>x===k).length;
    const left=src?src.stock[k]-qty:2-qty;
    const level=src?(left?'余'+left+'箱':qty?'已装完':'售罄'):'';
    const delta=src&&s.leg?trend(src.change[k]):'';
    const badge=src?`<small class="wm-stock">${level}</small>`:'';
    const details=src?`<span class="wm-spread">${delta||demand(b.market[v.to].demand[k])}　差 ${margin(r.sell[k]-r.buy[k])}</span>`:'';
    return btn('load:'+k,`${image(s.at,k)}${badge}<div><b>${cargo(s.at,k)} <small>${icons[k]}</small></b><span>买 ${r.buy[k]}　卖 ${r.sell[k]}</span>${details}${s.light===k?`<em>上港 +${b.shops[s.at][k]}</em>`:''}</div>${qty?`<i>✓${qty===2?'2':''}</i>`:''}`,'wm-good',pressed(qty>0)+(src&&!left?' disabled':''));
  }
  function deck(run,s){
    if(merchant(run))return merchantDeck(run,s);
    const b=run.board,to=v.to,r=Q.route(b,s,to),a=preview(b,s),offer=Q.charter(b,s,to);
    const cost=v.cargo.reduce((n,k)=>n+r.buy[k],0),hasTide=s.lock&&v.cargo.includes(r.hot);
    const cash=Q.cash(b,s,r),support=cash-72-s.total;
    const pair=v.cargo[0],canRepeat=pair!=null&&Q.quote(b,s,to,pair,pair);
    const hint=!b.market?'商会垫付 72 行钱 · 同货两箱 −14':pair==null?'买低卖高 · 点选装船，点舱卸货':canRepeat?'再装同货压价 '+canRepeat.dump:'余货或行钱不足，请搭配其他货物';
    const range=a?signed(a.low)+(a.low===a.high?'':' 至 '+signed(a.high)):'';
    const tip=b.market?`<span>${names[s.at]} · ${Q.eventName(b.market[s.at])}</span><span>${names[to]} · ${Q.eventName(b.market[to])}</span>`:run.mode==='guide'?['灯油 ＋ 梅糖，点潜铺，保留定潮','月珠 ＋ 云帆，点灯坊，使用定潮','铜灯 ＋ 锦缎，交齐夜单'][s.leg]+' · 教学不接委托':(s.leg===2?'夜单 '+order(b)+' +15':relay(b))+'　·　点货装船，点舱卸货';
    return `${back()}${btn('map',routeName(s,to),'wm-routehead')}${btn('prices',`行钱 ${cash-cost} / ${cash}`,'wm-money')}
      <div class="wm-tip">${tip}</div>
      <section class="wm-goods">${r.buy.map((_,k)=>goods(b,s,r,k)).join('')}</section>
      ${b.market?btn('prices',`八港比价<small>${support>0?'商会垫 '+support:'商利 '+signed(s.total)}</small>`,'wm-bookprice'):''}
      <section class="wm-hold">${[0,1].map(i=>btn('remove:'+i,v.cargo[i]!=null?image(s.at,v.cargo[i]):'＋','wm-box',`aria-label="${v.cargo[i]!=null?'卸下'+cargo(s.at,v.cargo[i]):'空舱'}"`)).join('')}</section>
      <section class="wm-weather"><b>${cargo(s.at,r.hot)}随潮　晴 ${r.chance}%</b><span>每箱　晴 +${r.up}　雾 −${r.down}</span>
        ${btn('tide',!s.lock?'定潮已用':v.lock?'✓ 已定潮 · 撤销':hasTide?'定潮 · 锁晴':'装随潮货可定潮','',pressed(v.lock))}</section>
      <section class="wm-light">${to?`<span>${v.light<0?'开铺 −21　·　下程加价':`下程带${cargo(to,v.light)}，开铺净${signed(b.shops[to][v.light]-21+(a?.relay||0))}`}</span><div>${[-1,...new Set(v.cargo)].map(k=>btn('light:'+k,k===-1?'直卖':shop(to,k)+' +'+b.shops[to][k],'',pressed(v.light===k))).join('')}</div>`:`<span>长栈夜单　${order(b)}　+15</span>`}
        ${btn('mission',`${v.mission?'✓ 已接':'可选'} · ${offer.name} +${offer.pass} / ${offer.fail}<br>${offer.desc}`,'wm-offer',pressed(v.mission))}</section>
      <section class="wm-sum" aria-live="polite"><span>${a?breakdown(a):hint}</span>
        <b class="${a?.high<0?'loss':''}">${a?'商利　'+range:'还差 '+(2-v.cargo.length)+' 箱'}</b>
        <small>${a?`最差 ${signed(a.low)}　·　预计 ${a.avg.toFixed(1)}　·　${v.lock?'锁晴':'不定潮'}`:b.market&&s.leg?'▲▼ 为进价较上一程的变化':'选满两箱才能开船'}</small></section>
      <div class="wm-actions">${a&&b.market?`<strong class="wm-netbar ${a.high<0?'loss':''}">商利　${range}　·　预计 ${a.avg.toFixed(1)}</strong>`:''}${btn('steady','稳运建议','wm-steady')}${btn('sail','开船','wm-sail',a?'':'disabled')}</div>`;
  }
  function tide(run,s){
    const b=run.board,a=preview(b,s,false),locked=preview(b,s,true);
    return `${back('deck')}<span class="wm-from">${routeName(s,v.to)}</span><b class="wm-phase">${phase[s.leg]}</b>
      <b class="wm-fog">${signed(a.low)}</b><b class="wm-sun">${signed(locked.high)}</b>
      <div class="wm-locktext">锁晴保底 ${signed(locked.high)} 商利<br>${locked.relay?'同系连灯 +'+locked.relay:cargo(s.at,Q.route(b,s,v.to).hot)+'随潮'}</div>
      ${btn('deck','保留定潮','wm-spare')}${hit('lock','锁定晴潮','wm-lock')}`;
  }
  function port(run){
    const a=run.legs.at(-1),from=run.legs.at(-2)?.to||0,k=a.light,to=a.to,s=Q.current(run.legs.slice(0,-1));
    if(a.trade){
      const t=a.trade,p=run.board.market[to];
      return `${back('home')}<span class="wm-portname">${names[to]}</span>
        <b class="wm-net">${phase[s.leg]}净利　${margin(a.profit)}</b>
        <h2 class="wm-title">${k<0?'货款结清':shop(to,k)+'亮了'}</h2>
        <b class="wm-boost">收款 ${t.sales} 金</b>
        <div class="wm-trade">${bundles(t.manifest).slice(0,3).map(g=>`<span>${image(g.port,g.kind)}${cargo(g.port,g.kind)}</span>`).join('')}</div>
        <p class="wm-story">${k<0?'已售 '+t.sold.length+' 箱，留舱 '+(run.hold?.length||0)+' 箱。'+ports[to].note:tales[to][k]}</p>
        <aside class="wm-arrival">${names[to]} · ${Q.eventName(p)}<br>进价变化　${p.change.map((n,i)=>cargo(to,i)+' '+trend(n)).join('　')}</aside>
        ${btn('review','现金变动 '+signed(t.sales-t.purchase-t.freight)+'　查看复盘','wm-delta')}${hit('map','接着跑','wm-next')}`;
    }
    const quote=Q.quote(run.board,s,to,...a.cargo,k,a.lock,a.mission,a.deal);
    return `${back('home')}<span class="wm-portname">${names[to]}</span>
      <b class="wm-net">${phase[s.leg]}入账 <em>${signed(a.profit)}</em></b>
      <h2 class="wm-title">${k<0?'顺利抵港':shop(to,k)+'亮了'}</h2>
      <b class="wm-boost">${k<0?'两箱已结清':`下程${cargo(to,k)} +${run.board.shops[to][k]}`}</b>
      <div class="wm-trade">${[0,1].map(i=>{const p=i?to:from,id=k<0?a.cargo[i]:k;return `<span>${image(k<0?from:p,id)}${cargo(k<0?from:p,id)}</span>`;}).join(k<0?'＋':'➜')}</div>
      <p class="wm-story">${k<0?ports[to].note:tales[to][k]}</p>
      ${btn('review',`${a.lock?'定潮':a.sun?'晴潮':'雾潮'} · 较预期 ${signed(+(a.profit-quote.avg).toFixed(1))}　查看复盘`,'wm-delta')}
      ${a.deal?`<aside class="wm-arrival">${names[to]} · ${Q.eventName(run.board.market[to])}<br>进价变化　${run.board.market[to].change.map((n,i)=>cargo(to,i)+' '+trend(n)).join('　')}</aside>`:''}
      ${hit('map','接着跑','wm-next')}`;
  }
  function bill(w){
    const run=w.last;
    if(merchant(run))return merchantBill(run);
    const pending=w.due?.find(x=>x.id===run.id),need=65+run.level*40-SAVE.gold;
    return `${hit('home','返回灯市','wm-seal')}
      <section class="wm-billpaper">${run.legs.map(a=>row(names[a.to],signed(a.profit))).join('')}
        <hr>${row('商利',run.total)}${row('分成',run.share+'%')}
        ${run.cap?`<strong>到账 ${number(run.paid)} 金</strong><small>归港奖 ${run.bonus||0} · 培养分成 ${run.earned-(run.bonus||0)}<br>待兑 ${pending?.left||0}　${pending?stamp(pending.until-1)+' 到期':need>0?'距参考技能价差 '+need+' 金':'已够参考技能价'}</small>`:`<strong>灯册试航</strong><small>本单无金币　·　最佳商利 ${w.best}</small>`}
      </section>${hit('review','复盘','wm-review')}${hit('train','去培养','wm-train')}`;
  }
  function album(w){
    const ids=Array.from({length:(ports.length-1)*3},(_,i)=>i),p=1+Math.floor(v.lamp/3),k=v.lamp%3;
    const offset=v.lamp<9?0:9;
    return `${hit('closeAlbum','返回','wm-albumback')}<b class="wm-litcount">已点亮 ${ids.filter(id=>lit(w,id)).length}/${ids.length}</b>
      <div class="wm-regions">${[0,9].map((n,i)=>btn('region:'+n,['内海三港','外海四港'][i],'',pressed(offset===n))).join('')}</div>
      <section class="wm-grid ${offset?'outer':''}">${ids.slice(offset,offset?ids.length:9).map(i=>{
        const at=1+Math.floor(i/3),key=i%3;
        return btn('lamp:'+i,`${offset||lit(w,i)?image(at,key):''}<span>${shop(at,key)}</span>`,lit(w,i)?'lit':'',`data-port="${names[at]}" aria-label="${names[at]}${shop(at,key)}，${lit(w,i)?'已点亮':'未点亮'}" ${pressed(i===v.lamp)}`);
      }).join('')}</section>
      <div class="wm-tale">${lit(w,v.lamp)?tales[p][k]:`载上「${icons[k]}」系货物，去${names[p]}点亮${shop(p,k)}。`}</div>
      ${btn('revisit',lit(w,v.lamp)?'重访'+names[p]:'去点灯','wm-revisit')}`;
  }
  const guide=[
    ['登船',[
      ['先跑一趟','从长栈出发，依次走两个不同外港，第三程回长栈。每日和自由航单有八港、24 种特产。点海图选港，「八港比价」可切换货源港查 56 条航段。教学沿用四港固定报价。'],
      ['航单','船长满 90 级并通关星砂护商线基础档后，北京时间每天十张，含当天保留三天，最多保留 30 张，先用最早到期的。登船即占单，24 小时内可续跑，弃航不补。'],
      ['试航','教学和自由试航不限次数，不耗航单、金币或体力。点亮店铺可在灯册重读故事。每日航单用账号金币做生意，试航使用模拟资金。']]],
    ['进货',[
      ['装多少自己定','船舱有 8 格，轻货每箱占 1 格，重货占 2 格。用加减号调数量，装一箱也能开船。各条航线共用出发港库存，换港不能刷货。'],
      ['看懂行情','抢购消耗同系库存，补货增加供应。当地货少则进价高，目的港短缺则收价高。成交会补充当地库存，晴雾和事件也会影响下一程行情。▲▼ 为进价较上程的变化。'],
      ['运费与定潮','航线越远，运费越贵。每程按实际占用格数收取，留舱也付运费。随潮货每箱同涨同跌，全程可定潮一次锁晴。'],
      ['稳运建议','比较当前航线全卖时的最差净利，自动试配一个组合。会考虑定潮，装好后可以再改。']]],
    ['卖货',[
      ['到港再定卖几箱','抵港后按实际晴雾报价。点击减号可留货，下一程可继续带着旧货或另购新货。最后回长栈时全部结清。'],
      ['越卖越便宜','按装船顺序计算同系供给。首箱按到港价，之后每多卖一箱，单价再少 20 至 60 金，最低 10 金。急缺时压价少，积压时压价重。'],
      ['点灯与夜单','在外港卖出一种货，即可免费点亮该系店铺。下程从这家新买的货每箱卖价加 40 金。回长栈时，夜单指定的两系货物每箱各加 30 金。']]],
    ['留舱',[
      ['跨港转卖','留舱货物保留产地和成本。下一程按原产地到新港的收购价卖出，再算本程潮价。运回原产地按当地进价减 40 金收购。'],
      ['留出路费','若把钱都拿去进货，下一程可能没钱付运费。建议卖出一部分回笼资金。'],
      ['中断航行','刷新可续航。实金航单弃航或到期，抵港待售的货按到港价全部卖出，已选择留舱的货按每箱成本八折回收，向下取整，运费不退。']]],
    ['结算',[
      ['每日航单','确认开船时，账号金币立即扣除新货成本与运费。到港确认卖出后，按实际成交单价逐箱收款。没有固定归港奖，买贵卖贱会亏损。'],
      ['每程净利','实际收款减去已售货物的原始进价，再扣本程运费。留舱货物的进价只扣一次，卖出时才计入利润。回港净利等于整趟交易的金币变化。'],
      ['模拟与旧航单','自由试航有 2400 试航金。教学沿用四港两舱、固定行钱与委托规则。更新前已开航的旧单按原规则结算，旧账按原期限兑现。']]],
    ['教学',[
      ['长栈 → 白礁','装灯油和梅糖，选潜铺，不定潮。晴潮入账 50，下一程带月珠多卖 30。教学三程均不接委托。'],
      ['白礁 → 炉京','装月珠和云帆，点灯坊并定潮。月珠吃到开铺加价和连灯，入账 67。'],
      ['炉京 → 长栈','装铜灯和锦缎，交齐火、丝夜单，入账 83。合计 200 商利，分成 92%。首程若直卖，三程合计只有 186。']]]
  ];
  function rules(){
    const [title,items]=guide[v.tab];
    return `<div class="wm-rules"><article><header><h2>鲸背灯市 · 航规</h2>${btn('close','返回')}</header>
      <nav>${guide.map(([name],i)=>btn('tab:'+i,name,'',pressed(i===v.tab))).join('')}</nav>
      <section tabindex="0" aria-label="${title}规则">${items.map(([label,text])=>`<h3>${label}</h3><p>${text}</p>`).join('')}</section>
      <footer>${btn('tab:'+Math.max(0,v.tab-1),'上一页','',v.tab?'':'disabled')}<span>${v.tab+1} / ${guide.length}</span>${v.tab===guide.length-1?btn('close','知道了','wm-gold'):btn('tab:'+(v.tab+1),'下一页','wm-gold')}</footer></article></div>`;
  }
  function describe(s,a){
    return `${routeName(s,a.to)}　${cargo(s.at,a.x)} ＋ ${cargo(s.at,a.y)}　${a.light<0?'直卖':'点'+shop(a.to,a.light)} · ${a.lock?'定潮':'不定潮'} · ${a.mission?'接'+a.charter.name:'不接委托'}`;
  }
  function review(run){
    if(merchant(run))return merchantReview(run);
    const b=run.board,solve=Q.solve(b);
    return run.legs.map((leg,i)=>{
      const s=Q.current(run.legs.slice(0,i)),a=Q.quote(b,s,leg.to,...leg.cargo,leg.light,leg.lock,leg.mission,leg.deal);
      if(leg.deal){
        const {route:r,stock,cash}=leg.deal;
        return `<h3>${phase[i]} · ${routeName(s,leg.to)}　实收 ${margin(leg.profit)}</h3>
          <p>${[...new Set(leg.cargo)].map(k=>cargo(s.at,k)+' ×'+leg.cargo.filter(x=>x===k).length+'　'+r.buy[k]+' → '+r.sell[k]+'（原存 '+stock[k]+'）').join('　')}</p>
          <p>可用 ${cash}　进货 −${a.cost}　基础货款 +${a.sales}　${leg.lock?'定潮':leg.sun?'晴潮':'雾潮'} ${signed(leg.profit-a.net)}</p>
          <p>${breakdown(a)}　累计商利 ${signed(s.total+leg.profit)}${a.mission?'　'+(a.missionPass?a.charter.success:a.charter.failure):''}</p>`;
      }
      const best=solve(s);
      const cost=Math.max(0,best.value-a.avg-solve(a.next).value);
      return `<h3>${phase[i]} · ${leg.lock?'定潮':leg.sun?'晴潮':'雾潮'}　实收 ${signed(leg.profit)}　较预期 ${signed(+(leg.profit-a.avg).toFixed(1))}</h3>
        <p>${describe(s,a)}</p><p>${breakdown(a)}　潮价 ${signed(leg.profit-a.net)}${a.mission?'　'+(a.missionPass?a.charter.success:a.charter.failure):''}</p>
        <p>全程预期少 ${cost.toFixed(1)}　${cost>.01?'推荐 '+describe(s,best.action):'这一手已是最佳选择'}</p>`;
    }).join('')+(b.market?'<p>按开船时的报价复盘。基础货款减进货成本就是售差，再计入潮价、压价、点灯和委托等收支。</p>':'<p>复盘只用当时可见的报价和晴率，并假设后程都按最高预期规划。</p>');
  }
  function exchangeTable(b,s,active){
    const from=v.source??s.at,scale=Q.scale(b),src=b.market[from],go=active&&from===s.at?Q.destinations(s,b):[];
    const entries=ports.map((_,to)=>to).filter(to=>to!==from);
    const r=b.routes[from+'-'+entries[0]];
    const merchandise=r.buy.map((price,k)=>`<span>${image(from,k)}${cargo(from,k)}<small>${src.stock[k]?'买 '+price+' · 余'+src.stock[k]:'售罄'}${s.leg?' '+trend(src.change[k]):''}</small></span>`).join('');
    return `<div class="wm-sources">${ports.map((p,i)=>btn('source:'+i,p.name,'',pressed(from===i))).join('')}</div>
      <h3>${names[from]}出货　·　${Q.eventName(src)}</h3>
      <div class="wm-comparehead"><b>收货港</b>${merchandise}<b>随潮货 · 晴率 · 涨跌</b></div>
      ${entries.map(to=>{
        const route=b.routes[from+'-'+to];
        return `<div class="wm-bidrow">${go.includes(to)?btn('choose:'+to,names[to]+' ›','',pressed(v.to===to)):'<b>'+names[to]+'</b>'}${route.sell.map((n,k)=>`<span>${n} ${src.stock[k]?margin(n-route.buy[k]):'—'}</span>`).join('')}<small>${route.freight?icons[route.hot]+'系 · 运'+route.freight+'/格':cargo(from,route.hot)} · 晴${route.chance}%　+${route.up} / −${route.down}</small></div>`;
      }).join('')}
      <p>按上方货物顺序显示各港收购价与单箱差价，不含潮价和压价。${go.length?'点击带箭头的港名即可配货。':'以上均为此刻报价，到港后会变动。'}</p>
      <p>${b.weights?'夜单 '+order(b)+' 每箱 +'+(3*scale)+'　·　点灯后次程同店货物每箱 +'+(4*scale):'夜单 '+order(b)+' +15　·　'+relay(b)}　${from&&!b.weights?'开铺加价 '+ports[from].shops.map((n,k)=>n+' +'+b.shops[from][k]).join('　'):''}</p>`;
  }
  function priceTable(b){
    if(!b)return '<p>登船后可查看本单报价。每日与自由航单开放八港比价，教学使用固定四港航线。</p>';
    return `<p>夜单 ${order(b)}　·　${relay(b)}　·　每格为买价 → 基础售价</p>
      ${ports.slice(0,b.shops.length).map((p,i)=>`<h3>${p.name}　${p.goods.map((name,k)=>name+(i?' +'+b.shops[i][k]:'')).join('　')}</h3>${ports.slice(0,b.shops.length).map((d,j)=>{
        if(j===i)return '';
        const r=b.routes[i+'-'+j];
        return `<div class="wm-pricerow"><b>至${d.name}</b>${r.sell.map((n,k)=>`<span>${r.buy[k]}→${n}</span>`).join('')}<span>${p.goods[r.hot]}　晴 ${r.chance}%　+${r.up} / −${r.down}</span></div>`;
      }).join('')}`).join('')}<p>货名后的加价只在上一程点亮该系店铺后生效。</p>`;
  }
  function ticketRows(tickets){
    const groups=[];
    for(const t of tickets||[]){
      const prev=groups.at(-1);
      if(prev&&prev.day===t.day&&prev.until===t.until)prev.count++;
      else groups.push({day:t.day,until:t.until,count:1});
    }
    return groups.map(g=>row(g.day.slice(5)+'　实金跑商'+(g.count>1?' ×'+g.count:''),stamp(g.until-1)+' 到期')).join('');
  }
  function ledger(w){
    if(!w)return '<p>船长达到 90 级并通关星砂护商线基础档后开放。原航线的奖励、体力与次数保持不变。</p>';
    return `<p>每日十张实金航单，最多保留三十张，先用最早到期的。确认开船时扣除进货款与运费，到港卖多少收多少，可能亏损。</p>
      <h3>账号金币　${number(SAVE.gold)}</h3>
      ${w.active?`<p>航行中 · ${modeNames[w.active.mode]}　${stamp(w.active.until)} 截航</p>`:''}
      ${ticketRows(w.tickets)||'<p>暂无每日航单，可用 2400 试航金自由练习。</p>'}
      ${w.due?.length?`<h3>历史培养账</h3><p>待兑 ${number(total(w.due))} 金　可用净支出 ${number(total(w.costs))} 金。最早 ${stamp(w.due[0].until-1)} 到期。</p>`:''}`;
  }
  function panel(w){
    if(v.panel==='rules')return rules();
    const run=v.scene==='bill'?w?.last:w?.active;
    let title,html;
    switch(v.panel){
      case 'prices':{
        title='航线报价';
        const board=run?.board||(v.mode==='daily'?w?.tickets?.[0]?.board:v.mode==='guide'&&w?.last?.mode==='guide'?w.last.board:null);
        if(board?.market){
          title='八港比价 · 选择货源港';
          html=exchangeTable(board,Q.current(run?.legs||[]),!!run&&!run.landing);
        }else html=priceTable(board);
        break;
      }
      case 'tickets':title='航单与金币';html=ledger(w);break;
      case 'review':title='逐程复盘';html=review(run);break;
      case 'purchase':{
        const q=Q.shipment(run,v.to,v.cargo,v.lock,SAVE.gold);
        title='确认进货 · '+routeName(Q.current(run.legs),v.to);
        html=`<p>船上　${listCargo(q.manifest)}</p>${row('新购 '+v.cargo.length+' 箱',q.purchase+' 金')}${row('运费 '+q.weight+' 格',q.freight+' 金')}<h3>立即扣除 ${q.purchase+q.freight} 金币</h3><p>全部卖出预计净利 ${quoteRange(q)} 金。到港后按实际卖出量收款，可能亏损。</p>${btn('confirmShip','确认开船','wm-gold')}`;break;
      }
      case 'breach':{
        const a=preview(run.board,Q.current(run.legs));
        title='委托条件未满足';html=`<p>${a.charter.name} · ${a.charter.desc}</p><p>现在开船会扣 ${-a.missionBonus} 商利。返回后可以改货或取消委托。</p>${btn('acceptBreach','仍然开船')}`;break;
      }
      case 'abandon':title='确认弃航？';html=`<p>${run.mode==='daily'?'弃航后本张航单作废，不予补发。':'本次试航将结束。'}${merchant(run)&&run.mode==='daily'?(run.landing?'待售货物将按当前报价全部卖出。':'留舱货物按每箱进价八折清算，运费不退。'):''}已点亮的灯册会保留。</p>${btn('confirmAbandon','确认弃航')}`;break;
      case 'steady':title='稳运建议';html=`<p>${describe(Q.current(run.legs),v.suggestion)}</p><h3>最差 ${signed(v.suggestion.low)} 商利</h3><p>只比较本航段的保底收益，装船后仍可更改。</p>${btn('fill','按建议装船','wm-gold')}`;break;
      case 'memory':{
        const p=1+Math.floor(v.lamp/3),k=v.lamp%3;
        title=names[p]+' · '+shop(p,k);html=`<div class="wm-memory">${image(p,k)}<p>${tales[p][k]}</p></div>`;break;
      }
    }
    return `<div class="wm-shade"><article class="wm-panel"><header><h2>${title}</h2>${btn('close','返回')}</header><section tabindex="0">${html}</section></article></div>`;
  }
  function render(){
    const root=page();if(!root||!SAVE)return;
    const w=eligible()?SAVE.whale:null,run=w?.active;
    state(w);
    const s=run&&Q.current(run.legs);
    const screens={home:()=>home(w),landing:()=>landing(run),map:()=>map(run,s),deck:()=>deck(run,s),tide:()=>tide(run,s),port:()=>port(run),album:()=>album(w),bill:()=>bill(w)};
    if(!run&&['map','deck','tide','port','landing'].includes(v.scene))v.scene='home';
    if(run?.landing&&['map','deck','port'].includes(v.scene))v.scene='landing';
    const content=screens[v.scene]();
    const sceneChanged=root.firstElementChild?.classList.contains('wm-'+v.scene)!==true;
    const scroll=sceneChanged?0:root.scrollTop;
    const manifestScroll=sceneChanged?0:root.querySelector('.wm-manifest')?.scrollTop||0;
    root.innerHTML=`<div class="wm-scene wm-${v.scene}${run?.board.market?' trading':''}${merchant(run)?' merchant':''}" aria-label="${({home:'鲸背灯市',map:'逐灯海图',deck:merchant(run)?'货栈配货':'两舱配货',landing:'到港交货',tide:'定潮',port:'抵港',album:'我的灯册',bill:'万灯归栈'})[v.scene]}">
      <div class="wm-canvas" ${v.panel?'inert':''}>${content}${navTools()}</div>
      ${v.panel?`<div role="dialog" aria-modal="true" class="wm-dialog">${panel(w)}</div>`:''}</div>`;
    root.scrollTop=scroll;
    if(manifestScroll)root.querySelector('.wm-manifest').scrollTop=manifestScroll;
    root.onclick=click;
    root.onkeydown=e=>{if(e.key==='Escape'&&v.panel){e.stopPropagation();v.panel='';render();}};
    if(v.panel)root.querySelector('.wm-dialog button')?.focus({preventScroll:true});
  }
  async function mutate(action,fields){
    const view=v;
    view.busy=true;page().setAttribute('aria-busy','true');
    try {
      const receipt=await Store.mutate('whale_'+action,fields);
      if(v!==view || !Store.ready())return;
      if(!receipt&&!Store.pendingAction)await Store.refresh();
      if(v!==view || !Store.ready())return;
      v.panel='';
      if(action==='abandon')v.scene='home';
      if(document.body.dataset.page==='page-whale')render();
    }finally{view.busy=false;page()?.removeAttribute('aria-busy');}
  }
  async function click(e){
    const target=e.target.closest('[data-wm]');
    if(!target || !v || v.busy || !Store.ready())return;
    const [cmd,arg]=target.dataset.wm.split(':'),k=Number(arg);
    const w=eligible()?SAVE.whale:null,run=w?.active,s=run&&Q.current(run.legs),b=run?.board;
    if(keyOf(w)!==v.key){render();return;}
    switch(cmd){
      case 'exit':return navigateBackFromSubpage();
      case 'train':return nav('page-cultivation');
      case 'rules':v.tab=0;v.panel='rules';break;
      case 'tab':v.tab=k;break;
      case 'close':v.panel='';break;
      case 'prices':v.source=null;v.panel=cmd;break;
      case 'source':v.source=k;break;
      case 'tickets':case 'review':case 'abandon':v.panel=cmd;break;
      case 'album':v.previous=v.scene;v.scene='album';break;
      case 'closeAlbum':v.scene=v.previous||'home';break;
      case 'region':case 'lamp':v.lamp=k;break;
      case 'revisit':{
        const port=1+Math.floor(v.lamp/3);
        if(lit(w,v.lamp))v.panel='memory';
        else if(run?.landing){v.scene='landing';}
        else if(run&&Q.destinations(s,b).includes(port)){
          if(port!==v.to){v.to=port;v.light=-1;v.lock=false;v.mission=false;}
          v.scene='map';
        }else if(run)return toast('本程到不了该港，可在每日或自由航单前两程点灯');
        else {v.mode=w?.tickets?.length?'daily':'free';v.scene='home';}
        break;
      }
      case 'bill':case 'map':case 'home':case 'deck':v.scene=cmd;break;
      case 'back':v.scene=v.scene==='deck'?'map':'home';break;
      case 'mode':v.mode=arg;break;
      case 'start':
        if((SAVE.captain?.level||0)<90)return toast('船长达到 90 级后开放鲸背灯市');
        if(!SAVE.cleared?.res_caravan)return openVoyage('resources','res_caravan');
        if(!w){await Store.refresh();if(!SAVE?.whale)return toast('灯市待同步，请检查游戏服务版本');return render();}
        if(w.day!==voyageServerDay()||run?.until<=Store.serverNow()){await Store.refresh();if(Store.ready())render();return toast('航单已更新，请重新确认');}
        if(run){v.scene=run.landing?'landing':'map';break;}
        return mutate('start',{choice:v.mode,item_id:v.mode==='daily'?w.tickets[0].id:w.day});
      case 'confirmAbandon':return mutate('abandon',{item_id:run.id,count:s.leg});
      case 'choose':case 'dest':
        if(!Q.destinations(s,b).includes(k))return;
        if(cmd==='choose'){v.panel='';v.scene='deck';}
        if(k!==v.to){v.to=k;v.light=-1;v.lock=false;v.mission=false;}
        break;
      case 'buyMore':case 'buyLess':{
        if(cmd==='buyMore'){
          const next=Q.shipment(run,v.to,[...v.cargo,k],v.lock,SAVE.gold);
          if(!next?.ready)return;
          v.cargo.push(k);
        }else{
          const idx=v.cargo.lastIndexOf(k);if(idx<0)return;
          v.cargo.splice(idx,1);
          if(!Q.shipment(run,v.to,v.cargo,false,SAVE.gold).hits)v.lock=false;
        }
        break;
      }
      case 'insure':v.lock=!v.lock;break;
      case 'suggest':{
        const best=Q.plan(run,v.to,SAVE.gold);
        if(!best)return toast('可用金币不足，试试运费更低的港口');
        v.cargo=best.cargo;v.lock=best.lock;break;
      }
      case 'ship':{
        const q=Q.shipment(run,v.to,v.cargo,v.lock,SAVE.gold);
        if(!q?.ready)return;
        if(run.mode==='daily'){v.panel='purchase';break;}
        return sail(run,s);
      }
      case 'confirmShip':return sail(run,s);
      case 'sellMore':case 'sellLess':case 'all':{
        if(s.at===0)return;
        if(cmd==='all')v.sold=v.sold.length===run.hold.length?[]:run.hold.map((_,i)=>i);
        else {
          const group=bundles(run.hold).find(g=>g.ids[0]===k);
          const n=group.ids.filter(i=>v.sold.includes(i)).length+(cmd==='sellMore'?1:-1);
          v.sold=v.sold.filter(i=>!group.ids.includes(i)).concat(group.ids.slice(0,n)).sort((a,b)=>a-b);
        }
        if(!saleQuote(run).filled[v.light])v.light=-1;
        break;
      }
      case 'shop':v.light=v.light===k?-1:k;break;
      case 'sell':return mutate('sell',{item_id:run.id,count:s.leg,whale_order:{to:s.at,cargo:v.sold,light:v.light,lock:false,mission:false}});
      case 'load':{
        if(v.cargo.length>=2)return toast('两舱已满，点船上的货物可卸下');
        const r=Q.route(b,s,v.to),cash=Q.cash(b,s,r);
        if(b.market&&b.market[s.at].stock[k]<=v.cargo.filter(x=>x===k).length)return toast('该货已售罄');
        if(r.buy[k]+(r.buy[v.cargo[0]]||0)>cash)return toast('行钱不足，当前可用 '+cash);
        if(!v.cargo.length&&!r.buy.some((_,j)=>Q.quote(b,s,v.to,k,j)))return toast('余款不足再装一箱，请换种货');
        v.cargo.push(k);break;
      }
      case 'remove':
        v.cargo.splice(k,1);
        if(!v.cargo.includes(v.light))v.light=-1;
        if(!v.cargo.includes(Q.route(b,s,v.to).hot))v.lock=false;
        break;
      case 'light':v.light=v.light===k?-1:k;break;
      case 'mission':v.mission=!v.mission;break;
      case 'tide':
        if(!s.lock)return toast('本次航程已经用过定潮');
        if(v.lock){v.lock=false;break;}
        if(!v.cargo.includes(Q.route(b,s,v.to).hot))return toast('船上没有随潮货物');
        if(v.cargo.length!==2)return toast('先装满两舱再定潮');
        v.scene='tide';break;
      case 'lock':v.lock=true;v.scene='deck';break;
      case 'steady':v.suggestion=Q.steady(b,s,v.to);v.panel='steady';break;
      case 'fill':{
        const a=v.suggestion;v.cargo=[a.x,a.y];v.lock=a.lock;v.light=a.light;v.mission=a.mission;v.panel='';break;
      }
      case 'sail':
        if(!preview(b,s))return;
        if(v.mission&&!preview(b,s).missionPass){v.panel='breach';break;}
        return sail(run,s);
      case 'acceptBreach':return sail(run,s);
    }
    render();
  }
  function sail(run,s){
    return mutate('sail',{item_id:run.id,count:s.leg,whale_order:{to:v.to,cargo:[...v.cargo],light:v.light,lock:v.lock,mission:v.mission}});
  }
  return {render,clear};
})();
