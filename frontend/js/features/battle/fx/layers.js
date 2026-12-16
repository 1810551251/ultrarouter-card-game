(function (root) {
  'use strict';
  const themes = {
    impact: ['fist', 'wave', 'spark'], slash: ['slash', 'crosscut', 'spark'], fire: ['projectile', 'flare', 'flame'],
    lightning: ['bolt', 'fissure', 'spark'], ice: ['crystal', 'crystal', 'crystal'], heal: ['tether', 'ring', 'cross'],
    shield: ['tether', 'dome', 'spark'], gravity: ['meteor', 'gravity', 'crystal'], surgery: ['beam', 'scan', 'spark'],
    room: ['beam', 'crosscut', 'spark'], qilin: ['tether', 'portal', 'crystal'], darkness: ['tether', 'eclipse', 'spark'],
    quake: ['fissure', 'wave', 'spark'], beam: ['beam', 'flare', 'spark'], poison: ['projectile', 'vortex', 'flame']
  };

  function attach({ host, recipe, actorPoint, point, targets, speed, wait, valid, seed }) {
    const canvas = new root.FrostSpellCanvas(host, speed);
    const tasks = new Set(), hitIds = new Set();
    const [color, highlight] = recipe.colors, { scale, flash, particleScale = 1 } = recipe.tuning;
    const [releaseShape, impactShape, particle] = themes[recipe.style] || themes.impact;
    let closed = false;
    function shape(type, options) {
      if (!closed && valid() && (type !== 'flare' || flash > 0)) canvas.shape(type, {color, highlight, strength: flash, ...options});
    }
    function pointsFor(layer, hit) {
      if (layer.anchor === 'stage') return [{x: canvas.width * layer.x, y: canvas.height * layer.y, width: canvas.width, height: canvas.height}];
      if (layer.anchor === 'caster') {
        const source = actorPoint();
        return source ? [{x: source.x, y: source.rect.y + source.rect.height - 4, width: source.rect.width, height: source.rect.height}] : [];
      }
      return (hit ? [hit] : targets).map(point).filter(Boolean).map(node => ({x: node.x, y: node.y, width: node.rect.width, height: node.rect.height}));
    }
    async function drawLayer(layer, hit) {
      if (layer.delay > 0 && !await wait(layer.delay)) return;
      if (closed || !valid()) return;
      for (const anchor of pointsFor(layer, hit)) {
        shape(layer.shape, {x: anchor.x + layer.offsetX * anchor.width, y: anchor.y + layer.offsetY * anchor.height,
          radius: anchor.width * layer.radius * scale, life: layer.life, color: layer.color,
          squash: layer.squash, angle: layer.angle, branches: layer.branches});
      }
      await wait(layer.life * 1000);
    }
    function emit(phase, hit) {
      if (closed || !valid()) return;
      if (phase === 'hit') {
        if (hitIds.has(hit)) return;
        hitIds.add(hit);
      }
      for (const layer of recipe.layers || []) {
        if (layer.phase !== phase) continue;
        const task = drawLayer(layer, hit);
        tasks.add(task);
        task.then(() => tasks.delete(task), () => tasks.delete(task));
      }
    }
    function release(to, milliseconds) {
      const from = actorPoint();
      if (!from || !to) return;
      const unit = to.rect.width * scale;
      const origin = releaseShape === 'meteor' ? {x: to.x - unit * .4, y: Math.max(0, to.y - unit * 1.4)} : from;
      shape(releaseShape, {from: origin, to, x: to.x, y: to.y, radius: unit * .42, wide: unit * .18,
        size: unit * .075, arc: unit * .25, life: Math.max(.025, milliseconds / 1000), seed});
    }
    function impact(to, index, milliseconds) {
      if (!to || closed || !valid()) return;
      const radius = to.rect.width * .52 * scale;
      const life = Math.max(.12, milliseconds / 1000);
      shape(impactShape, {x: to.x, y: to.y, radius, life, squash: impactShape === 'dome' ? .8 : 1});
      const count = Math.round(14 * particleScale);
      if (count) canvas.burst(to.x, to.y, {count, color, kind: particle, speed: radius * 2.5, life, seed: seed * 11 + index, size: Math.max(1.1, radius * .055)});
    }
    function destroy() {
      closed = true;
      canvas.observer?.disconnect();
      canvas.clear();
      canvas.canvas.remove();
    }
    return {emit, release, impact, drain: () => Promise.all([...tasks]), destroy};
  }
  root.FrostFxLayers = Object.freeze({attach});
})(globalThis);
