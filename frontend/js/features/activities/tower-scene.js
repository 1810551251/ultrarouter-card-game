function mountTowerScene(root, onSelect) {
  const scroller = root.querySelector('.tower-scroll');
  const frames = new Set();
  function nextFrame(callback) {
    const id = window.requestAnimationFrame(() => {
      frames.delete(id);
      if (root.isConnected) callback();
    });
    frames.add(id);
  }
  const $ = s => root.querySelector(s);
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const W = 760, F = 13, GAP = 192, TOP = 230, BOT = 190, H = TOP + F * GAP + BOT + 60;
  const rowY = i => H - BOT - i * GAP - (i === F ? 55 : 0);

  function towerNode(n) {
    const tint = (TACTICS[n.trait] || TACTICS.balanced).color;
    const nodeKind = n.floor === 0 ? 'battle' : n.floor % 10 === 0 ? 'boss' : n.floor % 5 === 0 ? 'chest' : n.floor % 3 === 0 ? 'elite' : 'battle';
    const iconKey = 'node-' + nodeKind;
    return `<button type="button" class="node locked" data-id="${n.id}" data-floor="${n.floor}" data-trait="${n.trait}" data-kind="${nodeKind}" style="left:${n.x / W * 100}%;top:${n.y / H * 100}%;--c:${tint}" tabindex="-1">
      <span class="node-halo" aria-hidden="true"></span>
      <span class="node-sparks" aria-hidden="true"></span>
      <span class="inner">
        <img class="node-shrine-img" src="${TOWER_ICONS[iconKey]}" alt="" aria-hidden="true" decoding="async">
      </span>
      <span class="node-check" aria-hidden="true">✓</span>
      <span class="node-beacon" aria-hidden="true">当前</span>
    </button>`;
  }

  function floorMarker(row) {
    const n = row[0], y = row.reduce((sum, node) => sum + node.y, 0) / row.length;
    const kind = n.floor === 0 ? 'entry' : n.floor % 10 === 0 ? 'boss' : n.floor % 5 === 0 ? 'chest' : 'battle';
    const caption = kind === 'entry' ? '入口' : kind === 'boss' ? '首领' : kind === 'chest' ? '宝箱' : '层';
    return `<span class="tower-floor-marker" data-floor="${n.floor}" data-kind="${kind}" style="top:${y / H * 100}%"><b>${n.floor || '◇'}</b><small>${caption}</small></span>`;
  }

  function drawEdges(edges, current, progress, status) {
    if (typeof Path2D !== 'function') return;
    const context = $('#edges').getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, W, H);
    context.lineCap = 'round';
    for (const { a, b } of edges) {
      const walked = a.floor <= progress && b.floor <= progress && chosen(a.floor) === a && chosen(b.floor) === b;
      const active = a === current && b.floor === progress + 1 && status !== 'failed';
      const y1 = a.y - 44, y2 = b.y + 44, bend = (y1 - y2) * 0.45;
      const path = new Path2D(`M${a.x} ${y1}C${a.x} ${y1 - bend} ${b.x} ${y2 + bend} ${b.x} ${y2}`);
      context.setLineDash([]);
      context.strokeStyle = walked || active ? 'rgba(255, 249, 232, 0.92)' : 'rgba(255, 253, 247, 0.65)';
      context.lineWidth = walked || active ? 10 : 7;
      context.stroke(path);

      context.setLineDash(walked ? [] : active ? [11, 7] : [3, 9]);
      context.strokeStyle = walked ? '#d4952a' : active ? '#e9931c' : 'rgba(54, 114, 126, 0.45)';
      context.lineWidth = walked || active ? 4.2 : 2.6;
      context.stroke(path);
    }
  }

  const TACTICS = {
    balanced: { name: '均衡', icon: 'battle', color: '#df6c4f' },
    breaker: { name: '破盾', icon: 'shield', color: '#2b89a8' },
    cleanse: { name: '净化', icon: 'event', color: '#8c63db' },
    sustain: { name: '续航', icon: 'heart', color: '#339d72' },
    assault: { name: '爆发', icon: 'rest', color: '#d89222' },
  };
  const map = $('#map');
  let layout = null, snapshot = null, lastSignature = '', builtFirst = 0;
  let browseFirst = null;
  const autoFirst = progress => Math.min(488, Math.floor(progress / 10) * 10 + 1);
  function makeLayout(first) {
    const random = mulberry(917 + first), rows = [], nodes = [], edges = [];
    function add(row, floor, x, trait, type) {
      const t = TACTICS[trait];
      const n = {
        id: nodes.length, row, floor, x,
        y: rowY(row) + (row > 0 && row < F ? (random() - 0.5) * 20 : 0),
        trait, type,
        icon: type === 'boss' ? 'boss' : type === 'elite' ? 'elite' : row === 0 ? 'start' : t.icon,
        label: row === 0 ? (floor === 0 ? '踏入高塔' : '继续向上') : type === 'boss' ? '首领 · 宝箱' : type === 'elite' ? t.name + ' · 五层宝箱' : t.name + '试炼',
      };
      nodes.push(n); return n;
    }
    rows.push([add(0, first - 1, 380, 'balanced', 'start')]);
    const keys = Object.keys(TACTICS);
    for (let i = 1; i <= F; i++) {
      const floor = first + i - 1, type = floor % 10 === 0 ? 'boss' : floor % 5 === 0 ? 'elite' : 'battle';
      const count = type === 'boss' || i === F ? 1 : type === 'elite' ? 2 : 3;
      const choices = count === 1 ? ['balanced'] : Array.from({ length: count }, (_, k) => keys[(floor - 1 + k * 2) % keys.length]);
      const row = choices.map((trait, k) => add(i, floor, count === 1 ? 380 : 155 + 450 / count * (k + 0.5) + (random() - 0.5) * 18, trait, type === 'battle' ? trait : type));
      rows.push(row);
    }
    for (let i = 0; i < F; i++) {
      for (const a of rows[i]) for (const b of rows[i + 1]) {
        if (Math.abs(a.x - b.x) < 260 || rows[i].length === 1 || rows[i + 1].length === 1) edges.push({ a, b });
      }
    }
    return { rows, nodes, edges, first, last: first + F - 1 };
  }
  function chosen(floor) {
    const row = layout.rows.find(r => r[0].floor === floor);
    if (!row) return null;
    const trait = snapshot.route?.[floor];
    return row.find(n => n.trait === trait) || row[0];
  }
  function focus(smooth = true) {
    if (!layout || !snapshot) return;
    const floor = Math.min(500, snapshot.progress + 1);
    const row = layout.rows.find(r => r[0].floor === floor);
    const n = row?.[0] || layout.rows[1][0];
    const scale = map.clientWidth / W, top = map.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: Math.max(0, top + (n.y + 24) * scale - scroller.clientHeight * 0.54), behavior: smooth ? 'smooth' : 'instant' });
  }
  function render(state, { follow = false } = {}) {
    snapshot = state;
    if (follow) browseFirst = null;
    const first = browseFirst ?? autoFirst(state.progress);
    const signature = JSON.stringify([first, state.progress, state.status, state.route]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    if (builtFirst !== first) {
      builtFirst = first;
      layout = makeLayout(first);
      map.style.aspectRatio = `${W}/${H}`;
      map.innerHTML = `<canvas id="edges" width="${W}" height="${H}" aria-hidden="true"></canvas><div class="tower-floor-rail" aria-hidden="true">${layout.rows.map(floorMarker).join('')}</div><div id="nodes">${layout.nodes.map(towerNode).join('')}</div>`;
    }
    const current = chosen(state.progress);
    const edges = [...layout.edges];
    const nextRow = layout.rows.find(r => r[0].floor === state.progress + 1);
    if (current && nextRow) for (const b of nextRow) { if (!edges.some(e => e.a === current && e.b === b)) edges.push({ a: current, b }); }
    drawEdges(edges, current, state.progress, state.status);
    $('#nodes').querySelectorAll('.node').forEach(el => {
      const n = layout.nodes[Number(el.dataset.id)], cur = current === n;
      const visited = n.floor < state.progress && chosen(n.floor) === n;
      const available = n.floor === state.progress + 1 && state.status !== 'failed' && state.progress < 500 && layout.rows[n.row][0] === n;
      const failed = state.status === 'failed' && n.floor === state.progress + 1;
      el.setAttribute('class', 'node ' + (cur ? 'current' : visited ? 'visited' : available ? 'avail' : failed ? 'sealed' : 'locked'));
      el.tabIndex = available ? 0 : -1;
      el.setAttribute('aria-disabled', String(!available));
      const fMeta = n.floor > 0 ? towerUI.view?.floors?.[n.floor - 1] : null;
      const fInfo = fMeta ? ` · ${fMeta.name} · 推荐 Lv.${fMeta.targetLevel}` : '';
      el.setAttribute('aria-label', `${n.floor === 0 ? '圣塔入口' : '第 ' + n.floor + ' 层'} · ${n.label}${fInfo} · ${available ? '可挑战' : cur ? '当前位置' : visited ? '已通关' : failed ? '本轮已结束' : '未解锁'}`);
    });
    root.querySelectorAll('.tower-floor-marker').forEach(el => {
      const floor = Number(el.dataset.floor);
      const next = floor === state.progress + 1;
      el.classList.toggle('is-cleared', floor < state.progress);
      el.classList.toggle('is-current', floor === state.progress);
      el.classList.toggle('is-next', next && state.status !== 'failed');
      el.classList.toggle('is-sealed', next && state.status === 'failed');
    });
    const segText = `第 ${first} — ${layout.last} 层`;
    const segEl = $('#segment-label'); if (segEl) segEl.textContent = segText;
    const mobSegEl = $('#mob-segment-label'); if (mobSegEl) mobSegEl.textContent = segText;
    root.querySelectorAll('[data-tower-scene="prev"]').forEach(b => { b.disabled = first <= 1; });
    root.querySelectorAll('[data-tower-scene="next"]').forEach(b => { b.disabled = first >= 488; });
    $('#track').innerHTML = layout.rows.slice(1).reverse().map(r => `<button type="button" data-track-row="${r[0].row}" class="${r[0].floor <= state.progress ? 'on ' : ''}${r[0].floor === state.progress + 1 ? 'cur' : ''}" title="第 ${r[0].floor} 层" aria-label="定位第 ${r[0].floor} 层"></button>`).join('');
  }
  function locate(smooth = true) {
    if (!snapshot) return;
    browseFirst = null; render(snapshot); nextFrame(() => focus(smooth));
  }
  function page(delta) {
    if (!snapshot) return;
    browseFirst = Math.max(1, Math.min(488, layout.first + delta * 10));
    render(snapshot); nextFrame(() => focus(false));
  }
  map.addEventListener('click', e => {
    const cell = e.target.closest('.node');
    if (!cell) return;
    const n = layout.nodes[Number(cell.dataset.id)];
    if (cell.classList.contains('avail')) {
      onSelect(n.floor);
    } else if (n.floor > 0) {
      const fMeta = towerUI.view?.floors?.[n.floor - 1];
      const coin = towerCoinForFloor(towerUI.view, n.floor);
      toast(`第 ${n.floor} 层${fMeta ? ` · ${fMeta.name}（推荐 Lv.${fMeta.targetLevel}）` : ''} · 通关得 ${coin} 试炼币`);
    }
  });
  map.addEventListener('pointermove', e => {
    const cell = e.target.closest('.node'); const tip = $('#tip');
    if (!cell || e.pointerType === 'touch') { tip.style.opacity = 0; return; }
    tip.textContent = cell.getAttribute('aria-label');
    const center = root.querySelector('.tower-center');
    const bounds = center.getBoundingClientRect();
    tip.style.left = Math.max(10, Math.min(e.clientX - bounds.left + 16, bounds.width - tip.offsetWidth - 10)) + 'px';
    tip.style.top = Math.max(10, Math.min(e.clientY - bounds.top + 16, bounds.height - tip.offsetHeight - 10)) + 'px';
    tip.style.opacity = 1;
  });
  map.addEventListener('pointerleave', () => { $('#tip').style.opacity = 0; });
  $('#track').addEventListener('click', e => {
    const btn = e.target.closest('[data-track-row]'); if (!btn) return;
    const n = layout.rows[Number(btn.dataset.trackRow)][0], scale = map.clientWidth / W;
    scroller.scrollTo({ top: map.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + n.y * scale - scroller.clientHeight * 0.5, behavior: 'smooth' });
  });
  return { render, locate, page, dispose() { for (const frame of frames) window.cancelAnimationFrame(frame); frames.clear(); } };
}
