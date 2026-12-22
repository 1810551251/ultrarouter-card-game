// Adapted from 鲸背灯市 / 灯市规则.js. Quotes are previews only. No client weather or settlement.
const WhaleQuotes = (() => {
'use strict';
const prices={fee:21,boost:true,relay:5,dump:14,basket:15,storm:true};
const ports = [
  {name:'长栈',goods:['灯油','绒线','梅糖'],shops:['灯行','织坊','糖铺'],note:'鲸背浮出水面时，栈桥恰好能搭上它的肩。'},
  {name:'白礁',goods:['月珠','云帆','雪盐'],shops:['潜铺','帆坊','盐屋'],note:'退潮才开门的街。灯亮了，潜水人就能下到第二层礁石。'},
  {name:'雾林',goods:['琉璃','蝶绢','青茶'],shops:['窑房','绣阁','茶寮'],note:'天色一暗，满树的茧就成了灯笼。'},
  {name:'炉京',goods:['铜灯','锦缎','桂糕'],shops:['灯坊','机房','饼屋'],note:'夜校刚下课，最后一炉桂糕正要出锅。'},
  {name:'绯湾',goods:['红珊瑚','潮网','金虾'],shops:['珊阁','网铺','虾市'],note:'晒网架下摆着长桌，渔家正等第一船鲜虾。'},
  {name:'雪岬',goods:['冰晶','雪裘','莲酥'],shops:['晶矿','裘行','酥坊'],note:'冰山映蓝了港口，雪地里的灯一盏接一盏。'},
  {name:'枫渡',goods:['铜铃','枫扇','葡萄'],shops:['铃社','扇庄','果园'],note:'枫叶沿溪漂到渡口，捡叶子的孩子也来帮忙搬货。'},
  {name:'星津',goods:['星砂','鲛纱','琥蜜'],shops:['星台','纱馆','蜜房'],note:'观星人按星辰调准钟摆，来船凭钟声过浅滩。'}
];
const icons=['火','丝','味'];
const tales = [[],
 ['船工举灯下水，捞出月珠，还捎上来一只刻着旧门牌的铜勺。','裁帆人把最后一块余布，缝成了给送信小船的帆。','盐屋老板把糖放进滚盐。今晚的小孩第一次喜欢这里的海味。'],
 ['整条窑街通了火。姑娘往琉璃里吹进去一只小小的鲸。','绣阁的窗子亮了，窗上落满了分不清真假的蝴蝶。','茶寮把最甜的一壶留给了抬担上山的人。'],
 ['灯匠偷偷换了一枚灯芯。从栈桥上，能望见夜校最后一排的书。','织机又响了。小徒弟说，今晚他终于能睡个好觉。','第一屉桂糕送到了夜校，老师只好把算术题改成了分糕。'],
 ['珊阁在窗台摆出一棵红树。远航的人在枝上系了张归期。','船娘借着灯补完最后一眼网，还替邻船补了两眼。','虾市响起三声锣，最鲜的一盘留给守夜的舵手。'],
 ['矿灯照进冰壁，整座雪岬都映出了船的影子。','裁缝把余下的碎绒缝进了码头老猫的小窝。','第一盘莲酥出炉。跟着香气回家的，是迷路的小雪狐。'],
 ['新铃挂上了渡船，隔着雾也听得出是哪位船夫。','扇庄的画师摊开一排扇子，拼成了长长的归航图。','藤架下点起灯，最后一串葡萄被分给了过路的邮差。'],
 ['观星人把星砂撒上黑绒布，教孩子们认出了南边的航路。','鲛纱迎风鼓起，阁楼上多了一小片碧绿的海。','守塔人带走一罐琥蜜。今夜来换班的人都能喝上甜茶。']];
const events=['灯会赶工','船厂换帆','夜宴开席','炉坊复工','织坊交货','渔船满载'];
function eventName(p){return events[p.event]+' · '+icons[p.event%3]+(p.event<3?'系抢购':'系补货');}
// 每一程都会出现一份可选的航路委托。委托只影响本程商利，
// 条件在开船前可见，避免把不可预期的随机惩罚塞给玩家。
const charters = [
 {id:'split',name:'夜校急件',desc:'两箱不同货，给外港的夜校拼一桌',pass:10,fail:-6,test:a=>a.x!==a.y,success:'急件按时拼齐',failure:'急件拆成了两趟'},
 {id:'tide',name:'潮头押运',desc:'带上随潮货，并定潮出发',pass:12,fail:-8,test:a=>a.hit>0&&a.lock,success:'押运赶上潮窗',failure:'错过潮窗，委托改走慢线'},
 {id:'same',name:'满舱同系',desc:'两箱同货，替店家补满一舱',pass:14,fail:-10,test:a=>a.x===a.y,success:'整舱交付完成',failure:'散货不足，店家要求补单'}
];
function charter(b,s,to){
 const i=(b.charter+s.leg*5+s.at*2+to)%charters.length;
 return charters[i];
}
function start(){return {at:0,via:0,light:-1,lock:true,leg:0,total:0};}
function key(s){return [s.leg,s.at,s.via,s.light,+s.lock,s.total].join(',');}
function destinations(s,b){return s.leg>=3?[]:s.leg===2?[0]:Array.from({length:(b?.shops.length||4)-1},(_,i)=>i+1).filter(i=>i!==s.at);}
function route(b,s,to){return b.routes[s.at+'-'+to];}
function cash(b,s,r){
 if(!b.market)return 72;
 const lots=b.market[s.at].stock.flatMap((n,k)=>Array(Math.min(2,n)).fill(r.buy[k])).sort((x,y)=>x-y);
 return Math.max(72+s.total,lots[0]+lots[1]);
}
function discount(b,to,k){return b.market?14-4*b.market[to].demand[k]:prices.dump;}
function quote(b,s,to,x,y,light=-1,lock=false,mission=false,deal=null){
 if(!destinations(s,b).includes(to)||![x,y].every(v=>Number.isInteger(v)&&v>=0&&v<=2))return null;
 const c=prices,r=deal?.route||route(b,s,to),cost=r.buy[x]+r.buy[y];
 const stock=deal?.stock||b.market?.[s.at].stock;
 if(stock&&(!stock[x]||!stock[y]||(x===y&&stock[x]<2)))return null;
 if(cost>(deal?.cash??cash(b,s,r)) || (light!==-1 && (!to||!c.boost||(light!==x&&light!==y))))return null;
 const hit=+(r.hot===x)+ +(r.hot===y);
 if(lock&&(!s.lock||!hit||!c.storm))return null;
 const boost=(s.light===x||s.light===y)?b.shops[s.at][s.light]:0;
 const relay=boost&&s.light===light?c.relay+(b.relay===light+1?8:0):0;
 const basket=to===0&&x!==y&&b.order.includes(x)&&b.order.includes(y)?c.basket:0;
 const sales=r.sell[x]+r.sell[y],dump=x===y?(deal?.discount??discount(b,to,x)):0,fee=light!==-1?c.fee:0;
 const charterOffer=charter(b,s,to),missionPass=charterOffer.test({x,y,hit,lock});
 const missionBonus=mission?(missionPass?charterOffer.pass:charterOffer.fail):0;
 const net=sales-cost+boost+relay+basket-dump-fee+missionBonus;
 const high=net+hit*r.up,low=lock?high:net-hit*r.down;
 const avg=low+(high-low)*r.chance/100;
 const next={leg:s.leg+1,at:to,via:s.at,light,lock:s.lock&&!lock,total:s.total};
 return {to,x,y,light,lock,mission,missionPass,missionBonus,charter:mission?charterOffer:null,cost,hit,boost,relay,basket,dump,fee,sales,net,high,low,avg,next};
}
function choices(b,s,targets=destinations(s,b)){
 const out=[];
 for(const to of targets)for(let x=0;x<3;x++)for(let y=x;y<3;y++){
  const lights=to?(x===y?[-1,x]:[-1,x,y]):[-1];
  for(const light of lights)for(const lock of [false,true])for(const mission of [false,true]){
   const a=quote(b,s,to,x,y,light,lock,mission);if(a)out.push(a);
  }
 }
 return out;
}
function solve(b){
 const cache=new Map();
 function best(s){
  if(s.leg===3)return {value:0};
  const k=key(s);if(cache.has(k))return cache.get(k);
  let value=-Infinity,action,raw=-Infinity,instant;
  const all=choices(b,s);
  for(const a of all){
   const v=a.avg+(b.market?0:best(a.next).value);
   if(v>value+1e-8){value=v;action=a;}
   if(a.avg>raw){instant=a;raw=a.avg;}
  }
  const res={value,action,instant,all};cache.set(k,res);return res;
 }
 return best;
}

function current(legs) {
  return legs.reduce((s,a)=>({leg:s.leg+1,at:a.to,via:s.at,light:a.light,lock:s.lock&&!a.lock,total:s.total+(a.profit||0)}),start());
}
function steady(b,s,to) {
  return choices(b,s,[to]).sort((a,c)=>c.low-a.low || Number(a.lock)-Number(c.lock) || c.avg-a.avg)[0];
}
// Version 8 quotes use the exact crates in the hold. Weather and final
// settlement still come from the server. Indices identify individual crates.
function boardScale(b){return b?.scale>1?b.scale:1;}
function sale(manifest,bids,demand,sold,freight,scale=1){
  const filled=[0,0,0],lines=[];
  let sales=0,basis=0;
  manifest.forEach((box,i)=>{
    const k=box.kind,price=Math.max(scale,bids[i]-filled[k]*(4-demand[k])*scale);
    lines.push(price);
    if(sold.includes(i)){sales+=price;basis+=box.cost;filled[k]++;}
  });
  return {sales,basis,lines,filled,profit:sales-basis-freight};
}
function shipment(run,to,cargo,lock,gold){
  const b=run.board,scale=boardScale(b),s=current(run.legs),r=route(b,s,to),stock=[...b.market[s.at].stock];
  const manifest=[...(run.hold||[])];
  let purchase=0;
  for(const k of cargo){
    if(!stock[k])return null;
    stock[k]--; purchase+=r.buy[k];manifest.push({port:s.at,kind:k,cost:r.buy[k]});
  }
  const weight=manifest.reduce((n,x)=>n+b.weights[x.port][x.kind],0),freight=weight*r.freight;
  const cash=run.mode==='daily'?gold:240*scale+run.paid;
  const hits=manifest.filter(x=>x.kind===r.hot).length;
  const ready=manifest.length>0&&weight<=8&&purchase+freight<=cash&&(!lock||s.lock&&hits>0);
  function scenario(sun){
    const bids=manifest.map(({port,kind:k})=>{
      let price=port===to?b.routes[to+'-'+s.at].buy[k]-4*scale:b.routes[port+'-'+to].sell[k];
      if(k===r.hot)price+=sun?r.up:-r.down;
      if(port===s.at&&k===s.light)price+=4*scale;
      if(to===0&&b.order.includes(k))price+=3*scale;
      return Math.max(scale,price);
    });
    return sale(manifest,bids,b.market[to].demand,manifest.map((_,i)=>i),freight,scale);
  }
  const high=scenario(true),low=lock?high:scenario(false);
  return {weight,manifest,cash,freight,purchase,stock,hits,ready,high,low,avg:low.profit+(high.profit-low.profit)*r.chance/100};
}
function plan(run,to,gold){
  const s=current(run.legs),b=run.board,stock=b.market[s.at].stock;
  let best;
  // Enumerate quantities, not permutations. Prefer the higher worst-case
  // margin, then the smaller outlay. Never assume another port's future price.
  function visit(cargo,k){
    if(k<3){
      for(let n=0;n<=Math.min(stock[k],8-cargo.length);n++)visit(cargo.concat(Array(n).fill(k)),k+1);
      return;
    }
    for(const lock of [false,true]){
      const q=shipment(run,to,cargo,lock,gold);
      if(!q.ready)continue;
      if(!best||q.low.profit>best.low.profit||q.low.profit===best.low.profit&&q.purchase<best.purchase)best={...q,cargo,lock};
    }
  }
  visit([],0);return best;
}
return {ports,icons,tales,eventName,cash,charter,start,current,destinations,route,quote,steady,solve,scale:boardScale,shipment,sale,plan};
})();
