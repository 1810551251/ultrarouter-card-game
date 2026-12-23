(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const themes = {
    dawn: { points: [[87,345],[245,286],[421,325],[587,310],[725,223],[581,124],[379,141],[191,124]] },
    desert: { points: [[83,352],[233,277],[387,354],[566,337],[719,231],[557,145],[379,145],[195,126]] },
    sky: { points: [[91,351],[238,278],[393,355],[560,315],[712,218],[568,131],[373,166],[187,127]] },
    justice: { points: [[85,351],[236,277],[384,355],[559,327],[714,222],[570,126],[373,160],[188,129]] }
  };
  const art = (name, className = '') => `<span class="ui-art ${className}" data-art="${name}" aria-hidden="true"></span>`;
  const lockIcon = art('lock');
  const crownIcon = art('crown');
  const layouts = {
    landscape: { width:820, height:510 },
    portrait: { width:400, height:640 },
    compact: { width:820, height:260 }
  };
  function detectLayout() {
    const width = globalThis.innerWidth || 1440, height = globalThis.innerHeight || 900;
    return height > width ? 'portrait' : height < 600 ? 'compact' : 'landscape';
  }
  function positions(theme, count, layout) {
    const portrait = layout === 'portrait', compact = layout === 'compact';
    if (count === 2) return portrait ? [[103,505],[294,133]] : compact ? [[228,188],[598,63]] : [[215,362],[618,136]];
    if (count === 3) return portrait ? [[112,537],[278,320],[112,108]] : compact ? [[116,174],[410,75],[704,166]] : [[127,342],[410,135],[693,314]];
    if (count === 1) return [[layouts[layout].width / 2, layouts[layout].height / 2]];
    const route = portrait ? [[95,530],[305,530],[290,376],[110,376],[110,223],[290,223],[300,70],[99,70]]
      : compact ? [[95,181],[302,177],[516,183],[725,177],[725,55],[514,54],[302,58],[95,53]]
      : theme.points.map(([x,y]) => [x, (y - 124) * 1.28 + 94]);
    return Array.from({ length: count }, (_, i) => {
      const t = i * (route.length - 1) / (count - 1), a = Math.floor(t), b = Math.min(a + 1, route.length - 1), f = t - a;
      return [route[a][0] * (1 - f) + route[b][0] * f, route[a][1] * (1 - f) + route[b][1] * f];
    });
  }
  function routeSegment(points, i) {
    const a = points[i], b = points[i + 1], previous = points[Math.max(0, i - 1)], next = points[Math.min(points.length - 1, i + 2)];
    const curve = points.length < 4 ? .28 : .18;
    let c1 = [a[0] + (b[0] - previous[0]) * curve, a[1] + (b[1] - previous[1]) * curve];
    let c2 = [b[0] - (next[0] - a[0]) * curve, b[1] - (next[1] - a[1]) * curve];
    if (points.length === 2) { const dx = b[0] - a[0], dy = b[1] - a[1]; c1 = [a[0] + dx * .8, a[1] + dy * .12]; c2 = [b[0] - dx * .8, b[1] - dy * .12]; }
    return {
      path:`M${a.join(' ')} C${c1.join(' ')} ${c2.join(' ')} ${b.join(' ')}`,
      // Point and tangent of the cubic at its midpoint.
      arrow:a.map((v,k) => (v + 3*c1[k] + 3*c2[k] + b[k]) / 8),
      angle:Math.atan2(b[1]+c2[1]-c1[1]-a[1], b[0]+c2[0]-c1[0]-a[0])
    };
  }
  function mapArt(points, stages, getProgress, getGate, selectedId, layout) {
    const { width, height } = layouts[layout];
    const routes = points.slice(0, -1).map((_, i) => {
      const target = stages[i + 1];
      const state = getProgress(target.id).stars > 0 ? 'sailed' : getGate(target.id).open ? 'next' : 'unexplored';
      const segment = routeSegment(points,i);
      return `<span hidden class="voyage-route ${state}${target.id === selectedId ? ' route-focus' : ''}" data-route-path="${segment.path}" data-arrow="${segment.arrow.join(',')},${segment.angle}"></span>`;
    }).join('');
    return `<div class="voyage-chart" aria-hidden="true"><canvas class="voyage-paths" width="${width}" height="${height}"></canvas>${routes}</div>`;
  }
  function drawRoutes(root) {
    const canvas = root.querySelector('.voyage-paths');
    if (!canvas || typeof Path2D !== 'function') return;
    const context = canvas.getContext('2d');
    if (!context) return;
    for (const route of root.querySelectorAll('[data-route-path]')) {
      const path = new Path2D(route.dataset.routePath);
      const sailed = route.classList.contains('sailed'), next = route.classList.contains('next');
      context.lineCap = 'round';
      context.setLineDash([8, 5]);
      context.lineWidth = 3;
      context.strokeStyle = sailed || next ? '#fffaf0' : '#f5fcff9c';
      context.shadowColor = '#16477988';
      context.shadowBlur = 2;
      context.stroke(path);
      const [x,y,angle] = route.dataset.arrow.split(',').map(Number);
      context.save();
      context.translate(x,y);
      context.rotate(angle);
      context.fillStyle = context.strokeStyle;
      context.fill(new Path2D('M-4 -6 L6 0 L-4 6 L-2 0 Z'));
      context.restore();
    }
  }
  function render({ chapter, mode, stages, selectedId, getProgress = () => ({ stars: 0 }), getGate = () => ({ open: false }), layout = detectLayout() }) {
    if (!layouts[layout]) layout = detectLayout();
    const theme = Object.values(themes)[chapter.region] || themes.dawn, points = positions(theme, stages.length, layout);
    const { width, height } = layouts[layout];
    // Vary island art by route without changing the server order or the stage IDs.
    const islandOffset = (chapter.region || 0) + ({story:0, hard:3, nightmare:5}[mode.id] || 0);
    const buttons = stages.map((s, i) => {
      const p = getProgress(s.id), gate = getGate(s.id), current = gate.open && !p.stars && selectedId === s.id, final = s.hasBoss && i === stages.length - 1, selected = selectedId === s.id;
      const status = p.stars ? '已通关' : gate.open ? '待挑战' : '未解锁';
      const bossLabel = s.deputyPortrait ? '双首领决战' : '区域首领';
      const marker = final ? crownIcon + bossLabel : current ? '<span class="voyage-live-dot"></span>下一站' : s.elite ? '精英遭遇' : '';
      const island = (islandOffset + (final ? 7 : i)) % 8;
      return `<button type="button" class="map-node voyage-node${!gate.open ? ' locked is-locked' : ''}${p.stars ? ' complete is-complete' : ''}${current ? ' current is-current' : ''}${selected ? ' selected is-selected' : ''}${final ? ' is-boss' : ''}${s.elite ? ' elite is-elite' : ''}" data-voy-point="${esc(s.id)}" style="left:${points[i][0] / width * 100}%;top:${points[i][1] / height * 100}%" title="${esc(gate.reason || status)}" aria-label="${chapter.number}-${s.number} ${esc(s.name)}，${status}，${p.stars} 星${final ? '，' + bossLabel : ''}" aria-pressed="${selected}">
        <img class="voyage-island" src="assets/ui/module-replica/voyage/isle-${island}.webp" alt="" draggable="false">
        <span class="voyage-node-marker">${marker}</span>
        <span class="voyage-node-portrait${s.deputyPortrait ? ' voyage-node-duo' : ''}">
          <img src="${esc(s.portrait)}" alt="" loading="lazy" draggable="false">
          ${s.deputyPortrait ? `<img src="${esc(s.deputyPortrait)}" alt="副首领" draggable="false">` : ''}
          ${!gate.open ? `<span class="voyage-node-lock">${lockIcon}</span>` : ''}
          <span class="voyage-node-index">${p.stars ? '✓' : String(s.number).padStart(2, '0')}</span>
        </span>
        <span class="voyage-node-label">${esc(s.name)}</span>
        <span class="voyage-node-stars" aria-hidden="true">${s.material ? esc(s.material) : [1,2,3].map(n => `<span class="${p.stars >= n ? 'earned' : ''}">★</span>`).join('')}</span>
      </button>`;
    }).join('');
    const m = chapter.migration;
    const journal = m ? `<details class="migration-journal">
      <summary title="百骸迁居录 · ${esc(m.landmark)}"><i class="sea-icon si-compass" aria-hidden="true"></i>章节手记</summary>
      <div class="sea-paper">
        <img src="${esc(m.image)}" alt="${esc(m.landmark)}" loading="lazy">
        <strong>百骸迁居录 · ${esc(m.level)} 级</strong>
        <small>${esc(m.landmark)} · ${mode.id === "story" ? "实地委托" : "深入作业与复盘推演"}</small>
        <p class="migration-theme">${esc(m.theme)}</p><p>${esc(m.description)}</p><p>${esc(m.route)}</p>
      </div></details>` : '';
    return `<div class="voyage-world${m ? ' is-migration' : ''}" data-theme="${esc(chapter.id)}" data-mode="${esc(mode.id)}" data-layout="${layout}" data-environment="${esc(m?.environment)}">
      <img class="voyage-ocean" src="assets/ui/module-replica/voyage/ocean.webp" alt="" draggable="false">
      <div class="voyage-atmosphere" aria-hidden="true"></div>
      <div class="voyage-route-plane${stages.length <= 3 ? ' short-route' : ''}">${mapArt(points, stages, getProgress, getGate, selectedId, layout)}${buttons}</div>
      ${journal}${art('compass-map', 'voyage-compass')}</div>`;
  }
  globalThis.VoyageMap = Object.freeze({ render, drawRoutes, detectLayout });
})();
