(() => {
  if (window.__demo) return;
  const ready = (fn) => (document.body ? fn() : document.addEventListener('DOMContentLoaded', fn, { once: true }));
  const MARK = '248,180,55';
  const HALO = 40;
  const RING = 72;
  let cursor;
  let halo;
  let haloHidden = false;

  const layer = (css) => {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;${css}`;
    document.documentElement.append(el);
    return el;
  };

  const api = {
    pointer(x, y) {
      ready(() => {
        cursor.style.display = 'block';
        cursor.style.transform = `translate(${x}px, ${y}px)`;
        halo.style.transform = `translate(${x - HALO / 2}px, ${y - HALO / 2}px)`;
        halo.style.display = haloHidden ? 'none' : 'block';
      });
    },
    hidePointer() {
      ready(() => {
        cursor.style.display = 'none';
        halo.style.display = 'none';
      });
    },
    showHalo() {
      haloHidden = false;
      ready(() => { halo.style.display = cursor.style.display; });
    },
    hideHalo() {
      haloHidden = true;
      ready(() => { halo.style.display = 'none'; });
    },
  };
  window.__demo = api;

  ready(() => {
    halo = layer(`display:none;width:${HALO}px;height:${HALO}px;border-radius:50%;box-sizing:border-box;`
      + `background:rgba(${MARK},.13);border:3px solid rgba(${MARK},.92)`);
    halo.dataset.demoHalo = '';
    cursor = layer('display:none;width:24px;height:24px;filter:drop-shadow(0 2px 3px rgba(15,23,42,.35))');
    cursor.dataset.demoCursor = '';
    cursor.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 2.5v17.2l4.6-4.4 2.9 6.6 2.9-1.3-2.9-6.5h6.4z"'
      + ' fill="#fff" stroke="#0f172a" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.addEventListener('mousemove', (e) => api.pointer(e.clientX, e.clientY), true);
    document.addEventListener('mousedown', (e) => {
      const ripple = layer(`left:${e.clientX - RING / 2}px;top:${e.clientY - RING / 2}px;width:${RING}px;height:${RING}px;`
        + `box-sizing:border-box;border-radius:50%;border:4px solid rgb(${MARK});opacity:1;`
        + 'transition:transform .45s cubic-bezier(.2,.7,.3,1),opacity .45s ease');
      ripple.style.transform = 'scale(0.5)';
      ripple.dataset.demoRipple = '';
      requestAnimationFrame(() => { ripple.style.transform = 'scale(1)'; ripple.style.opacity = '0'; });
      setTimeout(() => ripple.remove(), 500);
    }, true);
    if (window.__demoState) {
      window.__demoState().then((state) => {
        if (state.hide.length) {
          const style = document.createElement('style');
          style.textContent = `${state.hide.join(',')}{display:none !important}`;
          document.documentElement.append(style);
        }
        haloHidden = state.haloHidden;
        if (state.pointer && !state.pointerHidden) api.pointer(state.pointer[0], state.pointer[1]);
      });
    }
  });
})();
