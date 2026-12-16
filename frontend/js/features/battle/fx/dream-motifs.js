(function(root) {
  'use strict';
  const TAU=Math.PI*2, clamp=n=>Math.max(0,Math.min(1,n)), lerp=(a,b,t)=>a+(b-a)*t;
  const ease=n=>{const p=clamp(n);return p*p*(3-2*p);};
  const rand=n=>{const v=Math.sin(n*91.731+43.13)*31415.731;return v-Math.floor(v);};
  const P={night:'#3B1F6B',mist:'#8E6BD1',white:'#E9E4F5',copper:'#5FA895',eye:'#C0283C',fear:'#BFEFE6'};
  function stroke(c,points,color,width=1,alpha=1) {
    if(alpha<=0||!points.length)return;c.save();c.globalAlpha*=clamp(alpha);c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();c.restore();
  }
  function oval(c,x,y,rx,ry,color,alpha=1,fill=true,width=1) {
    if(alpha<=0)return;c.save();c.globalAlpha*=clamp(alpha);c.beginPath();c.ellipse(x,y,Math.max(.01,rx),Math.max(.01,ry),0,0,TAU);if(fill){c.fillStyle=color;c.fill();}else{c.strokeStyle=color;c.lineWidth=width;c.stroke();}c.restore();
  }
  function glow(c,x,y,r,color,alpha=1) {
    if(alpha<=0)return;c.save();c.globalAlpha*=clamp(alpha);const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color+'92');g.addColorStop(.35,color+'30');g.addColorStop(1,color+'00');c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore();
  }
  function path(c,d,color,outline,width=1) {
    const p=new root.Path2D(d);c.fillStyle=color;c.fill(p);if(outline){c.strokeStyle=outline;c.lineWidth=width;c.stroke(p);}
  }
  function mist(c,x,y,r,time,alpha,front=false) {
    if(alpha<=0)return;c.save();c.globalAlpha*=clamp(alpha);
    for(let k=0;k<13;k++) {
      const u=(k/13+time*.00011)%1,xx=x+(rand(k+31)-.5)*r*2+Math.sin(time*.0006+k)*r*.12;
      const yy=y-u*r*(front?.17:.65),size=r*(.15+rand(k+9)*.28);
      c.save();c.translate(xx,yy);c.scale(1,front?.22:.6);glow(c,0,0,size,k%4?P.mist:P.white,Math.sin(u*Math.PI)*(front?.42:.25));c.restore();
    }c.restore();
  }
  function thread(c,a,b,p,time,alpha=1,tight=false) {
    const points=[];for(let i=0;i<=64;i++){const u=i/64*clamp(p);points.push([lerp(a.x,b.x,u),lerp(a.y,b.y,u)+Math.sin(u*Math.PI)*(tight?-7:30)+Math.sin(u*TAU*2-time*.004)*Math.sin(u*Math.PI)*(tight?1.5:7)]);}
    stroke(c,points,P.mist,9,alpha*.13);stroke(c,points,P.mist,3,alpha*.65);stroke(c,points,P.white,1.15,alpha);
    const tip=points.at(-1);glow(c,tip[0],tip[1],12,P.white,alpha*.55);
  }
  function bells(c,x,y,time,alpha) {
    c.save();c.translate(x,y);c.rotate(Math.sin(time*.008)*.14);c.globalAlpha*=alpha;
    for(let j=0;j<2;j++){c.save();c.translate(j*25-14,j*8);oval(c,0,-12,5,7,P.copper,1,false,2);
      const g=c.createLinearGradient(-15,0,18,0);g.addColorStop(0,'#1e3a36');g.addColorStop(.35,'#a5bc92');g.addColorStop(.57,P.copper);g.addColorStop(1,'#243b3c');
      path(c,'M -3 -7 Q -14 -5 -13 8 L -19 18 Q 0 27 19 18 L 13 8 Q 14 -5 3 -7 Z',g,'#9ab8a1',1);
      oval(c,0,18,18,5,'#102324',1,true);oval(c,0,17,18,4,P.copper,1,false,1.3);stroke(c,[[-12,7],[12,7]],'#c1c6a3',1,.6);c.restore();
    }c.restore();
  }
  function moon(c,x,y,alpha,time,beast=false) {
    if(alpha<=0)return;c.save();c.translate(x,y);c.globalAlpha*=clamp(alpha);glow(c,0,0,36,P.mist,.5);
    path(c,'M 8 -16 A 18 18 0 1 0 13 13 A 16 16 0 0 1 8 -16 Z',P.white,P.mist,.7);
    oval(c,0,0,24,24,P.mist,.65,false,1);
    for(let i=0;i<8;i++){const a=i*TAU/8+time*.00015;stroke(c,[[Math.cos(a)*27,Math.sin(a)*27],[Math.cos(a)*30,Math.sin(a)*30]],P.white,.7,.7);}
    if(beast)path(c,'M -9 30 L -11 21 L -4 26 L 4 26 L 11 21 L 9 30 L 0 35 Z',P.mist,P.white,.8);
    for(let i=0;i<2;i++){const dy=(time*.018+i*13)%31;c.save();c.translate(30+i*6,8-dy);c.scale(.8-i*.2,.8-i*.2);stroke(c,[[0,0],[9,0],[0,10],[9,10]],P.white,1.5,.8*(1-dy/40));c.restore();}c.restore();
  }
  function portal(c,x,y,open,time,alpha) {
    if(open<=0)return;c.save();c.translate(x,y);c.scale(open,open);oval(c,0,0,110,26,'#0b061c',alpha*.95);glow(c,0,0,110,P.mist,alpha*.22);
    for(let j=0;j<4;j++){const pts=[];for(let i=0;i<=70;i++){const a=i/70*TAU,rad=89+j*9+Math.sin(a*5-time*.003+j)*3;pts.push([Math.cos(a)*rad,Math.sin(a)*rad*.24]);}stroke(c,pts,j===1?P.white:P.mist,j===1?1.2:2,alpha*(.7-j*.12));}
    for(let j=0;j<8;j++){const a=j*TAU/8+time*.0005;stroke(c,[[Math.cos(a)*92,Math.sin(a)*22],[Math.cos(a)*110,Math.sin(a)*27]],P.white,1,alpha*.4);}c.restore();
  }
  // Separate anatomy, mane, paws and lit eyes keep the summon readable even before painted assets arrive.
  function hunter(c,x,y,scale,time,alpha,emerge=1,collapse=0) {
    if(alpha<=0||emerge<=0)return;c.save();c.translate(x,y);c.scale(scale*(1+collapse*.75),scale*(1-collapse*.9));c.globalAlpha*=alpha;
    c.beginPath();c.rect(-150,-185*ease(emerge),300,190);c.clip();
    const body=c.createLinearGradient(-70,-130,40,12);body.addColorStop(0,'#7653aa');body.addColorStop(.2,'#2d174f');body.addColorStop(.6,'#160f2d');body.addColorStop(1,'#4a2869');
    path(c,'M -82 -52 C -126 -34 -134 -82 -112 -113 Q -125 -80 -96 -86 L -80 -100 Z',body,P.mist,1.5);
    path(c,'M -93 -64 Q -107 -95 -73 -125 L -62 -146 L -55 -133 L -44 -156 L -33 -135 L -18 -151 L -12 -130 Q 16 -126 42 -103 L 60 -77 L 40 -47 Q -18 -32 -52 -42 L -67 -23 L -98 -20 Z',body,P.mist,1.6);
    // Far legs and broad planted near paws.
    path(c,'M -65 -62 Q -79 -44 -72 -19 L -80 -6 L -57 -4 Q -45 -24 -42 -55 Z','#201333','#61408b',1);
    path(c,'M 39 -57 L 58 -30 L 59 -6 L 82 -3 Q 90 -7 81 -15 L 73 -18 L 69 -62 Z','#211333','#66448d',1);
    path(c,'M -91 -59 Q -99 -31 -109 -16 L -115 -5 Q -112 2 -81 0 L -76 -9 L -83 -16 L -57 -52 Z',body,P.mist,1.5);
    path(c,'M 17 -71 Q 2 -47 11 -23 L 3 -12 L 2 -2 Q 13 4 38 0 L 40 -7 L 29 -18 Q 39 -46 49 -61 Z',body,P.mist,1.5);
    for(const px of [-107,-97,-87,10,20,30,63,71])stroke(c,[[px,-6],[px+2,1]],P.white,.9,.7);
    c.save();c.translate(45,-68+Math.sin(time*.002)*1.6);
    path(c,'M -30 -20 L -38 -72 L -12 -51 Q 0 -55 12 -49 L 31 -72 L 28 -22 Q 23 -7 12 8 L 7 28 L -5 33 L -21 25 L -26 4 Q -40 -8 -30 -20 Z',body,P.mist,1.8);
    path(c,'M -31 -62 L -17 -48 L -27 -39 Z','#9b7ebc');path(c,'M 24 -61 L 18 -42 L 11 -46 Z','#9b7ebc');
    path(c,'M -19 -6 L -11 -10 L -9 18 L -18 23 L -24 17 Z','#56356e');path(c,'M 8 -9 L 17 -5 L 9 22 L -3 24 Z','#39214f');
    glow(c,-20,-22,17,P.eye,.95);glow(c,12,-22,17,P.eye,.95);
    path(c,'M -28 -27 L -13 -22 L -16 -17 L -25 -20 Z','#f72b60',P.white,.7);path(c,'M 5 -22 L 21 -28 L 17 -19 L 8 -17 Z','#f72b60',P.white,.7);
    path(c,'M -12 19 L 4 18 L 0 27 L -9 28 Z','#080b17',P.mist,.6);stroke(c,[[-17,29],[-8,33],[3,31]],P.white,1,.6);
    for(let i=0;i<4;i++)path(c,`M ${-14+i*4} 31 l 2 5 l 1 -5 Z`,P.white);
    c.restore();
    for(let i=0;i<17;i++){const xx=-83+i*6,yy=-90-Math.sin(i*.15)*24;stroke(c,[[xx-7,yy+20],[xx,yy],[xx+4,yy+8]],i%3?P.mist:P.white,.7,.22);}
    c.restore();mist(c,x,y-2,120*scale,time,alpha*.8,true);
  }
  function spirit(c,x,y,scale,time,alpha,emerge=1,collapse=0) {
    if(alpha<=0)return;c.save();c.translate(x,y);c.scale(scale*(1+collapse),scale*(1-collapse*.92));c.globalAlpha*=alpha*ease(emerge);
    const g=c.createLinearGradient(0,-163,0,8);g.addColorStop(0,'#c5fff6db');g.addColorStop(.35,'#76b6bd78');g.addColorStop(.75,'#667aba29');g.addColorStop(1,'#506b9900');
    const sway=Math.sin(time*.002)*8;
    path(c,`M ${-12+sway} -159 Q 29 -172 34 -139 Q 38 -116 22 -92 C 45 -58 -10 -21 50 3 C 9 17 -2 -18 -25 -14 C -60 2 -88 12 -110 0 C -49 0 -79 -56 -43 -83 Q -62 -109 -43 -121 Q -41 -152 ${-12+sway} -159 Z`,g,P.fear,.8);
    path(c,'M -22 -145 L -34 -177 L -4 -157 L 14 -178 L 18 -145 Z','#a8ead168',P.fear,.8);
    oval(c,-22,-130,5,8,P.white,.95);oval(c,5,-131,5,8,P.white,.95);oval(c,-8,-108,7,13,'#142a3d',.85);
    for(let k=0;k<5;k++){const pts=[];for(let i=0;i<=30;i++){const p=i/30;pts.push([-20-k*8-p*70+Math.sin(p*7+time*.002+k)*10,-82+p*87+k*2]);}stroke(c,pts,P.fear,1,.2);}
    glow(c,0,-130,49,P.fear,.2);c.restore();
  }
  function slash(c,x,y,time,start,count=1,alpha=1) {
    for(let j=0;j<count;j++){const age=(time-start-j*150)/460;if(age<0||age>1)continue;
      const a=Math.sin(Math.pow(age,.4)*Math.PI)*alpha;c.save();c.translate(x,y);c.rotate(-.43+j*.21);
      for(let k=0;k<3;k++){const xx=(k-1)*17,reach=ease(age*5);const points=[[xx-18,-68*reach],[xx,0],[xx+12,54*reach]];stroke(c,points,P.mist,10,a*.16);stroke(c,points,P.mist,4,a*.85);stroke(c,points,P.white,1,a);}
      c.restore();}
  }
  function nightRoad(c,a,b,p,time,alpha,reclaim=false) {
    if(p<=0||alpha<=0)return;c.save();c.globalAlpha*=alpha;
    const tip={x:lerp(a.x,b.x,ease(p)),y:lerp(a.y,b.y,ease(p))};
    const g=c.createLinearGradient(a.x,a.y,tip.x,tip.y);g.addColorStop(0,'#1a103900');g.addColorStop(.32,P.night+'ce');g.addColorStop(.8,'#7051bc93');g.addColorStop(1,'#b5a0ef25');
    c.fillStyle=g;c.beginPath();c.moveTo(a.x,a.y-13);c.bezierCurveTo(a.x+110,a.y-45,tip.x-100,tip.y-62,tip.x,tip.y-57);c.lineTo(tip.x,tip.y+57);c.bezierCurveTo(tip.x-130,tip.y+42,a.x+100,a.y+26,a.x,a.y+13);c.closePath();c.fill();
    for(let k=0;k<12;k++){const u=(time*.00032+k/12)%1,xx=lerp(a.x,tip.x,u),yy=lerp(a.y,tip.y,u)+Math.sin(k*2+time*.0012)*(10+u*32);glow(c,xx,yy,reclaim?21:10,P.mist,.3);stroke(c,[[xx-22,yy],[xx+4,yy-1]],k%4?P.mist:P.white,k%4?1:.8,.5);}
    c.restore();
  }
  function draw(c,f) {
    if(f.cardId!=='xs078'||f.skillKey==='normal')return false;
    const {scene,source,elapsed:time,layer,profile,textures}=f,small=f.skillKey==='skill';
    const followup=!!profile.flags?.followup,fear=profile.flags?.beast==='fear';
    const reclaim=profile.director==='dream-reclaim',fade=small?1:1-ease((time-(f.duration-450))/450);
    const beast=f.beastLoc||{x:Math.min(f.worldWidth*.45,scene.caster.x+152),y:Math.min(466,scene.caster.y+29)};
    const target=scene.targets[0]||scene.enemies[0],wrist=target?{x:target.x-18,y:target.y-target.h*.61}:source;
    const sprite=(slug,x,y,w,h,opts={})=>textures?.draw(c,slug,x,y,w,h,opts)||false;
    function well(x,y,opening,alpha=1) {
      if(opening<=0||alpha<=0)return;
      if(!sprite('dream-well-back',x,y+15,284*opening,108*opening,{anchorY:1,alpha}))portal(c,x,y,opening,time,alpha);
    }
    function fog(x,y,alpha,front=false) {
      if(front||!sprite('dream-fog-back',x+Math.sin(time*.0009)*7,y+8,330,118,{anchorY:1,alpha:alpha*.65}))mist(c,x,y,160,time,alpha,front);
    }
    function summon(isFear,x,y,scale,alpha=1,emergence=1,collapse=0,pose='idle') {
      if(alpha<=0||emergence<=0)return;
      const slug=isFear?(pose==='emerge'?'fear-emerge':'fear-glide'):(pose==='emerge'?'hunter-emerge':pose==='pounce'?'hunter-pounce':'hunter-crouch');
      const bob=emergence>=1&&collapse===0?Math.sin(time*.002)*2:0;
      if(!sprite(slug,x,y+bob,224*scale*(1+collapse*.65),190*scale,{anchorY:1,alpha,reveal:emergence,squashY:1-collapse*.91}))
        (isFear?spirit:hunter)(c,x,y,scale,time,alpha,emergence,collapse);
    }
    function mark(alpha=1) {
      if(!target)return;
      const x=target.x,y=target.y-target.h-29;
      if(!sprite('moon-mark',x,y,42,42,{alpha}))moon(c,x,y,alpha,time,false);
      sprite('sleep-mist',x+6,y+34,74,30,{alpha:alpha*.65});
      if(time>2050||followup)sprite(fear?'fear-badge':'hunter-badge',x+30,y+2,27,27,{alpha});
    }
    function life(x,y,alpha=1) {
      sprite('nightmare-life',x,y-198,25,32,{alpha});
      for(let i=0;i<(f.beastRounds??2);i++)oval(c,x-5+i*10,y-177,2.5,2.5,P.white,alpha*.8);
    }
    function hit(unit,start,strength=1) {
      if(unit.blocked)return;
      const age=(time-start)/430;if(age<0||age>1)return;
      const alpha=Math.sin(Math.pow(age,.45)*Math.PI)*strength;
      if(!sprite('reclaim-claw',unit.x,unit.y-unit.h*.53,110*strength,135*strength,{alpha,rotation:-.15}))slash(c,unit.x,unit.y-unit.h*.53,time,start,1,strength);
    }
    if(f.blocked) {
      if(layer==='front'){const progress=ease(time/850)*(1-ease((time-850)/600));thread(c,source,wrist,progress,time,progress,true);}
      return true;
    }
    if(f.liveIdle) {
      if(layer==='back'){well(beast.x,beast.y,1,.6);fog(beast.x,beast.y,.35);}
      else{thread(c,source,wrist,1,time,.45,true);mark(.9);summon(fear,beast.x,beast.y,1);life(beast.x,beast.y,.8);}
      return true;
    }
    if(followup) {
      if(layer==='back'){well(beast.x,beast.y,1,.65);fog(beast.x,beast.y,.5);return true;}
      thread(c,source,wrist,1,time,.55,true);mark();
      const launch=ease((time-200)/320),returning=ease((time-750)/250);
      if(fear) {
        summon(true,beast.x,beast.y,1,1,1,0,time<200?'emerge':'idle');
        if(time>=200&&time<750){const end={x:target.x,y:target.y-target.h*.53};
          const x=lerp(beast.x,end.x,launch),y=lerp(beast.y-95,end.y,launch);
          const a=1-ease((time-520)/230);
          if(!sprite('fear-wave',x,y,120+launch*70,90+launch*50,{alpha:a}))oval(c,x,y,40+launch*25,70,P.fear,a,false,2);
        }
        if(time>520&&time<850){const p=(time-520)/330;for(let i=0;i<8;i++){const a=i*TAU/8;oval(c,target.x+Math.cos(a)*(18+p*33),target.y-target.h*.7+Math.sin(a)*p*30,2,3,'#b8a782',(1-p)*.8);}}
      }else{
        const progress=launch*(1-returning),x=lerp(beast.x,target.x-42,progress),y=lerp(beast.y,target.y-16,progress)-Math.sin(progress*Math.PI)*33;
        summon(false,x,y,1,1,1,0,time>200&&time<950?'pounce':'idle');
        for(const [i,unit] of scene.targets.entries())hit(unit,520,i?.42:1);
      }
      if(time<200||time>940)life(beast.x,beast.y,.85);
      fog(beast.x,beast.y,.35,true);return true;
    }
    if(layer==='back') {
      if(small) {
        const opening=ease((time-900)/550);well(beast.x,beast.y,opening);fog(beast.x,beast.y,opening*.85);
        if(time>500&&target)glow(c,target.x,target.y-target.h*.6,100,P.mist,.13);
      }else{
        glow(c,f.worldWidth*.5,230,f.worldWidth*.55,P.night,ease(time/600)*.45*fade);
        if(!reclaim){nightRoad(c,{x:scene.caster.x,y:scene.caster.y},{x:f.worldWidth*.9,y:363},(time-600)/600,time,fade);
          for(const [i,unit] of scene.targets.entries())mist(c,unit.x,unit.y,100,time+i*101,ease((time-1200)/550)*fade*.55);
        }else{const collapse=ease((time-650)/900);well(beast.x,beast.y,1-collapse,fade);nightRoad(c,beast,{x:target?.x||f.worldWidth*.7,y:target?.y||350},(time-1100)/700,time,(1-ease((time-2500)/500))*fade,true);
          fog(beast.x,beast.y,(1-collapse)*.8);}
      }
      return true;
    }
    const bellAlpha=(small?1:fade)*(.65+.35*(1-ease(time/500)));
    for(let i=0;i<2;i++)if(!sprite('tongueless-bell',source.x+(i?13:-12),source.y+(i?8:0),30,35,{alpha:bellAlpha,rotation:Math.sin(time*.008+i)*.14})) {bells(c,source.x,source.y,time,bellAlpha);break;}
    if(small) {
      for(let i=0;i<2;i++){const p=ease(time/400),x=source.x-32-i*22,y=source.y-33-p*18;
        if(!sprite('dream-drop',x,y,19*(1-p*.55),26*(1-p*.55),{alpha:1-p}))glow(c,x,y,6,P.mist,1-p);}
      const contact=ease((time-400)/500);thread(c,source,wrist,contact,time,.94,time>850);
      if(time>650&&target){oval(c,wrist.x,wrist.y,12,6,P.white,ease((time-780)/120),false,1.5);mark(ease((time-650)/250));}
      if(time>900)thread(c,wrist,{x:beast.x,y:beast.y-7},ease((time-900)/600),time,.57,true);
      const emergence=ease((time-1450)/750),settle=ease((time-2030)/260);
      summon(fear,beast.x,beast.y,1,1-settle,emergence,0,'emerge');
      summon(fear,beast.x,beast.y,1,settle,1,0,'idle');
      if(time>2200)life(beast.x,beast.y,ease((time-2200)/200));
      fog(beast.x,beast.y,emergence*.7,true);
    }else{
      const collapse=reclaim?ease((time-650)/900):0;
      const present=f.liveSummons||[{form:'hunt'},{form:'fear'}];
      for(let i=present.length-1;i>=0;i--){const loc=present[i].loc||{x:beast.x+i*82,y:beast.y-15-i*48};
        summon(present[i].form==='fear',loc.x,loc.y,.73,reclaim?1-collapse:.95,1,collapse);
        if(!reclaim||time<1200)life(loc.x,loc.y+52,(reclaim?1-collapse:1)*.75);
        if(reclaim&&time<1550)thread(c,source,{x:loc.x,y:loc.y-57},1,time,(1-collapse)*.9,true);
      }
      if(!reclaim){
        const wave=ease((time-1200)/900);
        if(wave>0&&wave<1){const x=lerp(beast.x,f.worldWidth*.94,wave),a=Math.sin(wave*Math.PI);
          for(let i=0;i<5;i++)stroke(c,[[x-45-i*13,220],[x-i*8,330],[x+18-i*10,460]],i===2?P.white:P.mist,i===2?1.5:7,a*(i===2?.65:.23));
          fog(x,450,a*.7);
        }
        for(const unit of scene.targets)hit(unit,2050,1);
      }else{
        if(time>1120&&time<2500){const p=ease((time-1120)/820),a=ease((time-1120)/350)*(1-ease((time-2080)/420));
          sprite('reclaim-torrent',lerp(beast.x,target.x-30,p),lerp(beast.y-70,target.y-target.h*.45,p),320,136,{alpha:a,flipX:true});
        }
        for(const unit of scene.targets){const p=clamp((time-1800)/700);if(p>0&&p<1){mist(c,unit.x,unit.y,145,time,Math.sin(p*Math.PI)*.9);glow(c,unit.x,unit.y-65,115,P.mist,Math.sin(p*Math.PI)*.3);}hit(unit,1870,.9);}
        if(target)for(let i=0;i<present.length;i++)hit(target,2650+i*320,1.1);
      }
      if(f.cutinEnabled&&time<600){const a=Math.sin(clamp(time/600)*Math.PI);
        c.save();c.globalAlpha*=a*.64;c.fillStyle='#110c20';c.fillRect(0,75,f.worldWidth,400);c.restore();
        sprite('night-cutin',f.worldWidth*.34+(1-ease(time/250))*-45,475,360,395,{anchorY:1,alpha:a});
        for(let i=0;i<3;i++)stroke(c,[[f.worldWidth*.08,170+i*90],[f.worldWidth*.49,140+i*90]],P.mist,1,a*.4);
      }
    }
    return true;
  }
  root.FrostDreamMotifs=Object.freeze({draw});
})(typeof window==='undefined'?globalThis:window);
