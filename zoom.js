/* Close look: a modal layer over the open folio. Sheets only, never covers.
   folio.js lends it a sheet through the hooks passed to createFolioZoom. */
window.createFolioZoom = (hooks) => {
  'use strict';

  const ZOOM = {
    step: 1.5,              // magnification per key press or wheel step
    spring: { stiffness: 170, damping: 26 },
    wheelStep: 100,         // wheel travel between steps while it keeps rolling
    wheelPause: 160,        // ms between steps, at the soonest
    idle: 180,              // ms of quiet that ends a trackpad pinch
    engage: 1.04,           // fingers must spread this much to start
    pan: 80,                // px per arrow key press
    slop: 8,                // px a tap may wander
    doubleTap: 320,         // ms
    assumedLoupeEdge: 4000, // long edge assumed until the loupe has arrived
    letGo: 0.25,            // a pinch released this close to the page goes back to it
    liftEase: 0.09,         // s, how quickly a held sheet straightens and centres
  };

  const { stage } = hooks;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const lerp = (a, b, t) => a + (b - a) * t;

  let view = null;          // null while in the ordinary folio view
  const pointers = new Map();
  let pinch = null;
  let pan = null;
  let spent = false;        // after a pinch, ignore taps until every finger lifts
  let lastTap = null;

  /* ---------- Geometry ---------- */

  const size = () => ({ vw: stage.clientWidth, vh: stage.clientHeight });

  function fitScale() {
    const { vw, vh } = size();
    return Math.max(1.001, Math.min(vw / view.page.w, vh / view.page.h));
  }

  /* 1:1 means one image pixel to one screen pixel. The first step (fit) is
     always allowed, even where the image has fewer pixels than the screen. */
  function maxScale() {
    const { page, preview, loupe, sheet } = view;
    let pixels = preview.naturalWidth || sheet.width;
    if (loupe && loupe.ready) pixels = loupe.img.naturalWidth;
    else if (loupe && !loupe.failed) {
      pixels = Math.max(pixels, ZOOM.assumedLoupeEdge * Math.min(1, sheet.width / sheet.height));
    }
    return Math.max(fitScale(), pixels / (page.w * (window.devicePixelRatio || 1)));
  }

  /* 0 = lying on the page, 1 = fully lifted: centred, straight, folio dimmed.
     That is normally at fit; a pinch let go short of it lowers the point. */
  const liftScale = () => Math.min(view.hold || Infinity, fitScale());
  const lifted = () => clamp((view.k - 1) / (liftScale() - 1), 0, 1);

  /* Between page and fit the position follows the scale; beyond fit it is
     free, but never shows a gap between the artwork and the screen edge. */
  function constrain() {
    const { vw, vh } = size();
    const t = lifted();
    if (t < 1) {
      view.cx = lerp(view.page.cx, vw / 2, t);
      view.cy = lerp(view.page.cy, vh / 2, t);
      return;
    }
    const w = view.page.w * view.k;
    const h = view.page.h * view.k;
    view.cx = w <= vw ? vw / 2 : clamp(view.cx, vw - w / 2, w / 2);
    view.cy = h <= vh ? vh / 2 : clamp(view.cy, vh - h / 2, h / 2);
  }

  /* Scale about a point, so what is under the pointer or fingers stays there. */
  function scaleTo(k, anchor) {
    const ratio = k / view.k;
    view.cx = anchor.x + (view.cx - anchor.x) * ratio;
    view.cy = anchor.y + (view.cy - anchor.y) * ratio;
    view.k = k;
    constrain();
  }

  function render() {
    const { page, k, cx, cy } = view;
    const t = lifted();
    const w = page.w * k;
    const h = page.h * k;
    view.el.style.width = `${w}px`;
    view.el.style.height = `${h}px`;
    view.el.style.transform =
      `translate3d(${cx - w / 2}px, ${cy - h / 2}px, 0) rotate(${page.rotate * (1 - t)}deg)`;
    view.veil.style.opacity = t;
    if (view.caption) view.caption.style.opacity = t;
  }

  /* ---------- Animation ---------- */

  function animate() {
    if (!view || view.raf) return;
    let previous = performance.now();
    const step = (now) => {
      view.raf = 0;
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      const { stiffness, damping } = ZOOM.spring;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        remaining -= dt;
        if (view.zoom) {
          const z = view.zoom;
          const u = Math.log(view.k);
          z.v += (-stiffness * (u - z.target) - damping * z.v) * dt;
          scaleTo(Math.exp(u + z.v * dt), z.anchor);
          if (Math.abs(u - z.target) < 0.002 && Math.abs(z.v) < 0.02) {
            scaleTo(Math.exp(z.target), z.anchor);
            view.zoom = null;
          }
        }
        if (view.holding) {                      // held short of fit: settle there
          view.hold += (view.k - view.hold) * (1 - Math.exp(-dt / ZOOM.liftEase));
          if (view.hold - view.k < 0.0005) {
            view.hold = view.k;
            view.holding = false;
          }
          constrain();
        }
        if (view.slide) {                        // arrow keys: a sprung pan
          const s = view.slide;
          for (const [axis, v] of [['x', 'vx'], ['y', 'vy']]) {
            s[v] += (stiffness * s[axis] - damping * s[v]) * dt;
            const move = s[v] * dt;
            s[axis] -= move;
            view[axis === 'x' ? 'cx' : 'cy'] += move;
          }
          constrain();
          if (Math.hypot(s.x, s.y) < 0.3 && Math.hypot(s.vx, s.vy) < 4) view.slide = null;
        }
        if (view.glide) {                        // momentum after a drag
          const g = view.glide;
          view.cx += g.x * dt;
          view.cy += g.y * dt;
          g.x *= Math.exp(-dt / 0.22);
          g.y *= Math.exp(-dt / 0.22);
          constrain();
          if (Math.hypot(g.x, g.y) < 8) view.glide = null;
        }
      }
      render();
      if (view.exiting && !view.zoom) return finish();
      if (view.zoom || view.slide || view.glide || view.holding) view.raf = requestAnimationFrame(step);
      else showLoupe();
    };
    view.raf = requestAnimationFrame(step);
  }

  function halt() {
    cancelAnimationFrame(view.raf);
    view.raf = 0;
    view.zoom = view.slide = view.glide = null;
    view.holding = false;
  }

  function zoomTo(k, anchor) {
    view.slide = view.glide = null;
    view.holding = false;
    if (k >= fitScale() * 0.999) view.hold = 0;  // back to the usual lift point
    if (reducedMotion.matches) {
      halt();
      scaleTo(k, anchor);
      render();
      view.el.animate([{ opacity: 0.4 }, { opacity: 1 }], 180);
      showLoupe();
      return;
    }
    view.zoom = { target: Math.log(k), v: view.zoom ? view.zoom.v : 0, anchor };
    animate();
  }

  const centre = () => ({ x: size().vw / 2, y: size().vh / 2 });

  /* ---------- Enter and leave ---------- */

  function enter(index) {
    if (view || index === null) return false;
    const sheet = hooks.borrow(index);
    if (!sheet) return false;

    const overlay = document.createElement('div');
    const veil = document.createElement('div');
    const el = document.createElement('div');
    const preview = new Image();
    overlay.className = 'zoom';
    veil.className = 'zoom-veil';
    el.className = 'zoom-sheet';
    preview.alt = sheet.title;
    preview.draggable = false;
    preview.src = sheet.preview;
    el.append(preview);
    overlay.append(veil, el);
    const caption = sheet.title ? document.createElement('div') : null;
    if (caption) {
      caption.className = 'zoom-title';
      caption.textContent = sheet.title;
      overlay.append(caption);
    }

    view = {
      sheet, overlay, veil, el, preview, caption,
      hold: 0, holding: false,
      page: sheet.place(), k: 1, cx: 0, cy: 0,
      raf: 0, zoom: null, slide: null, glide: null, exiting: false, loupe: null,
    };
    view.cx = view.page.cx;
    view.cy = view.page.cy;
    render();
    stage.append(overlay);
    sheet.hide(true);
    stage.focus({ preventScroll: true });
    hooks.say(`Close view: ${sheet.title}`);
    fetchLoupe();
    return true;
  }

  /* The preview shows at once; the loupe is fetched and decoded out of sight,
     then faded in over it once the movement has stopped. */
  function fetchLoupe() {
    if (!view.sheet.loupe) return;
    const img = new Image();
    const loupe = { img, ready: false, failed: false };
    view.loupe = loupe;
    img.className = 'zoom-loupe';
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.src = view.sheet.loupe;
    img.decode().then(() => {
      if (!view || view.loupe !== loupe) return;
      loupe.ready = true;
      if (!view.raf && !pinch && !pan) showLoupe();
    }).catch(() => {
      if (!view || view.loupe !== loupe) return;
      loupe.failed = true;
      settleToCap();
    });
  }

  function showLoupe() {
    const loupe = view && view.loupe;
    if (!loupe || !loupe.ready || loupe.img.isConnected || view.exiting) return;
    view.el.append(loupe.img);
    loupe.img.getBoundingClientRect();           // start the fade from nothing
    loupe.img.classList.add('is-in');
    settleToCap();
  }

  /* The real loupe may be smaller than assumed: ease back to its 1:1. */
  function settleToCap() {
    if (!view.exiting && view.k > maxScale() * 1.001) zoomTo(maxScale(), centre());
  }

  function exit() {
    if (!view || view.exiting) return;
    view.exiting = true;
    lastTap = null;
    if (reducedMotion.matches) {
      halt();
      const leaving = view;
      leaving.overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' })
        .onfinish = () => {
          if (view !== leaving) return;
          finish();
        };
      return;
    }
    zoomTo(1, centre());
  }

  function finish() {
    halt();
    const { sheet, overlay, loupe } = view;
    if (loupe) { loupe.img.removeAttribute('src'); }   // keep only one loupe in memory
    sheet.hide(false);
    overlay.remove();
    view = null;
    pan = null;
    hooks.announce();
  }

  /* ---------- Steps (keys and mouse wheel) ---------- */

  const interruptible = () => !(view.exiting && reducedMotion.matches);
  const heading = () => (view.zoom ? Math.exp(view.zoom.target) : view.k);

  function stepIn(anchor) {
    if (!view) {
      if (enter(hooks.pick('auto'))) zoomTo(fitScale(), centre());
      return;
    }
    if (!interruptible()) return;
    view.exiting = false;
    const from = heading();
    const fit = fitScale();
    const next = from < fit * 0.999 ? fit : Math.min(from * ZOOM.step, maxScale());
    zoomTo(next, from < fit * 0.999 ? centre() : anchor || centre());
  }

  function stepOut(anchor) {
    if (!view || view.exiting) return;
    const from = heading();
    const fit = fitScale();
    if (from <= fit * 1.01) return exit();
    let next = from / ZOOM.step;
    if (next < fit * 1.08) next = fit;           // no tiny last step
    zoomTo(next, anchor || centre());
  }

  /* ---------- Continuous pinch ---------- */

  let spread = 1;           // spread gathered before the mode is entered

  function pinchBy(factor, at) {
    if (!view) {
      spread = Math.max(1, spread * factor);
      if (spread < ZOOM.engage) return;
      spread = 1;
      if (!enter(hooks.pick(hooks.sideAt(at.x)))) return;
    }
    if (!interruptible()) return;
    view.exiting = false;
    halt();
    scaleTo(clamp(view.k * factor, 1, maxScale()), at);
    render();
  }

  /* A pinch stays at exactly the size it is let go. Only one released almost
     back at page size returns the sheet to the folio. */
  function settlePinch() {
    spread = 1;
    if (!view || view.exiting) return;
    const fit = fitScale();
    if (view.k < 1 + (fit - 1) * ZOOM.letGo) return exit();
    if (view.k >= fit * 0.999) {
      view.hold = 0;
      showLoupe();
    } else if (view.k < liftScale()) {
      view.hold = liftScale();
      if (reducedMotion.matches) {
        view.hold = view.k;
        constrain();
        render();
        showLoupe();
      } else {
        view.holding = true;
        animate();
      }
    } else showLoupe();
  }

  /* ---------- Wheel and trackpad ---------- */

  const wheel = { travel: 0, last: 0, stepped: 0, timer: 0 };

  function onWheel(event) {
    if (event.metaKey) return;
    event.preventDefault();                      // no browser page zoom or bounce
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    const dy = event.deltaY * unit;

    if (event.ctrlKey) {                         // trackpad pinch (Chrome, Firefox)
      pinchBy(Math.exp(-clamp(dy, -40, 40) * 0.01), { x: event.clientX, y: event.clientY });
      clearTimeout(wheel.timer);
      wheel.timer = setTimeout(settlePinch, ZOOM.idle);
      return;
    }

    if (Math.abs(event.deltaX * unit) > Math.abs(dy) || Math.abs(dy) < 1) return;
    const now = event.timeStamp;
    const fresh = now - wheel.last > 220 || Math.sign(dy) !== Math.sign(wheel.travel || dy);
    wheel.last = now;
    wheel.travel = fresh ? dy : wheel.travel + dy;
    const due = fresh || (Math.abs(wheel.travel) >= ZOOM.wheelStep && now - wheel.stepped > ZOOM.wheelPause);
    if (!due) return;
    wheel.stepped = now;
    wheel.travel = Math.sign(dy) * 0.01;         // remember the direction only
    const at = { x: event.clientX, y: event.clientY };
    if (dy < 0) stepIn(view ? at : null);
    else stepOut(at);
  }

  /* Safari on the Mac reports a trackpad pinch as gesture events. */
  let gestureScale = 1;
  function onGesture(event) {
    event.preventDefault();
    if (pointers.size) return;                   // iOS: the touch pointers handle it
    if (event.type === 'gesturestart') gestureScale = 1;
    else if (event.type === 'gesturechange') {
      pinchBy(event.scale / gestureScale, { x: event.clientX, y: event.clientY });
      gestureScale = event.scale;
    } else settlePinch();
  }

  /* ---------- Pointers: pinch, drag to move, tap ---------- */

  const fingers = () => [...pointers.values()].filter((p) => p.type === 'touch');
  const between = ([a, b]) => ({
    d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });

  function startPan(id, p, now, moved) {
    pan = {
      id, moved, x: p.x, y: p.y, startX: p.x, startY: p.y, startT: now,
      onSheet: view.el.contains(p.target), onTitle: p.target === view.caption, trail: [{ t: now, x: p.x, y: p.y }],
    };
    halt();
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.isPrimary) spent = false;
    if (event.pointerType === 'touch' && event.isPrimary) {
      for (const [id, p] of pointers) if (p.type === 'touch') pointers.delete(id);
      pinch = null;
    }
    const p = { x: event.clientX, y: event.clientY, type: event.pointerType, target: event.target };
    pointers.set(event.pointerId, p);

    if (event.pointerType === 'touch' && fingers().length === 2) {
      hooks.interrupt();                         // two fingers are never a page turn
      pan = null;
      spent = true;
      spread = 1;
      pinch = between(fingers());
      if (view && interruptible()) { halt(); view.exiting = false; }
      return;
    }
    if (view && !view.exiting && pointers.size === 1) {
      event.preventDefault();
      view.overlay.setPointerCapture(event.pointerId);
      startPan(event.pointerId, p, event.timeStamp, false);
    }
  }

  function onPointerMove(event) {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    p.x = event.clientX;
    p.y = event.clientY;

    if (pinch && fingers().length >= 2) {
      const next = between(fingers());
      if (view) {                                // the midpoint carries the sheet
        view.cx += next.x - pinch.x;
        view.cy += next.y - pinch.y;
        pinchBy(next.d / pinch.d, next);
        pinch = next;
      } else if (next.d / pinch.d > ZOOM.engage) {
        spread = ZOOM.engage;
        pinchBy(1, next);
        pinch = next;
      }
      return;
    }

    if (!view || !pan || event.pointerId !== pan.id) return;
    const dx = p.x - pan.x;
    const dy = p.y - pan.y;
    pan.x = p.x;
    pan.y = p.y;
    if (Math.hypot(p.x - pan.startX, p.y - pan.startY) > ZOOM.slop) {
      pan.moved = true;
      view.overlay.classList.add('is-panning');
    }
    if (!pan.moved) return;
    view.cx += dx;
    view.cy += dy;
    constrain();
    render();
    pan.trail.push({ t: event.timeStamp, x: p.x, y: p.y });
    if (pan.trail.length > 6) pan.trail.shift();
  }

  function onPointerEnd(event) {
    if (!pointers.delete(event.pointerId)) return;

    if (pinch && fingers().length < 2) {
      pinch = null;
      settlePinch();
      const [left] = [...pointers];
      if (view && !view.exiting && !view.zoom && left) startPan(left[0], left[1], event.timeStamp, true);
      return;
    }
    if (!view || !pan || event.pointerId !== pan.id) return;
    const done = pan;
    pan = null;
    view.overlay.classList.remove('is-panning');

    if (event.type === 'pointerup' && !done.moved && !spent && event.timeStamp - done.startT < 400) {
      if (done.onTitle) {                        // hidden until the next close look
        view.caption.classList.add('is-dismissed');
        lastTap = null;
        return showLoupe();
      }
      return tap(event, done.onSheet);
    }
    const first = done.trail.find((s) => event.timeStamp - s.t < 90);
    const last = done.trail[done.trail.length - 1];
    if (done.moved && first && last.t > first.t && !reducedMotion.matches) {
      const per = 1000 / (last.t - first.t);
      view.glide = { x: (last.x - first.x) * per, y: (last.y - first.y) * per };
      animate();
    } else showLoupe();
  }

  /* Double tap returns to the folio from any depth; one tap beside the sheet does too. */
  function tap(event, onSheet) {
    const twice = lastTap && event.timeStamp - lastTap.t < ZOOM.doubleTap
      && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 30;
    if (!onSheet || twice) return exit();
    lastTap = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    showLoupe();
  }

  /* ---------- Keys ---------- */

  function onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const inward = event.key === '+' || event.key === '=';
    const outward = event.key === '-' || event.key === '_';
    if (!view && !inward) return;                // the folio's own keys
    if (/^F\d+$/.test(event.key)) return;        // leave reload and dev tools alone
    event.preventDefault();
    event.stopPropagation();
    if (inward || outward) {
      if (!event.repeat) (inward ? stepIn : stepOut)();
      return;
    }
    if (event.key === 'Escape') return exit();
    const arrow = {
      ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
    }[event.key];
    if (!arrow || view.exiting) return;
    const [x, y] = arrow.map((n) => n * ZOOM.pan);
    view.glide = null;
    if (reducedMotion.matches) {
      view.cx += x;
      view.cy += y;
      constrain();
      render();
      return;
    }
    const s = view.slide || { x: 0, y: 0, vx: 0, vy: 0 };
    s.x += x;
    s.y += y;
    view.slide = s;
    animate();
  }

  /* ---------- Listeners ---------- */

  function onResize() {
    if (!view) return;
    if (view.exiting) return finish();
    halt();
    const before = view.k;
    view.page = view.sheet.place();
    const held = view.hold && view.hold < fitScale();
    view.k = clamp(before, held ? 1.001 : fitScale(), maxScale());
    view.hold = held ? view.k : 0;
    constrain();
    render();
  }

  function onInterrupted() {
    pointers.clear();
    pinch = pan = null;
    if (view) view.overlay.classList.remove('is-panning');
    settlePinch();
  }

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerEnd, true);
  window.addEventListener('pointercancel', onPointerEnd, true);
  window.addEventListener('blur', onInterrupted);
  window.addEventListener('resize', onResize);
  stage.addEventListener('wheel', onWheel, { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, onGesture, { passive: false });
  }
};
