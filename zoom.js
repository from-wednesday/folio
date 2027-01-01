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
    dialLock: 4,            // px before a drag on the protractor's dial turns or moves it
    doubleTap: 320,         // ms
    assumedLoupeEdge: 4000, // long edge assumed until the loupe has arrived
    magnify: 4,             // screen pixels per image pixel, at the closest
    clear: 8,               // px left around the accessibility icon when the sheet is drawn off it
    letGo: 0.25,            // a pinch released this close to the page goes back to it
    liftEase: 0.09,         // s, how quickly a held sheet straightens and centres
    handover: 0.08,         // lift left when a visit takes the sheet back early
    slip: 0.1,              // s, how quickly a sheet caught while landing comes to rest
    keep: 80,               // px of a turned sheet that stays on screen
    flickPx: 30,            // sideways travel that turns a sheet no wider than the screen
    flickMs: 300,           // and it must be released within this time
  };

  /* Sizes in px, taken from the ruler artwork. Only the horizontal spacing ever changes. */
  const RULER = {
    height: 72,
    top: 16,                // where the ticks start
    ticks: { whole: 16.6, half: 10.9, part: 5 },
    unitRise: 3.8,          // "inch" and "cm" baseline, above the ticks
    pxNudge: 2,             // "px" moves right, so its descender clears the zero tick
    numberDrop: 37.4,       // number baseline, below the top of the ticks
    fractionDrop: 31,
    margin: 14,             // high-contrast strip beyond the ruler ends
    snap: 12,               // a dragged left zero this near the paper's edge takes to it
    noteBaseline: 39,       // "(digital painting)", level with the title
    minSpacing: 3.5,        // finer divisions than this are left out
    aboutMin: 260,          // the description is never set narrower than this
    wide: { margin: 33, gap: 36 },     // screen edge, and either side of the title
    narrow: { margin: 16, gap: 18 },   // under 600px
  };
  const FRACTIONS = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };

  const { stage } = hooks;
  const toggle = document.getElementById('a11y');
  const { reducedMotion } = window.folioA11y;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const lerp = (a, b, t) => a + (b - a) * t;

  let view = null;          // null while in the ordinary folio view
  let measuring = 'ruler';  // or 'protractor', as chosen in the index; each new look starts with the ruler
  let held = null;          // the tools left over the folio while a visit turns to another sheet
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

  /* 1:1 means one image pixel to one screen pixel; the zoom carries on to
     ZOOM.magnify times that. The first step (fit) is always allowed, even where
     the image has fewer pixels than the screen. */
  function maxScale() {
    const { page, preview, loupe, sheet } = view;
    let pixels = preview.naturalWidth || sheet.width;
    if (loupe && loupe.ready) pixels = loupe.img.naturalWidth;
    else if (loupe && !loupe.failed) {
      pixels = Math.max(pixels, ZOOM.assumedLoupeEdge * Math.min(1, sheet.width / sheet.height));
    }
    return Math.max(fitScale(), (ZOOM.magnify * pixels) / (page.w * (window.devicePixelRatio || 1)));
  }

  /* 0 = lying on the page, 1 = fully lifted: centred, straight, folio dimmed.
     That is normally at fit; a pinch let go short of it lowers the point. */
  const liftScale = () => Math.min(view.hold || Infinity, fitScale());
  const lifted = () => clamp((view.k - 1) / (liftScale() - 1), 0, 1);

  /* The angle as drawn: the page's own tilt giving way to the protractor's turn. */
  const angle = (t = lifted()) => lerp(view.page.rotate, view.angle, t);

  /* The upright box around the turned sheet. Until it has been turned, the sheet's
     resting tilt is too slight to count. */
  function bounds() {
    const w = view.page.w * view.k;
    const h = view.page.h * view.k;
    if (!view.turned) return { w, h };
    const a = (angle() * Math.PI) / 180;
    const c = Math.abs(Math.cos(a));
    const s = Math.abs(Math.sin(a));
    return { w: w * c + h * s, h: w * s + h * c };
  }

  /* The protractor has turned by `by` degrees: swing the sheet as far about `pivot`.
     Short of fully lifted, its place still follows the scale, so only the angle changes. */
  function Turn(protractor, by, pivot) {
    if (!view || view.protractor !== protractor) return;   // a late settle
    view.turned = true;
    view.angle = ((((view.angle + by + 180) % 360) + 360) % 360) - 180;
    if (lifted() > 0.999) {
      const a = (by * Math.PI) / 180;
      const dx = view.cx - pivot.x;
      const dy = view.cy - pivot.y;
      view.cx = pivot.x + dx * Math.cos(a) - dy * Math.sin(a);
      view.cy = pivot.y + dx * Math.sin(a) + dy * Math.cos(a);
      const { vw, vh } = size();
      view.aside = { x: view.cx - vw / 2, y: view.cy - vh / 2 };
    }
    render();
  }

  /* How far the sheet's centre may travel. It stops with its edge on the screen's (or
     stays centred where it is narrower). Once the visitor has moved it (`free`), the
     edges beside the accessibility toggle give way far enough to uncover the icon. */
  function limits(w, h) {
    const { vw, vh } = size();
    const x = w <= vw ? [vw / 2, vw / 2] : [vw - w / 2, w / 2];
    const y = h <= vh ? [vh / 2, vh / 2] : [vh - h / 2, h / 2];
    const extra = { x: 0, y: 0 };             // how far past the usual stop, signed
    if (!view.free) return { x, y, extra };
    const right = toggle.classList.contains('is-right');
    const pad = (toggle.offsetWidth - toggle.firstElementChild.clientWidth) / 2;
    const from = toggle.offsetLeft + pad - ZOOM.clear;
    const to = toggle.offsetLeft + toggle.offsetWidth - pad + ZOOM.clear;
    const under = toggle.offsetTop + toggle.offsetHeight - pad + ZOOM.clear;
    // Only for a sheet big enough to reach the icon at all.
    const reaches = (right ? w > vw || (vw + w) / 2 > from : w > vw || (vw - w) / 2 < to)
      && (h > vh || (vh - h) / 2 < under);
    if (reaches) {
      const side = right ? 0 : 1;
      const past = (right ? Math.min : Math.max)(x[side], right ? from - w / 2 : to + w / 2);
      extra.x = past - x[side];
      x[side] = past;
      const down = Math.max(y[1], under + h / 2);
      extra.y = down - y[1];
      y[1] = down;
    }
    return { x, y, extra };
  }

  /* Between page and fit the position follows the scale; beyond fit it is
     free, within the limits above. */
  function constrain() {
    const { vw, vh } = size();
    const t = lifted();
    if (t < 1) {
      // Leaving from a sheet drawn aside starts from where it is, not from the middle.
      view.cx = lerp(view.page.cx, vw / 2 + view.aside.x, t);
      view.cy = lerp(view.page.cy, vh / 2 + view.aside.y, t);
      return;
    }
    const { w, h } = bounds();
    // Once turned, it swings about points off its centre, so the usual stops would
    // fight the protractor: it need only stay in reach.
    if (view.turned) {
      view.cx = clamp(view.cx, ZOOM.keep - w / 2, vw - ZOOM.keep + w / 2);
      view.cy = clamp(view.cy, ZOOM.keep - h / 2, vh - ZOOM.keep + h / 2);
      view.aside = { x: view.cx - vw / 2, y: view.cy - vh / 2 };
      return;
    }
    const { x, y, extra } = limits(w, h);
    view.cx = clamp(view.cx, ...x);
    view.cy = clamp(view.cy, ...y);
    // Remembered for the way back to the page: only the part that is drawn aside.
    const part = (offset, over) => clamp(offset, Math.min(0, over), Math.max(0, over));
    view.aside = { x: part(view.cx - vw / 2, extra.x), y: part(view.cy - vh / 2, extra.y) };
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
      `translate3d(${cx + (view.slip?.x || 0) - w / 2}px, ${cy + (view.slip?.y || 0) - h / 2}px, 0) `
      + `rotate(${angle(t)}deg)`;
    view.veil.style.opacity = t;
    toggle.style.setProperty('--lift', t);
    if (view.keep || view.waiting) return;     // held tools stay exactly as they were
    if (view.caption) view.caption.style.opacity = t;
    drawRulers(t);
  }

  /* ---------- Tools kept across a visit ---------- */

  const toolParts = () => [view.ruler?.el, view.protractor?.el, view.caption].filter(Boolean);

  /* Move the tools out of the close look, as drawn, so they stay over the folio. */
  function HoldTools() {
    DropHeld();
    held = document.createElement('div');
    held.style.cssText = view.overlay.style.cssText;     // carries --about
    held.className = 'zoom zoom-held';
    held.append(...toolParts());
    stage.append(held);
    stage.classList.add('is-tool-held');
  }

  function DropHeld() {
    held?.remove();
    held = null;
    stage.classList.remove('is-tool-held');
  }

  /* The visit has arrived: swap the held tools for this sheet's own. */
  function Reveal() {
    if (!view?.waiting) return;
    view.waiting = false;
    for (const part of toolParts()) part.style.visibility = '';
    DropHeld();
    render();
  }

  /* ---------- Rulers ---------- */

  const titleWidth = () => {
    if (!view.caption) return 0;
    const style = getComputedStyle(view.caption);
    return view.caption.offsetWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  };

  /* The rulers run between the screen margins, or between the paper's edges where
     the sheet is narrower than that. They meet at the title, `shift` px from the middle
     of the screen: leftwards it stops when the cm zero reaches the left end,
     rightwards when the inch ruler fills the whole length. Dragged leftwards, the
     left zero travels with the title until it reaches the paper's edge (or the
     screen's, where the paper runs beyond it) and snaps there. */
  function rulerLayout() {
    const { vw } = size();
    const { margin, gap } = vw < 600 ? RULER.narrow : RULER.wide;
    const half = view.ruler.titleWidth / 2;
    const paper = bounds().w;
    const edge = { left: view.cx - paper / 2, right: view.cx + paper / 2 };
    let left = Math.max(margin, edge.left);
    const pull = view.ruler.dragged ? Math.min(0, view.ruler.shift) : 0;
    if (pull < 0) {
      const stop = Math.max(0, edge.left);
      left = margin + pull - stop < RULER.snap ? stop : margin + pull;
    }
    const right = Math.min(vw - margin, edge.right);
    const at = clamp(vw / 2 + view.ruler.shift, left - gap - half, right + gap + half);
    view.ruler.shift = at - vw / 2;
    return {
      vw, edge, left, right, at,
      atEdge: { left: edge.left > margin || left < 8, right: edge.right < vw - margin },
      inchEnd: Math.min(right, at - half - gap),
      cmStart: at + half + gap,
    };
  }

  /* One ruler from x0 (its zero) to x1. `unit` is the screen length of one numbered
     unit at the present zoom, `parts` the number of divisions drawn in each, `count`
     what each unit is worth. Numbers that would hang over a paper edge (`atEdge`)
     are set just inside it. */
  function ruler(x0, x1, unit, parts, name, fraction, atEdge, end, count = 1) {
    if (x1 < x0) return '';
    const dpr = window.devicePixelRatio || 1;
    const snap = (x) => Math.round(x * dpr) / dpr;
    const { top, ticks } = RULER;
    let d = '';
    for (let i = 0; i * unit / parts <= x1 - x0 + 0.01; i++) {
      const h = i % parts === 0 ? ticks.whole
        : parts % 2 === 0 && i % (parts / 2) === 0 ? ticks.half : ticks.part;
      d += `M${Math.max(0, snap(x0 + (i * unit) / parts - 0.5))} ${top}h1v${h}h-1z`;
    }
    let out = `<path d="${d}"/><text x="${Math.max(0, x0 - 0.5) + (name === 'px' ? RULER.pxNudge : 0)}" y="${top - RULER.unitRise}">${name}</text>`;

    const type = parseFloat(getComputedStyle(stage).getPropertyValue('--type')) || 1;
    const every = [1, 2, 5, 10, 20, 50].find((n) => n * unit >= 22 * type) || 100;
    // Fractions appear as the zoom makes room for them: halves, quarters, eighths.
    const split = fraction ? [8, 4, 2].find((n) => unit / n >= 40) || 1 : 1;
    for (let i = 0; (i * unit) / split <= x1 - x0 + 0.01; i++) {
      const whole = i % split === 0;
      if (whole && (i / split) % every !== 0) continue;
      const x = x0 + (i * unit) / split;
      const anchor = atEdge.left && x - end.left < 8 ? 'start'
        : atEdge.right && end.right - x < 8 ? 'end' : 'middle';
      out += whole
        ? `<text x="${x}" y="${top + RULER.numberDrop}" text-anchor="${anchor}">${(i / split) * count}</text>`
        : `<text class="zoom-fraction" x="${x}" y="${top + RULER.fractionDrop}" text-anchor="${anchor}">${FRACTIONS[(i % split) / split]}</text>`;
    }
    return out;
  }

  /* Inches up to the title, centimetres beyond it. */
  function measuredRulers(layout) {
    const { left, right, atEdge, inchEnd, cmStart } = layout;
    // The sheet's drawn width stands for inMM millimetres of the original.
    const mm = (view.page.w * view.k) / view.sheet.inMM;
    const inch = mm * 25.4;
    const cm = mm * 10;
    const inchParts = [32, 16, 8, 4, 2].find((n) => inch / n >= (n === 32 ? 10 : RULER.minSpacing)) || 1;
    const cmParts = [10, 2].find((n) => cm / n >= RULER.minSpacing) || 1;
    return ruler(left, inchEnd, inch, inchParts, 'inch', true, atEdge, layout)
      + ruler(cmStart, right, cm, cmParts, 'cm', false, atEdge, layout);
  }

  /* A digital painting has no size on paper: the left ruler counts the pixels of the
     manifest's `width`, and words stand where the right ruler would be. */
  function pixelRuler(layout) {
    const { vw, edge, left, right, atEdge, inchEnd, cmStart } = layout;
    const px = (view.page.w * view.k) / view.sheet.width;    // screen length of one
    const step = [10, 20, 50, 100, 200, 500, 1000].find((n) => n * px >= 40) || 2000;
    const room = Math.max(0, Math.min(vw, edge.right) - cmStart);
    // Centred in the right ruler's place; short of room, it runs off the far end.
    return ruler(left, inchEnd, step * px, 10, 'px', false, atEdge, layout, step)
      + `<svg x="${cmStart}" width="${room}" height="${RULER.height}" style="overflow: hidden">`
      + `<text class="zoom-note" x="${(right - cmStart) / 2}" y="${RULER.noteBaseline}" `
      + 'text-anchor="middle">(digital painting)</text></svg>';
  }

  function drawRulers(t) {
    const r = view && view.ruler;
    if (!r || !r.el.isConnected) return;
    const protractor = measuring === 'protractor';
    r.el.hidden = protractor;
    view.protractor.el.hidden = !protractor;
    if (protractor) {
      // Screen length of one millimetre, or of one pixel for a digital painting, as the
      // rulers have it.
      const { inMM, width } = view.sheet;
      const scale = { name: inMM ? 'mm' : 'px', length: (view.page.w * view.k) / (inMM || width) };
      return view.protractor.Draw(t, { ...size(), title: view.caption, scale });
    }
    if (view.caption) view.caption.style.top = view.caption.style.bottom = '';
    const layout = rulerLayout();
    const { vw, edge, at } = layout;

    r.svg.setAttribute('width', vw);
    r.svg.innerHTML = view.sheet.inMM ? measuredRulers(layout) : pixelRuler(layout);
    // Too narrow a space to centre the words: start them at its near end instead.
    const note = r.svg.querySelector('.zoom-note');
    if (note) {
      note.setAttribute('x', Math.max(Number(note.getAttribute('x')), note.getComputedTextLength() / 2));
    }
    const about = drawAbout(r, layout);
    // The high-contrast strip: one piece under both rulers, their numbers, the title
    // and the description.
    const half = r.titleWidth / 2;
    const words = note ? Number(note.getAttribute('x')) + layout.cmStart + note.getComputedTextLength() / 2 : 0;
    const from = Math.max(0, Math.min(layout.left, at - half, about.left) - RULER.margin);
    const to = Math.min(vw, Math.max(layout.right, at + half, words, about.right) + RULER.margin);
    r.paper.style.height = `${r.el.offsetHeight - 4}px`;
    r.paper.style.left = `${from}px`;
    r.paper.style.width = `${Math.max(0, to - from)}px`;
    // Until dragged up or down, the rulers rest at the bottom of the screen.
    r.y = r.lift ?? 0;
    r.el.style.opacity = t;
    r.el.style.transform = `translateY(${r.y}px)`;
    if (view.caption) {
      view.caption.style.left = `${at}px`;
      view.caption.style.translate = `-50% ${r.y}px`;
      // Dragged past a paper edge, the title slides out of sight as it does off screen.
      const box = view.caption.offsetWidth;
      const cut = (px) => clamp(px, 0, box);
      view.caption.style.clipPath =
        `inset(0 ${cut(at + box / 2 - edge.right)}px 0 ${cut(edge.left - at + box / 2)}px)`;
    }
  }

  /* The description, centred under the title. It wraps to the sheet's width at fit, so
     it doesn't re-wrap on the way in. Returns where it shows, for the strip. */
  function drawAbout(r, { at, edge }) {
    const none = { left: at, right: at };
    if (!r.about.textContent) return none;
    r.about.style.setProperty('--sheet', `${Math.max(RULER.aboutMin, view.page.w * fitScale())}px`);
    r.about.style.left = `${at}px`;
    const box = r.about.offsetWidth;
    // The title sits above this row, however many lines it takes.
    view.overlay.style.setProperty('--about', `${r.el.offsetHeight - RULER.height}px`);
    // Slides out of sight past a paper edge, as the title does. Centred, it is never cut.
    const over = Math.max(0, (box - (edge.right - edge.left)) / 2);
    const cut = (px) => clamp(px, 0, box);
    const start = cut(edge.left - over - at + box / 2);
    const end = cut(at + box / 2 - edge.right - over);
    r.about.style.clipPath = `inset(0 ${end}px 0 ${start}px)`;
    return { left: at - box / 2 + start, right: at + box / 2 - end };
  }

  function makeRulers(text) {
    const el = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.className = 'zoom-ruler';
    el.setAttribute('aria-hidden', 'true');
    svg.setAttribute('height', RULER.height);
    const paper = document.createElement('div');   // "Tool Material" or high contrast
    paper.className = 'zoom-ruler-paper';
    const about = document.createElement('p');
    about.className = 'zoom-about';
    about.textContent = text;
    about.hidden = !text;
    el.append(paper, svg, about);
    // shift and lift: where they are dragged to (no lift: resting). y: where they are drawn.
    return { el, svg, paper, about, shift: 0, dragged: false, lift: null, y: 0, titleWidth: 0 };
  }

  /* Move by a drag: sideways moves the meeting point, up and down moves the lot. */
  function dragRulers(dx, dy) {
    if (measuring === 'protractor') {
      view.protractor.Move(dx, dy);
      return render();
    }
    const r = view.ruler;
    const { vh } = size();
    r.shift += dx;
    pan.rise += dy;
    if (Math.abs(pan.x - pan.startX) > ZOOM.slop) r.dragged = true;   // sideways, on purpose
    // A sideways drag with a slight wobble leaves them resting on the paper.
    if (r.lift !== null || Math.abs(pan.rise) > ZOOM.slop) {
      r.lift = clamp(r.lift === null ? r.y + pan.rise : r.lift + dy, r.el.offsetHeight - vh, 12);
    }
    render();
  }

  /* Tells the index which tool its toggle should bring out next. */
  function OfferTool(tool) {
    window.dispatchEvent(new CustomEvent('folio:offer-tool', { detail: tool }));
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
        if (view.slip) {                         // still arriving from its flight
          const left = Math.exp(-dt / ZOOM.slip);
          view.slip.x *= left;
          view.slip.y *= left;
          if (Math.hypot(view.slip.x, view.slip.y) < 0.5) view.slip = null;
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
      // The folio can't take over a tilt, so any turn must be all but gone.
      const early = view.early && lifted() < ZOOM.handover
        && Math.abs(view.angle * lifted()) < 0.5;
      if (view.exiting && (!view.zoom || early)) return finish();
      if (view.zoom || view.slide || view.glide || view.holding || view.slip) view.raf = requestAnimationFrame(step);
      else {
        Reveal();
        showLoupe();
      }
    };
    view.raf = requestAnimationFrame(step);
  }

  function halt() {
    cancelAnimationFrame(view.raf);
    view.raf = 0;
    view.zoom = view.slide = view.glide = view.slip = null;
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
      showLoupe();
      return;
    }
    view.zoom = { target: Math.log(k), v: view.zoom ? view.zoom.v : 0, anchor };
    animate();
  }

  const centre = () => ({ x: size().vw / 2, y: size().vh / 2 });

  /* ---------- Enter and leave ---------- */

  /* `kept` is what a visit brings from the last look: tool settings and rotation. */
  function enter(index, kept = null) {
    if (view || index === null) return false;
    const sheet = hooks.borrow(index);
    if (!sheet) return false;
    if (!kept) {
      measuring = 'ruler';
      DropHeld();
    }

    const overlay = document.createElement('div');
    const veil = document.createElement('div');
    const el = document.createElement('div');
    const preview = new Image();
    overlay.className = 'zoom';
    veil.className = 'zoom-veil';
    el.className = 'zoom-sheet';
    preview.alt = sheet.alt || sheet.title;
    preview.draggable = false;
    preview.src = sheet.preview;
    el.append(preview);
    overlay.append(veil, el);
    const caption = sheet.title ? document.createElement('div') : null;
    if (caption) {
      caption.className = 'zoom-title';
      caption.textContent = sheet.title;
      // Shows that a press here puts the title and rulers away.
      caption.insertAdjacentHTML('afterbegin', '<svg class="zoom-dismiss" viewBox="0 0 16 16" '
        + 'width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="7"/>'
        + '<path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/></svg>');
      overlay.append(caption);
    }

    const ruler = sheet.inMM === null ? null : makeRulers(sheet.alt || '');
    const protractor = ruler && window.CreateFolioProtractor(sheet.alt || '', reducedMotion,
      (by, pivot) => Turn(protractor, by, pivot));
    if (ruler) {
      overlay.insertBefore(ruler.el, caption);
      overlay.insertBefore(protractor.el, caption);
    }

    view = {
      index, sheet, overlay, veil, el, preview, caption, ruler, protractor,
      hold: 0, holding: false, slip: sheet.slip,
      free: false, aside: { x: 0, y: 0 },     // moved by hand; how far it is drawn aside
      turned: kept?.turned ?? false,          // by the protractor
      angle: kept?.angle ?? 0,                // in degrees clockwise
      keep: false,                            // leaving on a visit: the tools stay behind
      waiting: !!held,                        // arriving from one: held tools still showing
      page: sheet.place(), k: 1, cx: 0, cy: 0,
      raf: 0, zoom: null, slide: null, glide: null, exiting: false, loupe: null,
    };
    view.cx = view.page.cx;
    view.cy = view.page.cy;
    const tools = kept?.tools;
    if (ruler && tools) {
      const { shift, dragged, lift } = tools;
      Object.assign(ruler, { shift, dragged, lift });
      protractor.Restore(tools.protractor);
      if (tools.dismissed) {
        for (const part of [caption, ruler.el, protractor.el]) part?.classList.add('is-dismissed');
      }
    }
    if (view.waiting) for (const part of toolParts()) part.style.visibility = 'hidden';
    render();
    stage.dataset.closeSheet = index;    // for the index
    hooks.entering();          // before it arrives, so an index that is out can stay
    stage.append(overlay);
    stage.classList.add('is-close');
    if (ruler) {
      ruler.titleWidth = titleWidth();
      render();
    }
    sheet.hide(true);
    if (ruler) {
      const other = measuring === 'ruler' ? 'protractor' : 'ruler';
      OfferTool(tools?.dismissed ? measuring : other);
    }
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

  /* The real loupe may be smaller than assumed: ease back to its own limit. */
  function settleToCap() {
    if (!view.exiting && view.k > maxScale() * 1.001) zoomTo(maxScale(), centre());
  }

  function exit() {
    if (!view || view.exiting) return;
    if (view.keep) HoldTools();
    else {
      Reveal();
      DropHeld();
    }
    view.exiting = true;
    lastTap = null;
    if (reducedMotion.matches) {
      halt();
      const leaving = view;
      leaving.sheet.hide(false);                // back in place before the close look fades
      toggle.style.removeProperty('--lift');
      // Each part fades itself: fading the overlay would give it a layer, under the toggle.
      const [fade] = [...leaving.overlay.children]
        .map((part) => part.animate([{ opacity: 0 }], { duration: 300, fill: 'forwards' }));
      fade.onfinish = () => {
        if (view !== leaving) return;
        finish();
      };
      return;
    }
    zoomTo(1, centre());
  }

  function finish() {
    halt();
    const { sheet, overlay, loupe, after, level, page, k, cx, cy } = view;
    if (loupe) { loupe.img.removeAttribute('src'); }   // keep only one loupe in memory
    sheet.hide(false);
    if (k > 1.001) sheet.ease(k, cx - page.cx, cy - page.cy);   // it finishes settling in the folio
    overlay.remove();
    stage.classList.remove('is-close');
    toggle.style.removeProperty('--lift');
    view = null;
    pan = null;
    hooks.closed();
    hooks.announce();
    if (after) after(level);
  }

  /* For the index's info mode: bring a sheet to fit, as the first "+" does. */
  function OpenCloseView(index) {
    if (!view) {
      if (!enter(index)) return false;
      zoomTo(fitScale(), centre());
    } else if (view.exiting && interruptible()) {
      view.exiting = false;
      zoomTo(fitScale(), centre());
    }
    return true;
  }

  /* How deep the look is: how far lifted towards fit, and how far beyond it. */
  function depth() {
    const fit = fitScale();
    return { part: clamp((view.k - 1) / (fit - 1), 0, 1), over: Math.max(1, view.k / fit) };
  }

  /* Look at another sheet as closely as the last one. */
  function ReturnCloseView(index, level) {
    const { part, over } = level;
    if (!enter(index, level)) return DropHeld();
    const fit = fitScale();
    const short = part < 0.999;
    const k = short ? 1 + (fit - 1) * part : Math.min(fit * over, maxScale());
    view.hold = short ? k : 0;
    zoomTo(k, centre());
    if (!view.raf) Reveal();                    // reduced motion: already there
  }

  /* Go back to the folio, then carry on. `early` carries on before it has quite landed. */
  /* `keep`: a visit, so the tools, their settings and the rotation go with it. */
  function LeaveCloseView(after, early = false, keep = false) {
    if (!view) return after();
    view.level ||= depth();
    if (keep) {
      const { ruler, protractor, angle, turned } = view;
      view.keep = true;
      Object.assign(view.level, {
        angle,
        turned,
        tools: ruler && {
          shift: ruler.shift,
          dragged: ruler.dragged,
          lift: ruler.lift,
          protractor: protractor.Save(),
          dismissed: ruler.el.classList.contains('is-dismissed'),
        },
      });
    }
    view.after = after;
    view.early = early;
    exit();
  }

  /* ---------- Steps (keys and mouse wheel) ---------- */

  // A view that is leaving for another sheet can't be caught again.
  const interruptible = () => !view.after && !(view.exiting && reducedMotion.matches);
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
    Reveal();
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

    if (Math.abs(event.deltaX * unit) > Math.abs(dy)) return ScrollDial(event, event.deltaX * unit);
    if (Math.abs(dy) < 1) return;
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

  /* A sideways trackpad swipe over the protractor's dial turns it, as a drag does. */
  const swipe = { travel: 0, timer: 0, dial: null };
  function ScrollDial(event, dx) {
    if (!view || measuring !== 'protractor' || !view.protractor?.dial.contains(event.target)) return;
    if (swipe.dial !== view.protractor) {
      swipe.dial = view.protractor;
      swipe.travel = 0;
      swipe.dial.TurnStart();
    }
    swipe.travel -= dx;
    swipe.dial.TurnBy(swipe.travel);
    clearTimeout(swipe.timer);
    swipe.timer = setTimeout(() => {
      swipe.dial.TurnEnd();
      swipe.dial = null;
    }, ZOOM.idle);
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
    Reveal();
    const onTitle = !!view.caption && view.caption.contains(p.target);
    // A drag that starts on the rulers or their title moves them, not the artwork.
    const onRuler = !moved && !!view.ruler && !view.ruler.el.classList.contains('is-dismissed')
      && (onTitle || view.ruler.el.contains(p.target) || view.protractor.el.contains(p.target));
    // Above the title, the protractor turns if dragged sideways, and moves if dragged up or down.
    const onDial = onRuler && measuring === 'protractor' && view.protractor.dial.contains(p.target);
    pan = {
      id, moved, onTitle, onRuler, onDial, x: p.x, y: p.y, startX: p.x, startY: p.y, startT: now, rise: 0,
      onSheet: view.el.contains(p.target), trail: [{ t: now, x: p.x, y: p.y }],
    };
    if (!onRuler) halt();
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
      if (pan?.onDial) view.protractor.TurnEnd();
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
    if (pan.onDial) {
      if (!pan.moved) {                          // which way is it heading?
        const across = Math.abs(p.x - pan.startX);
        const down = Math.abs(p.y - pan.startY);
        // Less than the usual slop: a single degree is a few px.
        if (Math.hypot(across, down) < ZOOM.dialLock) return;
        if (down > across) pan.onDial = false;   // carries on as a move
        else {
          pan.moved = true;
          view.protractor.TurnStart();
        }
      }
      if (pan.onDial) return view.protractor.TurnBy(p.x - pan.startX);
    }
    if (Math.hypot(p.x - pan.startX, p.y - pan.startY) > ZOOM.slop) {
      pan.moved = true;
      view.overlay.classList.add('is-panning');
    }
    if (!pan.moved) return;
    if (pan.onRuler) return dragRulers(dx, dy);
    view.free = true;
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
    if (done.onDial) view.protractor.TurnEnd();
    if (done.onRuler && done.moved) return showLoupe();   // stays where it is let go
    if (flickTurn(event, done)) return;

    if (event.type === 'pointerup' && !done.moved && !spent && event.timeStamp - done.startT < 400) {
      if (done.onTitle) {                        // hidden until the next close look
        view.caption.classList.add('is-dismissed');
        if (view.ruler) {
          view.ruler.el.classList.add('is-dismissed');
          view.protractor.el.classList.add('is-dismissed');
          OfferTool(measuring);                  // the toggle's next press brings it back
        }
        lastTap = null;
        return showLoupe();
      }
      return done.onRuler ? showLoupe() : tap(event, done.onSheet);
    }
    const first = done.trail.find((s) => event.timeStamp - s.t < 90);
    const last = done.trail[done.trail.length - 1];
    if (done.moved && first && last.t > first.t && !reducedMotion.matches) {
      const per = 1000 / (last.t - first.t);
      view.glide = { x: (last.x - first.x) * per, y: (last.y - first.y) * per };
      animate();
    } else showLoupe();
  }

  /* A quick sideways flick on a sheet no wider than the screen has nothing to pan:
     it goes back to the folio and turns instead. Left is forward, as in the folio. */
  function flickTurn(event, done) {
    if (event.type !== 'pointerup' || spent || done.onRuler) return false;
    if (bounds().w > size().vw + 1) return false;
    const dx = event.clientX - done.startX;
    const dy = event.clientY - done.startY;
    if (event.timeStamp - done.startT > ZOOM.flickMs
      || Math.abs(dx) < ZOOM.flickPx
      || Math.abs(dx) < Math.abs(dy) * 1.5) return false;
    const turn = hooks.turnFrom(view.index, dx < 0 ? 1 : -1);
    if (!turn) return false;
    LeaveCloseView(turn, true);                  // turn while it is still settling
    return true;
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
    if (event.key === 'Tab' && stage.querySelector('.drawer.is-open')) return;   // reach the index
    if (/^F\d+$/.test(event.key)) return;        // leave reload and dev tools alone
    event.preventDefault();
    event.stopPropagation();
    // Tab goes round the artwork, the accessibility toggle and the index tab, nowhere behind.
    if (event.key === 'Tab') {
      const stops = [stage, toggle, stage.querySelector('.drawer-tab')].filter(Boolean);
      const next = stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      return stops[(next + stops.length) % stops.length].focus();
    }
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
    view.free = true;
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
    if (view.ruler) {
      view.ruler.titleWidth = titleWidth();
      if (view.ruler.lift !== null) {
        view.ruler.lift = clamp(view.ruler.lift, view.ruler.el.offsetHeight - size().vh, 12);
      }
    }
    const held = view.hold && view.hold < fitScale();
    view.k = clamp(before, held ? 1.001 : fitScale(), maxScale());
    view.hold = held ? view.k : 0;
    constrain();
    render();
  }

  function onInterrupted() {
    if (pan?.onDial) view?.protractor.TurnEnd();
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
  window.addEventListener('folio:settings', () => {
    if (!view) return;
    if (view.ruler) view.ruler.titleWidth = titleWidth();    // the type may have grown
    render();
  });
  /* The index's toggle. Asking for a tool also brings back one that was put away. */
  window.addEventListener('folio:tool', (event) => {
    measuring = event.detail;
    if (!view) return;
    for (const part of [view.caption, view.ruler?.el, view.protractor?.el]) part?.classList.remove('is-dismissed');
    render();
  });
  stage.addEventListener('wheel', onWheel, { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, onGesture, { passive: false });
  }

  return { OpenCloseView, LeaveCloseView, ReturnCloseView };
};
