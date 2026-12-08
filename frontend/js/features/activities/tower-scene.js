/* The raster scene is decorative. Routes and floor controls follow the server snapshot. */
function mountTowerScene(root,onSelect){
  const scroller = root.querySelector('.tower-scroll');
  const frames = new Set();
  function nextFrame(callback) {
    const id = window.requestAnimationFrame(() => {
      frames.delete(id);
      if (root.isConnected) callback();
    });
    frames.add(id);
  }
const $=s=>root.querySelector(s);
const mulberry=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const W=760,F=13,GAP=200,TOP=360,BOT=220,H=TOP+F*GAP+BOT+70;
const rowY=i=>H-BOT-i*GAP-(i===F?70:0);

function towerNode(n) {
  const tint = (TACTICS[n.trait] || TACTICS.balanced).color;
  const door = {boss:'door-boss',elite:'door-elite',start:'ice-gate'}[n.type] || 'door-closed';
  const art = {boss:'crown',elite:'chest',start:'compass-map',battle:'swords',shield:'shield',event:'sparkle',heart:'growth',rest:'lantern'}[n.icon];
  return `<button type="button" class="node locked" data-id="${n.id}" data-floor="${n.floor}" data-trait="${n.trait}" data-door="${door}" style="left:${n.x/W*100}%;top:${n.y/H*100}%;--c:${tint}" tabindex="-1"><span class="inner"><span class="ui-art tower-door" data-art="${door}" aria-hidden="true"></span><span class="ui-art icon" data-art="${art}" aria-hidden="true"></span><span class="tower-floor-label">${n.floor || '入口'}</span></span><span class="ui-art hero" data-art="sparkle" aria-hidden="true"></span></button>`;
}

function drawEdges(edges, current, progress, status) {
  if (typeof Path2D !== 'function') return;
  const context = $('#edges').getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, W, H);
  context.lineCap = 'round';
  for (const {a, b} of edges) {
    const walked = a.floor<=progress && b.floor<=progress && chosen(a.floor)===a && chosen(b.floor)===b;
    const active = a===current && b.floor===progress+1 && status!=='failed';
    const y1=a.y-45, y2=b.y+45, bend=(y1-y2)*.45;
    const path=new Path2D(`M${a.x} ${y1}C${a.x} ${y1-bend} ${b.x} ${y2+bend} ${b.x} ${y2}`);
    context.setLineDash([]);
    context.strokeStyle = '#100b16b0';
    context.lineWidth = 9;
    context.stroke(path);
    context.setLineDash(walked ? [] : active ? [9, 7] : [2, 8]);
    context.strokeStyle = walked || active ? '#ffe1a0' : '#b8a4cd99';
    context.lineWidth = walked || active ? 3.4 : 2.6;
    context.stroke(path);
  }
}

const TACTICS={
  balanced:{name:'均衡',icon:'battle',color:'#f0704f'},
  breaker:{name:'破盾',icon:'shield',color:'#70b8ff'},
  cleanse:{name:'净化',icon:'event',color:'#c18aff'},
  sustain:{name:'续航',icon:'heart',color:'#69d8ad'},
  assault:{name:'爆发',icon:'rest',color:'#ffc15e'}
};
const map=$('#map');
let layout=null, snapshot=null, lastSignature='',builtFirst=0;
let browseFirst=null;
const autoFirst=progress=>Math.min(488,Math.floor(progress/10)*10+1);
function makeLayout(first){
  const random=mulberry(917+first),rows=[],nodes=[],edges=[];
  function add(row,floor,x,trait,type){
    const t=TACTICS[trait];
    const n={id:nodes.length,row,floor,x,y:rowY(row)+(row>0&&row<F?(random()-.5)*24:0),trait,type,
      icon:type==='boss'?'boss':type==='elite'?'elite':row===0?'start':t.icon,
      label:row===0?(floor===0?'踏入高塔':'继续向上'):type==='boss'?'首领 · 宝箱':type==='elite'?t.name+' · 宝箱':t.name+'试炼'};
    nodes.push(n);return n;
  }
  rows.push([add(0,first-1,380,'balanced','start')]);
  const keys=Object.keys(TACTICS);
  for(let i=1;i<=F;i++){
    const floor=first+i-1,type=floor%10===0?'boss':floor%5===0?'elite':'battle';
    const count=type==='boss'||i===F?1:type==='elite'?2:3;
    const choices=count===1?['balanced']:Array.from({length:count},(_,k)=>keys[(floor-1+k*2)%keys.length]);
    const row=choices.map((trait,k)=>add(i,floor,count===1?380:150+460/count*(k+.5)+(random()-.5)*22,trait,type==='battle'?trait:type));
    rows.push(row);
  }
  for(let i=0;i<F;i++){
    for(const a of rows[i])for(const b of rows[i+1]){
      if(Math.abs(a.x-b.x)<260||rows[i].length===1||rows[i+1].length===1)edges.push({a,b});
    }
  }
  return{rows,nodes,edges,first,last:first+F-1};
}
function chosen(floor){
  const row=layout.rows.find(r=>r[0].floor===floor);
  if(!row)return null;
  const trait=snapshot.route?.[floor];
  return row.find(n=>n.trait===trait)||row[0];
}
function focus(smooth=true){
  if(!layout||!snapshot)return;
  const floor=Math.min(500,snapshot.progress+1);
  const row=layout.rows.find(r=>r[0].floor===floor);
  const n=row?.[0]||layout.rows[1][0];
  const scale=map.clientWidth/W,top=map.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop;
  scroller.scrollTo({top:Math.max(0,top+(n.y+36)*scale-root.clientHeight*.57),behavior:smooth?'smooth':'instant'});
}
function render(state,{follow=false}={}){
  snapshot=state;
  if(follow)browseFirst=null;
  const first=browseFirst??autoFirst(state.progress);
  const signature=JSON.stringify([first,state.progress,state.status,state.route]);
  if(signature===lastSignature)return;
  lastSignature=signature;
  if(builtFirst!==first){
    builtFirst=first;
    layout=makeLayout(first);
    map.style.aspectRatio = `${W}/${H}`;
    map.innerHTML = `<canvas id="edges" width="${W}" height="${H}" aria-hidden="true"></canvas><div id="nodes">${layout.nodes.map(towerNode).join('')}</div>`;
  }
  const current=chosen(state.progress);
  // Every next-floor choice has a visible route from the player's current cell.
  const edges=[...layout.edges];
  const nextRow=layout.rows.find(r=>r[0].floor===state.progress+1);
  if(current&&nextRow)for(const b of nextRow){if(!edges.some(e=>e.a===current&&e.b===b))edges.push({a:current,b});}
  drawEdges(edges, current, state.progress, state.status);
  $('#nodes').querySelectorAll('.node').forEach(el=>{
    const n=layout.nodes[Number(el.dataset.id)],cur=current===n;
    const visited=n.floor<state.progress&&chosen(n.floor)===n;
    const available=n.floor===state.progress+1&&state.status!=='failed'&&state.progress<500&&layout.rows[n.row][0]===n;
    const failed=state.status==='failed'&&n.floor===state.progress+1;
    el.setAttribute('class','node '+(cur?'current':visited?'visited':available?'avail':failed?'sealed':'locked'));
    el.tabIndex = available ? 0 : -1;
    el.querySelector('.tower-door').dataset.art = (cur || visited || available) && el.dataset.door === 'door-closed' ? 'door-open' : el.dataset.door;
    el.setAttribute('aria-disabled',String(!available));
    el.setAttribute('aria-label',`${n.floor===0?'高塔入口':'第 '+n.floor+' 层'} · ${n.label} · ${available?'可挑战':cur?'当前位置':visited?'已通关':failed?'本轮已结束':'未解锁'}`);
  });
  $('#segment-label').textContent=`第 ${first} — ${layout.last} 层`;
  $('#prev-segment').disabled=first<=1;
  $('#next-segment').disabled=first>=488;
  $('#track').innerHTML=layout.rows.slice(1).reverse().map(r=>`<button data-track-row="${r[0].row}" class="${r[0].floor<=state.progress?'on ':''}${r[0].floor===state.progress+1?'cur':''}" title="第 ${r[0].floor} 层" aria-label="定位第 ${r[0].floor} 层"></button>`).join('');
}
function locate(smooth=true){
  if(!snapshot)return;
  browseFirst=null;render(snapshot);nextFrame(()=>focus(smooth));
}
function page(delta){
  if(!snapshot)return;
  browseFirst=Math.max(1,Math.min(488,layout.first+delta*10));
  render(snapshot);nextFrame(()=>focus(false));
}
map.addEventListener('click',e=>{
  const cell=e.target.closest('.node.avail');if(!cell)return;
  const n=layout.nodes[Number(cell.dataset.id)];
  onSelect(n.floor);
});
map.addEventListener('pointermove',e=>{
  const cell=e.target.closest('.node');const tip=$('#tip');
  if(!cell||e.pointerType==='touch'){tip.style.opacity=0;return;}
  tip.textContent=cell.getAttribute('aria-label');
  const bounds=root.getBoundingClientRect();
  tip.style.left=Math.max(8,Math.min(e.clientX-bounds.left+16,root.clientWidth-tip.offsetWidth-8))+'px';
  tip.style.top=Math.max(8,Math.min(e.clientY-bounds.top+16,root.clientHeight-tip.offsetHeight-8))+'px';
  tip.style.opacity=1;
});
map.addEventListener('pointerleave',()=>$('#tip').style.opacity=0);
$('#track').addEventListener('click',e=>{
  const btn=e.target.closest('[data-track-row]');if(!btn)return;
  const n=layout.rows[Number(btn.dataset.trackRow)][0],scale=map.clientWidth/W;
  scroller.scrollTo({top:map.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop+n.y*scale-root.clientHeight*.5,behavior:'smooth'});
});
return {render,locate,page,dispose(){for(const frame of frames)window.cancelAnimationFrame(frame);frames.clear();}};

}
