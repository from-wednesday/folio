/* Index drawer: a sheet of tracing paper, folded away to the right edge until called.
   folio.js creates it. It is not one of the sheets and takes no part in the piles.
   Left-handed, it folds to the left edge. Positions are still worked out as though it
   were on the right, and mirrored only where they reach the screen. */
window.createFolioDrawer = (hooks) => {
  'use strict';

  const DRAWER = {
    tab: 38,                // px from the tip of the tab to the paper
    overhang: 18,           // px of the open tab that hangs off the left edge on phones
    iconShift: 11,          // px the icon moves towards the paper to stay on screen there
    arc: 62,                // radius of the tab's end, about the same centre as the icon's lines
    tabHeight: 56,
    corner: 6,
    tabCorner: 8,           // where that arc turns into the flat top and bottom
    fillet: 6,              // the small curve where tab meets paper; out of sight when folded
    edge: 32,               // open: paper to window edge where there is no credit line to measure
    height: 0.88,           // of the window; a full portrait sheet is 0.92
    creditGap: 40,          // from the centre to each half of the credit line, as folio.css
    lockDistance: 7,
    commitPx: 40,           // a drag this long always moves it on by at least one place
    coast: 0.18,            // seconds of travel a release carries on for, to pick the place
    flickPx: 12,
    flickMs: 300,
    spring: { stiffness: 170, damping: 24 },
    arrival: { stiffness: 110, damping: 12.6 }, // lower damping, more overshoot
    arriveFrom: 260,        // px beyond the folded place it sets out from; it overshoots by about a tenth
    clearance: 24,          // kept between the cover and the arriving tab
  };

  const { stage } = hooks;
  const { reducedMotion } = window.folioA11y;
  const collapsed = window.matchMedia('(max-width: 600px), (max-height: 400px)');   // as folio.css
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const SVG = 'http://www.w3.org/2000/svg';

  /* One shadow under the whole sheet, which bows a little: it touches at the middle of
     the top and bottom edges, and the shadow drifts and softens towards the sides. */
  const SHADOW = {
    drop: 32,               // beyond the top and bottom edges at the corners
    spread: 21,             // beyond the sides, before blurring
  };

  /* Lifted at the sides, the paper blurs more there than down the middle. */
  const EDGE = {
    blur: 9.5,              // px, at the two sides
    reach: 0.5,             // how far in from each side it fades away, as a share of the sheet
  };

  /* Five equal lines on an arc, all pointing at one centre off to the right. */
  const icon = [-16, -8, 0, 8, 16].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const at = (r) => `${(54.5 - r * Math.cos(a)).toFixed(2)} ${(16 + r * Math.sin(a)).toFixed(2)}`;
    return `M${at(53)}L${at(41)}`;
  }).join('');

  const el = document.createElement('div');
  el.className = 'drawer is-away';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Index');
  el.innerHTML = `
    <svg class="drawer-shadow" aria-hidden="true">
      <defs>
        <!-- Middle and sides are blurred by different amounts, so it softens outwards. -->
        <linearGradient id="drawer-outer">
          <stop offset="0" stop-opacity=".23"/><stop offset=".2" stop-opacity=".175"/>
          <stop offset=".5" stop-opacity="0"/>
          <stop offset=".8" stop-opacity=".175"/><stop offset="1" stop-opacity=".23"/>
        </linearGradient>
        <linearGradient id="drawer-inner">
          <stop offset="0" stop-opacity="0"/><stop offset=".2" stop-opacity=".05"/>
          <stop offset=".5" stop-opacity=".06"/>
          <stop offset=".8" stop-opacity=".05"/><stop offset="1" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="drawer-touch">
          <stop offset="0" stop-opacity="0"/><stop offset=".5" stop-opacity=".09"/><stop offset="1" stop-opacity="0"/>
        </linearGradient>
        <filter id="drawer-wide" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="21"/></filter>
        <filter id="drawer-soft" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="5.5"/></filter>
        <filter id="drawer-tight" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation=".4"/></filter>
      </defs>
      <path class="drawer-ends" filter="url(#drawer-wide)" fill="url(#drawer-outer)"/>
      <path class="drawer-lift" filter="url(#drawer-soft)" fill="url(#drawer-inner)"/>
      <path class="drawer-contact" filter="url(#drawer-tight)" fill="url(#drawer-touch)"/>
    </svg>
    <div class="drawer-sides"></div>
    <div class="drawer-paper"></div>
    <svg class="drawer-edge" aria-hidden="true">
      <defs>
        <linearGradient id="drawer-light" x1="0" y1="0" x2=".25" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".68"/>
          <stop offset=".5" stop-color="#fff" stop-opacity=".23"/>
          <stop offset=".85" stop-color="#2a2016" stop-opacity=".06"/>
          <stop offset="1" stop-color="#2a2016" stop-opacity=".32"/>
        </linearGradient>
        <clipPath id="drawer-inside"><path/></clipPath>
      </defs>
      <path fill="none" stroke="url(#drawer-light)" stroke-width="2" clip-path="url(#drawer-inside)"/>
    </svg>
    <p class="drawer-credit"><span></span></p>
    <button type="button" class="drawer-tab" aria-label="Index" aria-expanded="false">
      <svg xmlns="${SVG}" viewBox="0 0 16 32" width="16" height="32" aria-hidden="true"><path d="${icon}"/></svg>
    </button>`;

  const paper = el.querySelector('.drawer-paper');
  const sides = el.querySelector('.drawer-sides');
  const tab = el.querySelector('.drawer-tab');
  const tabIcon = tab.firstElementChild;
  const shadow = el.querySelector('.drawer-shadow');
  const credit = el.querySelector('.drawer-credit');
  const creditText = credit.firstElementChild;
   // WebKit (Safari, and every iOS browser) lags when moving the blurred shadow.
  el.classList.toggle('is-webkit', navigator.vendor === 'Apple Computer, Inc.');
  const rotary = window.createFolioRotary({
    titles: hooks.titles,
    prices: hooks.prices,
    digital: hooks.digital,
    say: hooks.say,
    share: hooks.share,
    warm: hooks.warm,
    info: () => hooks.OpenCloseView(hooks.current()),
    go(index) {                  // put the index away, then turn to the sheet
      settle(0);
      stage.focus({ preventScroll: true });
      hooks.LeaveCloseView(() => hooks.go(index));
    },
    visit(index, landed) {        // the same journey, with the index left out
      visiting = true;
      hooks.LeaveCloseView((level) => {
        visiting = false;
        const back = level && (() => hooks.ReturnCloseView(index, level));
        // The close look may have been on the left sheet, with this one already showing.
        if (index === hooks.current()) {
          landed();
          if (back) back();
          return;
        }
        hooks.go(index, landed, {
          pause: level ? 0 : undefined,                    // nothing is folding away
          arrived: back,
        });
      }, true, true);            // carry on early, and keep the tools
    },
  });
  el.querySelector('.drawer-edge').before(rotary.el, ...rotary.notes, rotary.actions, rotary.tool);  // the lit edge passes over
  rotary.el.inert = rotary.actions.inert = rotary.tool.inert = true;
  stage.append(el);

  /* It rests in one of three places. Half out shows the list, with the buttons just
     off screen; only a drag leads there. */
  const FOLDED = 0;
  const HALF = 1;
  const OPEN = 2;

  let p = 0;                // 0 folded, 1 open
  let target = FOLDED;      // the place it is at, or heading for
  let halfway = 0.5;        // p when half out
  let velocity = 0;
  let raf = 0;
  let drag = null;
  let swallow = false;      // the click that follows a press we have already used
  let available = false;
  let intro = false;        // on screen early, while the cover is still opening
  let arriving = false;     // not yet at the far end of its overshoot
  let infoMode = false;     // over the close look: the same three places
  let closeSheet = -1;      // the sheet in the close look
  let visiting = false;     // leaving the close look for another sheet
  let folioScroll = null;   // where the pointer was for a scroll that began on the folio
  let foldedX = 0;
  let openX = 0;
  let left = false;         // left-handed
  let viewWidth = 0;
  let span = 0;             // the drawer's own width, tab and paper

  const leftHanded = () => document.documentElement.classList.contains('is-left');
  const largeType = () => document.documentElement.classList.contains('is-large');
  let large = false;        // the type it was last measured with

  /* ---------- Geometry ---------- */

  /* Up the left side, round the tab: from below it to above it. dx moves the whole curve. */
  function tabCurve(top, dx = 0) {
    const { tab: t, tabHeight: th, arc: R, tabCorner: c, fillet: f } = DRAWER;
    const bottom = top + th;
    // Where the arc meets the rounded corners, measured from the arc's own centre.
    const a = Math.asin((th / 2 - c) / (R - c));
    const mid = top + th / 2;
    const tipX = +(R - R * Math.cos(a) + dx).toFixed(2);
    const tipY = R * Math.sin(a);
    const turnX = +(R - (R - c) * Math.cos(a) + dx).toFixed(2);   // where the flat sides begin
    const upper = +(mid - tipY).toFixed(2);
    const lower = +(mid + tipY).toFixed(2);
    return `V${bottom + f}A${f} ${f} 0 0 0 ${t + dx - f} ${bottom}`
      + `H${turnX}A${c} ${c} 0 0 1 ${tipX} ${lower}A${R} ${R} 0 0 1 ${tipX} ${upper}`
      + `A${c} ${c} 0 0 1 ${turnX} ${top}`
      + `H${t + dx - f}A${f} ${f} 0 0 0 ${t + dx} ${top - f}`;
  }

  function outline(w, h, top) {
    const { tab: t, corner: r } = DRAWER;
    return `M${t + r} 0H${t + w - r}A${r} ${r} 0 0 1 ${t + w} ${r}V${h - r}A${r} ${r} 0 0 1 ${t + w - r} ${h}`
      + `H${t + r}A${r} ${r} 0 0 1 ${t} ${h - r}${tabCurve(top)}V${r}A${r} ${r} 0 0 1 ${t + r} 0Z`;
  }

  /* A path of absolute M, L, H, V, Q, A and Z commands, flipped within `width`. */
  function mirror(d, width) {
    const flip = (x) => +(width - x).toFixed(2);
    return d.replace(/([MLHQA])([^A-Z]*)/g, (all, command, rest) => {
      const n = rest.trim().split(/[\s,]+/).map(Number);
      if (command === 'A') {
        n[4] = 1 - n[4];                          // the sweep turns the other way
        n[5] = flip(n[5]);
      } else for (let i = 0; i < n.length; i += 2) n[i] = flip(n[i]);
      return command + n.join(' ');
    });
  }

  function measure() {
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const { tab: t, tabHeight: th, fillet } = DRAWER;
    left = leftHanded();
    large = largeType();
    // Open, the paper has only just cleared the credit line, and leaves it the same
    // room on this side as it has on the other. This right edge holds at any width.
    const line = document.querySelector('.colophon-open').getBoundingClientRect();
    const edge = line.width ? Math.round(2 * (vw - line.right) + line.width) : DRAWER.edge;
    // The widest that leaves the tab on screen. Flush, the right corners may go off it.
    const flush = stage.classList.contains('is-narrow');
    // On phones the tab hangs off the screen, and the list takes all the width that frees.
    const phone = flush && vw <= 600;
    // Not on the left, where the tab has to stay clear of the browser's "back" swipe.
    const overhang = phone && !left ? DRAWER.overhang : 0;
    const room = flush ? vw - t + DRAWER.corner + overhang : vw - edge - (t - fillet);
    const list = rotary.fit(room - (flush ? DRAWER.corner : 0), phone);
    const w = Math.ceil(list.width) + (flush ? DRAWER.corner : 0);
    const h = Math.round(vh * DRAWER.height);
    const y = Math.round((vh - h) / 2);

    creditText.textContent = document.querySelector('.colophon-open').textContent
      .replace(/\s+/g, ' ').trim()
      .replace('–', '\u2060–\u2060');     // the years never break apart

    // The tab sits at the middle of the window, with half the credit line either side.
    // It moves onto the paper only when the margin has gone or can't hold it.
    const half = Math.max(...[...document.querySelector('.colophon-open').children]
      .map((part) => part.offsetHeight));
    const moved = collapsed.matches || half + DRAWER.creditGap + 8 > vh / 2;
    const top = Math.round((vh - th) / 2) - y;
    stage.classList.toggle('is-credit-moved', moved);
    credit.classList.toggle('is-shown', moved);

    el.style.top = `${y}px`;
    viewWidth = vw;
    span = t + w;
    el.style.width = `${span}px`;
    el.style.height = `${h}px`;
    tab.style.top = `${top}px`;
    tab.style.left = left ? `${w}px` : '';
    const d = left ? mirror(outline(w, h, top), span) : outline(w, h, top);
    for (const path of el.querySelectorAll('.drawer-edge path')) path.setAttribute('d', d);
    drawShadow(w, h, top);
    paper.style.clipPath = `path('${d}')`;
    drawSides(d, w, h);

    foldedX = vw - (t - fillet);                // the fillet starts just off the screen
    openX = flush
      ? vw - w - t + DRAWER.corner      // flush, with the right-hand corners off screen
      : vw - edge - w - t;
    halfway = (foldedX - (vw - t - list.bar)) / (foldedX - openX);

    // The list fills the paper to its edges.
    rotary.layout({
      flip: left,
      left: left ? 0 : t,
      width: w,
      height: h,
      credit: moved ? credit.offsetTop + credit.offsetHeight : 0,   // titles fade behind it
      cx: list.cx,                                // where the level line ends
      bar: list.bar,                              // where the button bar starts
      cy: top + th / 2,                           // level with the tab's middle line
      clear: vw - (openX + t + list.cx),          // from there to the window's right edge
    });
  }

  /* The stronger blur is one layer, faded away towards the middle. Its mask is the
     paper's own outline filled with that fade, so one mask both shapes and fades it:
     Chrome loses the fade if the layer also has a clip-path. The tab is all side. */
  function drawSides(d, w, h) {
    const { tab: t } = DRAWER;
    const width = t + w;
    const at = (x) => (x / width).toFixed(4);
    const svg = `<svg xmlns="${SVG}" width="${width}" height="${h}">`
      + `<linearGradient id="f" gradientUnits="userSpaceOnUse" x1="${left ? width : 0}" x2="${left ? 0 : width}">`
      + `<stop offset="${at(t)}"/><stop offset="${at(t + w * EDGE.reach)}" stop-opacity="0"/>`
      + `<stop offset="${at(width - w * EDGE.reach)}" stop-opacity="0"/><stop offset="1"/>`
      + `</linearGradient><path d="${d}" fill="url(#f)"/></svg>`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    const blur = `blur(${EDGE.blur}px)`;
    sides.style.webkitMaskImage = mask;
    sides.style.maskImage = mask;
    sides.style.webkitBackdropFilter = blur;
    sides.style.backdropFilter = blur;
  }

  function drawShadow(w, h, top) {
    const { drop, spread } = SHADOW;
    const x0 = DRAWER.tab - spread;
    const x1 = DRAWER.tab + w + spread;
    const mid = (x0 + x1) / 2;
    // Each curve's control point sits as far inside the edge as its ends sit outside.
    const sheet = `M${x0} ${-drop}Q${mid} ${drop} ${x1} ${-drop}V${h + drop}Q${mid} ${h - drop} ${x0} ${h + drop}${tabCurve(top, -spread)}Z`;
    const placed = (d) => (left ? mirror(d, DRAWER.tab + w) : d);
    for (const path of el.querySelectorAll('.drawer-ends, .drawer-lift')) path.setAttribute('d', placed(sheet));
    // The shading is placed by the sheet's two sides, so the tab doesn't shift it.
    for (const gradient of el.querySelectorAll('.drawer-shadow linearGradient')) {
      const [from, to] = left ? [DRAWER.tab + w - x0, DRAWER.tab + w - x1] : [x0, x1];
      for (const [name, value] of [['gradientUnits', 'userSpaceOnUse'], ['x1', from], ['x2', to], ['y1', 0], ['y2', 0]]) {
        gradient.setAttribute(name, value);
      }
    }
    // A little firmer where it touches.
    el.querySelector('.drawer-contact').setAttribute('d',
      placed(`M${x0 + 10} 2H${x1 - 10}Q${mid} -5 ${x0 + 10} 2ZM${x0 + 10} ${h - 2}H${x1 - 10}Q${mid} ${h + 5} ${x0 + 10} ${h - 2}Z`));
    for (const filter of el.querySelectorAll('.drawer-shadow filter')) {
      for (const [name, value] of [['x', -60], ['y', -60], ['width', DRAWER.tab + w + 120], ['height', h + 120]]) {
        filter.setAttribute(name, value);
      }
    }
  }

  function render() {
    const x = foldedX + (openX - foldedX) * p;
    el.style.transform = `translateX(${left ? viewWidth - x - span : x}px)`;
    // Only where the tab hangs off: the icon eases inwards between half out and open.
    const inwards = openX < 0 ? clamp((p - halfway) / (1 - halfway), 0, 1) : 0;
    tabIcon.style.translate = `${inwards * DRAWER.iconShift}px`;
    shadow.style.opacity = clamp(p * 4, 0, 1);     // nothing to cast while folded away
    // A credit line on the paper stays centred on as much of it as shows.
    const hidden = clamp((1 - p) / (1 - halfway), 0, 1) * (1 - halfway) * (foldedX - openX);
    credit.style.left = left ? `${Math.round(hidden)}px` : '';
    credit.style.right = left ? `${DRAWER.tab}px` : `${Math.round(hidden)}px`;
  }

  /* ---------- Motion ---------- */

  const isOpen = () => target !== FOLDED;
  const restingAt = (place) => [0, halfway, 1][place];

  /* The far end of the overshoot: the credit line may show. */
  function land() {
    if (!arriving) return;
    arriving = false;
    stage.classList.remove('is-index-arriving');
    stage.classList.add('is-index-landed');
  }

  function settle(to, v = 0, spring = DRAWER.spring) {
    const changed = (to !== FOLDED) !== isOpen();
    const arrival = spring === DRAWER.arrival;
    if (!arrival) land();                        // taken over part-way
    if (to !== FOLDED && p < 0.01 && !infoMode) rotary.sync(hooks.current());
    if (to === FOLDED) rotary.rest();
    target = to;
    velocity = v;
    cancelAnimationFrame(raf);
    el.classList.toggle('is-open', isOpen());
    // The buttons are off screen unless it is all the way out.
    rotary.el.inert = to === FOLDED;
    const active = document.activeElement;
    const inButtons = rotary.actions.contains(active) || rotary.tool === active;
    if (to === FOLDED && (inButtons || rotary.el === active)) stage.focus({ preventScroll: true });
    else if (to === HALF && inButtons) rotary.el.focus({ preventScroll: true });
    rotary.actions.inert = rotary.tool.inert = to !== OPEN;
    el.setAttribute('aria-modal', String(isOpen() && !infoMode));
    tab.setAttribute('aria-expanded', String(isOpen()));
    if (changed) hooks.say(isOpen() ? 'Index open' : 'Index closed');
    if (reducedMotion.matches) {
      p = restingAt(to);
      land();
      return render();
    }
    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      const { stiffness, damping } = spring;
      const goal = restingAt(target);
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        velocity += (-stiffness * (p - goal) - damping * velocity) * dt;
        p += velocity * dt;
        remaining -= dt;
      }
      const done = Math.abs(p - goal) < 0.001 && Math.abs(velocity) < 0.01;
      if (arrival && (done || (p >= goal && velocity <= 0))) land();
      if (done) p = goal;
      render();
      if (!done) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  /* The tab flies in, pokes out past its place and settles folded: seen, not opened. */
  function arrive() {
    if (intro) return;
    intro = true;
    refresh();
    if (!available) return;
    arriving = true;
    stage.classList.add('is-index-arriving');
    p = -DRAWER.arriveFrom / (foldedX - openX);
    render();
    settle(0, 0, DRAWER.arrival);
  }

  /* Until the folio has settled, presses and keys still belong to the cover. */
  const live = () => stage.classList.contains('is-folio-settled');

  /* On screen with the folio open, close look or not; early only when arriving. */
  function refresh() {
    const settled = live();
    if (settled || !stage.classList.contains('is-folio-open')) intro = false;
    const next = (settled || intro) && !stage.classList.contains('is-riffling');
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
      arriving = false;
      stage.classList.remove('is-index-arriving', 'is-index-landed');
    }
    el.classList.toggle('is-away', !available);
  }
  
  /* ---------- Info mode ---------- */

  /* The close look is arriving. An index that is out stays where it is, and the dial
     rolls back to the sheet being looked at; one folded away is set to it unseen. */
  function CloseViewEntering() {
    closeSheet = Number(stage.dataset.closeSheet);
    infoMode = true;
    stage.classList.add('is-info');
    el.setAttribute('aria-modal', 'false');
    if (isOpen()) rotary.recall(closeSheet);
    else rotary.sync(closeSheet);
    rotary.SetInfoContent(true);        // after the dial, as the words are the sheet's
  }

  function CloseViewLeft() {
    infoMode = false;
    stage.classList.remove('is-info');
    rotary.SetInfoContent(false);
    el.setAttribute('aria-modal', String(isOpen()));
    // After a look at the left sheet, the dial returns to the one showing.
    if (visiting || closeSheet === hooks.current()) return;
    if (isOpen()) rotary.recall(hooks.current());
    else rotary.forget();
  }

  /* ---------- Pointers ---------- */

  /* All of these listen first, on the window, so that while the drawer is out
     nothing reaches the sheets, the covers or the close look. */
  const claim = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  /* Controls inside the drawer keep their own pointers, keys and scrolling;
     they are only kept from the folio behind. */
  const inContent = (node) => node instanceof Element && !!node.closest('.drawer-content');

  /* The exposed folio still takes swipes and pinches while the index is out. */
  const SheetAt = (node) => (node instanceof Element ? node.closest('.sheet.is-interactive') : null);
  const OnCurrentPiece = (node) => Number(SheetAt(node)?.dataset.index) >= hooks.current();

  function onPointerDown(event) {
    swallow = false;
    folioScroll = null;
    const inside = el.contains(event.target);
    // Outside the index belongs to the close look, and so do the keys that follow.
    if (infoMode && !inside) return stage.focus({ preventScroll: true });
    if (!available || !live() || (!inside && !isOpen())) return;
    if (isOpen() && inContent(event.target)) return event.stopImmediatePropagation();
    // A press on a sheet goes through: folio.js tells a swipe from a tap. A second
    // finger goes through only on the current piece, for a pinch.
    if (!inside && event.button === 0 && !event.ctrlKey
      && (event.isPrimary ? SheetAt(event.target) : OnCurrentPiece(event.target))) return;
    claim(event);
    swallow = true;
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    if (!inside) return settle(0);
    cancelAnimationFrame(raf);
    if (p < 0.01 && !infoMode) rotary.sync(hooks.current());
    const list = rotary.contains(event.target) ? rotary.press(event.target) : null;
    if (list) rotary.el.focus({ preventScroll: true, focusVisible: false });
    (list ? rotary.el : event.target).setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      list,                     // a press on the list may turn it, or still fold the drawer
      axis: null,
      startY: event.clientY,
      onTab: tab.contains(event.target),
      from: target,
      startX: event.clientX,
      startP: p,
      startT: event.timeStamp,
      out: 0,                   // furthest travel each way, px
      in: 0,
      locked: false,
      samples: [{ t: event.timeStamp, p }],
    };
  }

  function onPointerMove(event) {
    if (folioScroll && Math.hypot(event.clientX - folioScroll.x, event.clientY - folioScroll.y)
      > DRAWER.lockDistance) folioScroll = null;
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX;
    if (drag.list && !drag.axis) {
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < DRAWER.lockDistance) return;
      drag.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
      if (drag.axis === 'y') {
        // Fully open, only a drag that starts left of the button bar turns the list.
        if (drag.from !== OPEN || rotary.turnsAt(drag.startX)) rotary.dragStart(event.clientY, event.timeStamp);
        else rotary.snap();       // the press may have stopped it between lines
      }
    }
    if (drag.axis === 'y') return rotary.dragMove(event.clientY, event.timeStamp);
    if (!drag.locked) {
      if (Math.abs(dx) < DRAWER.lockDistance) return;
      drag.locked = true;
      el.classList.add('is-dragging');
    }
    const inward = left ? -dx : dx;              // towards the edge it folds to
    let next = drag.startP - inward / (foldedX - openX);
    if (next > 1) next = 1 + Math.min((next - 1) * 0.12, 0.04);
    p = Math.max(0, next);
    drag.out = Math.max(drag.out, -inward);
    drag.in = Math.max(drag.in, inward);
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
    let again = false;          // the showing sheet's own title was pressed
    if (done.list) {
      if (done.axis === 'y') {
        rotary.release(event.timeStamp);
        return settle(done.from);
      }
      if (!done.axis && event.type === 'pointerup') again = rotary.tap(done.list);
      else rotary.snap();
    }
    if (event.type !== 'pointerup') return settle(done.from);
    // A tap: the tab pulls it right out or puts it away, the paper does nothing.
    if (!done.locked) {
      if (again && done.from === HALF) return settle(OPEN);
      return settle(done.onTab ? tapped(done.from) : done.from);
    }

    const recent = done.samples.filter((s) => event.timeStamp - s.t < 100);
    let v = 0;
    if (recent.length > 1) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      if (b.t > a.t) v = clamp(((b.p - a.p) / (b.t - a.t)) * 1000, -6, 6);
    }
    settle(landing(done, event, v), v);
  }

  /* Which of the three places a drag was meant for: the one nearest to where it was
     heading when let go, and never short of the next one along after a clear pull. */
  function landing(done, event, v) {
    const heading = p + v * DRAWER.coast;
    const places = [FOLDED, HALF, OPEN];
    const nearest = places.reduce((best, place) => (
      Math.abs(restingAt(place) - heading) < Math.abs(restingAt(best) - heading) ? place : best
    ));
    if (nearest !== done.from) return nearest;
    const pull = (done.startX - event.clientX) * (left ? -1 : 1);   // positive when drawing it out
    const peak = pull > 0 ? done.out : done.in;
    const travelled = Math.abs(pull);
    const pulledBack = peak - travelled > Math.max(30, peak * 0.4);
    const quick = event.timeStamp - done.startT < DRAWER.flickMs;
    if (pulledBack || travelled <= (quick ? DRAWER.flickPx : DRAWER.commitPx)) return done.from;
    return places[clamp(places.indexOf(done.from) + Math.sign(pull), 0, places.length - 1)];
  }

  const tapped = (from) => (from === OPEN ? FOLDED : OPEN);

  function onClick(event) {
    if (event.detail === 0) {                    // Enter or Space on the tab
      if (tab.contains(event.target)) {
        event.stopImmediatePropagation();
        settle(tapped(target));
      }
      return;
    }
    if (swallow) claim(event);
    swallow = false;
  }

  /* ---------- Keys, wheel and pinch ---------- */

  function onKeyDown(event) {
    if (!available || !live() || event.metaKey || event.ctrlKey || event.altKey || event.key === 'Tab') return;
    const onTab = event.target === tab && (event.key === 'Enter' || event.key === ' ');
    if (onTab) return event.stopImmediatePropagation();   // the button's own click follows
    const toggle = event.key === 'i' || event.key === 'I';
    if (!toggle && !isOpen()) return;
    if (infoMode && !toggle && !el.contains(event.target)) return;   // the close look's keys
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      claim(event);
      return rotary.step(event.key === 'ArrowUp' ? -1 : 1);
    }
    if (!toggle && event.key !== 'Escape' && inContent(event.target)) return event.stopImmediatePropagation();
    if (/^F\d+$/.test(event.key)) return;
    claim(event);
    folioScroll = null;
    if (event.target === rotary.el && (event.key === 'Enter' || event.key === ' ')) {
      if (!event.repeat && rotary.choose() && target === HALF) settle(OPEN);
      return;
    }
    if (event.repeat || stage.querySelector('.sheet.is-dragging')) return;
    if (toggle || event.key === 'Escape') {
      const opening = toggle && !isOpen();
      settle(opening ? OPEN : FOLDED);
      // Opened by key, the list is ready for Enter.
      (opening ? rotary.el : stage).focus({ preventScroll: true });
    }
  }

  /* The index can slide out under a resting pointer (from half out, as the close look
     arrives). A scroll that began on the folio stays with zoom.js until the pointer
     moves, so the list doesn't turn by accident. */
  function onZoomInput(event) {
    if (event.type === 'wheel') {
      if (folioScroll) return;
      if (isOpen() && !event.metaKey && !el.contains(event.target)
        && (infoMode || OnCurrentPiece(event.target))) {
        folioScroll = { x: event.clientX, y: event.clientY };
      }
    }
    if (infoMode && !el.contains(event.target)) return;
    if (isOpen() && !(event.type === 'wheel' && event.metaKey)) {
      if (OnCurrentPiece(event.target)) return;   // zoom.js takes it
      claim(event);
      // Anywhere on the sheet, its buttons included, a scroll turns the list.
      if (event.type === 'wheel' && el.contains(event.target)) rotary.wheel(event);
    }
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
    const { from, list } = drag;
    drag = null;
    if (list) rotary.snap();
    el.classList.remove('is-dragging');
    settle(from);
  });
  function reshape() {
    measure();
    if (!drag) p = restingAt(target);
    render();
  }
  window.addEventListener('resize', reshape);
  window.addEventListener('folio:settings', () => {
    if (leftHanded() === left && largeType() === large) return;   // some other switch
    cancelAnimationFrame(raf);                   // change at once, where it rests
    land();
    reshape();
  });

  new MutationObserver(refresh)
    .observe(stage, { attributes: true, attributeFilter: ['class'], childList: true });
  measure();
  render();
  refresh();

  return { arrive, reach: () => foldedX - DRAWER.arriveFrom / 10 - DRAWER.clearance, forget: rotary.forget,
    follow: (index) => (isOpen() ? rotary.follow(index) : rotary.forget()),
    unavailable: rotary.unavailable,
    IsOut: () => isOpen() && !infoMode,
    CloseIndex: () => settle(FOLDED),
    CloseViewEntering, CloseViewLeft,
  };
};
