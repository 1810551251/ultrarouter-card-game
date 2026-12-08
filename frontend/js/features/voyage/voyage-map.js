(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const themes = {
    dawn: { art: 'tide', points: [[87,345],[245,286],[391,361],[552,326],[711,226],[570,124],[373,161],[183,131]] },
    desert: { art: 'volcano', points: [[83,352],[233,277],[387,354],[566,337],[719,231],[557,145],[379,145],[195,126]] },
    sky: { art: 'sky', points: [[91,351],[238,278],[393,355],[560,315],[712,218],[568,131],[373,166],[187,127]] },
    justice: { art: 'observatory', points: [[85,351],[236,277],[384,355],[559,327],[714,222],[570,126],[373,160],[188,129]] }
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
    return width < 700 && height > width ? 'portrait' : height < 600 ? 'compact' : 'landscape';
  }
  function positions(theme, count, layout) {
    const portrait = layout === 'portrait', compact = layout === 'compact';
    if (count === 2) return portrait ? [[103,505],[294,133]] : compact ? [[228,188],[598,63]] : [[215,362],[618,136]];
    if (count === 3) return portrait ? [[105,537],[293,320],[105,100]] : compact ? [[109,188],[413,62],[712,185]] : [[118,369],[413,113],[702,345]];
    if (count === 1) return [[layouts[layout].width / 2, layouts[layout].height / 2]];
    const route = portrait ? [[95,530],[305,530],[302,376],[97,376],[95,223],[306,223],[300,70],[99,70]]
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
    return `M${a.join(' ')} C${c1.join(' ')} ${c2.join(' ')} ${b.join(' ')}`;
  }
  function mapArt(theme, points, stages, getProgress, getGate, selectedId, layout) {
    const { width, height } = layouts[layout];
    const marker = ([x, y], name, className) => `<span class="${className}" style="left:${x / width * 100}%;top:${y / height * 100}%">${art(name)}</span>`;
    const routes = points.slice(0, -1).map((_, i) => {
      const target = stages[i + 1];
      const state = getProgress(target.id).stars > 0 ? 'sailed' : getGate(target.id).open ? 'next' : 'unexplored';
      return `<span hidden class="voyage-route ${state}${target.id === selectedId ? ' route-focus' : ''}" data-route-path="${routeSegment(points, i)}"></span>`;
    }).join('');
    const ship = layout === 'portrait' ? [200,470] : layout === 'compact' ? [620,132] : [300,455];
    const islands = points.map(([x, y], i) => marker([x, y + 16], i === stages.length - 1 ? 'spire' : theme.art, 'voyage-island')).join('');
    return `<div class="voyage-chart" aria-hidden="true"><canvas class="voyage-paths" width="${width}" height="${height}"></canvas>${routes}${islands}${marker(ship, 'vessel', 'voyage-ship')}</div>`;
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
      context.setLineDash([]);
      context.strokeStyle = '#10212dd4';
      context.lineWidth = 6;
      context.stroke(path);
      context.setLineDash(sailed ? [] : [3, 7]);
      context.lineWidth = route.classList.contains('route-focus') ? 3 : 2;
      context.strokeStyle = sailed ? '#b5e1ca' : next ? '#f2ca7e' : '#97b8bf99';
      context.stroke(path);
    }
  }
  function render({ chapter, mode, stages, selectedId, getProgress = () => ({ stars: 0 }), getGate = () => ({ open: false }), layout = detectLayout() }) {
    if (!layouts[layout]) layout = detectLayout();
    const theme = Object.values(themes)[chapter.region] || themes.dawn, points = positions(theme, stages.length, layout);
    const { width, height } = layouts[layout];
    const buttons = stages.map((s, i) => {
      const p = getProgress(s.id), gate = getGate(s.id), current = gate.open && !p.stars && selectedId === s.id, final = s.hasBoss && i === stages.length - 1, selected = selectedId === s.id;
      const status = p.stars ? '已通关' : gate.open ? '待挑战' : '未解锁';
      const marker = final ? `${crownIcon}${s.deputyPortrait?'双首领决战':'区域首领'}` : current ? '<span class="voyage-live-dot"></span>下一站' : s.elite ? '精英遭遇' : '';
      return `<button type="button" class="map-node voyage-node${!gate.open ? ' locked is-locked' : ''}${p.stars ? ' complete is-complete' : ''}${current ? ' current is-current' : ''}${selected ? ' selected is-selected' : ''}${final ? ' is-boss' : ''}${s.elite ? ' elite is-elite' : ''}" data-voy-point="${esc(s.id)}" style="left:${points[i][0] / width * 100}%;top:${points[i][1] / height * 100}%" title="${esc(gate.reason || status)}" aria-label="${chapter.number}-${s.number} ${esc(s.name)}，${status}，${p.stars} 星${final ? '，区域首领' : ''}" aria-pressed="${selected}"><span class="voyage-node-marker">${marker}</span><span class="voyage-node-portrait${s.deputyPortrait?' voyage-node-duo':''}"><img src="${esc(s.portrait)}" alt="" loading="eager" draggable="false">${s.deputyPortrait?`<img src="${esc(s.deputyPortrait)}" alt="? Boss" loading="eager" draggable="false">`:''}${!gate.open ? `<span class="voyage-node-lock">${lockIcon}</span>` : ''}<span class="voyage-node-index">${p.stars ? '✓' : String(s.number).padStart(2, '0')}</span></span><span class="voyage-node-label">${esc(s.name)}</span><span class="voyage-node-stars" aria-hidden="true">${s.material ? esc(s.material) : [1,2,3].map(n => `<span class="${p.stars >= n ? 'earned' : ''}">★</span>`).join('')}</span></button>`;
    }).join('');
    const m=chapter.migration;
    const background=m?`<div class="migration-backdrop" style="${globalThis.MigrationUI.style(m)}" aria-hidden="true"></div>`:'<img class="voyage-ocean" src="assets/gen/ui-voyage-ocean.webp" alt="" draggable="false">';
    const journal=m?`<details class="migration-journal"><summary>百骸迁居录 · ${m.level} 级<small>${esc(m.landmark)} · 展开手记</small></summary><p class="migration-theme">${esc(m.theme)}</p><p>${esc(m.description)}</p><p>${esc(m.route)}</p><p>${mode.id==='story'?'实地委托':'深入作业与复盘推演'}</p></details>`:'';
    return `<div class="voyage-world${m?' is-migration':''}" data-theme="${esc(chapter.id)}" data-mode="${esc(mode.id)}" data-layout="${layout}">${background}<div class="voyage-atmosphere" aria-hidden="true"></div><div class="voyage-route-plane">${mapArt(theme, points, stages, getProgress, getGate, selectedId, layout)}${buttons}</div>${journal}${art('compass-map', 'voyage-compass')}</div>`;
  }
  globalThis.VoyageMap = Object.freeze({ render, drawRoutes, detectLayout });
})();
