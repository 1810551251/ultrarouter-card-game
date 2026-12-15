(function (root) {
  'use strict';
  const TAU = Math.PI * 2, clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const hash = n => { const value = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return value - Math.floor(value); };
  const colorValue = (value, fallback) => /^#[\da-f]{6}$/i.test(value || '') ? value : fallback;
  const mixColor = (color, other, amount) => {
    const a = colorValue(color, '#55dfff'), b = colorValue(other, '#ffffff');
    return '#' + [1, 3, 5].map(offset => Math.round(parseInt(a.slice(offset, offset + 2), 16) * (1 - amount) + parseInt(b.slice(offset, offset + 2), 16) * amount).toString(16).padStart(2, '0')).join('');
  };
  class SpellCanvas {
    constructor(layer, speed) {
      this.layer = layer; this.speed = speed; this.canvas = document.createElement('canvas');
      this.canvas.className = 'battle-spell-canvas'; this.canvas.setAttribute('aria-hidden', 'true'); this.canvas.dataset.vfxCanvas = 'true'; layer.append(this.canvas);
      this.context = this.canvas.getContext('2d'); this.capacity = 480; this.pool = Array.from({ length: this.capacity }, () => ({ life: 0 }));
      this.cursor = 0; this.shapes = []; this.frame = 0; this.last = 0; this.clock = 0;
      this.resize = this.resize.bind(this); this.draw = this.draw.bind(this); this.resize();
      if (root.ResizeObserver) { this.observer = new ResizeObserver(this.resize); this.observer.observe(layer); }
    }
    resize() {
      const rect = this.layer.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
      this.width = Math.max(1, this.layer.clientWidth || rect.width); this.height = Math.max(1, this.layer.clientHeight || rect.height); this.dpr = dpr;
      const width = Math.ceil(this.width * dpr), height = Math.ceil(this.height * dpr);
      if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    }
    start() { if (!this.frame && this.context) { this.last = performance.now(); this.frame = requestAnimationFrame(this.draw); } }
    shape(type, options = {}) {
      if (this.shapes.length >= 48) this.shapes.shift();
      this.shapes.push({ type, age: 0, life: .5, color: '#b9f5ff', ...options }); this.start();
    }
    burst(x, y, options = {}) {
      const { count = 28, speed = 155, color = '#ffda89', life = .6, gravity = 100, kind = 'spark', radius = 0, seed = 1, angle = 0, spread = TAU, size = 3 } = options;
      const limit = this.width < 500 ? 190 : this.capacity;
      for (let i = 0; i < Math.min(count, limit); i++) {
        const p = this.pool[this.cursor++ % limit], n = hash(seed + i * 3.17), a = angle + (n - .5) * spread;
        const v = speed * (.3 + hash(seed + i * 5.7) * .8), rx = Math.cos(a), ry = Math.sin(a);
        Object.assign(p, { x: x + rx * radius, y: y + ry * radius, px: x, py: y, vx: rx * v, vy: ry * v,
          life: life * (.65 + n * .6), max: life * (.65 + n * .6), color, gravity, kind,
          size: size * (.55 + hash(seed + i * 2.31)), rotation: a, drag: options.drag ?? 1.2 });
      }
      this.start();
    }
    clear() {
      if (this.frame) cancelAnimationFrame(this.frame); this.frame = 0; this.shapes.length = 0;
      this.pool.forEach(p => { p.life = 0; }); if (this.context) this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    get count() { return this.pool.filter(p => p.life > 0).length; }
    draw(now) {
      // RAF reports the frame's timestamp, which may predate start() called later
      // in that frame. Never run particle lifetimes or expanding radii backwards.
      this.frame = 0;
      const frameTime = Math.max(this.last, now), dt = Math.min((frameTime - this.last) / 1000, .05) * this.speed();
      this.last = frameTime; this.clock += dt;
      const ctx = this.context; ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, this.width, this.height); ctx.globalCompositeOperation = 'lighter';
      for (let i = this.shapes.length - 1; i >= 0; i--) { const shape = this.shapes[i]; shape.age += dt; if (shape.age >= shape.life) this.shapes.splice(i, 1); else this.drawShape(ctx, shape); }
      let active = false;
      for (const p of this.pool) {
        if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) continue; active = true;
        p.px = p.x; p.py = p.y; const drag = Math.exp(-p.drag * dt); p.vx *= drag; p.vy = p.vy * drag + p.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const ratio = p.life / p.max, size = Math.max(.5, p.size * ratio); ctx.globalAlpha = Math.min(1, ratio * 1.7); ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
        if (p.kind === 'spark') { ctx.lineWidth = size * .6; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .055, p.y - p.vy * .055); ctx.stroke(); }
        else if (p.kind === 'crystal') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rotation + this.clock * 2); ctx.beginPath(); ctx.moveTo(0, -size * 2.6); ctx.lineTo(size, 0); ctx.lineTo(0, size * 2.6); ctx.lineTo(-size, 0); ctx.closePath(); ctx.fill(); ctx.restore(); }
        else if (p.kind === 'cross') { ctx.fillRect(p.x - size * 1.6, p.y - size * .4, size * 3.2, size * .8); ctx.fillRect(p.x - size * .4, p.y - size * 1.6, size * .8, size * 3.2); }
        else { ctx.beginPath(); ctx.ellipse(p.x, p.y, size, size * (p.kind === 'flame' ? 2 : 1), 0, 0, TAU); ctx.fill(); }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; if (active || this.shapes.length) this.frame = requestAnimationFrame(this.draw);
    }
    line(ctx, points, color, width, alpha = 1) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
      points.forEach((p, i) => { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }); ctx.stroke();
    }
    facet(ctx, points, fill, alpha) {
      ctx.fillStyle = fill; ctx.globalAlpha = alpha; ctx.beginPath();
      points.forEach(([x, y], index) => { if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.fill();
    }
    icePrism(ctx, x, y, height, width, angle, color, highlight, alpha) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalCompositeOperation = 'source-over';
      const tip = [0, -height], left = [-width * .72, -height * .65], right = [width * .78, -height * .66];
      const lowerLeft = [-width * .86, -height * .06], lowerRight = [width, -height * .07], base = [width * .03, height * .12];
      const ridge = [width * .08, -height * .52], foot = [width * .13, height * .04];
      const deep = mixColor(color, '#1451a5', .7), light = mixColor(color, highlight, .55);
      const body = ctx.createLinearGradient(-width, -height, width, height * .1);
      body.addColorStop(0, light); body.addColorStop(.42, color); body.addColorStop(1, deep);
      this.facet(ctx, [tip, right, lowerRight, base, lowerLeft, left], body, alpha * .66);
      this.facet(ctx, [tip, left, ridge], highlight, alpha * .66);
      this.facet(ctx, [tip, ridge, right], light, alpha * .85);
      this.facet(ctx, [left, lowerLeft, base, foot, ridge], color, alpha * .38);
      this.facet(ctx, [right, ridge, foot, base, lowerRight], deep, alpha * .45);
      this.facet(ctx, [ridge, foot, base, lowerLeft], light, alpha * .27);
      // Broad refraction planes make the solid crystal readable without a wire cage.
      this.facet(ctx, [[-width * .67, -height * .46], [width * .84, -height * .34], [width * .87, -height * .22], [-width * .72, -height * .33]], highlight, alpha * .32);
      this.facet(ctx, [[-width * .48, -height * .59], [-width * .21, -height * .58], [-width * .33, -height * .12], [-width * .61, -height * .18]], highlight, alpha * .42);
      const perimeter = [tip, right, lowerRight, base, lowerLeft, left, tip].map(([x, y]) => ({ x, y }));
      this.line(ctx, perimeter, deep, Math.max(1.2, width * .11), alpha * .62);
      this.line(ctx, perimeter, highlight, Math.max(.8, width * .042), alpha * .94);
      this.line(ctx, [tip, ridge, foot].map(([x, y]) => ({ x, y })), highlight, Math.max(.8, width * .045), alpha * .8);
      this.line(ctx, [{ x: left[0], y: left[1] }, { x: ridge[0], y: ridge[1] }, { x: right[0], y: right[1] }], light, Math.max(.6, width * .028), alpha * .68);
      ctx.restore();
    }
    fist(ctx, shape, t) {
      const moving = !!(shape.from && shape.to), from = shape.from, to = shape.to;
      const travel = Math.min(1, t * 1.12), dx = moving ? to.x - from.x : Math.cos(shape.angle || 0), dy = moving ? to.y - from.y : Math.sin(shape.angle || 0);
      const x = moving ? from.x + dx * travel : shape.x || 0, y = moving ? from.y + dy * travel - Math.sin(travel * Math.PI) * (shape.arc || 0) : shape.y || 0;
      const size = (shape.radius || 36) * (shape.stamp ? .92 + t * .16 : .84 + Math.min(1, t * 4) * .16);
      const alpha = Math.min(1, t * 12) * Math.max(0, 1 - Math.max(0, t - .76) / .24), color = shape.color || '#ffc768', highlight = shape.highlight || '#fff4cf';
      const outline = mixColor(color, '#211517', .82), shadow = mixColor(color, '#6d2923', .55);
      ctx.save(); ctx.translate(x, y); ctx.rotate(moving ? Math.atan2(dy, dx) : shape.angle || 0);
      if (dx < 0) ctx.scale(1, -1);
      ctx.scale(size, size); ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (moving || shape.stamp) {
        for (let i = 0; i < 5; i++) {
          const yy = (i - 2) * .39, length = moving ? 1.1 + (i % 2) * .7 : .55 + (i % 2) * .3;
          this.line(ctx, [{ x: -1.35 - length, y: yy * .85 }, { x: -1.14, y: yy }], shadow, .095 - (i % 2) * .025, alpha * .55);
          this.line(ctx, [{ x: -1.2 - length * .75, y: yy * .85 - .025 }, { x: -1.12, y: yy - .025 }], highlight, .027, alpha * .82);
        }
      }
      const skin = ctx.createLinearGradient(-.65, -.85, .55, .9);
      skin.addColorStop(0, mixColor(color, highlight, .45)); skin.addColorStop(.4, color); skin.addColorStop(1, shadow);
      ctx.globalAlpha = alpha; ctx.fillStyle = skin; ctx.strokeStyle = outline; ctx.lineWidth = .065;
      // Wrist, back of hand and four rounded knuckle joints form one closed silhouette.
      ctx.beginPath(); ctx.moveTo(-1.18, -.43); ctx.lineTo(-.66, -.46);
      ctx.bezierCurveTo(-.53, -.68, -.34, -.84, -.08, -.85);
      ctx.lineTo(.5, -.85); ctx.bezierCurveTo(.82, -.89, 1.01, -.73, .94, -.51);
      ctx.bezierCurveTo(1.12, -.4, 1.12, -.19, .96, -.08);
      ctx.bezierCurveTo(1.14, .07, 1.09, .3, .9, .38);
      ctx.bezierCurveTo(1.02, .57, .88, .75, .66, .76);
      ctx.lineTo(.27, .78); ctx.bezierCurveTo(.06, 1.01, -.27, .9, -.5, .59);
      ctx.lineTo(-1.18, .49); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Four individual folded fingers retain a short shaded crease behind each knuckle.
      for (let finger = 0; finger < 4; finger++) {
        const yy = -.66 + finger * .385, right = finger === 3 ? .78 : .92;
        const fingerShade = ctx.createLinearGradient(.28, yy - .16, .77, yy + .18);
        fingerShade.addColorStop(0, mixColor(color, highlight, .48)); fingerShade.addColorStop(.55, color); fingerShade.addColorStop(1, shadow);
        ctx.fillStyle = fingerShade; ctx.strokeStyle = outline; ctx.lineWidth = .034;
        ctx.beginPath(); ctx.moveTo(.25, yy - .155); ctx.lineTo(right - .16, yy - .155);
        ctx.bezierCurveTo(right + .1, yy - .14, right + .1, yy + .15, right - .08, yy + .17);
        ctx.lineTo(.29, yy + .15); ctx.quadraticCurveTo(.12, yy + .02, .25, yy - .155); ctx.closePath(); ctx.fill(); ctx.stroke();
        this.line(ctx, [{ x: .48, y: yy - .1 }, { x: right - .08, y: yy - .09 }], highlight, .045, alpha * .82);
        this.line(ctx, [{ x: .31, y: yy + .075 }, { x: .39, y: yy + .11 }], shadow, .035, alpha * .8);
      }
      // The thumb curls across the folded fingers rather than reading as a flat mitten.
      ctx.globalAlpha = alpha; ctx.fillStyle = skin; ctx.strokeStyle = outline; ctx.lineWidth = .06;
      ctx.beginPath(); ctx.moveTo(-.51, .12); ctx.bezierCurveTo(-.28, -.12, .04, -.06, .28, .12);
      ctx.bezierCurveTo(.45, .24, .41, .43, .24, .5); ctx.lineTo(-.04, .58);
      ctx.bezierCurveTo(-.29, .58, -.5, .39, -.51, .12); ctx.closePath(); ctx.fill(); ctx.stroke();
      this.line(ctx, [{ x: -.28, y: .09 }, { x: -.1, y: .07 }, { x: .14, y: .18 }], highlight, .065, alpha * .9);
      this.line(ctx, [{ x: .12, y: .32 }, { x: .23, y: .35 }, { x: .29, y: .29 }], shadow, .038, alpha * .8);
      // Wrist crease and broad back-of-hand highlight finish the anatomical shape.
      this.line(ctx, [{ x: -.7, y: -.36 }, { x: -.76, y: -.04 }, { x: -.68, y: .37 }], shadow, .05, alpha * .85);
      this.line(ctx, [{ x: -1.06, y: -.31 }, { x: -.82, y: -.32 }], highlight, .08, alpha * .7);
      this.facet(ctx, [[-.49, -.48], [-.22, -.7], [.17, -.7], [.02, -.53], [-.36, -.34]], highlight, alpha * .37);
      if (shape.stamp) {
        for (const angle of [-1.02, -.53, .02, .58, 1.04]) {
          const inner = 1.08, outer = 1.4 + t * .45;
          this.line(ctx, [{ x: Math.cos(angle) * inner, y: Math.sin(angle) * inner }, { x: Math.cos(angle) * outer, y: Math.sin(angle) * outer }], outline, .07, alpha * .75);
        }
      }
      ctx.restore();
    }
    drawShape(ctx, shape) {
      const t = clamp(shape.age / shape.life, 0, 1), fade = Math.max(0, Math.sin(Math.PI * Math.min(1, t * 1.1))), x = shape.x || 0, y = shape.y || 0;
      ctx.save(); ctx.globalAlpha = fade; ctx.strokeStyle = shape.color; ctx.fillStyle = shape.color; ctx.lineWidth = 2;
      if (['ring', 'seal', 'gravity'].includes(shape.type)) {
        const r = (shape.radius || 70) * (shape.type === 'ring' ? .2 + t * 1.4 : .8 + t * .25); ctx.translate(x, y); ctx.scale(1, shape.squash || 1);
        for (let k = 0; k < (shape.type === 'ring' ? 2 : 3); k++) { ctx.lineWidth = k ? 1.2 : 4 * (1 - t) + .5; ctx.beginPath(); ctx.arc(0, 0, r * (1 - k * .16), 0, TAU); ctx.stroke(); }
        if (shape.type !== 'ring') {
          ctx.rotate(t * (shape.type === 'gravity' ? -3 : 2)); const pts = Array.from({ length: 6 }, (_, i) => ({ x: Math.cos(i * TAU / 6) * r * .72, y: Math.sin(i * TAU / 6) * r * .72 }));
          this.line(ctx, [pts[0], pts[2], pts[4], pts[0], pts[3], pts[5], pts[1], pts[3]], shape.color, 1.2, fade * .85);
          for (let i = 0; i < 16; i++) { const a = i * TAU / 16; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * .91, Math.sin(a) * r * .91); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke(); }
        }
      } else if (shape.type === 'bolt' || shape.type === 'beam') {
        const { from, to } = shape, pts = [], width = shape.wide || 20;
        for (let i = 0; i <= 12; i++) { const u = i / 12, edge = Math.sin(u * Math.PI), jitter = shape.type === 'bolt' ? (hash(i * 17 + Math.floor(shape.age * 21) + (shape.seed || 0)) - .5) * width * 1.4 * edge : Math.sin(i * 2 - shape.age * 36) * 1.8 * edge; pts.push({ x: from.x + (to.x - from.x) * u + jitter, y: from.y + (to.y - from.y) * u - jitter * .4 }); }
        this.line(ctx, pts, shape.color, width, fade * .18); this.line(ctx, pts, shape.color, width * .3, fade * .65); this.line(ctx, pts, shape.highlight || '#f6ffff', Math.max(1, width * .085), fade);
        if (shape.type === 'bolt') for (let i = 3; i < 11; i += 3) { const p = pts[i]; this.line(ctx, [p, { x: p.x + 19, y: p.y + 18 }, { x: p.x + 31, y: p.y + 39 }], shape.color, 1, fade * .7); }
      } else if (shape.type === 'projectile' || shape.type === 'meteor') {
        const { from, to } = shape, u = Math.min(1, t * 1.2), lift = shape.type === 'meteor' ? 0 : Math.sin(u * Math.PI) * (shape.arc || 35);
        const px = from.x + (to.x - from.x) * u, py = from.y + (to.y - from.y) * u - lift, dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, size = shape.size || (shape.type === 'meteor' ? 14 : 6), tail = Math.min(len * .3, size * 7);
        this.line(ctx, [{ x: px - dx / len * tail, y: py - dy / len * tail }, { x: px, y: py }], shape.color, size * 1.2, fade * .6);
        this.line(ctx, [{ x: px - dx / len * tail * .65, y: py - dy / len * tail * .65 }, { x: px, y: py }], shape.highlight || '#fff7d5', Math.max(1, size * .25), fade);
        ctx.globalAlpha = fade; ctx.fillStyle = shape.color; ctx.beginPath(); ctx.arc(px, py, size, 0, TAU); ctx.fill(); ctx.fillStyle = shape.highlight || '#fffde2'; ctx.beginPath(); ctx.arc(px - 1, py - 1, size * .38, 0, TAU); ctx.fill();
      } else if (shape.type === 'fist') {
        this.fist(ctx, shape, t);
      } else if (shape.type === 'slash') {
        ctx.translate(x, y); ctx.rotate(shape.angle ?? -.6); const r = (shape.radius || 80) * (.8 + t * .25);
        ctx.lineWidth = 15 * (1 - t); ctx.beginPath(); ctx.ellipse(0, 0, r, r * .25, 0, -.95 * Math.PI, .1 * Math.PI); ctx.stroke(); ctx.strokeStyle = shape.highlight || '#f1fffa'; ctx.lineWidth = 3 * (1 - t) + .5; ctx.beginPath(); ctx.ellipse(0, -2, r, r * .25, 0, -.95 * Math.PI, .1 * Math.PI); ctx.stroke();
      } else if (shape.type === 'crystal') {
        const radius = shape.radius || 58, growth = Math.min(1, t * 5), size = radius * growth;
        this.icePrism(ctx, x, y + (1 - growth) * radius * .32, size * 1.35, size * .34, shape.angle || 0, shape.color, shape.highlight || '#efffff', fade);
      } else if (shape.type === 'flare') {
        const r = (shape.radius || 75) * (.3 + t), glow = ctx.createRadialGradient(x, y, 0, x, y, r); glow.addColorStop(0, shape.highlight || '#ffffff'); glow.addColorStop(.15, shape.color); glow.addColorStop(1, 'transparent'); ctx.fillStyle = glow; ctx.globalAlpha = fade * (shape.strength ?? .7); ctx.fillRect(x - r, y - r, r * 2, r * 2);
      } else if (shape.type === 'wave') {
        const r = (shape.radius || 180) * (.08 + t * 1.15); ctx.translate(x, y); ctx.scale(1, shape.squash || .7);
        const glow = ctx.createRadialGradient(0, 0, r * .78, 0, 0, r); glow.addColorStop(0, 'transparent'); glow.addColorStop(.65, shape.color); glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow; ctx.globalAlpha = fade * .3; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.globalAlpha = fade; ctx.lineWidth = Math.max(1, 6 * (1 - t)); ctx.beginPath(); ctx.arc(0, 0, r * .9, 0, TAU); ctx.stroke();
        ctx.globalAlpha = fade * .45; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, r * .76, 0, TAU); ctx.stroke();
      } else if (shape.type === 'eclipse' || shape.type === 'portal' || shape.type === 'vortex') {
        const r = (shape.radius || 100) * (.75 + t * .25), squash = shape.squash || 1; ctx.translate(x, y); ctx.scale(1, squash);
        // Dark matter uses alpha compositing; luminous arcs use additive compositing.
        ctx.globalCompositeOperation = 'source-over'; const haze = ctx.createRadialGradient(0, 0, r * .1, 0, 0, r);
        haze.addColorStop(0, '#080517'); haze.addColorStop(.58, '#100a25df'); haze.addColorStop(.82, shape.color); haze.addColorStop(1, 'transparent');
        ctx.fillStyle = haze; ctx.globalAlpha = fade * .78; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'lighter'; ctx.rotate(t * (shape.type === 'vortex' ? -3.4 : .8));
        const arcs = shape.type === 'vortex' ? 9 : 4;
        for (let k = 0; k < arcs; k++) {
          const a = k * TAU / arcs, inner = r * (.44 + k / arcs * .43); ctx.globalAlpha = fade * (.8 - k / arcs * .35); ctx.lineWidth = k ? 1.3 : 3;
          ctx.beginPath(); ctx.ellipse(0, 0, inner, inner * (shape.type === 'vortex' ? .82 : 1), a, a, a + Math.PI * 1.1); ctx.stroke();
        }
        if (shape.type === 'portal') {
          ctx.fillStyle = shape.highlight || '#f5d8ff'; ctx.shadowColor = shape.color; ctx.shadowBlur = 14; ctx.globalAlpha = fade;
          for (const sign of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sign * r * .2, -r * .03, r * .1, r * .025, sign * -.3, 0, TAU); ctx.fill(); }
        }
      } else if (shape.type === 'dome') {
        const r = (shape.radius || 180) * (.65 + Math.min(1, t * 3) * .35), sy = shape.squash || .65; ctx.translate(x, y);
        const glow = ctx.createRadialGradient(0, -r * sy * .3, r * .15, 0, -r * sy * .3, r); glow.addColorStop(0, 'transparent'); glow.addColorStop(.85, shape.color); glow.addColorStop(1, 'transparent');
        ctx.globalAlpha = fade * .13; ctx.fillStyle = glow; ctx.beginPath(); ctx.ellipse(0, -r * sy * .25, r, r * sy, 0, Math.PI, TAU); ctx.lineTo(r, 0); ctx.ellipse(0, 0, r, r * .19, 0, 0, Math.PI); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = fade * .8; ctx.lineWidth = 1.6;
        for (const sx of [1, .72, .32]) { ctx.beginPath(); ctx.ellipse(0, 0, r * sx, r * sy, 0, Math.PI, TAU); ctx.stroke(); }
        for (const ratio of [0, .25, .55]) { const yoff = -r * sy * ratio, w = r * Math.sqrt(1 - ratio * ratio); ctx.beginPath(); ctx.ellipse(0, yoff, w, r * .14, 0, 0, TAU); ctx.stroke(); }
      } else if (shape.type === 'scan') {
        const r = shape.radius || 110, sy = shape.squash || 1; ctx.translate(x, y); ctx.scale(1, sy); ctx.rotate(shape.angle || 0);
        ctx.globalAlpha = fade * .65; ctx.lineWidth = 1.4; ctx.setLineDash([6, 8]); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        const yy = (t * 2 - 1) * r, ww = Math.sqrt(Math.max(0, r * r - yy * yy));
        this.line(ctx, [{ x: -ww, y: yy }, { x: ww, y: yy }], shape.color, 9, fade * .15); this.line(ctx, [{ x: -ww, y: yy }, { x: ww, y: yy }], shape.highlight || '#eaffff', 1.5, fade);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; this.line(ctx, [{ x: Math.cos(a) * r * .9, y: Math.sin(a) * r * .9 }, { x: Math.cos(a) * r * 1.08, y: Math.sin(a) * r * 1.08 }], shape.color, 1.2, fade); }
      } else if (shape.type === 'fissure') {
        const r = shape.radius || 160, count = shape.branches || 7, growth = Math.min(1, t * 4); ctx.translate(x, y);
        for (let k = 0; k < count; k++) {
          const a = k / count * TAU + .15, points = [{ x: 0, y: 0 }];
          for (let n = 1; n <= 5; n++) { const distance = r * n / 5 * growth, wobble = (hash(k * 7 + n * 17) - .5) * r * .16; points.push({ x: Math.cos(a) * distance + Math.sin(a) * wobble, y: Math.sin(a) * distance * .7 + Math.cos(a) * wobble }); }
          this.line(ctx, points, shape.color, 9 * (1 - t), fade * .2); this.line(ctx, points, shape.highlight || '#f2ffff', Math.max(.7, 2.6 * (1 - t)), fade);
          const fork = points[3]; this.line(ctx, [fork, { x: fork.x + Math.cos(a + .6) * r * .17, y: fork.y + Math.sin(a + .6) * r * .17 }], shape.color, 1, fade * .7);
        }
      } else if (shape.type === 'crosscut') {
        const r = (shape.radius || 150) * Math.min(1, t * 5); ctx.translate(x, y); ctx.rotate(shape.angle ?? -.2);
        for (const angle of [0, Math.PI * .35]) { ctx.save(); ctx.rotate(angle); this.line(ctx, [{ x: -r, y: 0 }, { x: r, y: 0 }], shape.color, 18 * (1 - t), fade * .24); this.line(ctx, [{ x: -r, y: 0 }, { x: r, y: 0 }], shape.highlight || '#edffff', 2.5, fade); ctx.restore(); }
      } else if (shape.type === 'icefield') {
        const r = shape.radius || 190, growth = Math.min(1, t * 4), highlight = shape.highlight || '#efffff'; ctx.translate(x, y); ctx.globalCompositeOperation = 'source-over';
        for (let k = 0; k < 9; k++) {
          const xx = (k / 8 * 2 - 1) * r, yy = Math.sin(k * 2.3) * r * .07, h = r * (.23 + hash(k * 23) * .37) * growth, w = r * (.055 + hash(k * 7) * .025) * growth;
          this.facet(ctx, [[xx - w * 1.6, yy], [xx - w * .6, yy - r * .035], [xx + w * 1.8, yy - r * .014], [xx + w * 2.2, yy + r * .04], [xx + w * .3, yy + r * .07], [xx - w * 1.8, yy + r * .04]], mixColor(shape.color, highlight, .5), fade * .19);
          this.icePrism(ctx, xx, yy, h, w, (hash(k * 17) - .5) * .38, shape.color, highlight, fade * .86);
        }
        for (let k = 0; k < 5; k++) {
          const xx = (k / 4 * 2 - 1) * r * .82, yy = r * (.07 + hash(k * 9) * .04);
          this.icePrism(ctx, xx, yy, r * (.16 + hash(k * 11) * .13) * growth, r * .055 * growth, (hash(k * 29) - .5) * .8, shape.color, highlight, fade);
        }
      } else if (shape.type === 'meteorfall') {
        const r = shape.radius || 200, travel = Math.min(1, t * 1.4); ctx.translate(x, y);
        for (let k = 0; k < 7; k++) {
          const xx = (hash(k * 19) - .5) * r * 1.7, yy = -r * .85 + travel * r * 1.45 + (hash(k * 11) - .5) * r * .4, size = r * (.025 + hash(k * 13) * .025);
          this.line(ctx, [{ x: xx + r * .27, y: yy - r * .48 }, { x: xx, y: yy }], shape.color, size * 1.8, fade * .35);
          this.line(ctx, [{ x: xx + r * .18, y: yy - r * .32 }, { x: xx, y: yy }], shape.highlight || '#fff0d0', Math.max(1, size * .35), fade);
          ctx.globalAlpha = fade; ctx.fillStyle = shape.highlight || '#ffdbbd'; ctx.beginPath(); ctx.arc(xx, yy, size, 0, TAU); ctx.fill();
        }
      } else if (shape.type === 'tether') {
        const { from, to } = shape, points = [];
        for (let k = 0; k <= 20; k++) { const u = k / 20; points.push({ x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - Math.sin(Math.PI * u) * (shape.arc || 35) + Math.sin(u * TAU * 2 - t * TAU) * 4 }); }
        this.line(ctx, points, shape.color, 6, fade * .16); this.line(ctx, points, shape.color, 1.4, fade * .8);
      }
      ctx.restore();
    }
  }
  root.FrostSpellCanvas = SpellCanvas;
})(globalThis);
