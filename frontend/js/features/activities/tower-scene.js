// Keep only the current stretch in the DOM. A floor is a single server challenge.
function mountTowerScene(root, onSelect) {
  const map = root.querySelector('.trial-floors');
  let state, first, frame;
  const current = () => Math.min(500, state.progress + 1);
  const row = floor => {
    const active = floor === current() && state.progress < 500 && state.status !== 'failed';
    const done = floor <= state.progress;
    const kind = floor % 10 === 0 ? 'boss' : floor % 5 === 0 ? 'chest' : 'battle';
    const meta = towerUI.view?.design?.floors?.[floor-1];
    const label = `第 ${floor} 层${meta ? ' · ' + meta.name + ' · 推荐 Lv.' + meta.targetLevel : ''} · ${active ? '可挑战' : done ? '已通过' : '未解锁'}`;
    const tower = `<img src="${TOWER_ICONS['node-battle']}" alt="">`;
    return `<button type="button" class="trial-step ${active ? 'next' : done ? 'done' : ''}" data-floor="${floor}" title="${esc(label)}" aria-label="${esc(label)}">
      <span>${floor}<small>${kind === 'boss' ? '首领' : kind === 'chest' ? '宝箱' : '层'}</small></span>
      <div>${active || done || kind==='boss' ? tower : tower.repeat(3)}</div></button>`;
  };
  function show(start, focus, smooth) {
    first = Math.max(1,Math.min(488,start));
    map.innerHTML = Array.from({length:13},(_,i)=>row(first+12-i)).join('');
    root.querySelector('[data-tower-scene="prev"]').disabled = first===1;
    root.querySelector('[data-tower-scene="next"]').disabled = first===488;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(()=>{
      const el = map.querySelector(`[data-floor="${focus}"]`);
      if (el) map.scrollTo({top:el.offsetTop + el.offsetHeight - map.clientHeight,behavior:smooth?'smooth':'instant'});
    });
  }
  function locate(smooth=true) { show(Math.floor((current()-1)/10)*10+1, current(),smooth); }
  function click(event) {
    const button = event.target.closest('[data-floor]');
    if (!button) return;
    if (button.classList.contains('next')) onSelect(Number(button.dataset.floor));
    else toast(button.title + ` · 通关得 ${towerCoinForFloor(towerUI.view,Number(button.dataset.floor))} 试炼币`);
  }
  map.addEventListener('click',click);
  return {
    render(snapshot) { state=snapshot; locate(false); }, locate,
    page(delta) { const start=Math.min(488,Math.max(1,first+delta*10)); show(start,start,false); },
    dispose() { cancelAnimationFrame(frame); map.removeEventListener('click',click); }
  };
}
