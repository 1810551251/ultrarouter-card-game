/* ============================================================
   WorldBossVFX — 60fps Dual-Canvas Impact VFX & Procedural Audio
   Exclusive to World Boss 05 Battle Panel (Beta)
   ============================================================ */
(function () {
  const ELEM_PALETTES = {
    fire: ["#ff7b3a", "#ffe084", "#ff3b4e"],
    water: ["#48c8ff", "#c4f6ff", "#3878ff"],
    wind: ["#5ef0a8", "#d6ffea", "#2eb87c"],
    star: ["#f4c668", "#fff5cc", "#a272ff"],
    shadow: ["#b578ff", "#f2d6ff", "#ff4f7e"],
    time: ["#6aeaff", "#e0fcff", "#b57eff"],
    light: ["#ffe68a", "#ffffff", "#f0a838"],
  };

  function paletteFor(elem) {
    return ELEM_PALETTES[elem] || ELEM_PALETTES.star;
  }

  class WorldBossAudio {
    constructor() {
      this.muted = false;
      this.ctx = null;
    }
    ensure() {
      if (this.muted || typeof window === "undefined") return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!this.ctx) {
        try { this.ctx = new AC(); } catch (_) { return null; }
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    play(kind) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tone = (freq, endFreq, dur, type, gainPeak, delay = 0) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now + delay);
          osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + delay + dur);
          gain.gain.setValueAtTime(0.0001, now + delay);
          gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.014);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + delay);
          osc.stop(now + delay + dur + 0.02);
        } catch (_) {}
      };
      switch (kind) {
        case "hit":
          tone(220, 72, 0.11, "triangle", 0.14);
          tone(680, 260, 0.07, "sawtooth", 0.06);
          break;
        case "crit":
          tone(180, 46, 0.2, "sawtooth", 0.2);
          tone(1120, 420, 0.14, "square", 0.09, 0.01);
          tone(1560, 880, 0.16, "triangle", 0.08, 0.03);
          break;
        case "ult":
          tone(120, 38, 0.42, "sawtooth", 0.22);
          tone(520, 1480, 0.22, "triangle", 0.12);
          tone(1480, 220, 0.34, "sawtooth", 0.1, 0.14);
          break;
        case "wingBreak":
        case "toughBreak":
          tone(960, 180, 0.36, "sawtooth", 0.18);
          tone(1840, 620, 0.28, "triangle", 0.14, 0.03);
          tone(110, 32, 0.45, "sine", 0.24, 0.02);
          break;
        case "gaze":
        case "enrage":
          tone(92, 42, 0.55, "sawtooth", 0.2);
          tone(340, 128, 0.48, "triangle", 0.12, 0.05);
          break;
        case "bossUlt":
          tone(84, 28, 0.68, "sawtooth", 0.26);
          tone(440, 96, 0.55, "square", 0.12, 0.08);
          break;
        case "overload":
          tone(420, 1260, 0.25, "sine", 0.14);
          tone(180, 48, 0.32, "sawtooth", 0.18, 0.12);
          break;
        case "kill":
          tone(523, 784, 0.24, "triangle", 0.16);
          tone(659, 1046, 0.34, "triangle", 0.16, 0.12);
          tone(784, 1568, 0.5, "sine", 0.18, 0.24);
          break;
      }
    }
  }

  class WorldBossVFXEngine {
    constructor(stageEl, backCanvas, frontCanvas) {
      this.stage = stageEl;
      this.backCanvas = backCanvas;
      this.frontCanvas = frontCanvas;
      this.bctx = backCanvas && typeof backCanvas.getContext === "function" ? backCanvas.getContext("2d") : null;
      this.fctx = frontCanvas && typeof frontCanvas.getContext === "function" ? frontCanvas.getContext("2d") : null;
      this.audio = new WorldBossAudio();
      this.running = false;
      this.rafId = 0;
      this.lastTs = 0;
      this.enraged = false;
      this.shakeMag = 0;
      this.flashAlpha = 0;
      this.flashColor = "#fff6dc";
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.beams = [];
      this.shards = [];
      this.embers = [];
      this.tether = null;
      this.width = 1280;
      this.height = 720;
      this.resize();
      this.seedEmbers();
    }

    resize() {
      if (!this.stage || !this.backCanvas || !this.frontCanvas) return;
      const rect = this.stage.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width || 1280));
      const height = Math.max(240, Math.round(rect.height || 720));
      this.width = width;
      this.height = height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [this.backCanvas, this.frontCanvas]) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const ctx = canvas.getContext && canvas.getContext("2d");
        if (ctx && typeof ctx.setTransform === "function") {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
    }

    seedEmbers() {
      this.embers = [];
      for (let idx = 0; idx < 42; idx++) {
        this.embers.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height,
          vy: -14 - Math.random() * 26,
          vx: (Math.random() - 0.5) * 14,
          r: 1.2 + Math.random() * 2.4,
          a: 0.25 + Math.random() * 0.6,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    start() {
      if (this.running) return;
      this.running = true;
      if (this.stage && window.ResizeObserver) {
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(this.stage);
      }
      this.lastTs = (typeof performance !== "undefined" ? performance.now() : Date.now());
      const step = (ts) => {
        if (!this.running) return;
        const dt = Math.min(0.05, Math.max(0.004, (ts - this.lastTs) / 1000));
        this.lastTs = ts;
        this.update(dt);
        this.render(ts / 1000);
        this.rafId = requestAnimationFrame(step);
      };
      if (typeof requestAnimationFrame === "function") {
        this.rafId = requestAnimationFrame(step);
      }
    }

    stop() {
      this.observer?.disconnect();
      this.running = false;
      if (this.rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = 0;
      if (this.stage) this.stage.style.transform = "";
    }

    pointOf(el, fallbackX, fallbackY) {
      if (!el || !this.stage) return { x: this.width * fallbackX, y: this.height * fallbackY };
      const sr = this.stage.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      if (!rect.width || !sr.width) return { x: this.width * fallbackX, y: this.height * fallbackY };
      return {
        x: rect.left - sr.left + rect.width * 0.5,
        y: rect.top - sr.top + rect.height * 0.45,
      };
    }

    shake(power) {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      this.shakeMag = Math.max(this.shakeMag, Math.min(this.width * .009, power * .52));
    }

    flash(color, alpha = 0.35) {
      this.flashColor = color;
      this.flashAlpha = Math.max(this.flashAlpha, alpha);
    }

    hitStop(ms = 65) {
      if (!this.stage) return;
      this.stage.classList.add("is-hitstop");
      setTimeout(() => this.stage && this.stage.classList.remove("is-hitstop"), ms);
    }

    spawnSparks(x, y, count, colors, speed = 340, size = 3.2) {
      for (let idx = 0; idx < count; idx++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = speed * (0.35 + Math.random() * 0.85);
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 40,
          drag: 0.92,
          gravity: 220,
          life: 0.34 + Math.random() * 0.34,
          maxLife: 0.68,
          size: size * (0.6 + Math.random() * 0.9),
          color: colors[idx % colors.length],
        });
      }
    }

    spawnRing(x, y, maxR, color, width = 4, dur = 0.42) {
      this.rings.push({ x, y, r: 10, maxR, color, width, life: dur, maxLife: dur });
    }

    spawnSlash(x, y, angle, len, color, accent, dur = 0.28) {
      this.slashes.push({ x, y, angle, len, color, accent, life: dur, maxLife: dur });
    }

    spawnBeam(x1, y1, x2, y2, color, coreColor, width = 18, dur = 0.34) {
      this.beams.push({ x1, y1, x2, y2, color, coreColor, width, life: dur, maxLife: dur });
    }

    spawnGlassShatter(x, y, count, color, accent) {
      for (let idx = 0; idx < count; idx++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 160 + Math.random() * 440;
        this.shards.push({
          x: x + (Math.random() - 0.5) * 70,
          y: y + (Math.random() - 0.5) * 70,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 90,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 14,
          size: 8 + Math.random() * 18,
          color: idx % 2 === 0 ? color : accent,
          life: 0.65 + Math.random() * 0.45,
          maxLife: 1.1,
        });
      }
    }

    playAllyStrike(fromEl, toEl, { elem = "star", ult = false, crit = false, hits = 1 } = {}) {
      const p1 = this.pointOf(fromEl, 0.26, 0.54);
      const p2 = this.pointOf(toEl, 0.72, 0.48);
      const [c1, c2, c3] = paletteFor(elem);
      this.audio.play(ult ? "ult" : crit ? "crit" : "hit");

      this.spawnBeam(p1.x, p1.y, p2.x, p2.y, c1, c2, ult ? 28 : crit ? 14 : 9, ult ? 0.42 : 0.24);
      const slashCount = ult ? Math.max(3, Math.min(5, hits + 2)) : crit ? 2 : 1;
      for (let idx = 0; idx < slashCount; idx++) {
        const ox = (Math.random() - 0.5) * 90;
        const oy = (Math.random() - 0.5) * 90;
        this.spawnSlash(p2.x + ox, p2.y + oy, -0.75 + idx * 0.62 + (Math.random() - 0.5) * 0.3, ult ? 210 : crit ? 150 : 115, c1, c2, ult ? 0.36 : 0.24);
      }
      this.spawnRing(p2.x, p2.y, ult ? 240 : crit ? 155 : 95, c2, ult ? 6 : 3.5, ult ? 0.48 : 0.32);
      this.spawnSparks(p2.x, p2.y, ult ? 54 : crit ? 32 : 18, [c1, c2, c3], ult ? 520 : 360, ult ? 4.4 : 3.2);
      if (ult) {
        this.spawnRing(p2.x, p2.y, 320, c1, 3, 0.62);
        this.flash(c2, 0.36);
        this.shake(15);
        this.hitStop(85);
      } else if (crit) {
        this.flash("#ffe7a0", 0.2);
        this.shake(9);
        this.hitStop(48);
      } else {
        this.shake(4);
      }
    }

    playWingBreak(wingEl) {
      const pt = this.pointOf(wingEl, 0.65, 0.36);
      this.audio.play("wingBreak");
      this.spawnGlassShatter(pt.x, pt.y, 34, "#ffe28a", "#9c72ff");
      this.spawnRing(pt.x, pt.y, 260, "#ffe49c", 7, 0.58);
      this.spawnSparks(pt.x, pt.y, 56, ["#ffe49c", "#ff9e42", "#ffffff"], 540, 4.5);
      this.flash("#ffefc2", 0.42);
      this.shake(18);
      this.hitStop(110);
    }

    playToughnessBreak(bossEl) {
      const pt = this.pointOf(bossEl, 0.72, 0.48);
      this.audio.play("toughBreak");
      this.spawnGlassShatter(pt.x, pt.y, 48, "#72f5ff", "#ffffff");
      this.spawnRing(pt.x, pt.y, 380, "#6ef2ff", 9, 0.68);
      this.spawnRing(pt.x, pt.y, 260, "#ffe89e", 4, 0.54);
      this.spawnSparks(pt.x, pt.y, 70, ["#72f5ff", "#ffffff", "#ffe08a"], 620, 4.8);
      this.flash("#a4f8ff", 0.5);
      this.shake(22);
      this.hitStop(130);
    }

    playBossAttack(bossEl, targetEls, { ult = false } = {}) {
      const origin = this.pointOf(bossEl, 0.72, 0.46);
      this.audio.play(ult ? "bossUlt" : "hit");
      const list = (targetEls && targetEls.length) ? targetEls : [null];
      for (const targetEl of list) {
        const dest = this.pointOf(targetEl, 0.25, 0.52);
        this.spawnBeam(origin.x, origin.y, dest.x, dest.y, ult ? "#ff3b64" : "#d9923b", "#fff2d0", ult ? 24 : 12, ult ? 0.52 : 0.28);
        this.spawnSlash(dest.x, dest.y, 0.65, ult ? 170 : 110, "#ff486c", "#ffe08a", 0.34);
        this.spawnSparks(dest.x, dest.y, ult ? 28 : 14, ["#ff486c", "#ffe08a", "#a268ff"], 380, 3.6);
      }
      if (ult) {
        this.spawnRing(origin.x, origin.y, 420, "#ff4a70", 8, 0.72);
        this.flash("#ff4268", 0.44);
        this.shake(20);
        this.hitStop(110);
      } else {
        this.shake(8);
      }
    }

    playGaze(bossEl, allyEl, execute = false) {
      const p1 = this.pointOf(bossEl, 0.72, 0.44);
      const p2 = this.pointOf(allyEl, 0.25, 0.5);
      this.audio.play("gaze");
      this.tether = { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, life: execute ? 0.9 : 1.6, maxLife: 1.6 };
      if (execute) {
        this.spawnBeam(p2.x, 0, p2.x, p2.y + 40, "#ff2a54", "#fff0c8", 46, 0.62);
        this.spawnRing(p2.x, p2.y, 210, "#ff3b64", 7, 0.55);
        this.spawnSparks(p2.x, p2.y, 50, ["#ff3b64", "#ffcf70", "#ffffff"], 480, 4.4);
        this.flash("#ff385c", 0.45);
        this.shake(18);
        this.hitStop(95);
      } else {
        this.spawnRing(p2.x, p2.y, 120, "#ff4f73", 4, 0.46);
      }
    }

    playOverload(bossEl, backlash = false) {
      const pt = this.pointOf(bossEl, 0.72, 0.48);
      this.audio.play("overload");
      if (backlash) {
        this.spawnBeam(this.width * 0.2, pt.y, pt.x, pt.y, "#68f0ff", "#ffffff", 34, 0.52);
        this.spawnRing(pt.x, pt.y, 310, "#70f4ff", 7, 0.58);
        this.spawnSparks(pt.x, pt.y, 58, ["#70f4ff", "#ffe28a", "#ffffff"], 540, 4.4);
        this.flash("#9cf8ff", 0.4);
        this.shake(16);
      } else {
        this.spawnRing(pt.x, pt.y, 340, "#a866ff", 7, 0.58);
        this.spawnSparks(pt.x, pt.y, 44, ["#a866ff", "#ff5278", "#ffd678"], 460, 4);
        this.flash("#b278ff", 0.34);
        this.shake(13);
      }
    }

    playEnrage(bossEl) {
      this.enraged = true;
      const pt = this.pointOf(bossEl, 0.72, 0.46);
      this.audio.play("enrage");
      this.spawnRing(pt.x, pt.y, 500, "#ff3c62", 10, 0.85);
      this.spawnSparks(pt.x, pt.y, 80, ["#ff3c62", "#ffbe58", "#ffffff"], 560, 4.6);
      this.flash("#ff2f56", 0.52);
      this.shake(22);
    }

    update(dt) {
      if (this.shakeMag > 0.1) {
        this.shakeMag *= Math.pow(0.002, dt);
        if (this.stage) {
          const dx = (Math.random() - 0.5) * this.shakeMag * 2;
          const dy = (Math.random() - 0.5) * this.shakeMag * 2;
          this.stage.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        }
      } else if (this.stage && this.stage.style.transform) {
        this.shakeMag = 0;
        this.stage.style.transform = "";
      }
      if (this.flashAlpha > 0.005) {
        this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.45);
      }
      for (const ember of this.embers) {
        ember.y += ember.vy * dt * (this.enraged ? 1.85 : 1);
        ember.x += ember.vx * dt;
        if (ember.y < -12) { ember.y = this.height + 12; ember.x = Math.random() * this.width; }
        if (ember.x < -12) ember.x = this.width + 12;
        if (ember.x > this.width + 12) ember.x = -12;
      }
      for (let idx = this.particles.length - 1; idx >= 0; idx--) {
        const particle = this.particles[idx];
        particle.life -= dt;
        if (particle.life <= 0) { this.particles.splice(idx, 1); continue; }
        particle.vx *= Math.pow(particle.drag, dt * 60);
        particle.vy = particle.vy * Math.pow(particle.drag, dt * 60) + particle.gravity * dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
      }
      for (let idx = this.shards.length - 1; idx >= 0; idx--) {
        const shard = this.shards[idx];
        shard.life -= dt;
        if (shard.life <= 0) { this.shards.splice(idx, 1); continue; }
        shard.vy += 420 * dt;
        shard.x += shard.vx * dt;
        shard.y += shard.vy * dt;
        shard.rot += shard.vrot * dt;
      }
      for (const list of [this.slashes, this.rings, this.beams]) {
        for (let idx = list.length - 1; idx >= 0; idx--) {
          list[idx].life -= dt;
          if (list[idx].life <= 0) list.splice(idx, 1);
        }
      }
      if (this.tether) {
        this.tether.life -= dt;
        if (this.tether.life <= 0) this.tether = null;
      }
    }

    render(sec) {
      if (this.bctx) {
        const ctx = this.bctx;
        ctx.clearRect(0, 0, this.width, this.height);
        const cx = this.width * 0.72;
        const cy = this.height * 0.5;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sec * (this.enraged ? 0.55 : 0.22));
        ctx.strokeStyle = this.enraged ? "rgba(255,78,112,0.34)" : "rgba(244,198,108,0.28)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(this.width, this.height) * 0.25, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(this.width, this.height) * 0.21, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        for (const ember of this.embers) {
          ctx.fillStyle = this.enraged
            ? `rgba(255, 92, 118, ${ember.a})`
            : `rgba(255, 220, 134, ${ember.a})`;
          ctx.beginPath();
          ctx.arc(ember.x, ember.y, ember.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (!this.fctx) return;
      const ctx = this.fctx;
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      if (this.tether) {
        const tether = this.tether;
        const alpha = Math.min(1, tether.life / 0.4);
        ctx.strokeStyle = `rgba(255, 58, 96, ${alpha * 0.85})`;
        ctx.lineWidth = 4 + Math.sin(sec * 24) * 1.5;
        ctx.beginPath();
        ctx.moveTo(tether.x1, tether.y1);
        ctx.quadraticCurveTo((tether.x1 + tether.x2) * 0.5, Math.min(tether.y1, tether.y2) - 45, tether.x2, tether.y2);
        ctx.stroke();
      }

      for (const beam of this.beams) {
        const ratio = Math.max(0, beam.life / beam.maxLife);
        ctx.lineCap = "round";
        ctx.strokeStyle = beam.color;
        ctx.globalAlpha = ratio * 0.78;
        ctx.lineWidth = beam.width * ratio;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
        ctx.strokeStyle = beam.coreColor;
        ctx.globalAlpha = ratio;
        ctx.lineWidth = Math.max(2, beam.width * 0.42 * ratio);
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
      }

      for (const ring of this.rings) {
        const prog = 1 - ring.life / ring.maxLife;
        const radius = ring.r + (ring.maxR - ring.r) * (1 - Math.pow(1 - prog, 3));
        ctx.strokeStyle = ring.color;
        ctx.globalAlpha = Math.max(0, 1 - prog);
        ctx.lineWidth = Math.max(1, ring.width * (1 - prog * 0.6));
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      for (const slash of this.slashes) {
        const prog = 1 - slash.life / slash.maxLife;
        ctx.save();
        ctx.translate(slash.x, slash.y);
        ctx.rotate(slash.angle);
        ctx.globalAlpha = Math.max(0, 1 - prog);
        const half = slash.len * (0.4 + prog * 0.6);
        const grad = ctx.createLinearGradient(-half, 0, half, 0);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.5, slash.accent);
        grad.addColorStop(1, "transparent");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 14 * (1 - prog * 0.7);
        ctx.beginPath();
        ctx.moveTo(-half, -18 * (1 - prog));
        ctx.quadraticCurveTo(0, 22, half, -18 * (1 - prog));
        ctx.stroke();
        ctx.restore();
      }

      for (const shard of this.shards) {
        const alpha = Math.max(0, shard.life / shard.maxLife);
        ctx.save();
        ctx.translate(shard.x, shard.y);
        ctx.rotate(shard.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = shard.color;
        ctx.beginPath();
        ctx.moveTo(0, -shard.size);
        ctx.lineTo(shard.size * 0.55, shard.size * 0.45);
        ctx.lineTo(-shard.size * 0.65, shard.size * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      for (const particle of this.particles) {
        const alpha = Math.max(0, particle.life / particle.maxLife);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = particle.size;
        ctx.beginPath();
        ctx.moveTo(particle.x, particle.y);
        ctx.lineTo(particle.x - particle.vx * 0.035, particle.y - particle.vy * 0.035);
        ctx.stroke();
      }

      if (this.flashAlpha > 0.005) {
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = this.flashAlpha;
        ctx.fillStyle = this.flashColor;
        ctx.fillRect(0, 0, this.width, this.height);
      }
      ctx.restore();
    }
  }

  window.WorldBossVFX = {
    create(stageEl, backCanvas, frontCanvas) {
      return new WorldBossVFXEngine(stageEl, backCanvas, frontCanvas);
    },
    paletteFor,
  };
})();
