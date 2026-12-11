(() => {
  const viewport = document.querySelector('meta[name="viewport"]');
  if (!viewport || !window.matchMedia) return;
  const original = viewport.content;
  const orientation = matchMedia('(orientation: landscape)');
  const touch = matchMedia('(pointer: coarse)');
  const root = document.documentElement;
  let landscape = false, pending = false, requested = false, owned = false;
  const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;

  function leaveFullscreen() {
    if (owned && fullscreen() === root) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      Promise.resolve(exit?.call(document)).catch(() => {});
    }
  }

  async function enterFullscreen() {
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!landscape || !requested || pending || fullscreen() || !request) return;
    pending = true;
    try {
      await request.call(root);
      if (fullscreen() === root) {
        owned = true;
        requested = false;
        if (!landscape) leaveFullscreen();
      }
    } catch { /* A browser may require the next tap to authorize fullscreen. */ }
    finally { pending = false; }
  }

  function sync() {
    const horizontal = screen.orientation?.type?.startsWith('landscape') ??
      (typeof window.orientation === 'number' ? Math.abs(window.orientation) === 90 : orientation.matches);
    const active = touch.matches && horizontal;
    if (active === landscape) return;
    landscape = active;
    requested = active;
    // Let the mobile browser scale the desktop layout viewport, including fixed
    // dialogs and hit testing. Returning to portrait restores its native scale.
    viewport.content = active ? 'width=1280, viewport-fit=cover' : original;
    if (active) enterFullscreen();
    else leaveFullscreen();
  }

  const changed = () => {
    if (fullscreen() === root && (pending || requested)) {
      owned = true;
      requested = false;
      if (!landscape) leaveFullscreen();
    } else if (!fullscreen()) owned = false;
  };
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('webkitfullscreenchange', changed);
  document.addEventListener('click', enterFullscreen, true);
  window.addEventListener('orientationchange', sync);
  window.addEventListener('resize', sync);
  screen.orientation?.addEventListener?.('change', sync);
  orientation.addEventListener?.('change', sync);
  touch.addEventListener?.('change', sync);
  sync();
})();
