/* Index drawer: a sheet of tracing paper, folded away to the right edge until called.
   folio.js creates it. It is not one of the sheets and takes no part in the piles. */
window.createFolioDrawer = (hooks) => {
  'use strict';

  const DRAWER = {
    tab: 32,                // px the tab stands out from the paper
    tabHeight: 56,
    corner: 6,
    tabCorner: 14,
    fillet: 6,              // the small curve where tab meets paper
    height: 0.88,           // of the window; a full portrait sheet is 0.92
    width: 0.5,             // of the window, until there are contents to size it
    minWidth: 320,          // on phones, as far as the screen allows
    clearance: 6,           // px wanted between the tab and the credit line
    lockDistance: 7,
    commitPx: 40,
    flickPx: 12,
    flickMs: 300,
    spring: { stiffness: 170, damping: 24 },
  };

  const { stage } = hooks;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const collapsed = window.matchMedia('(max-width: 600px), (max-height: 400px)');   // as folio.css
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const SVG = 'http://www.w3.org/2000/svg';

  /* The sheet bows a little: it touches along the middle of its bottom edge, and the
     shadow drops away and softens towards the two bottom corners. */
  const SHADOW = {
    inset: 8,               // in from the sides, so the blur barely spreads past them
    reach: 16,              // how far up behind the paper it starts
    drop: 15,               // below the bottom edge at the corners
  };

  /* Five equal lines on an arc, all pointing at one centre off to the right. */
  const icon = [-20, -10, 0, 10, 20].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const at = (r) => `${(35 - r * Math.cos(a)).toFixed(2)} ${(13 + r * Math.sin(a)).toFixed(2)}`;
    return `M${at(34)}L${at(22)}`;
  }).join('');

  const el = document.createElement('div');
  el.className = 'drawer is-away';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Index');
  el.innerHTML = `
    <svg class="drawer-shadow" aria-hidden="true">
      <defs>
        <linearGradient id="drawer-bow">
          <stop offset="0" stop-opacity=".26"/><stop offset=".12" stop-opacity=".32"/>
          <stop offset=".5" stop-opacity=".22"/>
          <stop offset=".88" stop-opacity=".32"/><stop offset="1" stop-opacity=".26"/>
        </linearGradient>
        <linearGradient id="drawer-touch">
          <stop offset="0" stop-opacity="0"/><stop offset=".5" stop-opacity=".42"/><stop offset="1" stop-opacity="0"/>
        </linearGradient>
        <filter id="drawer-soft" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="6"/></filter>
        <filter id="drawer-tight" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="1.6"/></filter>
      </defs>
      <path class="drawer-lift" filter="url(#drawer-soft)" fill="url(#drawer-bow)"/>
      <path class="drawer-contact" filter="url(#drawer-tight)" fill="url(#drawer-touch)"/>
    </svg>
    <div class="drawer-paper"></div>
    <svg class="drawer-edge" aria-hidden="true">
      <defs>
        <linearGradient id="drawer-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".5"/>
          <stop offset=".45" stop-color="#fff" stop-opacity=".14"/>
          <stop offset="1" stop-color="#2a2016" stop-opacity=".12"/>
        </linearGradient>
        <clipPath id="drawer-inside"><path/></clipPath>
      </defs>
      <path fill="none" stroke="url(#drawer-light)" stroke-width="2" clip-path="url(#drawer-inside)"/>
    </svg>
    <p class="drawer-credit"><span></span></p>
    <button type="button" class="drawer-tab" aria-label="Index" aria-expanded="false">
      <svg xmlns="${SVG}" viewBox="0 0 16 26" width="16" height="26" aria-hidden="true"><path d="${icon}"/></svg>
    </button>`;

  const paper = el.querySelector('.drawer-paper');
  const tab = el.querySelector('.drawer-tab');
  const credit = el.querySelector('.drawer-credit');
  const creditText = credit.firstElementChild;
  stage.append(el);

  let p = 0;                // 0 folded, 1 open
  let target = 0;
  let velocity = 0;
  let raf = 0;
  let drag = null;
  let swallow = false;      // the click that follows a press we have already used
  let available = false;
  let foldedX = 0;
  let openX = 0;

  /* ---------- Geometry ---------- */

  function outline(w, h, top) {
    const { tab: t, tabHeight: th, corner: r, tabCorner: c, fillet: f } = DRAWER;
    const bottom = top + th;
    return `M${t + r} 0H${t + w - r}A${r} ${r} 0 0 1 ${t + w} ${r}V${h - r}A${r} ${r} 0 0 1 ${t + w - r} ${h}`
      + `H${t + r}A${r} ${r} 0 0 1 ${t} ${h - r}V${bottom + f}A${f} ${f} 0 0 0 ${t - f} ${bottom}`
      + `H${c}A${c} ${c} 0 0 1 0 ${bottom - c}V${top + c}A${c} ${c} 0 0 1 ${c} ${top}`
      + `H${t - f}A${f} ${f} 0 0 0 ${t} ${top - f}V${r}A${r} ${r} 0 0 1 ${t + r} 0Z`;
  }

  function measure() {
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const { tab: t, tabHeight: th, corner, fillet, clearance } = DRAWER;
    const w = Math.round(Math.max(vw * DRAWER.width, Math.min(DRAWER.minWidth, vw - t - 12)));
    const h = Math.round(vh * DRAWER.height);
    const y = Math.round((vh - h) / 2);

    creditText.textContent = document.querySelector('.colophon-open').textContent.trim()
      .replace('–', '\u2060–\u2060');     // the years never break apart
    // The length the line has when it runs down the margin.
    creditText.style.whiteSpace = 'nowrap';
    const line = creditText.offsetWidth;
    creditText.style.whiteSpace = '';

    // Midway between the top of the window and the top of the credit line,
    // but never so high that the tab leaves the paper.
    const creditTop = (vh - line) / 2;
    const centre = Math.max(creditTop / 2, y + corner + fillet + th / 2);
    const top = Math.round(centre - th / 2) - y;
    const moved = collapsed.matches || y + top + th + clearance > creditTop;
    stage.classList.toggle('is-credit-moved', moved);
    credit.classList.toggle('is-shown', moved);

    el.style.top = `${y}px`;
    el.style.width = `${t + w}px`;
    el.style.height = `${h}px`;
    tab.style.top = `${top}px`;
    const d = outline(w, h, top);
    for (const path of el.querySelectorAll('.drawer-edge path')) path.setAttribute('d', d);
    drawShadow(w, h);
    paper.style.clipPath = `path('${d}')`;

    foldedX = vw - t;
    openX = Math.round((vw - w) / 2) - t;
  }

  function drawShadow(w, h) {
    const { inset, reach, drop } = SHADOW;
    const x0 = DRAWER.tab + inset;
    const x1 = DRAWER.tab + w - inset;
    const mid = (x0 + x1) / 2;
    // The curve's control point sits as far above the edge as its ends sit below.
    el.querySelector('.drawer-lift').setAttribute('d',
      `M${x0} ${h - reach}H${x1}V${h + drop}Q${mid} ${h - drop} ${x0} ${h + drop}Z`);
    el.querySelector('.drawer-contact').setAttribute('d',
      `M${x0} ${h - 2}H${x1}Q${mid} ${h + 5} ${x0} ${h - 2}Z`);
    for (const filter of el.querySelectorAll('.drawer-shadow filter')) {
      for (const [name, value] of [['x', 0], ['y', h - 60], ['width', DRAWER.tab + w + 40], ['height', 120]]) {
        filter.setAttribute(name, value);
      }
    }
  }

  function render() {
    el.style.transform = `translateX(${foldedX + (openX - foldedX) * p}px)`;
  }

  /* ---------- Motion ---------- */

  const isOpen = () => target === 1;

  function settle(to, v = 0) {
    const changed = to !== target;
    target = to;
    velocity = v;
    cancelAnimationFrame(raf);
    el.classList.toggle('is-open', isOpen());
    el.setAttribute('aria-modal', String(isOpen()));
    tab.setAttribute('aria-expanded', String(isOpen()));
    if (changed) hooks.say(isOpen() ? 'Index open' : 'Index closed');
    if (reducedMotion.matches) {
      p = to;
      return render();
    }
    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      const { stiffness, damping } = DRAWER.spring;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        velocity += (-stiffness * (p - target) - damping * velocity) * dt;
        p += velocity * dt;
        remaining -= dt;
      }
      const done = Math.abs(p - target) < 0.001 && Math.abs(velocity) < 0.01;
      if (done) p = target;
      render();
      if (!done) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  /* The tab is only on screen with the folio open and settled, and no close look. */
  function refresh() {
    const next = stage.classList.contains('is-folio-settled')
      && !stage.classList.contains('is-riffling')
      && !stage.querySelector(':scope > .zoom');
    if (next === available) return;
    available = next;
    if (!available) {
      drag = null;
      if (isOpen() || p) {
        settle(0);
        cancelAnimationFrame(raf);
        p = 0;
        render();
      }
    }
    el.classList.toggle('is-away', !available);
  }

  /* ---------- Pointers ---------- */

  /* All of these listen first, on the window, so that while the drawer is out
     nothing reaches the sheets, the covers or the close look. */
  const claim = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  function onPointerDown(event) {
    swallow = false;
    const inside = el.contains(event.target);
    if (!available || (!inside && !isOpen())) return;
    claim(event);
    swallow = true;
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    if (!inside) return settle(0);
    cancelAnimationFrame(raf);
    event.target.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      onTab: tab.contains(event.target),
      from: target,
      startX: event.clientX,
      startP: p,
      startT: event.timeStamp,
      peak: 0,
      locked: false,
      samples: [{ t: event.timeStamp, p }],
    };
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX;
    if (!drag.locked) {
      if (Math.abs(dx) < DRAWER.lockDistance) return;
      drag.locked = true;
      el.classList.add('is-dragging');
    }
    let next = drag.startP - dx / (foldedX - openX);
    if (next > 1) next = 1 + Math.min((next - 1) * 0.12, 0.04);
    p = Math.max(0, next);
    drag.peak = Math.max(drag.peak, drag.from ? dx : -dx);
    drag.samples.push({ t: event.timeStamp, p });
    if (drag.samples.length > 8) drag.samples.shift();
    render();
  }

  function onPointerEnd(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (event.type === 'pointerup') onPointerMove(event);
    const done = drag;
    drag = null;
    el.classList.remove('is-dragging');
    if (event.type !== 'pointerup') return settle(done.from);
    // A tap: the tab goes the other way, the paper does nothing.
    if (!done.locked) return settle(done.onTab ? 1 - done.from : done.from);

    const recent = done.samples.filter((s) => event.timeStamp - s.t < 100);
    let v = 0;
    if (recent.length > 1) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      if (b.t > a.t) v = clamp(((b.p - a.p) / (b.t - a.t)) * 1000, -6, 6);
    }
    const travelled = (event.clientX - done.startX) * (done.from ? 1 : -1);
    const pulledBack = done.peak - travelled > Math.max(30, done.peak * 0.4);
    const quick = event.timeStamp - done.startT < DRAWER.flickMs;
    const turns = !pulledBack && travelled > (quick ? DRAWER.flickPx : DRAWER.commitPx);
    settle(turns ? 1 - done.from : done.from, v);
  }

  function onClick(event) {
    if (event.detail === 0) {                    // Enter or Space on the tab
      if (tab.contains(event.target)) {
        event.stopImmediatePropagation();
        settle(1 - target);
      }
      return;
    }
    if (swallow) claim(event);
    swallow = false;
  }

  /* ---------- Keys, wheel and pinch ---------- */

  function onKeyDown(event) {
    if (!available || event.metaKey || event.ctrlKey || event.altKey || event.key === 'Tab') return;
    const onTab = event.target === tab && (event.key === 'Enter' || event.key === ' ');
    if (onTab) return event.stopImmediatePropagation();   // the button's own click follows
    const toggle = event.key === 'i' || event.key === 'I';
    if (!toggle && !isOpen()) return;
    if (/^F\d+$/.test(event.key)) return;
    claim(event);
    if (event.repeat || stage.querySelector('.sheet.is-dragging')) return;
    if (toggle || event.key === 'Escape') {
      settle(toggle ? 1 - target : 0);
      stage.focus({ preventScroll: true });
    }
  }

  function onZoomInput(event) {
    if (isOpen() && !(event.type === 'wheel' && event.metaKey)) claim(event);
  }

  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerEnd, true);
  window.addEventListener('pointercancel', onPointerEnd, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKeyDown, true);
  for (const type of ['wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, onZoomInput, { capture: true, passive: false });
  }
  window.addEventListener('blur', () => {
    if (!drag) return;
    const { from } = drag;
    drag = null;
    el.classList.remove('is-dragging');
    settle(from);
  });
  window.addEventListener('resize', () => {
    measure();
    render();
  });

  new MutationObserver(refresh)
    .observe(stage, { attributes: true, attributeFilter: ['class'], childList: true });
  measure();
  render();
  refresh();
};
