(function (root) {
  'use strict';

  // Authored, seekable illustrations. These never award resources or settle damage.
  // Back/front passes let a character stand inside a material, rather than behind a sticker.
  const TAU = Math.PI * 2;
  let textures=null,renderFrame=null;
  const sprite=(ctx,slug,x,y,w,h,opts={})=>textures?.draw(ctx,slug,x,y,w,h,opts)||false;
  const clamp = n => Math.max(0, Math.min(1, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = n => { n = clamp(n); return n * n * (3 - 2 * n); };
  const ramp = (t, a, b) => ease((t - a) / (b - a));
  const windowAt = (t, a, b, fade = .18) => ramp(t, a, a + fade) * (1 - ramp(t, b - fade, b));
  const noise = n => { const v = Math.sin(n * 71.93 + 13.7) * 18571.71; return v - Math.floor(v); };
  const center = u => ({ x:u.x, y:u.y - u.h * .53 });
  const rgba = (hex, a) => {
    const h = String(hex).replace('#', '');
    return `rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${clamp(a)})`;
  };
  const directors = {
    xs080:['contract-mark','contract-edict'], xs082:['pain-extract','pain-charge'],
    xs040:['dark-well','dark-fracture'], xs042:['kiln-chant','kiln-concerto'],
    xs137:['frost-comb','frost-pages'], xs049:['gravity-tilt','gravity-meteor'],
    xs141:['thread-knot','thread-curtain'], xs052:['cool-heal','cool-wing'],
    xs121:['magnet-collect','magnet-cannon'], xs123:['rice-wall','rice-press']
  };

  function path(ctx, pts, fill, stroke, width = 1, close = true) {
    if (!pts.length) return;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    if (close) ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }
  function line(ctx, pts, color, width = 1, alpha = 1) {
    ctx.save(); ctx.globalAlpha *= alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    path(ctx, pts, null, color, width, false); ctx.restore();
  }
  function ellipse(ctx, x, y, rx, ry, fill, stroke, width = 1) {
    ctx.beginPath(); ctx.ellipse(x,y,Math.max(.01,rx),Math.max(.01,ry),0,0,TAU);
    if (fill) { ctx.fillStyle=fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle=stroke; ctx.lineWidth=width; ctx.stroke(); }
  }
  function glow(ctx, x, y, radius, color, alpha = .5, squash = 1) {
    if (radius <= 0 || alpha <= 0) return;
    ctx.save(); ctx.translate(x,y); ctx.scale(1,squash);
    const g=ctx.createRadialGradient(0,0,0,0,0,radius);
    g.addColorStop(0,rgba(color,alpha)); g.addColorStop(.35,rgba(color,alpha*.45)); g.addColorStop(1,rgba(color,0));
    ellipse(ctx,0,0,radius,radius,g); ctx.restore();
  }
  function curvePoint(a, b, p, bend = 0) {
    return {x:mix(a.x,b.x,p),y:mix(a.y,b.y,p) + Math.sin(p*Math.PI)*bend};
  }
  function ribbon(ctx, a, b, progress, width, color, highlight, bend = 0, alpha = 1) {
    if (progress <= 0 || alpha <= 0) return;
    ctx.save(); ctx.globalAlpha *= alpha;
    const p=clamp(progress), count=34, upper=[],lower=[],spine=[];
    for(let i=0;i<=count;i++) {
      const q=p*i/count, at=curvePoint(a,b,q,bend);
      const r=width*(.16+.84*Math.sin(Math.PI*i/count))*(.7+.3*Math.sin(q*13));
      upper.push([at.x,at.y-r]);lower.unshift([at.x,at.y+r]);spine.push([at.x,at.y]);
    }
    const g=ctx.createLinearGradient(a.x,a.y,b.x,b.y+1);
    g.addColorStop(0,rgba(color,.1));g.addColorStop(.34,rgba(color,.7));g.addColorStop(.8,rgba(color,.95));g.addColorStop(1,rgba(highlight,.65));
    path(ctx,[...upper,...lower],g);line(ctx,spine,highlight,Math.max(.7,width*.09),.8);
    ctx.restore();
  }
  function shards(ctx, x, y, t, color, count = 16, reach = 85, gravity = 25) {
    if (t<0 || t>1) return;
    ctx.save();ctx.globalAlpha*=Math.sin(Math.PI*Math.sqrt(t));
    for(let i=0;i<count;i++) {
      const a=TAU*noise(i+9),d=reach*(.4+.6*noise(i+31))*t;
      const px=x+Math.cos(a)*d,py=y+Math.sin(a)*d*.58+t*t*gravity;
      const r=1.3+noise(i+50)*4;
      path(ctx,[[px-r,py],[px,py-r*.45],[px+r,py+r],[px-r*.3,py+r*.4]],rgba(color,.4+noise(i)*.6));
    }ctx.restore();
  }
  function scratch(ctx, x, y, size, color, strength = 1, seed = 0) {
    ctx.save();ctx.globalAlpha*=strength;
    for(let i=0;i<5;i++) {
      const a=TAU*i/5+.15, pts=[[x,y]];
      for(let j=1;j<=4;j++){const d=size*j/4;pts.push([x+Math.cos(a)*d+(noise(seed+i*7+j)-.5)*size*.2,y+Math.sin(a)*d*.6]);}
      line(ctx,pts,color,1.5);
    }ctx.restore();
  }
  function glyph(ctx, x, y, color, kind, alpha = 1, size = 16) {
    ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x,y);
    ellipse(ctx,0,0,size,size,rgba('#111822',.67),color,1.6);
    if(kind==='thread') {
      for(let i=0;i<3;i++)ellipse(ctx,(i-1)*3,0,6,9,null,color,.9);
    } else if(kind==='snow') {
      for(let i=0;i<6;i++){const a=i*TAU/6;line(ctx,[[0,0],[Math.cos(a)*10,Math.sin(a)*10]],color,1.2);}
    } else if(kind==='seal') {
      path(ctx,[[-8,-9],[8,-9],[8,9],[-8,9]],null,color,1.2);
      line(ctx,[[-4,-5],[4,-5],[4,0],[-4,0],[-4,5],[4,5]],color,1.3);
    } else if(kind==='weight') {
      line(ctx,[[-8,-7],[0,2],[8,-7]],color,2);line(ctx,[[-8,0],[0,9],[8,0]],color,2);
    } else {
      ctx.font=`600 ${size*.9}px system-ui, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(kind,0,.5);
    }
    ctx.restore();
  }
  function seal(ctx, x, y, r, color, alpha, square = false) {
    ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x,y);ctx.scale(1,.32);
    if(square){path(ctx,[[-r,-r],[r,-r],[r,r],[-r,r]],rgba(color,.09),color,2);path(ctx,[[-r*.7,-r*.7],[r*.7,-r*.7],[r*.7,r*.7],[-r*.7,r*.7]],null,color,1);}
    else{ellipse(ctx,0,0,r,r,rgba(color,.07),color,2);ellipse(ctx,0,0,r*.8,r*.8,null,color,.8);}
    for(let i=0;i<8;i++){const a=i*TAU/8;line(ctx,[[Math.cos(a)*r*.8,Math.sin(a)*r*.8],[Math.cos(a)*r,Math.sin(a)*r]],color,1);}
    ctx.restore();
  }
  function motes(ctx,a,b,p,color,count=10,alpha=1) {
    if(p<=0||p>=1)return;
    for(let i=0;i<count;i++){
      const q=clamp(p*1.2-i*.018),pos=curvePoint(a,b,q,-24-Math.sin(i)*14);
      glow(ctx,pos.x+Math.sin(i*7)*4,pos.y,3.5,color,alpha*Math.sin(q*Math.PI));
    }
  }
  function spiral(ctx,x,y,t,alpha) {
    ctx.save();ctx.globalAlpha*=alpha;
    for(let j=0;j<2;j++){
      ctx.beginPath();for(let i=0;i<=55;i++){const a=i/55*TAU*1.5+t*2+j*Math.PI,r=9+i*.24;const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r*.38;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);}
      ctx.strokeStyle=j?'#B8892B':'#8E6BD1';ctx.lineWidth=1.5;ctx.stroke();
    }ctx.restore();
  }
  function paper(ctx, x, y, w, h, turn, alpha, gold = '#B8892B') {
    if(sprite(ctx,'contract-paper-leaf',x,y,w,h,{rotation:turn,alpha}))return;
    ctx.save();ctx.translate(x,y);ctx.rotate(turn);ctx.globalAlpha*=alpha;
    const g=ctx.createLinearGradient(-w/2,-h/2,w/2,h/2);g.addColorStop(0,'#51402C');g.addColorStop(.5,'#E8DCC0');g.addColorStop(1,'#8F784C');
    path(ctx,[[-w/2,-h/2],[w/2,-h/2+5],[w/2-4,h/2],[-w/2+3,h/2-3]],g,gold,1);
    for(let i=0;i<5;i++)line(ctx,[[-w*.3,-h*.3+i*h*.12],[w*(i%2?.25:.34),-h*.3+i*h*.12]],'#4B3928',1.4,.6);
    path(ctx,[[w*.06,h*.15],[w*.34,h*.15],[w*.34,h*.38],[w*.06,h*.38]],null,'#B3262E',2);
    ctx.restore();
  }

  function contract(ctx, f, t, ultimate) {
    const s=f.source, ts=f.scene.targets, front=f.layer==='front', v=f.variant;
    const spend=f.flags.wager, gold='#B8892B', bright='#F2D27A';
    if(!front){
      const a=windowAt(t,.05,ultimate?3.6:2.3);
      seal(ctx,s.x,s.y+100,58,gold,a*.65,true);
      for(let i=0;i<(ultimate?7:3);i++)paper(ctx,s.x-75+i*31,s.y-30-Math.sin(t+i)*10,24,40,(i-3)*.14,a*.35,gold);
      for(let i=0;i<ts.length;i++)seal(ctx,ts[i].x,ts[i].y,ultimate?(i?50:72):48,gold,windowAt(t,ultimate?.6:.8,ultimate?3.3:2.3),true);
      return;
    }
    if(!ultimate){
      const q=ramp(t,.4,1.25),target=ts[0];if(!target)return;const p=center(target);
      ribbon(ctx,{x:s.x,y:s.y+80},{x:p.x,y:p.y+45},q,spend?13:7,gold,bright,70,windowAt(t,.25,1.8));
      if(t>.9)glyph(ctx,target.x+28,target.y-target.h-12,gold,'seal',ramp(t,.9,1.15));
      const hit=windowAt(t,1.35,1.9,.08);
      sprite(ctx,'contract-press-mark',p.x,p.y,124,70,{alpha:hit,rotation:-.4});
      ribbon(ctx,{x:p.x-58,y:p.y+42},{x:p.x+58,y:p.y-45},ramp(t,1.35,1.53),9,gold,bright,0,hit);
      shards(ctx,p.x,p.y,(t-1.45)/.6,gold,15,65);
      if(t>1.7)spiral(ctx,p.x,p.y-65,t*(spend?1.35:1),windowAt(t,1.7,2.3));
      if(spend)motes(ctx,{x:s.x-35,y:s.y-30},{x:s.x,y:s.y+30},ramp(t,.4,.9),gold,8);
    } else {
      for(let i=0;i<ts.length;i++){
        const u=ts[i],p=center(u),delay=i? .45:0, a=windowAt(t,.65,2.65+delay);
        ctx.save();ctx.globalAlpha*=a;
        paper(ctx,p.x,p.y-125+130*ramp(t,1.55+delay,1.86+delay),i?36:65,i?92:148,.04,1,gold);
        if(t>1.65+delay){glow(ctx,p.x,p.y+30,80,bright,.5*windowAt(t,1.65+delay,2.25+delay));scratch(ctx,p.x,u.y,70,gold,windowAt(t,1.65+delay,3.35));}
        ctx.restore();sprite(ctx,'contract-press-mark',p.x,p.y+25,i?94:145,65,{alpha:windowAt(t,1.8+delay,2.7+delay)});shards(ctx,p.x,p.y,(t-1.8-delay)/.75,gold,i?10:23,90);
      }
      if(ts.length>1 && t>2.3){const u=ts[1];glyph(ctx,u.x+25,u.y-u.h-10,gold,'↓',windowAt(t,2.3,3.6));}
      if(ts[0]){
        const p=center(ts[0]);
        if(f.flags.marked){glyph(ctx,p.x+27,ts[0].y-ts[0].h-10,gold,'seal',1-ramp(t,1.2,1.7));ribbon(ctx,{x:p.x+27,y:ts[0].y-ts[0].h-10},{x:p.x,y:p.y-55},ramp(t,1.2,1.6),1.5,gold,bright,5,windowAt(t,1.2,1.7));}
        if(f.flags.control!==false)spiral(ctx,p.x,p.y-65,t,windowAt(t,2.9,3.6));
        else shards(ctx,p.x,p.y-65,(t-2.95)/.6,gold,14,55);
        if(f.flags.marked)motes(ctx,{x:p.x,y:p.y-45},f.flags.control===false?{x:p.x+30,y:p.y+50}:s,ramp(t,3,3.58),f.flags.control===false?'#A79F83':'#FFC83D',10);
      }
    }
  }

  function painBall(ctx,x,y,r,t,alpha,liquid=.58) {
    ctx.save();ctx.globalAlpha*=alpha;
    const delivered=sprite(ctx,'pain-shell-back',x,y,r*2,r*2,{alpha:.5});
    glow(ctx,x,y,r*1.7,'#A8442F',.2);
    const g=ctx.createRadialGradient(x-r*.32,y-r*.4,2,x,y,r);g.addColorStop(0,rgba('#FFF4E8',.6));g.addColorStop(.4,rgba('#F3D9D0',.08));g.addColorStop(.93,rgba('#F3D9D0',.24));g.addColorStop(1,rgba('#F3D9D0',.8));
    if(!delivered)ellipse(ctx,x,y,r,r,g,'#F3D9D0',1.5);
    ctx.save();ctx.beginPath();ctx.arc(x,y,r*.91,0,TAU);ctx.clip();
    const level=y+r*(1-liquid*2),pts=[[x-r,y+r],[x-r,level]];
    for(let i=0;i<=20;i++)pts.push([x-r+i*r/10,level+Math.sin(i*.5+t*2)*r*.06]);pts.push([x+r,y+r]);
    const l=ctx.createLinearGradient(x,level,x,y+r);l.addColorStop(0,'#B65358');l.addColorStop(1,'#551C2B');path(ctx,pts,l);ctx.clip();sprite(ctx,'pain-liquid-body',x+Math.sin(t)*r*.03,y,r*2.1,r*2.1,{alpha:.85});
    ctx.restore();if(!sprite(ctx,'pain-shell-front',x,y,r*2,r*2,{alpha:.9})){ctx.beginPath();ctx.arc(x-r*.06,y-r*.1,r*.72,Math.PI*1.1,Math.PI*1.55);ctx.strokeStyle=rgba('#FFF9F5',.85);ctx.lineWidth=2.4;ctx.stroke();}ctx.restore();
  }
  function pain(ctx,f,t,ultimate,director) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front';const side=f.orbLoc||{x:f.scene.caster.x+82,y:f.scene.caster.y-46};
    if(!ultimate){
      const u=ts[0];if(!u)return;const p=center(u);
      if(!front){glow(ctx,p.x,u.y-12,88,'#F2C14E',windowAt(t,.8,2.2)*.4,.36);if(f.flags.orb!=='none')seal(ctx,side.x,side.y+42,43,'#A8442F',f.flags.orb==='refill'?.65:ramp(t,1.6,2.2)*.65);return;}
      if(f.flags.orb!=='none') {
        const refill=f.flags.orb==='refill',dest=refill?side:{x:s.x+34,y:s.y+3};
        for(let i=0;i<6;i++)ribbon(ctx,{x:p.x-14+i*6,y:p.y+20},dest,ramp(t,.35,1.1),1.2,'#8E1F2B','#BC665A',-25-i*5,windowAt(t,.35,1.6));
        const q=ramp(t,1.55,2.15),pos=refill?side:curvePoint({x:s.x+34,y:s.y+3},side,q,-36);
        painBall(ctx,pos.x,pos.y,29*(refill?1:ramp(t,1.3,1.7)),t,refill?1:ramp(t,1.3,1.7),refill?.25+.33*ramp(t,1.1,1.8):.58);
        ellipse(ctx,side.x,side.y-38,3,3,rgba('#F3D9D0',refill?1:ramp(t,2,2.2)));
      }
      const a=windowAt(t,.8,2.3);for(let i=0;i<10;i++){const q=(t*.5+i*.1)%1;glow(ctx,p.x+Math.sin(i*9)*34,u.y-q*u.h,9,'#F2C14E',a*.5);}
      return;
    }
    if(director==='pain-charge'){
      if(!front){seal(ctx,s.x,f.scene.caster.y,70*(1-.3*ramp(t,.4,1.5)),'#A8442F',windowAt(t,.1,2.4));return;}
      const q=ramp(t,.5,1.55);glow(ctx,s.x+35,s.y,52*q,'#F2C14E',.5*q);ellipse(ctx,s.x+35,s.y,30*q,30*q,rgba('#FFFBE1',q*.35),'#F2C14E',1.2);
      for(let i=0;i<8;i++){const a=i*TAU/8,r=70*(1-ramp(t,.6,1.5));line(ctx,[[s.x+35+Math.cos(a)*r,s.y+Math.sin(a)*r],[s.x+35+Math.cos(a)*(r+18),s.y+Math.sin(a)*(r+18)]],'#F2C14E',1.4,windowAt(t,.5,1.7));}
      glyph(ctx,s.x,f.scene.caster.y-f.scene.caster.h-14,'#F2C14E','蓄',ramp(t,1.3,1.7));return;
    }
    if(director==='pain-release'){
      if(!front){for(let j=0;j<3;j++){const q=clamp((t-.48-j*.09)/1.25);ellipse(ctx,s.x+35,f.scene.caster.y,20+q*580,10+q*150,null,rgba('#F3D9D0',(1-q)*.8),4-j);}return;}
      const a=windowAt(t,.02,.65);glow(ctx,s.x+35,s.y,35+55*ramp(t,0,.5),'#FFFBE1',a);
      for(const u of ts){const p=center(u);scratch(ctx,p.x,p.y,64,'#A8442F',windowAt(t,.8,2.3));shards(ctx,p.x,p.y,(t-.85)/1.1,'#F3D9D0',12,92);}
      return;
    }
    if(!front){seal(ctx,side.x,side.y+42,43,'#A8442F',1-ramp(t,.6,1.2));for(const u of ts)line(ctx,[[s.x,f.scene.caster.y],[u.x,u.y]],'#8E1F2B',3,windowAt(t,1.3,3.4));return;}
    const q=ramp(t,.6,1.1),pos=curvePoint(side,{x:s.x+40,y:s.y},q,-30);
    painBall(ctx,pos.x,pos.y,28*(1-.75*ramp(t,1,1.3)),t,1-ramp(t,1.25,1.45));
    for(let i=0;i<ts.length;i++){const u=ts[i],p=center(u);ribbon(ctx,{x:s.x+40,y:s.y},p,ramp(t,1.2,1.8),i?10:15,'#8E1F2B','#F3D9D0',23,windowAt(t,1.15,2.65));scratch(ctx,p.x,p.y,55,'#A8442F',windowAt(t,1.8,3.4));}
    if(ts[0]){const p=center(ts[0]),a=windowAt(t,2.5,3.05,.07);path(ctx,[[p.x-75,p.y-6],[p.x-12,p.y-13],[p.x+26,p.y],[p.x-14,p.y+11]],rgba('#8E1F2B',a),rgba('#F3D9D0',a),1.5);shards(ctx,p.x,p.y,(t-2.6)/.7,'#A8442F',12,70);}
  }

  function well(ctx,x,y,r,alpha,t) {
    if(sprite(ctx,'dark-well-floor',x,y,r*2.4,r*.8,{alpha}))return;
    ctx.save();ctx.globalAlpha*=alpha;
    const g=ctx.createRadialGradient(x,y,2,x,y,r);g.addColorStop(0,'#010407');g.addColorStop(.68,'#0B1723');g.addColorStop(.87,'#1B3A5C');g.addColorStop(1,rgba('#2F6F8F',0));
    ellipse(ctx,x,y,r,r*.26,g,'#2F6F8F',1.5);
    for(let j=0;j<4;j++){ctx.beginPath();ctx.ellipse(x,y+j*2,r*(.94-j*.12),r*(.19-j*.025),0,t*.3+j,t*.3+j+Math.PI*1.1);ctx.strokeStyle=rgba('#9FD6E8',.5-j*.08);ctx.lineWidth=1;ctx.stroke();}
    ctx.restore();
  }
  function darkWater(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front',end=ultimate?3.8:2.6;
    const burst=ultimate?f.flags.collapse:f.flags.release;
    if(!front){
      well(ctx,s.x,f.scene.caster.y+3,78*ramp(t,.05,.45),windowAt(t,.01,end),t);
      for(let i=0;i<ts.length;i++){const u=ts[i];if(!ultimate||(i===0&&f.flags.connected))well(ctx,u.x,u.y,58,windowAt(t,ultimate?2.3:1.3,end),t);if(ultimate)scratch(ctx,u.x,u.y,85,'#C8DCE8',windowAt(t,1.6,3.8),i);}
      return;
    }
    if(!ultimate && ts[0]){
      const p=center(ts[0]);ribbon(ctx,{x:s.x,y:f.scene.caster.y},p,ramp(t,.4,1.1),18,'#0E1116','#2F6F8F',55,windowAt(t,.4,1.65));
      const q=ramp(t,1.3,1.65),a=windowAt(t,1.3,end);
      for(let j=0;j<2;j++)ribbon(ctx,{x:s.x,y:f.scene.caster.y-4},{x:p.x+(j?22:-20),y:p.y+(j?55:-10)},q,4,'#0E1116','#9FD6E8',70+j*20,a);
      sprite(ctx,'dark-water-impact-core',p.x,p.y,115,90,{alpha:windowAt(t,1.05,1.6)});shards(ctx,p.x,p.y,(t-1.15)/.65,'#2F6F8F',14,70);
      if(burst){ribbon(ctx,s,p,ramp(t,2,2.25),17,'#0B2740','#6FC3E0',-25,windowAt(t,2,2.6,.07));shards(ctx,p.x,p.y,(t-2.2)/.4,'#6FC3E0',18,70);}
    }else if(ultimate){
      const q=ramp(t,1.15,1.9),x=mix(s.x,(ts.at(-1)?.x||800)+70,q),a=windowAt(t,1.15,2.5);
      for(let j=0;j<7;j++){const y=180+j*34;line(ctx,[[x-14,y-22],[x+9,y-5],[x-5,y+12],[x+18,y+27]],'#C8DCE8',1.2,a*.65);}
      glow(ctx,x,320,180,'#2F6F8F',a*.18,.9);
      for(let i=0;i<ts.length;i++){const p=center(ts[i]);scratch(ctx,p.x,p.y,68,'#C8DCE8',windowAt(t,1.8,3.2),i);shards(ctx,p.x,p.y,(t-1.8)/.9,'#9FD6E8',10,75);}
      if(f.flags.connected&&ts[0]){const p=center(ts[0]);ribbon(ctx,{x:s.x,y:f.scene.caster.y},p,1,2,'#0E1116','#9FD6E8',65,windowAt(t,.6,3.8));scratch(ctx,p.x,p.y,84,'#C8DCE8',windowAt(t,2.4,3.2));glyph(ctx,p.x+25,ts[0].y-ts[0].h-12,'#C8DCE8','裂',ramp(t,2.45,2.7),12);}
      if(ts[0] && burst){const p=center(ts[0]);ribbon(ctx,s,p,ramp(t,2.9,3.3),25,'#0B2740','#6FC3E0',35,windowAt(t,2.85,3.8,.08));shards(ctx,p.x,p.y,(t-3.18)/.62,'#2F6F8F',23,90);}
      if(burst&&f.flags.connected&&ts[0]){const other=ts.find((u,i)=>i>0&&(u.slot!=null&&ts[0].slot!=null?u.slot%3===ts[0].slot%3:u.id===`enemy-${Number(ts[0].id?.split('-').pop())+3}`));if(other){ribbon(ctx,center(ts[0]),center(other),ramp(t,3.25,3.55),10,'#0B2740','#6FC3E0',10,windowAt(t,3.2,3.8,.06));}}
    }
    if(burst&&ts[0]){const p=center(ts[0]);sprite(ctx,'dark-water-impact-core',p.x,p.y,ultimate?170:130,120,{alpha:windowAt(t,ultimate?3.1:2.1,end,.07)});}
    for(let i=0;i<4;i++){const a=burst?1-ramp(t,ultimate?2.9:2,ultimate?3.25:2.3):1;glow(ctx,s.x-40+i*13,s.y+65+Math.sin(t*2+i)*3,7,'#6FC3E0',a*.45);ellipse(ctx,s.x-40+i*13,s.y+65+Math.sin(t*2+i)*3,4,6,rgba('#0B2740',a),rgba('#6FC3E0',a),.8);}
  }

  function kilnFace(ctx,x,y,scale,blue,alpha,open) {
    if(sprite(ctx,blue?'thunder-mask-body':'fire-mask-body',x,y,68*scale,80*scale,{alpha})){if(open)glow(ctx,x,y+12*scale,17*scale,blue?'#BFE4FF':'#FFB347',alpha*.5);return;}
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.globalAlpha*=alpha;
    const g=ctx.createLinearGradient(-25,-35,30,35);g.addColorStop(0,'#B5763F');g.addColorStop(.4,blue?'#2A5FC4':'#D2402B');g.addColorStop(1,'#2A211C');
    path(ctx,[[-28,-26],[-13,-39],[17,-35],[30,-15],[26,23],[0,37],[-25,20]],g,'#F3EBDD',1.2);
    for(const dx of [-11,11]){line(ctx,[[dx-5,-9],[dx+5,-8]],open?(blue?'#BFE4FF':'#FFB347'):'#493526',open?3:1.8);}
    ellipse(ctx,0,13,open?10:8,open?12:1.5,'#2A211C',open?(blue?'#BFE4FF':'#FFB347'):null,1.5);
    ctx.restore();
  }
  function lightning(ctx,a,b,alpha,width=2,seed=0) {
    const pts=[];for(let i=0;i<=13;i++){const q=i/13;pts.push([mix(a.x,b.x,q)+(i&&i<13?(noise(i+seed)-.5)*36:0),mix(a.y,b.y,q)]);}
    line(ctx,pts,'#2A5FC4',width*3,alpha*.5);line(ctx,pts,'#BFE4FF',width,alpha);
  }
  function flame(ctx,a,b,p,width,alpha) {
    if(textures?.has('kiln-flame')){const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)*clamp(p);sprite(ctx,'kiln-flame',a.x,a.y,length,width*2.1,{anchorX:0,rotation:Math.atan2(dy,dx),alpha});return;}
    ribbon(ctx,a,b,p,width,'#D2402B','#FFB347',28,alpha);
    for(let i=0;i<5;i++){const q=clamp(p-i*.07),point=curvePoint(a,b,q,28);ribbon(ctx,{x:point.x-35,y:point.y+3},{x:point.x+15,y:point.y-35-i*3},.9,width*.3,'#D2402B','#FFB347',10,alpha*.7);}
  }
  function kiln(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front';const blue=/thunder|lightning|electric/.test(f.variant);
    if(!front){for(const u of ts){if(ultimate){for(let i=0;i<3;i++)seal(ctx,u.x+(i-1)*25,u.y+6,14,['#F3EBDD','#D2402B','#2A5FC4'][i],windowAt(t,.6,3.8));}else seal(ctx,u.x,u.y,49,blue?'#2A5FC4':'#D2402B',windowAt(t,.5,2.4));}return;}
    const a=windowAt(t,.02,ultimate?3.8:2.4);
    if(ultimate)sprite(ctx,'long-spatula',s.x+30,s.y+25,180,48,{rotation:-.6+1.15*ramp(t,1,1.5),alpha:windowAt(t,.6,1.9),anchorX:.18});
    if(!f.flags.suppressed)kilnFace(ctx,s.x+25,s.y-30,.8,false,a,ultimate?t>1.7&&t<2.5:!blue);
    if(!f.flags.suppressed)kilnFace(ctx,s.x-28,s.y-12,.65,true,a*.9,ultimate?t>2.4&&t<3.2:blue);
    for(const u of ts){const p=center(u);
      if(!ultimate){if(blue){lightning(ctx,{x:s.x-28,y:s.y},p,windowAt(t,.5,1.7),2,5);if(t>1.65)lightning(ctx,{x:p.x-20,y:p.y-45},{x:p.x+18,y:p.y+40},windowAt(t,1.65,2.4),.8,3);}else flame(ctx,{x:s.x+25,y:s.y-10},p,ramp(t,.5,1.1),22,windowAt(t,.5,1.8));}
      else{
        const boost=f.variant.includes('slash')?1.4:1;
        ribbon(ctx,{x:p.x-70,y:p.y+48},{x:p.x+80,y:p.y-58},ramp(t,1.2,1.42),10*boost,'#B9C2CC','#F3EBDD',-8,windowAt(t,1.18,1.85,.07));
        if(!f.flags.suppressed)flame(ctx,{x:s.x+25,y:s.y},p,ramp(t,1.8,2.08),f.variant.includes('fire')?31:23,windowAt(t,1.78,2.52,.07));
        if(!f.flags.suppressed)lightning(ctx,{x:p.x-12,y:60},p,windowAt(t,2.5,3.2,.06),f.variant.includes('thunder')?4:2.5,11);
        if(!f.flags.suppressed)shards(ctx,p.x,p.y,(t-2.65)/.75,'#BFE4FF',18,90);
      }
    }
  }

  function comb(ctx,x,y,angle,blue,alpha) {
    if(sprite(ctx,blue?'comb-mid-notch':'comb-tip-notch',x,y,78,45,{rotation:angle,alpha}))return;
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalAlpha*=alpha;
    path(ctx,[[-36,-12],[30,-12],[35,0],[-35,0]],'#E6DCC8','#FFF7E6',1);
    for(let i=0;i<10;i++){const h=(i===(blue?5:2)?7:23);path(ctx,[[-31+i*7,0],[-27+i*7,0],[-29+i*7,h],[-32+i*7,h]],'#E6DCC8');}
    ctx.restore();
  }
  function iceShell(ctx,u,amount,alpha) {
    if(textures?.has('ice-shell-front')){const w=u.h*.85,h=u.h*1.12;ctx.save();ctx.beginPath();ctx.rect(u.x-w/2,u.y-h*amount,w,h*amount+4);ctx.clip();sprite(ctx,renderFrame?.layer==='back'?'ice-shell-back':'ice-shell-front',u.x,u.y,w,h,{anchorY:1,alpha:alpha*(renderFrame?.layer==='back'?.45:1)});ctx.restore();return;}
    const w=u.h*.32,h=u.h*1.08,y=u.y,x=u.x;
    ctx.save();ctx.globalAlpha*=alpha;ctx.beginPath();ctx.rect(x-w-5,y-h*amount,w*2+10,h*amount+5);ctx.clip();
    const pts=[[x-w*.6,y],[x-w,y-h*.32],[x-w*.82,y-h*.83],[x-w*.18,y-h],[x+w*.55,y-h*.94],[x+w,y-h*.55],[x+w*.7,y]];
    const g=ctx.createLinearGradient(x-w,y,x+w,y-h);g.addColorStop(0,rgba('#2F6E9E',.3));g.addColorStop(.43,rgba('#CFEFFF',.04));g.addColorStop(.65,rgba('#CFEFFF',.28));g.addColorStop(1,rgba('#EAF6FF',.55));
    path(ctx,pts,g,'#CFEFFF',1.3);line(ctx,[[x-w*.18,y-h],[x+w*.22,y-h*.65],[x-w*.35,y-h*.34],[x-w*.6,y]],'#EAF6FF',1.2,.6);line(ctx,[[x+w*.55,y-h*.94],[x+w*.22,y-h*.65],[x+w,y-h*.55]],'#7CC4E8',1,.65);ctx.restore();
  }
  function frost(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front',outcome=f.outcomes?.[ts[0]?.uid]||f.flags.frostOutcome||'chill';
    if(!front){for(let j=0;j<ts.length;j++){const u=ts[j];seal(ctx,u.x,u.y,ultimate?(j?43:65):52,'#7CC4E8',windowAt(t,ultimate?.6:.5,ultimate?3.6:2.6));for(let i=0;i<6;i++){const a=i*TAU/6;line(ctx,[[u.x,u.y],[u.x+Math.cos(a)*66*ramp(t,.6,1.3),u.y+Math.sin(a)*21]],'#CFEFFF',1,windowAt(t,.55,ultimate?3.6:2.6)*.5);}}return;}
    comb(ctx,s.x-24,s.y-20,-.4-ramp(t,.1,.7),false,windowAt(t,.01,ultimate?1.3:1.2));comb(ctx,s.x+25,s.y+10,.35+ramp(t,.1,.7),true,windowAt(t,.01,ultimate?1.3:1.2));
    if(!ultimate){
      for(const u of ts){const outcome=f.outcomes?.[u.uid]||f.flags.frostOutcome||'chill',p=center(u);for(let j=0;j<2;j++)ribbon(ctx,{x:s.x,y:s.y+j*15},p,ramp(t,.5,.98),11,'#7CC4E8',j?'#7CC4E8':'#EAF6FF',(j?1:-1)*28,windowAt(t,.5,1.45));
        const count=f.flags.wet?3:2,flowerAlpha=f.flags.wet?1-ramp(t,1.65,1.9):1;
        for(let j=0;j<count;j++)glyph(ctx,u.x-(count-1)*12+j*24,u.y-u.h-14,j?'#7CC4E8':'#EAF6FF','snow',ramp(t,1.1+j*.18,1.35+j*.18)*flowerAlpha,10);
        if(outcome==='freeze')iceShell(ctx,u,ramp(t,1.65,2.15),ramp(t,1.65,1.85));
        if(outcome==='resist'){iceShell(ctx,u,ramp(t,1.65,1.95),windowAt(t,1.65,2.18,.05));shards(ctx,p.x,p.y,(t-1.95)/.65,'#CFEFFF',26,90);}
        shards(ctx,p.x,p.y,(t-1)/1,'#CFEFFF',14,90);
      }
    }else{
      const main=ts[0];if(!main)return;
      for(let j=0;j<(outcome==='frozen'?0:3);j++){
        const q=ramp(t,1.1+j*.23,1.48+j*.23),a=windowAt(t,1.08+j*.23,2.5),p=center(main),dx=(1-q)*(100+j*25);
        ctx.save();ctx.globalAlpha*=a*.52;path(ctx,[[p.x-dx-65,p.y+85-j*48],[p.x+dx+60,p.y+62-j*48],[p.x+dx+32,p.y-20-j*48],[p.x-dx-55,p.y-9-j*48]],rgba(j===1?'#7CC4E8':'#EAF6FF',.3),'#CFEFFF',1.5);ctx.restore();
      }
      if(outcome==='frozen'){iceShell(ctx,main,1,1);motes(ctx,{x:main.x,y:main.y-main.h-8},{x:main.x+45,y:main.y-35},ramp(t,1.9,2.45),'#B4A888',15);}
      else if(outcome==='protected'||outcome==='resist'){
        iceShell(ctx,main,ramp(t,1.2,2.1)*.65,windowAt(t,1.25,2.3));
        shards(ctx,main.x,main.y-main.h*.5,(t-1.95)/.8,'#CFEFFF',22,85);
        glyph(ctx,main.x+25,main.y-main.h-14,'#EAF6FF','snow',ramp(t,2.1,2.4),12);
        ellipse(ctx,main.x,main.y-main.h*.5,52,74,null,rgba('#E8CF8A',windowAt(t,1.9,2.3,.05)),2);
      }else iceShell(ctx,main,ramp(t,1.2,2.1),ramp(t,1.25,1.6));
      for(let i=1;i<ts.length;i++){const u=ts[i],p=center(u);ribbon(ctx,{x:main.x,y:main.y-5},p,ramp(t,2.25,2.65),10,'#7CC4E8','#EAF6FF',35,windowAt(t,2.2,3.2));glyph(ctx,u.x+20,u.y-u.h-12,'#CFEFFF','snow',ramp(t,2.6,2.85),12);}
      shards(ctx,main.x,main.y-14,(t-1.95)/.8,'#CFEFFF',20,110);
    }
  }

  function gravity(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front';
    if(!front){
      for(const u of ts){const a=windowAt(t,ultimate?1.5:.4,ultimate?4:2.5),w=ultimate?87:78;
        path(ctx,[[u.x-w,u.y-13],[u.x+w,u.y-34],[u.x+w+22,u.y+6],[u.x-w+22,u.y+28]],rgba('#141A2E',a*.48),rgba('#B79A55',a*.7),1.2);
        for(let i=0;i<5;i++)line(ctx,[[u.x-w+i*w*.5,u.y-13-i*5],[u.x-w+22+i*w*.5,u.y+28-i*5]],'#B79A55',.7,a*.42);
        for(let i=0;i<3;i++)line(ctx,[[u.x-w+i*7,u.y-13+i*13],[u.x+w+i*7,u.y-34+i*13]],'#B79A55',.7,a*.42);
      }return;
    }
    if(!ultimate){
      const q=ramp(t,.05,.5)*(1-ramp(t,2.05,2.5)),x=s.x+17+q*35,y=s.y+26-q*28;
      line(ctx,[[s.x-10,s.y-14],[x,y]],'#B79A55',1.5,windowAt(t,.01,2.5));if(!sprite(ctx,'lead-pendant',x,y,35,66,{alpha:windowAt(t,.01,2.5),rotation:-q*.9}))path(ctx,[[x-7,y-8],[x+8,y-10],[x+12,y+8],[x,y+19],[x-10,y+6]],'#5B6068','#B79A55',1.4);
      for(const u of ts){const p=center(u);for(let j=0;j<9;j++){const start=1.05+j*.025,age=clamp((t-start)/.7);const xx=p.x-55+j*13-32*age,yy=u.y-8+age*17;path(ctx,[[xx-3,yy],[xx+4,yy-3],[xx+6,yy+2],[xx,yy+5]],rgba('#5B6068',windowAt(t,.9,2.2)));}glyph(ctx,u.x+25,u.y-u.h-12,'#B79A55','weight',ramp(t,1.6,1.9));}
      if(ts[0]){const p=center(ts[0]);for(let j=0;j<3;j++)ribbon(ctx,{x:p.x-95,y:ts[0].y+15},{x:p.x+20,y:p.y+20+j*18},ramp(t,1.65,1.95),2,'#5B6068','#B79A55',25,windowAt(t,1.65,2.5));}
      if(f.flags.weighted&&ts[0])motes(ctx,{x:ts[0].x,y:ts[0].y-ts[0].h-15},{x:ts[0].x-25,y:ts[0].y+10},ramp(t,1.1,1.8),'#A79F83',15);
    }else{
      const cx=ts.length?ts.reduce((n,u)=>n+u.x,0)/ts.length:750;
      const a=windowAt(t,.6,3.4),r=140+40*ramp(t,.6,1.2)-85*ramp(t,1.9,2.6);
      ctx.save();ctx.globalAlpha*=a;ctx.translate(cx,96+18*ramp(t,1.9,2.5));ctx.rotate(-.12);if(!sprite(ctx,'weight-ring',0,0,r*2,r*2,{scaleY:.25})){ellipse(ctx,0,0,r,34,null,'#B79A55',3);ellipse(ctx,0,0,r-12,29,null,'#5B6068',5);}
      for(let i=0;i<12;i++){const ang=i*TAU/12;glow(ctx,Math.cos(ang)*r,Math.sin(ang)*34,4,'#DCE8FF',.8);}ctx.restore();
      for(let i=0;i<ts.length;i++){const u=ts[i],p=center(u),q=ramp(t,1.9+i*.025,2.35+i*.025),alpha=windowAt(t,1.9+i*.025,2.9);
        const g=ctx.createLinearGradient(u.x,100,u.x,u.y);g.addColorStop(0,rgba('#3E6FD0',alpha*.03));g.addColorStop(.65,rgba('#5B6068',alpha*.55));g.addColorStop(1,rgba('#DCE8FF',alpha*.45));
        path(ctx,[[u.x-27,100],[u.x+30,100],[u.x+43,mix(100,u.y,q)],[u.x-38,mix(100,u.y,q)]],g);
        if(q>.9)scratch(ctx,u.x,u.y,86,'#B79A55',windowAt(t,2.2,3.9),i);shards(ctx,u.x,u.y-14,(t-2.25)/1.1,'#5B6068',16,88,65);
      }
      if(f.flags.window&&t>3.25){const y=f.scene.caster.y-f.scene.caster.h-15;ellipse(ctx,s.x,y,23,7,null,rgba('#B79A55',ramp(t,3.25,3.7)),1);for(let i=0;i<2;i++)glow(ctx,s.x-13+i*26,y-2,6,'#3E6FD0',ramp(t,3.25,3.7));}
    }
  }

  function spool(ctx,x,y,r,alpha,angle=0) {
    if(sprite(ctx,'brass-spool',x,y,r*2.2,r*2.2,{rotation:angle,alpha}))return;
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalAlpha*=alpha;
    path(ctx,[[-r*.55,-r],[r*.55,-r],[r*.55,r],[-r*.55,r]],'#8C8378','#EFE6D2',1);
    ellipse(ctx,0,-r,r,r*.28,'#B08A3E','#E9C98A',1);ellipse(ctx,0,r,r,r*.28,'#B08A3E','#E9C98A',1);
    for(let j=0;j<5;j++)line(ctx,[[-r*.55,-r*.6+j*r*.28],[r*.55,-r*.6+j*r*.28]],'#EFE6D2',1);ctx.restore();
  }
  function threads(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front';
    if(!front){if(ultimate && ts.length){const lo=Math.min(...ts.map(u=>u.x))-65,hi=Math.max(...ts.map(u=>u.x))+65,y=Math.max(...ts.map(u=>u.y))+4;path(ctx,[[lo,y],[hi,y-14],[hi+8,y+3],[lo+4,y+17]],rgba('#6B4E34',windowAt(t,.6,3.8)*.65),'#8C8378',.7);}return;}
    spool(ctx,s.x+24,s.y+15,17,windowAt(t,.05,ultimate?1.7:2.3),t*.4);
    if(!ultimate && ts[0]){
      const u=ts[0],p=center(u),a=windowAt(t,.5,2.25);
      for(let j=0;j<5;j++){const top={x:p.x+(j-2)*20,y:p.y-38-Math.abs(j-2)*8},bottom={x:p.x+(j-2)*27,y:u.y};ribbon(ctx,bottom,top,ramp(t,.5,1),.7,'#EFE6D2','#FFFFFF',j%2?14:-15,a);}
      for(let j=0;j<3;j++)ribbon(ctx,{x:p.x-49,y:p.y+20+j*6},{x:p.x+51,y:p.y-12+j*6},ramp(t,1,1.22),.8,'#EFE6D2','#FFFFFF',-10,windowAt(t,1,1.65,.07));
      if(f.flags.control!==false){
        const top=p.y-98;line(ctx,[[p.x-28,top],[p.x+28,top+11]],'#6B4E34',5,windowAt(t,1.5,2.1));line(ctx,[[p.x-15,top+16],[p.x+16,top-7]],'#B08A3E',4,windowAt(t,1.5,2.1));
        for(let j=0;j<4;j++)line(ctx,[[p.x-24+j*16,top+6],[p.x-35+j*23,p.y+(j%2?35:-10)]],'#FFFFFF',.8,windowAt(t,1.5,2.15));
      }else{shards(ctx,p.x,p.y-10,(t-1.6)/.65,'#EFE6D2',10,55);glyph(ctx,p.x-24,u.y-u.h-14,'#E9C98A','↓',ramp(t,1.75,2),13);}
      glyph(ctx,u.x+29,u.y-u.h-14,'#EFE6D2','thread',ramp(t,.8,1.1));
    }else if(ultimate && ts.length){
      const lo=Math.min(...ts.map(u=>u.x))-65,hi=Math.max(...ts.map(u=>u.x))+65,foot=Math.max(...ts.map(u=>u.y));
      const rise=ramp(t,.6,1.05),roll=ramp(t,1.4,2.1),a=windowAt(t,.6,3.65);
      for(let i=0;i<70;i++){
        const x=mix(lo,hi,i/69),y=foot-((i%3)*5),tipY=y-220*rise+110*roll;
        ctx.save();ctx.globalAlpha*=a*(.28+.5*noise(i));ctx.beginPath();ctx.moveTo(x,y);
        const fold=35*roll*(.35+.65*(1-i/69));
        ctx.bezierCurveTo(x+Math.sin(i)*4,y-100*rise,x-45*roll,tipY-45*roll,x+fold,tipY);
        ctx.strokeStyle=(i%13===0&&/one|two|tighten|spool/.test(f.variant))?'#E9C98A':'#EFE6D2';ctx.lineWidth=i%7===0?1.3:.65;ctx.stroke();ctx.restore();
      }
      for(let i=0;i<ts.length;i++){const p=center(ts[i]);ribbon(ctx,{x:p.x-60,y:p.y+10},{x:p.x+64,y:p.y-18},ramp(t,1.7,1.9),1.3,'#EFE6D2','#FFFFFF',0,windowAt(t,1.65,2.7));}
      if(f.flags.marked)for(const u of ts.filter(u=>!f.marked||f.marked.includes(u.uid))){const p=center(u);glyph(ctx,u.x+25,u.y-u.h-14,'#EFE6D2','thread',1-ramp(t,3.2,3.5),12);ribbon(ctx,{x:p.x+25,y:u.y-u.h-14},{x:p.x,y:p.y},ramp(t,.7,1),.7,'#E9C98A','#EFE6D2',-12,windowAt(t,.7,2.65));ribbon(ctx,{x:p.x-60,y:p.y+20},{x:p.x+64,y:p.y-15},ramp(t,2.1,2.3),2.1,'#EFE6D2','#FFFFFF',0,windowAt(t,2.1,2.7,.07));}
      for(let j=0;j<(f.flags.spools||0);j++){const q=ramp(t,1,1.35);spool(ctx,mix(s.x+24,lo+25+j*28,q),mix(s.y,foot-130,q),12*(1-q*.6),windowAt(t,.85,1.4),q*2);}
      if(/one|two|tighten|spool/.test(f.variant) && ts[0]){const p=center(ts[0]),n=/one/.test(f.variant)?1:2;for(let j=0;j<n;j++)ribbon(ctx,{x:p.x-65,y:p.y+24-j*36},{x:p.x+65,y:p.y-20-j*36},ramp(t,2.7+j*.18,2.83+j*.18),2,'#B08A3E','#E9C98A',0,windowAt(t,2.7+j*.18,3.3,.06));}
      for(const u of ts)shards(ctx,u.x,u.y-u.h+20,(t-3.1)/.7,'#EFE6D2',8,45,-25);
    }
  }

  function coolCloth(ctx,u,t,alpha,weak=false) {
    const p=center(u),w=weak?32:62;
    if(sprite(ctx,'coolfire-cloth',p.x,p.y,w*2,u.h*.8,{alpha:alpha*(weak?.35:.8),rotation:Math.sin(t)*.08})){glow(ctx,p.x,p.y,w,'#CFF3EA',alpha*.12);return;}
    for(let j=0;j<4;j++){
      const y=p.y-35+j*24+Math.sin(t+j)*4;
      ribbon(ctx,{x:p.x-w,y},{x:p.x+w,y:y-8},1,weak?5:13,'#7FD9C4','#CFF3EA',-12,alpha*(.3-j*.04));
    }
    glow(ctx,p.x,p.y,weak?45:95,'#CFF3EA',alpha*(weak?.12:.24));
  }
  function wing(ctx,x,y,side,amount,alpha) {
    if(sprite(ctx,'phoenix-left-wing',x,y,190*amount,195*amount,{assetAnchor:true,flipX:side>0,alpha,rotation:-side*(1-amount)*.5}))return;
    ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x,y);ctx.scale(side,1);
    for(let i=0;i<9;i++){
      const a=-1.16+i*.085,reach=(190-i*9)*amount,tx=Math.cos(a)*reach+35,ty=Math.sin(a)*reach;
      ctx.beginPath();ctx.moveTo(0,25);ctx.bezierCurveTo(35,-20,tx-35,ty+30,tx,ty);ctx.bezierCurveTo(tx+5,ty+28,60,30+i*4,0,25);
      const g=ctx.createLinearGradient(0,25,tx,ty);g.addColorStop(0,rgba('#7FD9C4',.03));g.addColorStop(.7,rgba('#CFF3EA',.35));g.addColorStop(1,rgba('#7FD9C4',.7));ctx.fillStyle=g;ctx.fill();
      ctx.strokeStyle=rgba('#CFF3EA',.42);ctx.lineWidth=.8;ctx.stroke();
      line(ctx,[[tx-1,ty+7],[tx,ty]],'#F2A65A',1.2,.8);
    }ctx.restore();
  }
  function cool(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front',weak=f.flags.stamina===0;
    if(!front){if(ultimate){const a=windowAt(t,.6,3.5);wing(ctx,s.x,s.y-10,-1,ramp(t,.6,1),a*(weak?.5:1));wing(ctx,s.x,s.y-10,1,ramp(t,.6,1),a*(weak?.5:1));}else for(const u of ts)glow(ctx,u.x,u.y-5,75,'#7FD9C4',windowAt(t,.5,2.3)*.2,.35);return;}
    if(!ultimate){for(const u of ts){const p=center(u);ribbon(ctx,s,p,ramp(t,.3,.9),weak?4:16,'#7FD9C4','#CFF3EA',-35,windowAt(t,.3,1.45));coolCloth(ctx,u,t,windowAt(t,.7,2.3),weak);if(!weak&&t>1.7)for(let i=0;i<2;i++)ellipse(ctx,u.x+23+i*7,u.y-u.h-10,2,2,rgba('#CFF3EA',ramp(t,1.7,1.95)));}return;}
    if(ts[0]){const p=center(ts[0]);ribbon(ctx,s,p,ramp(t,1.1,1.6),14,'#7FD9C4','#CFF3EA',70,windowAt(t,1.1,2));ribbon(ctx,{x:p.x-34,y:p.y+64},{x:p.x+42,y:p.y-59},ramp(t,1.6,1.81),/escort/.test(f.variant)?7:13,'#7FD9C4','#F4F7F0',-24,windowAt(t,1.6,2.25,.08));}
    if(!weak && t>2.2){let friends=f.scene.allies.filter(u=>u.id!==f.scene.caster.id);if(/escort/.test(f.variant))friends=f.scene.allies.filter(u=>(u.slot??0)<3);else friends=friends.slice(0,1);if(f.healTargets)friends=f.scene.allies.filter(u=>f.healTargets.includes(u.uid));
      for(const u of friends){const p=center(u);ribbon(ctx,{x:s.x+45,y:s.y-35},p,ramp(t,2.2,2.65),/escort/.test(f.variant)?19:5,'#7FD9C4','#CFF3EA',-30,windowAt(t,2.2,3.25));coolCloth(ctx,u,t,windowAt(t,2.5,3.5));}
    }
  }

  function iron(ctx,x,y,r,rotation,alpha) {
    ctx.save();ctx.translate(x,y);ctx.rotate(rotation);ctx.globalAlpha*=alpha;
    path(ctx,[[-r,-r*.6],[r*.75,-r],[r,r*.6],[-r*.6,r]],'#7A828C','#B9C2CC',1);
    line(ctx,[[-r,-r*.6],[r*.15,0],[r,r*.6]],'#2B2F36',1.2);ctx.restore();
  }
  function cannon(ctx,x,y,build,recoil,alpha,charged) {
    if(textures?.has('cannon-barrel')){sprite(ctx,'cannon-back-mount',x-18,y+8,85,82,{anchorX:.22,alpha,reveal:build});sprite(ctx,'cannon-barrel',x-recoil*24,y,138*build,55,{anchorX:.12,alpha});if(charged)glow(ctx,x+100-recoil*24,y,16,'#FF7A3D',alpha*.7);return;}
    ctx.save();ctx.translate(x-recoil*21,y);ctx.globalAlpha*=alpha;
    const length=95*build;const g=ctx.createLinearGradient(0,-23,0,23);g.addColorStop(0,'#B9C2CC');g.addColorStop(.18,'#4A515A');g.addColorStop(.55,'#7A828C');g.addColorStop(1,'#2B2F36');
    path(ctx,[[-25,-20],[length,-18],[length,18],[-25,24],[-35,6]],g,'#B9C2CC',1.2);
    for(let j=0;j<4;j++){const xx=j*length/4;line(ctx,[[xx,-18],[xx,18]],'#2B2F36',4);line(ctx,[[xx+3,-15],[xx+3,15]],'#B9C2CC',1);}
    ellipse(ctx,length,0,8,21,'#2B2F36','#7A828C',4);ellipse(ctx,length+1,0,4,13,charged?'#FF7A3D':'#A5472F');
    path(ctx,[[-15,22],[11,44],[31,44],[18,18]],'#2B2F36','#7A828C',1);ctx.restore();
  }
  function magnet(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front',assign=/assign/.test(f.variant),weak=f.flags.charged===false,core=f.flags.core;
    if(!front){for(let i=0;i<12;i++){const q=ramp(t,0,.5),x=s.x-55+i*11,y=f.scene.caster.y-9-(18+noise(i)*48)*q;iron(ctx,x,y,3+noise(i)*3,t*.3,windowAt(t,.01,ultimate?1.8:.6));}if(ultimate)for(let i=0;i<ts.length;i++)seal(ctx,ts[i].x,ts[i].y,i?42:62,'#A5472F',windowAt(t,.6,3.1));return;}
    if(!ultimate){
      if(assign){for(let i=0;i<ts.length;i++){const p=center(ts[i]),q=ramp(t,.5,1.12),pos=curvePoint(s,p,q,-45);iron(ctx,pos.x,pos.y,ts.length===1?22:16,q*3,windowAt(t,.45,1.6));if(ts.length>1)glyph(ctx,ts[i].x+24,ts[i].y-ts[i].h-14,i?'#3A8DE0':'#D9483B',i?'S':'N',ramp(t,1.1,1.4),14);}
        if(ts.length>1){const a=center(ts[0]),b=center(ts[1]);ribbon(ctx,{x:a.x,y:a.y-40},{x:b.x,y:b.y-40},ramp(t,1.5,1.9),1.4,'#D9483B','#3A8DE0',-40,ramp(t,1.5,1.9));}
      }else{
        if(!sprite(ctx,'magnetic-fist',s.x+48+35*ramp(t,.45,.8),s.y,105,82,{alpha:windowAt(t,.05,1.3),reveal:ramp(t,.05,.5)}))for(let j=0;j<5;j++){const q=ramp(t,.1,.45),x=s.x+20+(j%3)*14,y=s.y+(j<3?-15:3);iron(ctx,x,y,11*q,-.12,windowAt(t,.05,1.1));}
        for(const u of ts){const p=center(u);ribbon(ctx,s,p,ramp(t,.5,.95),23,'#7A828C','#B9C2CC',25,windowAt(t,.45,1.2));shards(ctx,p.x,p.y,(t-.95)/.6,'#B9C2CC',14,70);}
        if(t>1.65)iron(ctx,s.x+30,s.y+20,12*ramp(t,1.65,2),.2,windowAt(t,1.65,2.4));
      }
    }else{
      cannon(ctx,s.x+10,s.y+5,ramp(t,.1,.7),Math.sin(ramp(t,1.95,2.25)*Math.PI),windowAt(t,.1,3.8),!weak&&t>1.25);
      if(!weak)for(let j=0;j<2;j++)motes(ctx,{x:s.x-24+j*13,y:s.y+40},{x:s.x+35,y:s.y+5},ramp(t,1.05,1.5),'#FF7A3D',3);
      if(core)for(let i=0;i<2;i++){const q=ramp(t,1.5,1.83);iron(ctx,s.x-22+q*65,s.y-44+i*17+q*35,8*(1-q*.5),q*2,windowAt(t,1.45,1.95));}
      for(let i=0;i<ts.length;i++){const p=center(ts[i]);ribbon(ctx,{x:s.x+105,y:s.y+5},p,ramp(t,1.9,2.16),weak?13:25,'#A5472F','#FF7A3D',0,windowAt(t,1.9,2.65,.05));shards(ctx,p.x,p.y,(t-2.1)/.9,'#B9C2CC',20,95);}
      if(core&&ts[0]){const p=center(ts[0]);ribbon(ctx,{x:p.x-65,y:p.y},{x:p.x+25,y:p.y},ramp(t,2.5,2.66),7,'#B9C2CC','#E8EEF5',0,windowAt(t,2.5,3.05,.06));}
      if(t>3){line(ctx,[[f.scene.caster.x-15,f.scene.caster.y],[f.scene.caster.x-55*ramp(t,3,3.45),f.scene.caster.y+6]],'#7A828C',3,windowAt(t,3,3.8));glyph(ctx,s.x-25,f.scene.caster.y+12,'#7A828C','↓',ramp(t,3,3.3),12);}
    }
  }

  function riceBlock(ctx,x,y,w,h,alpha,pressure=false) {
    if(sprite(ctx,'mochi-large-stamp',x,y,w,h,{anchorY:1,alpha})){if(pressure)ellipse(ctx,x,y-h*.2,w*.55,h*.18,null,rgba('#D6AD59',alpha),2);return;}
    ctx.save();ctx.globalAlpha*=alpha;
    const g=ctx.createLinearGradient(x-w/2,y-h,x+w/2,y);g.addColorStop(0,'#FFFBED');g.addColorStop(.45,'#E8DEBF');g.addColorStop(1,'#AD9168');
    const pts=[[x-w*.5,y-h*.8],[x-w*.33,y-h],[x+w*.45,y-h],[x+w*.55,y-h*.2],[x+w*.38,y],[x-w*.43,y]];
    path(ctx,pts,g,pressure?'#D6AD59':'#F4E9CF',pressure?2.4:1.2);
    for(let i=0;i<36;i++){const xx=x+(noise(i+12)-.5)*w*.8,yy=y-h*.1-noise(i+83)*h*.8;ellipse(ctx,xx,yy,1.8,3,rgba('#FFF9EB',.45));}
    path(ctx,[[x-w*.22,y-h*.72],[x+w*.2,y-h*.72],[x+w*.2,y-h*.3],[x-w*.22,y-h*.3]],null,'#B64C3A',2);
    line(ctx,[[x-w*.1,y-h*.63],[x+w*.09,y-h*.63],[x+w*.09,y-h*.44],[x-w*.08,y-h*.44]],'#B64C3A',1.5);
    ctx.restore();
  }
  function rice(ctx,f,t,ultimate) {
    const s=f.source,ts=f.scene.targets,front=f.layer==='front',press=f.flags.press,protect=f.flags.guard;
    if(front&&protect&&t>1.55)sprite(ctx,'mochi-shield-front',f.scene.caster.x,f.scene.caster.y,f.scene.caster.h*.75,f.scene.caster.h*1.05,{anchorY:1,alpha:ramp(t,1.55,1.95)*.6});
    if(!front){for(const u of ts){seal(ctx,u.x,u.y,ultimate?67:40,'#B64C3A',windowAt(t,ultimate?.6:.8,ultimate?3.6:2.4),ultimate);if(ultimate)line(ctx,[[s.x,f.scene.caster.y],[u.x,u.y]],'#E8DEBF',8,windowAt(t,1.3,3.3)*.4);}return;}
    if(!ts[0])return;const u=ts[0],p=center(u);
    if(!ultimate){
      const q=ramp(t,.45,1.05),back=ramp(t,1.4,1.9),pos=curvePoint(s,p,q*(1-back),20);
      if(!sprite(ctx,'mochi-body',pos.x,pos.y,70+q*60,78-q*15,{alpha:windowAt(t,.03,1.95)}))riceBlock(ctx,pos.x,pos.y+36,50+q*45,80-q*18,windowAt(t,.03,1.95),false);
      for(let i=0;i<4;i++)ribbon(ctx,{x:s.x,y:s.y+i*7},{x:pos.x,y:pos.y+i*9},1,1.2,'#E8DEBF','#FFFBED',25+i*5,windowAt(t,.45,1.9)*.55);
      shards(ctx,p.x,p.y,(t-1.02)/.85,'#E8DEBF',18,70);
      if(protect && t>1.55){ctx.save();ctx.globalAlpha*=ramp(t,1.55,1.95)*.6;if(!sprite(ctx,'mochi-shield-front',f.scene.caster.x,f.scene.caster.y,f.scene.caster.h*.75,f.scene.caster.h*1.05,{anchorY:1}))riceBlock(ctx,s.x+45,s.y+76,38,143,1,false);ctx.restore();}
    }else{
      const q=ramp(t,1.3,1.8),a=windowAt(t,1.3,3.45);
      ribbon(ctx,{x:s.x,y:s.y+30},{x:p.x,y:u.y-10},q,20,'#E8DEBF','#FFFBED',68,a*.75);
      const tip=curvePoint(s,p,q,35);sprite(ctx,'mochi-body',tip.x,tip.y,110,66,{alpha:a*.7});
      const drop=ramp(t,1.8,2.18),top=p.y-150+145*drop;
      riceBlock(ctx,p.x,top,110+drop*18,94,a,press);
      shards(ctx,p.x,u.y-20,(t-2.15)/1.1,'#E8DEBF',24,122,35);
      if(f.flags.bound){
        for(let i=0;i<3;i++)line(ctx,[[p.x-39,p.y+i*18],[p.x+39,p.y-12+i*18]],'#B64C3A',1.2,windowAt(t,2.4,2.9));
        shards(ctx,p.x,p.y,(t-2.55)/.55,'#B64C3A',12,45);
      }
      if(f.flags.breach)riceBlock(ctx,p.x+38,p.y+20,42,36,windowAt(t,2.9,3.2,.05),false);
    }
  }

  function draw(ctx,frame) {
    const pair=directors[frame.cardId];
    if(!pair || frame.skillKey==='normal' || !frame.scene || !frame.source)return false;
    const ultimate=frame.skillKey!=='skill',director=frame.profile?.director || pair[ultimate?1:0];
    const nominal=director==='pain-release'?2.8:director==='pain-charge'?2.4:director==='pain-compress'?3.4:ultimate?({xs080:3.6,xs040:3.8,xs042:3.8,xs137:3.6,xs049:4,xs141:3.8,xs052:3.6,xs121:3.8,xs123:3.6}[frame.cardId]||3.6):({xs080:2.3,xs040:2.6,xs042:2.4,xs137:2.6,xs049:2.5,xs141:2.4,xs052:2.3,xs121:2.4,xs123:2.4}[frame.cardId]||2.4);
    const t=clamp(frame.elapsed/Math.max(1,frame.duration))*nominal;
    const f={...frame,variant:frame.variant||'default',flags:{...frame.profile?.flags,...frame.flags}};
    const previousTextures=textures,previousFrame=renderFrame;textures=frame.textures;renderFrame=f;
    ctx.save();ctx.globalAlpha*=Math.max(0,Math.min(1.4,Number.isFinite(frame.intensity)?frame.intensity:1));
    try{
      if(frame.blocked&&!f.flags.guard)return true;
      if(frame.cardId==='xs049'&&textures?.stats().sequenceReady){
        for(const u of f.scene.targets)textures.drawSequence(ctx,frame.elapsed,frame.duration,u.x,u.y,Math.min(340,Math.max(220,u.h*1.65)),frame.layer);
        // Conditional state cues still follow the preview flags / actual report.
        // They are deliberately absent from the generated default-branch frames.
        if(frame.layer==='front'&&frame.elapsed>0&&frame.elapsed<frame.duration){
          if(!ultimate){
            for(const u of f.scene.targets)glyph(ctx,u.x+25,u.y-u.h-12,'#B79A55','weight',ramp(t,1.6,1.9));
            const primary=f.scene.targets[0];
            const bound=primary&&(!f.actual||f.flags.bound===true);
            if(bound){const p=center(primary);for(let j=0;j<3;j++)ribbon(ctx,{x:p.x-55,y:primary.y+8},{x:p.x+20,y:p.y+20+j*18},ramp(t,1.65,1.95),2,'#5B6068','#B79A55',25,windowAt(t,1.65,2.5));}
            if(f.flags.weighted&&primary)motes(ctx,{x:primary.x,y:primary.y-primary.h-15},{x:primary.x-25,y:primary.y+10},ramp(t,1.1,1.8),'#A79F83',15);
          }else if(f.flags.window&&t>3.25){const y=f.scene.caster.y-f.scene.caster.h-15;ellipse(ctx,f.source.x,y,23,7,null,rgba('#B79A55',ramp(t,3.25,3.7)),1);for(let i=0;i<2;i++)glow(ctx,f.source.x-13+i*26,y-2,6,'#3E6FD0',ramp(t,3.25,3.7));}
        }
        return true;
      }
      if(frame.cardId==='xs137'&&frame.layer==='back')for(const [i,u]of frame.scene.targets.entries()){
        const outcome=frame.outcomes?.[u.uid]||f.flags.frostOutcome;
        if((!ultimate||i===0)&&['freeze','frozen'].includes(outcome))iceShell(ctx,u,outcome==='frozen'?1:ramp(t,ultimate?1.65:1.65,2.15),ramp(t,1.65,1.85));
      }
      if(frame.cardId==='xs049'&&frame.layer==='back')for(const u of frame.scene.targets)sprite(ctx,'gravity-sunken-stone',u.x,u.y+5,ultimate?180:140,55,{alpha:windowAt(t,ultimate?2.1:1.1,ultimate?4:2.5)});
      if(frame.cardId==='xs141'&&ultimate&&frame.layer==='back'&&frame.scene.targets.length){const targets=frame.scene.targets,lo=Math.min(...targets.map(u=>u.x)),hi=Math.max(...targets.map(u=>u.x));sprite(ctx,'old-stage-board',(lo+hi)/2,Math.max(...targets.map(u=>u.y))+10,hi-lo+160,45,{alpha:windowAt(t,.6,3.8)});}
      if(frame.cardId==='xs080')contract(ctx,f,t,ultimate);
      else if(frame.cardId==='xs082')pain(ctx,f,t,ultimate,director);
      else if(frame.cardId==='xs040')darkWater(ctx,f,t,ultimate);
      else if(frame.cardId==='xs042')kiln(ctx,f,t,ultimate);
      else if(frame.cardId==='xs137')frost(ctx,f,t,ultimate);
      else if(frame.cardId==='xs049')gravity(ctx,f,t,ultimate);
      else if(frame.cardId==='xs141')threads(ctx,f,t,ultimate);
      else if(frame.cardId==='xs052')cool(ctx,f,t,ultimate);
      else if(frame.cardId==='xs121')magnet(ctx,f,t,ultimate);
      else if(frame.cardId==='xs123')rice(ctx,f,t,ultimate);
    }finally{ctx.restore();textures=previousTextures;renderFrame=previousFrame;}
    return true;
  }
  function drawOrb(ctx,pool,x,y,r,time,liquid){const before=textures;textures=pool;try{painBall(ctx,x,y,r,time,1,liquid);}finally{textures=before;}}
  const api=Object.freeze({draw,drawOrb,directors});root.FrostElevenMotifs=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
