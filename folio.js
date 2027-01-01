/* Folio v1. Vanilla JS, no dependencies, no telemetry. */
(() => {
  'use strict';

  const CONFIG = {
    manifestUrl: './folio.json',   // override with ?manifest=<url>
    window: 2,                     // sheets with images either side of the active one
    shadeSteps: 8,                 // depth at which a pile stops getting darker
    shadeMax: 0.16,                // darkness at that depth
    shadowDepth: 3,                // sheets per pile that cast a shadow
    pileDepth: 4,                  // always drawn per pile; deeper only if it sticks out
    pageRatio: 1.2,                // page width / height, suits both orientations
    closedScale: 0.78,
    sheetInset: 0.92,              // largest share of a page a sheet may fill
    lockDistance: 7,               // px before a drag direction is committed
    commitPx: 40,                  // a drag this long turns the sheet, however slow
    flickPx: 12,                   // a quick gesture only needs this much
    flickMs: 300,                  // "quick" means released within this time
    gutter: 0.03,                  // right margin, as a share of a page (tape width)
    liftDegrees: 26,
    tiltDegrees: 45,               // the most a closed folio gives when pulled the wrong way
    breakaway: 0.92,               // of the cover's width: pull this far and it turns over
    iconSize: 32,                  // px, the accessibility icon
    iconInset: 18,                 // px from the screen's top and side, at least
    iconGap: 8,                    // px of kraft kept between the icon and a board edge or tape
    iconTopMax: 36,                // px: the top matches the side no further than this
    thickness: 0.04,               // of a page's width: the depth shown by the spine in a turn
    fanDegrees: 16,                // how far the covers part when a turn leads with the open side
    fanLeaves: 11,
    liftPerspective: 1900,        // px; smaller is more dramatic
    openDuration: 950,             // ms
    slamDuration: 490,             // ms for the rest of a turn, once a drag breaks away
    linkPause: 450,                // ms the closed cover is shown before a ?sheet= link opens it
    linkWaitMax: 3000,             // ms: the longest it waits there for the images it will show
    linkBeat: 110,                 // ms between the cover landing and the first sheet leaving
    goPause: 70,                   // ms after "go" before the first sheet leaves, as the index folds
    landing: 0.3,                  // share of the last turn still to go when it counts as landing
    arrive: 0.1,                   // share still to go when the close look may return
    riffleStep: 130,               // ms between sheets leaving, on average
    spring: { stiffness: 170, damping: 24 },
  };

  const $ = (id) => document.getElementById(id);
  const dom = {
    stage: $('stage'), folio: $('folio'), sheets: $('sheets'), cover: $('cover'),
    back: $('back'), backLayer: $('back-layer'), moreLink: $('more-link'),
    logotype: $('logotype'), notice: $('notice'), announcer: $('announcer'),
  };
  const { reducedMotion } = window.folioA11y;
  const pageTitle = document.title;   // index.html's own, for when no work is showing
  let drawer = null;           // set in init
  // The cloth spine's side face, seen only while a closed folio turns spine first.
  const spine = document.createElement('div');
  spine.className = 'folio-spine';
  spine.setAttribute('aria-hidden', 'true');
  spine.hidden = true;
  dom.folio.after(spine);
  let closeLook = null;        // zoom.js, set in init

  const state = {
    title: '',
    works: [],
    index: 0,            // top of the right stack (0 to works.length); lower indexes are on the left
    side: 'front',       // which cover faces up when closed
    folded: 0,           // 1 = back cover shut over to the left
    phase: 'closed',     // closed | opening | open | closing
    openness: 0,         // 0 = closed, 1 = open
    mounted: new Map(),  // index -> { el, shadow, w, h, offset }
    motion: new Map(),   // index -> { p, v, dir, tilt, raf }  (p: 0 right, 1 left)
    failed: new Set(),   // previews that could not be fetched, by index
    fetched: new Set(),  // previews that have arrived at least once
    drag: null,
    coverDrag: null,
    swing: null,         // { key, to } while a cover is moving on its own
    swallowClick: false, // set briefly after a cover drag
    turning: false,      // whole folio being flipped over
    coverRaf: 0,
    closeTimer: 0,
    sequence: null,      // set while a ?sheet= link is being played out
    introDue: false,     // closed with the front up: the next opening brings in the index
    shown: 0,            // the current sheet, as the index last heard it
    metrics: null,
  };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const restingP = (i) => (i < state.index ? 1 : 0);
  // A linked opening leaves the middle of the folio out until it has gone past.
  const skipped = (i) => !!state.sequence && i >= state.sequence.from && i < state.sequence.to;
  /* How many sheets of the range [lo, hi) are being left out. */
  const skippedIn = (lo, hi) => (state.sequence
    ? Math.max(0, Math.min(hi, state.sequence.to) - Math.max(lo, state.sequence.from))
    : 0);

  /* ---------- Manifest ---------- */

  async function loadFolioManifest(url) {
    const target = url
      || new URLSearchParams(location.search).get('manifest')
      || CONFIG.manifestUrl;
    const response = await fetch(target);
    if (!response.ok) throw new Error(`Manifest request failed: ${response.status}`);
    const data = await response.json();

    const list = data.works;
    if (!Array.isArray(list) || list.length === 0) throw new Error('Manifest has no works');

    const works = list
      .map((raw, i) => ({
        sheet: Number.isInteger(raw.sheet) ? raw.sheet : i + 1,
        title: String(raw.title || ''),
        alt: String(raw.alt || '').trim(),     // describes the artwork
        // Price of the original in whole Australian dollars. 0: no longer available.
        original: raw.original >= 0 ? Math.round(raw.original) : null,
        width: raw.width > 0 ? raw.width : 1131,
        height: raw.height > 0 ? raw.height : 1600,
        // Real width of the drawing, for the rulers. 0 marks a digital painting.
        inMM: raw.inMM > 0 || raw.inMM === 0 ? raw.inMM : null,
        previewSource: raw.previewSource || null,
        loupeSource: raw.loupeSource || null,   // v2: fetch on demand only
        specularMask: raw.specularMask || null,
      }))
      .sort((a, b) => a.sheet - b.sheet);

    return {
      title: String((data.folio && data.folio.title) || ''),
      updated: String((data.folio && data.folio.updated) || ''),
      works,
    };
  }

  /* ---------- Geometry ---------- */

  function measure() {
    const vw = dom.stage.clientWidth;
    const vh = dom.stage.clientHeight;
    const H = vh;
    const W = Math.round(Math.min(vw * 0.88, H * CONFIG.pageRatio));
    // Narrow: right page keeps a gutter and the left page runs off screen.
    // Wide: once both margins would match, the whole folio stays centred.
    const spineX = Math.min(vw - W * (1 + CONFIG.gutter), vw / 2);
    // Only a sliver of the left page shows. drawer.js reads this.
    dom.stage.classList.toggle('is-narrow', spineX < vw * 0.2);
    state.metrics = { vw, vh, W, H, spineX };
    dom.folio.style.width = `${W}px`;
    dom.folio.style.height = `${H}px`;
    placeToggle();
  }

  /* The accessibility icon always lands on board or paper, never desk or tape: top left if the
     kraft left of the tape has room for it, otherwise top right. */
  const leftHanded = () => document.documentElement.classList.contains('is-left');

  function placeToggle() {
    const { vw, W, spineX } = state.metrics;
    const { iconSize, iconInset, iconGap, iconTopMax } = CONFIG;
    const deskLeft = Math.max(0, spineX - W);
    const tapeEdge = spineX - W * 0.045;           // half of --tape-width
    const room = tapeEdge - deskLeft;
    // A left-handed index opens over the top left, so the icon keeps to the other side.
    const onRight = leftHanded() || room < iconSize + iconGap * 2;
    let x;                                         // screen edge to icon
    if (onRight) x = Math.max(iconInset, vw - spineX - W + iconGap);
    else if (deskLeft > 0) x = Math.max(iconInset, deskLeft + iconGap);
    else x = Math.min(iconInset, room - iconSize - iconGap);
    // A wide desk only pushes the icon sideways; the top stops at its limit.
    const y = Math.min(x, iconTopMax);
    const pad = (44 - iconSize) / 2;               // the button is 44px around the icon
    const toggle = $('a11y');
    toggle.classList.toggle('is-right', onRight);
    toggle.style.setProperty('--x', `${Math.ceil(x - pad)}px`);
    toggle.style.setProperty('--y', `${Math.ceil(y - pad)}px`);
  }

  function computePageOffsets(sheet) {
    const noise = (salt) => {
      const n = Math.sin(sheet * 12.9898 + salt * 78.233) * 43758.5453;
      return (n - Math.floor(n)) * 2 - 1;   // -1 to 1
    };
    return { x: noise(1) * 7, y: noise(2) * 5, rotate: noise(3) * 0.8 };
  }

  function sizeSheet(index) {
    const node = state.mounted.get(index);
    const item = state.works[index];
    const { W, H } = state.metrics;
    const scale = Math.min((W * CONFIG.sheetInset) / item.width, (H * CONFIG.sheetInset) / item.height);
    node.w = item.width * scale;
    node.h = item.height * scale;
    for (const el of [node.el, node.shadow]) {
      el.style.width = `${node.w}px`;
      el.style.height = `${node.h}px`;
    }
  }

  /* ---------- Mounting and layout ---------- */

  /* The ghost sheet: says why there is no picture on it. */
  function showPlaceholder(el, title) {
    const about = document.createElement('p');
    about.textContent = `This work ‘${title}’ is currently unavailable.`;
    const why = document.createElement('p');
    const aside = document.createElement('em');
    aside.textContent = '(or it might be my fault)';
    why.append('It might be your internet connection ', aside, '.');
    el.classList.add('is-missing');
    el.previousElementSibling?.classList.add('is-ghost');    // its shadow
    el.replaceChildren(about, why);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${about.textContent} ${why.textContent}`);
  }

  /* A work is struck through in the index if its preview failed, or if the connection
     is down and it never arrived. */
  const unavailable = (index) => !state.works[index].previewSource || state.failed.has(index)
    || (!navigator.onLine && !state.fetched.has(index));

  function markIndex(index) {
    if (drawer) drawer.unavailable(index, unavailable(index));
  }

  /* Every attempt at a preview reports here. A ghost whose picture has turned up takes it. */
  function setFetched(index, ok) {
    if (ok) {
      state.failed.delete(index);
      state.fetched.add(index);
    } else state.failed.add(index);
    markIndex(index);
    const node = state.mounted.get(index);
    if (ok && node?.loaded && node.el.classList.contains('is-missing')) {
      unloadSheet(index);
      loadSheet(index);
    }
  }

  /* Fetch a preview without showing it. */
  function probePreview(index) {
    const source = state.works[index].previewSource;
    if (!source) return;
    const img = new Image();
    img.addEventListener('load', () => setFetched(index, true));
    img.addEventListener('error', () => setFetched(index, false));
    img.src = source;
  }

  /* Every sheet exists as a blank of the right size; only those near the top carry an image. */
  function mountSheet(index) {
    const item = state.works[index];
    const el = document.createElement('div');
    const shadow = document.createElement('div');
    el.className = 'sheet';
    shadow.className = 'sheet-shadow';
    shadow.setAttribute('aria-hidden', 'true');
    el.dataset.index = index;

    el.addEventListener('pointerdown', beginSheetDrag);
    el.addEventListener('pointermove', updateSheetDrag);
    el.addEventListener('pointerup', endSheetDrag);
    el.addEventListener('pointercancel', endSheetDrag);
    el.addEventListener('lostpointercapture', onLostCapture);

    dom.sheets.append(shadow, el);
    state.mounted.set(index, { el, shadow, w: 0, h: 0, loaded: false, offset: computePageOffsets(item.sheet) });
    sizeSheet(index);
  }

  function loadSheet(index) {
    const node = state.mounted.get(index);
    const item = state.works[index];
    node.loaded = true;
    if (!item.previewSource || state.failed.has(index)) {
      showPlaceholder(node.el, item.title);
      probePreview(index);                       // it may be back
      return;
    }
    const img = new Image();
    img.alt = item.alt || item.title;
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('load', () => setFetched(index, true));
    img.addEventListener('error', () => {
      setFetched(index, false);
      if (img.isConnected) showPlaceholder(node.el, item.title);    // not already unloaded
    });
    img.src = item.previewSource;
    node.el.append(img);
  }

  function unloadSheet(index) {
    const node = state.mounted.get(index);
    node.loaded = false;
    node.el.textContent = '';
    node.el.classList.remove('is-missing');
    node.shadow.classList.remove('is-ghost');
    node.el.removeAttribute('role');
    node.el.removeAttribute('aria-label');
  }

  /* The sheet on the right; at the very end, the last one. */
  const currentSheet = () => Math.min(state.index, state.works.length - 1);

/* Names the work on the right; otherwise the page keeps its own title. */
function updateTitle() {
  if (state.sequence) return;                  // only the destination is worth naming
  const work = state.phase === 'open' ? state.works[state.index] : null;
  document.title = work ? `‘${work.title}’ ${state.title}` : pageTitle;
}

function syncFolioLayout() {
  updateTitle();
  const n = state.works.length;
    if (drawer && currentSheet() !== state.shown) {
      state.shown = currentSheet();
      // A riffle is the index's own doing; a turn by hand carries the dial with it.
      if (state.sequence) drawer.forget();
      else drawer.follow(state.shown);
    }
    dom.cover.classList.toggle('is-blank', state.phase === 'open' && state.index === 0);
    dom.back.classList.toggle('is-blank', state.phase === 'open' && state.index === n);
    // No tabbing to it under a cover or a sheet.
    dom.moreLink.inert = state.phase !== 'open' || state.index < n;
    for (let i = 0; i < n; i++) if (!state.mounted.has(i)) mountSheet(i);

    const closing = state.phase === 'closing';
    let leader = -1;                             // topmost sheet in flight
    let leaderZ = 0;
    // A linked opening fetches images for where it will end, not for every sheet it passes.
    const sequence = state.sequence;
    const focus = sequence ? sequence.target : state.index;
    // Once the sheet above the gap has landed, the left-out sheets slip in beneath it.
    if (sequence?.back) {
      if (state.index < sequence.from && !state.motion.has(sequence.from - 1)) {
        sequence.to = sequence.from;
      }
    } else if (sequence && state.index > sequence.to && !state.motion.has(sequence.to)) {
      sequence.from = sequence.to;
    }

    for (const [i, node] of state.mounted) {
      const motion = state.motion.get(i);
      // Load around the active sheet. A sheet in flight keeps its image but never fetches one.
      // The sheets it sets out from are already loaded, and are needed for the way out.
      const near = Math.abs(i - focus) <= CONFIG.window
        || (!!sequence && Math.abs(i - sequence.start) <= CONFIG.window);
      if (near && !node.loaded) loadSheet(i);
      else if (!near && !motion && !sequence && node.loaded) unloadSheet(i);

      // A pile swung shut reverses its order as it passes over the spine.
      const flying = motion?.nudge ? null : motion;   // a nudged sheet stays in its pile
      const onLeft = flying ? (closing ? motion.p > 0.5 : motion.dir > 0) : i < state.index;
      let z = 10 + 2 * (onLeft ? i : n - i);
      // In flight sits above both piles; a closing pile slides underneath once over the spine.
      if (flying && !(closing && motion.p <= 0.5)) z += 4 * n;
      if (state.drag && state.drag.index === i) z += 4 * n;
      node.el.style.zIndex = z + 1;
      node.shadow.style.zIndex = z;

      // Depth below the top of its pile: darker the further down, up to a limit.
      const depth = flying ? 0 : i < state.index
        ? state.index - 1 - i - skippedIn(i + 1, state.index)
        : i - state.index - skippedIn(state.index, i);
      const shade = (Math.min(depth, CONFIG.shadeSteps) / CONFIG.shadeSteps) * CONFIG.shadeMax;
      node.el.style.setProperty('--shade', shade.toFixed(3));
      // Ghosts are see-through, so only the top resting one of each pile carries its words.
      let under = false;
      if (!flying) {
        const step = i < state.index ? 1 : -1;
        const stop = i < state.index ? state.index : state.index - 1;
        for (let j = i + step; j !== stop && !under; j += step) {
          under = !skipped(j) && !state.motion.has(j);
        }
      }
      node.el.classList.toggle('is-under', under);
      node.shadow.hidden = depth >= CONFIG.shadowDepth;
      if (motion && z > leaderZ) [leader, leaderZ] = [i, z];

      // Peeking sheets are clickable too; they pass the gesture to the top of their stack.
      node.el.classList.toggle('is-interactive', state.phase === 'open');
      node.el.setAttribute('aria-hidden', String(i !== state.index));
    }

    cullCoveredSheets();
    // Stacked blurred shadows add up to a dark blot, so a moving pile casts only one.
    if (closing) for (const i of state.motion.keys()) state.mounted.get(i).shadow.hidden = i !== leader;
    // Closed covers hide everything; don't rely on z-order to do it.
    dom.sheets.style.visibility = state.phase === 'closed' || state.turning ? 'hidden' : '';
    for (const [i, node] of state.mounted) if (!node.el.hidden) renderSheet(i);
  }

  /* Draw only what can be seen: the top of each pile, plus anything poking out beyond it. */
  function cullCoveredSheets() {
    const walk = (from, step) => {
      const above = [];
      let depth = 0;
      for (let i = from; i >= 0 && i < state.works.length; i += step) {
        const node = state.mounted.get(i);
        if (skipped(i)) {
          node.el.hidden = node.shadow.hidden = true;
          continue;
        }
        if (state.motion.has(i)) {
          node.el.hidden = false;
          continue;
        }
        const covered = above.some((a) => a.w >= node.w - 2 && a.h >= node.h - 2);
        node.el.hidden = depth >= CONFIG.pileDepth && covered;
        if (node.el.hidden) node.shadow.hidden = true;
        else above.push(node);
        depth++;
      }
    };
    walk(state.index, 1);
    walk(state.index - 1, -1);
  }

  function renderSheet(index) {
    const node = state.mounted.get(index);
    if (!node) return;
    const motion = state.motion.get(index);
    const p = motion ? motion.p : restingP(index);
    const { W, H } = state.metrics;
    const lift = Math.sin(Math.PI * clamp(p, 0, 1));
    const angle = motion && !reducedMotion.matches ? -motion.tilt * lift * CONFIG.liftDegrees : 0;

    const x = lerp(W / 2, -W / 2, p) - node.w / 2 + node.offset.x + (node.ease?.x || 0);
    const y = (H - node.h) / 2 + node.offset.y + (node.ease?.y || 0);
    // 3D only while moving: a resting sheet stays flat and cheap to draw.
    node.el.style.transform = `translate(${x}px, ${y}px) rotate(${node.offset.rotate}deg)`
      + (motion ? ` perspective(${CONFIG.liftPerspective}px) rotateY(${angle}deg)` : '')
      + (node.ease ? ` scale(${node.ease.scale})` : '');

    updateSheetShadow(index, { x, y, angle, lift: reducedMotion.matches ? 0 : lift });
  }

  function updateSheetShadow(index, { x, y, angle, lift }) {
    const node = state.mounted.get(index);
    const squash = Math.cos((angle * Math.PI) / 180);
    node.shadow.style.transform =
      `translate(${x}px, ${y + 3 + lift * 26}px) rotate(${node.offset.rotate}deg) scaleX(${squash})`;
    node.shadow.style.filter = `blur(${4 + lift * 20}px)`;
    node.shadow.style.opacity = 0.34 - lift * 0.1;
  }

  function announce() {
    if (state.sequence) return;                  // only the destination is worth saying
    const work = state.works[state.index];
    dom.announcer.textContent = work
      ? `Sheet ${state.index + 1} of ${state.works.length}: ${work.title}. ${work.alt}`
      : 'End of folio';
  }

  /* ---------- Sheet motion ---------- */

  function getMotion(index) {
    let motion = state.motion.get(index);
    if (!motion) {
      const p = restingP(index);
      motion = { p, v: 0, dir: p ? -1 : 1, tilt: p ? -1 : 1, raf: 0 };
      state.motion.set(index, motion);
    }
    motion.nudge = false;
    cancelAnimationFrame(motion.raf);
    return motion;
  }

  function finishMotion(index) {
    state.motion.delete(index);
    syncFolioLayout();
  }

  function runSpring(index, target) {
    const motion = state.motion.get(index);

    if (reducedMotion.matches) {
      finishMotion(index);
      return;
    }

    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        const { stiffness, damping } = CONFIG.spring;
        motion.v += (-stiffness * (motion.p - target) - damping * motion.v) * dt;
        motion.p += motion.v * dt;
        remaining -= dt;
      }
      motion.tilt = lerp(motion.tilt, motion.dir, 0.2);
      if (state.phase === 'closing' && !motion.crossed && motion.p < 0.5) {
        motion.crossed = true;
        syncFolioLayout();                       // restack as the pile crosses the spine
      }

      if (Math.abs(motion.p - target) < 0.001 && Math.abs(motion.v) < 0.01) {
        finishMotion(index);
        return;
      }
      renderSheet(index);
      motion.raf = requestAnimationFrame(step);
    };
    motion.raf = requestAnimationFrame(step);
  }

  /* The single commit path for keyboard, click and drag. */
  function settleSheetMove(index, toLeft, velocity = 0) {
    const motion = getMotion(index);
    motion.v = velocity;
    motion.dir = toLeft ? 1 : -1;
    state.index = clamp(toLeft ? index + 1 : index, 0, state.works.length);
    syncFolioLayout();
    announce();
    runSpring(index, restingP(index));
  }

  function snapSheetBack(index, velocity = 0) {
    const motion = getMotion(index);
    const target = restingP(index);
    motion.v = velocity;
    if (Math.abs(target - motion.p) > 0.01) motion.dir = target > motion.p ? 1 : -1;
    syncFolioLayout();
    runSpring(index, target);
  }

  function goForward() {
    if (state.index < state.works.length) settleSheetMove(state.index, true);
  }

  function goBack() {
    if (state.index > 0) settleSheetMove(state.index - 1, false);
    else snapSheetBack(0, -0.45);
  }

  /* ---------- Drag ---------- */

  function beginSheetDrag(event) {
    if (state.phase !== 'open' || event.button !== 0 || !event.isPrimary) return;
    if (event.ctrlKey) return;                   // macOS context click: no pointerup follows
    cancelDrag();                                // never leave an older drag hanging
    let index = Number(event.currentTarget.dataset.index);
    // A sheet that has nearly landed isn't caught: the gesture goes to the next one.
    const flying = state.motion.get(index);
    const caught = !!flying && Math.abs(flying.p - restingP(index)) > 0.35;
    if (!caught) {
      const right = flying
        ? event.clientX >= dom.back.getBoundingClientRect().left
        : index >= state.index;
      index = right ? state.index : state.index - 1;
    }
    const node = state.mounted.get(index);
    if (!node) return;
    event.preventDefault();
    dom.stage.focus({ preventScroll: true });

    const motion = getMotion(index);             // cancels any running spring
    motion.v = 0;
    node.el.setPointerCapture(event.pointerId);
    node.el.classList.add('is-dragging');

    state.drag = {
      index, caught,
      nudged: null,                    // the current sheet, when a rightward drag fetches back
      underIndex: !!drawer?.IsOut(),   // a swipe turns; a tap only closes the index
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startP: motion.p,
      startT: event.timeStamp,
      reach: 0,          // furthest sideways travel, px
      peak: 0,           // furthest travel towards the other pile, px
      locked: false,
      samples: [{ t: event.timeStamp, p: motion.p }],
    };
    syncFolioLayout();
  }

  function updateSheetDrag(event) {
    const drag = state.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.locked) {
      if (Math.abs(dy) > 30) drag.strayed = true;   // not a tap any more
      // Lock on sideways travel only, so a wobbly start doesn't lose the gesture.
      if (Math.abs(dx) < CONFIG.lockDistance) return;
      drag.locked = true;
      if (dx > 0 && !drag.caught && restingP(drag.index) === 0 && drag.index > 0) fetchBack(drag, event);
      state.motion.get(drag.index).dir = dx < 0 ? 1 : -1;
    }

    const motion = state.motion.get(drag.index);
    let p = drag.startP - dx / state.metrics.W;
    if (p > 1) p = 1 + Math.min((p - 1) * 0.12, 0.06);
    if (p < 0) p = Math.max(p * 0.12, -0.06);

    motion.p = p;
    if (drag.nudged !== null) {
      // The sheet under the finger gives a little, with the same resistance as before.
      state.motion.get(drag.nudged).p = clamp((-dx / state.metrics.W) * 0.12, -0.06, 0);
      renderSheet(drag.nudged);
    }
    drag.reach = Math.max(drag.reach, Math.abs(dx));
    drag.peak = Math.max(drag.peak, (restingP(drag.index) ? dx : -dx));
    motion.tilt = lerp(motion.tilt, motion.dir, 0.35);
    drag.samples.push({ t: event.timeStamp, p });
    if (drag.samples.length > 8) drag.samples.shift();
    renderSheet(drag.index);
  }

  /* A rightward drag on the current sheet fetches the top of the left pile instead. */
  function fetchBack(drag, event) {
    const from = state.mounted.get(drag.index).el;
    drag.nudged = drag.index;
    drag.fetched = true;
    state.motion.get(drag.nudged).nudge = true;
    drag.index -= 1;
    drag.startP = getMotion(drag.index).p;
    drag.samples = [{ t: drag.startT, p: drag.startP }];
    const to = state.mounted.get(drag.index).el;
    from.classList.remove('is-dragging');
    to.classList.add('is-dragging');
    to.setPointerCapture(event.pointerId);
    syncFolioLayout();
  }

  function releaseDrag() {
    const drag = state.drag;
    state.drag = null;
    const node = state.mounted.get(drag.index);
    if (node) {
      node.el.classList.remove('is-dragging');
      if (node.el.hasPointerCapture(drag.pointerId)) node.el.releasePointerCapture(drag.pointerId);
    }
    if (drag.nudged !== null) runSpring(drag.nudged, restingP(drag.nudged));
  }

  /* Any interrupted drag settles back onto its stack. */
  function cancelDrag() {
    cancelCoverDrag();
    if (!state.drag) return;
    const { index } = state.drag;
    releaseDrag();
    snapSheetBack(index);
  }

  function onLostCapture(event) {
    const lost = state.drag;
    if (!lost || Number(event.currentTarget.dataset.index) !== lost.index) return;
    // Wait a tick: a normal release must be judged by pointerup, not cancelled here.
    setTimeout(() => { if (state.drag === lost) cancelDrag(); }, 0);
  }

  function endSheetDrag(event) {
    const drag = state.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointerup') updateSheetDrag(event);   // count the release point
    releaseDrag();
    const { index } = drag;
    if (drag.fetched) {                          // the click that follows must not also act
      state.swallowClick = true;
      setTimeout(() => { state.swallowClick = false; }, 0);
    }

    if (event.type === 'pointercancel') return snapSheetBack(index);
    if (drag.underIndex && (!drag.locked || drag.reach < CONFIG.flickPx)) {
      drawer.CloseIndex();
      return snapSheetBack(index);
    }

    // Tapping or pushing a sheet that is still in flight means "and the next one".
    const onwards = restingP(index) ? goForward : goBack;
    // Once it has fetched a sheet back, a short drag is no longer a tap.
    const shaky = !drag.fetched && drag.reach < CONFIG.flickPx && !drag.strayed;
    if (drag.caught && !drag.strayed) {
      const push = (state.motion.get(index).p - drag.startP) * (restingP(index) ? 1 : -1) * state.metrics.W;
      if (shaky || push > CONFIG.flickPx) {
        snapSheetBack(index);                    // let it finish landing
        return onwards();
      }
    }
    if (!drag.locked || shaky) {                 // a tap or click
      if (drag.caught || drag.strayed) return snapSheetBack(index);
      return index === state.index ? goForward() : goBack();
    }

    const p = state.motion.get(index).p;
    const recent = drag.samples.filter((s) => event.timeStamp - s.t < 100);
    let v = 0;
    if (recent.length > 1) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      if (b.t > a.t) v = clamp(((b.p - a.p) / (b.t - a.t)) * 1000, -6, 6);
    }

    const wasLeft = restingP(index) === 1;
    // Distance towards the other pile decides; only a deliberate pull back cancels.
    const travelled = (p - drag.startP) * (wasLeft ? -1 : 1) * state.metrics.W;
    const pulledBack = drag.peak - travelled > Math.max(30, drag.peak * 0.4);
    const quick = event.timeStamp - drag.startT < CONFIG.flickMs;
    const turns = !pulledBack
      && travelled > (quick ? CONFIG.flickPx : CONFIG.commitPx);
    const wantsLeft = turns !== wasLeft;

    if (wantsLeft !== wasLeft) settleSheetMove(index, wantsLeft, v);
    else snapSheetBack(index, v);
  }

  /* ---------- Cover drag ---------- */

  /* Where a closed folio sits: its scale, and the x of its middle. */
  function closedPose(side) {
    const { vw, W } = state.metrics;
    const front = side === 'front';
    const scale = Math.min(CONFIG.closedScale, (vw * (front ? 0.84 : 0.6)) / W);
    const cx = front ? vw / 2 : Math.max(vw * 0.08 + W * scale, vw / 2) - (W * scale) / 2;
    return { scale, cx };
  }

  /* Pulled the wrong way, a closed folio brings its spine forward, resisting more the
     further it goes, until it gives way and turns over. */
  function tiltCover(drag, dx) {
    const dir = drag.rest ? -1 : 1;              // the spine is on the right of the back view
    const pull = Math.max(0, dx * dir);
    const width = state.metrics.W * closedPose(state.side).scale;
    drag.reach = Math.max(drag.reach, Math.abs(dx));
    drag.angle = reducedMotion.matches
      ? 0 : CONFIG.tiltDegrees * (1 - Math.exp(-pull / (width * 0.3)));
    if (pull >= width * CONFIG.breakaway) {
      drag.spent = true;                         // the rest of this gesture does nothing
      flipFolio(drag.angle, dir);
      return;
    }
    renderCover({ ...closedPose(state.side), angle: drag.angle * dir });
  }

  function settleTilt({ angle, rest }) {
    const dir = rest ? -1 : 1;
    let a = angle;
    let v = 0;
    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        const { stiffness, damping } = CONFIG.spring;
        v += (-stiffness * a - damping * v) * dt;
        a += v * dt;
        remaining -= dt;
      }
      if (Math.abs(a) < 0.05 && Math.abs(v) < 0.5) return renderCover();
      renderCover({ ...closedPose(state.side), angle: a * dir });
      state.coverRaf = requestAnimationFrame(step);
    };
    state.coverRaf = requestAnimationFrame(step);
  }

  // openness 1 means open; folded 1 means shut to the left.
  const coverOpens = (key, target) => (key === 'openness') === (target === 1);

  /* Which movement a press on this cover controls, if any. */
  function coverGesture(el) {
    const front = el === dom.cover;
    const key = front ? 'openness' : 'folded';
    if (state.turning) return null;
    if (state.swing) return state.swing.key === key ? { key, rest: state.swing.to } : null;
    if (state.phase === 'closed') {
      return state.side === (front ? 'front' : 'back') ? { key, rest: front ? 0 : 1 } : null;
    }
    const blank = state.index === (front ? 0 : state.works.length);
    const landed = [...state.motion].every(([i, m]) => Math.abs(m.p - restingP(i)) <= 0.35);
    return state.phase === 'open' && blank && landed ? { key, rest: front ? 1 : 0 } : null;
  }

  function beginCoverDrag(event) {
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    cancelDrag();
    const el = event.currentTarget;
    const gesture = coverGesture(el);
    if (!gesture) return;
    const caught = !!state.swing;
    if (caught) {
      cancelAnimationFrame(state.coverRaf);
      cancelAnimationFrame(state.closeTimer);
    }
    el.setPointerCapture(event.pointerId);
    const startValue = state[gesture.key];
    state.coverDrag = {
      ...gesture, el, caught, startValue,
      phase: state.phase,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startT: event.timeStamp,
      reach: 0,
      peak: 0,
      locked: false,
      strayed: false,
      samples: [{ t: event.timeStamp, p: startValue }],
    };
  }

  function updateCoverDrag(event) {
    const drag = state.coverDrag;
    if (!drag || event.pointerId !== drag.pointerId || drag.spent) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.locked) {
      if (Math.abs(dy) > 30) drag.strayed = true;
      if (Math.abs(dx) < CONFIG.lockDistance) return;
      // A rightward drag on the inside back cover fetches the last sheet back.
      if (dx > 0 && drag.el === dom.back && drag.phase === 'open' && !drag.caught) {
        return fetchFromBackCover(drag, event);
      }
      drag.locked = true;
      dom.stage.focus({ preventScroll: true });
      const fromClosed = drag.phase === 'closed';
      if (fromClosed) cancelAnimationFrame(state.coverRaf);      // a tilt still settling
      drag.tilting = fromClosed && (drag.rest ? dx < 0 : dx > 0);
      if (!drag.tilting) {
        for (const m of state.motion.values()) cancelAnimationFrame(m.raf);
        state.motion.clear();                    // nearly landed sheets drop into place
        // The closed credit line stays until the opening is committed.
        dom.stage.classList.toggle('is-cover-held', fromClosed);
        setPhase(coverOpens(drag.key, 1 - drag.rest) ? 'opening' : 'closing');
      }
    }
    if (drag.tilting) return tiltCover(drag, dx);

    const value = clamp(drag.startValue - dx / state.metrics.W, 0, 1);
    state[drag.key] = value;
    drag.reach = Math.max(drag.reach, Math.abs(dx));
    drag.peak = Math.max(drag.peak, drag.rest ? dx : -dx);
    drag.samples.push({ t: event.timeStamp, p: value });
    if (drag.samples.length > 8) drag.samples.shift();
    renderCover();
  }

  /* Turn a cover drag into a drag of the top sheet on the left. */
  function fetchFromBackCover(cover, event) {
    releaseCoverDrag();
    const index = state.index - 1;
    const motion = getMotion(index);
    motion.v = 0;
    const { el } = state.mounted.get(index);
    el.setPointerCapture(cover.pointerId);
    el.classList.add('is-dragging');
    state.drag = {
      index,
      caught: false,
      nudged: null,
      fetched: true,
      pointerId: cover.pointerId,
      startX: cover.startX,
      startY: cover.startY,
      startP: motion.p,
      startT: cover.startT,
      reach: 0,
      peak: 0,
      locked: false,
      samples: [{ t: cover.startT, p: motion.p }],
    };
    syncFolioLayout();
    updateSheetDrag(event);
  }

  function releaseCoverDrag() {
    const drag = state.coverDrag;
    state.coverDrag = null;
    dom.stage.classList.remove('is-cover-held');
    if (drag.el.hasPointerCapture(drag.pointerId)) drag.el.releasePointerCapture(drag.pointerId);
  }

  function cancelCoverDrag() {
    const drag = state.coverDrag;
    if (!drag) return;
    releaseCoverDrag();
    if (drag.tilting) {
      if (!drag.spent) settleTilt(drag);
      return;
    }
    if (drag.locked || drag.caught) runCoverSpring(drag.key, drag.rest);
  }

  function endCoverDrag(event) {
    const drag = state.coverDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointercancel') return cancelCoverDrag();
    updateCoverDrag(event);
    if (state.coverDrag !== drag) return;        // handed on to the last sheet
    releaseCoverDrag();
    const { key, rest } = drag;
    const shaky = drag.reach < CONFIG.flickPx && !drag.strayed;

    if (drag.tilting) {
      if (!drag.spent && shaky) return renderCover();          // a tap: the click opens it
      state.swallowClick = true;
      setTimeout(() => { state.swallowClick = false; }, 0);
      if (!drag.spent) settleTilt(drag);
      return;
    }

    if (!drag.caught && shaky) {                 // a tap: leave it to the click handler
      if (drag.locked) {
        state[key] = rest;
        renderCover();
        setPhase(drag.phase);
      }
      return;
    }

    // The click that follows a drag must not also act.
    state.swallowClick = true;
    setTimeout(() => { state.swallowClick = false; }, 0);

    const recent = drag.samples.filter((s) => event.timeStamp - s.t < 100);
    let v = 0;
    if (recent.length > 1) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      if (b.t > a.t) v = clamp(((b.p - a.p) / (b.t - a.t)) * 1000, -6, 6);
    }

    const travelled = (state[key] - drag.startValue) * (rest ? -1 : 1) * state.metrics.W;
    const pulledBack = drag.peak - travelled > Math.max(30, drag.peak * 0.4);
    const quick = event.timeStamp - drag.startT < CONFIG.flickMs;
    const turns = !pulledBack && travelled > (quick ? CONFIG.flickPx : CONFIG.commitPx);
    runCoverSpring(key, turns ? 1 - rest : rest, v);
  }

  function landCover(key, value) {
    state.swing = null;
    if (key === 'folded') state.side = value ? 'back' : 'front';
    if (coverOpens(key, value)) {
      setPhase('open');
      announce();
    } else {
      setPhase('closed');
      dom.announcer.textContent = key === 'folded'
        ? 'Folio closed, back cover facing up'
        : 'Folio closed';
      dom.stage.focus({ preventScroll: true });
    }
  }

  function runCoverSpring(key, target, velocity = 0) {
    cancelAnimationFrame(state.coverRaf);
    state.swing = { key, to: target };
    if (key === 'folded') state.side = 'back';   // until it lands, as in openFolio
    setPhase(coverOpens(key, target) ? 'opening' : 'closing');

    if (reducedMotion.matches) {
      state[key] = target;
      renderCover();
      dom.folio.animate([{ opacity: 0 }, { opacity: 1 }], 200);
      landCover(key, target);
      return;
    }

    let p = state[key];
    let v = velocity;
    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        const { stiffness, damping } = CONFIG.spring;
        v += (-stiffness * (p - target) - damping * v) * dt;
        p += v * dt;
        remaining -= dt;
      }
      const done = Math.abs(p - target) < 0.001 && Math.abs(v) < 0.01;
      state[key] = done ? target : clamp(p, 0, 1);
      renderCover();
      if (done) landCover(key, target);
      else state.coverRaf = requestAnimationFrame(step);
    };
    state.coverRaf = requestAnimationFrame(step);
  }

  /* ---------- Cover ---------- */

  function renderCover(turn = null) {
    const t = state.openness;
    const { vw, vh, W, H, spineX } = state.metrics;
    const s0 = Math.min(CONFIG.closedScale, (vw * 0.84) / W);
    const f = state.folded;
    const sb = Math.min(CONFIG.closedScale, (vw * 0.6) / W);   // leaves the right side empty
    const scale = lerp(lerp(s0, 1, t), sb, f);
    const x = lerp(lerp((vw - W * s0) / 2, spineX, t), Math.max(vw * 0.08 + W * sb, vw / 2), f);
    const y = lerp(lerp((vh - H * s0) / 2, 0, t), (vh - H * sb) / 2, f);
    const angle = -180 * t;

    if (turn) {
      // Turn the whole closed folio about its own middle.
      const left = f > 0.5 ? -W * turn.scale : 0;
      const half = (W * turn.scale) / 2;
      const side = f > 0.5 ? 1 : -1;             // where the spine is: right (1) or left (-1)
      // Only a turn that brings the spine forward has depth. It eases in over 8 degrees.
      const depth = turn.angle * side < 0
        ? W * turn.scale * CONFIG.thickness * clamp(Math.abs(turn.angle) / 8, 0, 1) : 0;
      const axis = `translate(${turn.cx}px, ${vh / 2}px) perspective(2400px) rotateY(${turn.angle}deg) `;
      dom.folio.style.transform = axis
        + `translate3d(${-half - left}px, ${(-H * turn.scale) / 2}px, ${depth / 2}px) scale(${turn.scale})`;
      // Shown once the eye can see past the edge of the face.
      spine.hidden = !(depth && -side * Math.sin((turn.angle * Math.PI) / 180) > half / 2400);
      spine.style.width = `${depth}px`;
      spine.style.height = `${H * turn.scale}px`;
      spine.style.setProperty('--scale', turn.scale);
      spine.style.transform = axis
        + `translate(${side * half}px, ${(-H * turn.scale) / 2}px) rotateY(90deg) translateX(${-depth / 2}px)`;
    } else {
      spine.hidden = true;
      dom.folio.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    }
    dom.back.style.transform = `rotateY(${-180 * f}deg)`;
    dom.back.classList.toggle('is-past-vertical', f > 0.5);
    dom.back.style.zIndex = f > 0 ? 100000 : 0;
    dom.backLayer.style.transform = dom.back.style.transform;
    dom.backLayer.style.zIndex = dom.back.style.zIndex;
    dom.backLayer.hidden = f > 0.5;              // now facing away
    dom.cover.style.transform = `rotateY(${angle}deg)`;
    const past = angle < -90;
    dom.cover.classList.toggle('is-past-vertical', past);
    dom.cover.style.zIndex = past ? 1 : 100000;
    introduceIndexWhenClear();
  }

  function introduceIndex() {
    if (drawer && state.introDue && !state.sequence) drawer.arrive();
  }

  /* Only once the cover is opening by itself and is out of the sheet's path. */
  function introduceIndexWhenClear() {
    const opening = state.phase === 'opening' && !state.coverDrag
      && state.swing?.key === 'openness' && state.swing.to === 1;
    // On the left, the cover's path is the tab's: it waits for the cover to land.
    if (!drawer || !opening || leftHanded()) return;
    const spine = dom.back.getBoundingClientRect().left;
    const edge = dom.cover.getBoundingClientRect().right;
    if (edge <= Math.max(drawer.reach(), spine + 1)) introduceIndex();
  }

  function setPhase(phase) {
    state.phase = phase;
    const closed = phase === 'closed';
    const front = closed && state.side === 'front';
    const turned = closed && state.side === 'back';
    dom.cover.tabIndex = front ? 0 : -1;
    dom.cover.setAttribute('aria-hidden', String(!front));
    dom.back.tabIndex = turned ? 0 : -1;
    dom.back.setAttribute('aria-hidden', String(!turned));
    dom.stage.classList.toggle('is-turned', turned);
    dom.stage.classList.toggle('is-folio-open', phase === 'open' || phase === 'opening');
    dom.stage.classList.toggle('is-folio-settled', phase === 'open');
    dom.sheets.inert = closed;
    if (closed) state.introDue = state.side === 'front';
    syncFolioLayout();
    if (phase === 'open') {
      introduceIndex();        // if it hasn't set off already, e.g. reduced motion
      state.introDue = false;
    }
  }

  function animateCover(target, done, key = 'openness') {
    cancelAnimationFrame(state.coverRaf);
    state.swing = null;
    if (reducedMotion.matches) {
      state[key] = target;
      renderCover();
      dom.folio.animate([{ opacity: 0 }, { opacity: 1 }], 200);
      done();
      return;
    }
    state.swing = { key, to: target };
    const from = state[key];
    const duration = CONFIG.openDuration * Math.abs(target - from) || 1;
    const start = performance.now();
    const step = (now) => {
      const k = clamp((now - start) / duration, 0, 1);
      const eased = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      state[key] = lerp(from, target, eased);
      renderCover();
      if (k < 1) state.coverRaf = requestAnimationFrame(step);
      else {
        state.swing = null;
        done();
      }
    };
    state.coverRaf = requestAnimationFrame(step);
  }

  function openFolio() {
    if (state.turning) return;
    // Closed to the left: swing the back cover open again, all sheets on the left.
    if (state.side === 'back') {
      if (state.phase !== 'closed') return;
      setPhase('opening');
      dom.stage.focus({ preventScroll: true });
      animateCover(0, () => {
        state.side = 'front';
        setPhase('open');
        announce();
      }, 'folded');
      return;
    }
    if (state.phase === 'open' || state.phase === 'opening') return;
    cancelAnimationFrame(state.closeTimer);
    setPhase('opening');
    dom.stage.focus({ preventScroll: true });
    animateCover(1, () => {
      setPhase('open');
      announce();
    });
  }

  function closeFolio(side = 'front') {
    if (state.phase === 'closed' || state.phase === 'closing') return;
    cancelAnimationFrame(state.coverRaf);
    state.swing = null;
    if (state.drag) releaseDrag();

    // End of the folio: the back cover shuts over to the left.
    if (side === 'back' && state.phase === 'open' && state.index === state.works.length) {
      state.side = 'back';
      setPhase('closing');
      animateCover(1, () => {
        setPhase('closed');
        dom.announcer.textContent = 'Folio closed, back cover facing up';
        dom.stage.focus({ preventScroll: true });
      }, 'folded');
      return;
    }

    // Send everything on the left (and anything mid-flight) back to the right.
    const moving = new Set(state.motion.keys());
    for (const [i, node] of state.mounted) if (i < state.index && !node.el.hidden) moving.add(i);
    for (const i of moving) getMotion(i);        // read positions before the index resets
    state.index = 0;
    setPhase('closing');
    for (const i of moving) snapSheetBack(i);

    // Shut the cover only once the sheets are home, however slow the device.
    const shut = () => {
      if ([...state.motion.values()].some((m) => m.p > 0.03)) {
        state.closeTimer = requestAnimationFrame(shut);
        return;
      }
      animateCover(0, () => {
        for (const m of state.motion.values()) cancelAnimationFrame(m.raf);
        state.motion.clear();
        setPhase('closed');
        dom.announcer.textContent = 'Folio closed';
        dom.stage.focus({ preventScroll: true });
      });
    };
    shut();
  }

  /* A stand-in for the closed folio, built in 3D for a turn that leads with the open side:
     two covers and some leaves, hinged at the spine. It is modelled front up, spine on the
     left, so 0 degrees is the front view and 180 the back. */
  function buildFan() {
    const make = (className) => {
      const el = document.createElement('div');
      el.className = className;
      return el;
    };
    const face = (cover, which, away) => {
      const el = cover.querySelector(`.cover-${which}`).cloneNode(true);
      el.removeAttribute('aria-hidden');
      el.querySelector('[id]')?.removeAttribute('id');
      el.classList.toggle('face-away', away);
      return el;
    };
    const fan = make('fan');
    fan.setAttribute('aria-hidden', 'true');
    const front = make('fan-hinge front-cover');
    front.append(face(dom.cover, 'outside', false), face(dom.cover, 'inside', true));
    const back = make('fan-hinge back-cover');
    back.append(face(dom.back, 'outside', true), face(dom.back, 'inside', false));
    const binding = make('folio-spine');
    const leaves = Array.from({ length: CONFIG.fanLeaves }, (_, i) => {
      const { x, y } = computePageOffsets(i + 1);            // the same unevenness as the sheets
      return { el: make('fan-hinge fan-leaf'), w: 0.91 + x / 350, h: 0.89 + y / 170, drift: x / 14 };
    });
    fan.append(back, binding, ...leaves.map((leaf) => leaf.el), front);

    function render({ angle, cx, scale, splay }) {
      const { vh, W, H } = state.metrics;
      const half = (W * scale) / 2;
      const depth = W * scale * CONFIG.thickness;            // at the spine, as in any turn
      const top = (-H * scale) / 2;
      // z: distance from the middle of the folio. turn: degrees about the spine, + towards the back.
      const hinge = (el, z, turn, y = top) => {
        el.style.transform = `translate3d(${-half}px, ${y}px, ${z}px) rotateY(${turn}deg) scale(${scale})`;
      };
      fan.style.transform = `translate(${cx}px, ${vh / 2}px) perspective(2400px) rotateY(${angle}deg)`;
      for (const [el, z] of [[front, depth / 2], [back, -depth / 2]]) {
        el.style.width = `${W}px`;
        el.style.height = `${H}px`;
        hinge(el, z, (-Math.sign(z) * splay) / 2);
      }
      leaves.forEach(({ el, w, h, drift }, i) => {
        const at = (i + 1) / (leaves.length + 1);            // 0 at the back, 1 at the front
        el.style.width = `${W * w}px`;
        el.style.height = `${H * h}px`;
        const open = splay / CONFIG.fanDegrees;
        hinge(el, depth * (at - 0.5), splay * (0.5 - at) + drift * open, (-H * h * scale) / 2);
      });
      binding.style.width = `${depth}px`;
      binding.style.height = `${H * scale}px`;
      binding.style.setProperty('--scale', scale);
      binding.style.transform =
        `translate3d(${-half}px, ${top}px, 0) rotateY(90deg) translateX(${-depth / 2}px)`;
    }

    return { el: fan, render };
  }

  /* Turn the closed folio over: from the back to the landing view at sheet 1, or from
     the front to the back cover. A drag passes the angle it has already reached. */
  function flipFolio(from = 0, dir = 1) {
    if (state.turning || state.phase !== 'closed') return;
    cancelAnimationFrame(state.coverRaf);
    const side = state.side === 'front' ? 'back' : 'front';
    const start = closedPose(state.side);
    const end = closedPose(side);

    let landed = false;
    const land = () => {
      landed = true;
      for (const m of state.motion.values()) cancelAnimationFrame(m.raf);
      state.motion.clear();
      Object.assign(state, side === 'front'
        ? { side, index: 0, openness: 0, folded: 0 }
        : { side, index: state.works.length, openness: 1, folded: 1 });
      setPhase('closing');
    };
    const finish = () => {
      state.turning = false;
      setPhase('closed');
      renderCover();
      fan?.el.remove();
      dom.folio.hidden = false;
      dom.announcer.textContent = side === 'front'
        ? 'Folio closed' : 'Folio closed, back cover facing up';
      dom.stage.focus({ preventScroll: true });
    };

    if (reducedMotion.matches) {
      land();
      finish();
      dom.folio.animate([{ opacity: 0 }, { opacity: 1 }], 200);
      return;
    }

    // A drag leads with the spine. A tap or key leads with the open side, which fans.
    const fan = from ? null : buildFan();
    const facing = state.side === 'back' ? 180 : 0;
    if (fan) dom.folio.after(fan.el);

    state.turning = true;
    setPhase('closing');
    const k0 = from / 180;
    const began = performance.now();
    const step = (now) => {
      const t = clamp((now - began) / (from ? CONFIG.slamDuration : CONFIG.openDuration), 0, 1);
      // Broken away by a drag, it gathers speed all the way down. A tap turns evenly.
      const k = from ? k0 + (1 - k0) * (0.25 * t + 0.75 * t ** 3) : t;
      const u = (k - k0) / (1 - k0);
      if (k >= 0.5 && !landed) land();           // edge on: swap faces
      const pose = { cx: lerp(start.cx, end.cx, u), scale: lerp(start.scale, end.scale, u) };
      if (fan) {
        fan.render({ ...pose, angle: facing + dir * 180 * k, splay: CONFIG.fanDegrees * Math.sin(Math.PI * k) });
      } else {
        renderCover({ ...pose, angle: dir * 180 * (k < 0.5 ? k : k - 1) });
      }
      if (k < 1) state.coverRaf = requestAnimationFrame(step);
      else finish();
    };
    step(began);                                 // draw before the folio is hidden
    if (fan) dom.folio.hidden = true;           // visibility wouldn't hide the faces
  }

  /* ---------- Input ---------- */

  function onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || state.drag || state.coverDrag) return;
    // Left and right follow the way the sheet travels: forward moves it to the left.
    const forward = event.key === 'ArrowLeft' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowRight' || event.key === 'ArrowUp';
    const activate = event.key === 'Enter' || event.key === ' ';

    if (state.side === 'back') {
      if (back || activate) {
        event.preventDefault();
        openFolio();
      } else if (forward || event.key === 'Escape' || event.key === 'Home') {
        event.preventDefault();
        flipFolio();
      }
      return;
    }
    if (state.phase === 'closed' || state.phase === 'closing') {
      if (forward || activate) {
        event.preventDefault();
        openFolio();
      }
      return;
    }
    if (event.key === 'Escape') {
      return closeFolio(state.index === state.works.length ? 'back' : 'front');
    }
    if (event.key === 'Home') {
      event.preventDefault();
      return closeFolio();
    }
    if (forward || back) {
      event.preventDefault();
      if (state.phase !== 'open' || event.repeat) return;
      if (back) return goBack();
      if (state.index < state.works.length) return goForward();
      // Past the last sheet, forward shuts the back cover once that sheet is nearly over.
      if ([...state.motion.values()].every((m) => m.p > 0.5)) closeFolio('back');
    }
  }

  /* A side is blank when no sheet is on it; tapping it shuts the folio to the other side. */
  function onFrontCoverClick(event) {
    event.stopPropagation();
    if (state.phase === 'closed') openFolio();
    else if (state.phase === 'open' && state.index === 0) closeFolio('front');
  }

  function onBackCoverClick(event) {
    event.stopPropagation();
    if (state.side === 'back') openFolio();
    else if (state.phase === 'open' && state.index === state.works.length) closeFolio('back');
  }

  /* Closed to the left: the empty space on the right turns the folio back over. */
  function onStageClick(event) {
    if (state.side !== 'back' || state.phase !== 'closed') return;
    const spine = dom.back.getBoundingClientRect().right;
    if (event.clientX > spine) flipFolio();
  }

  function onResize() {
    measure();
    for (const i of state.mounted.keys()) sizeSheet(i);
    renderCover();
    syncFolioLayout();
  }

  /* A sheet handed back before it has quite landed settles here, even while turning. */
  function easeSheet(index, scale, x, y) {
    const node = state.mounted.get(index);
    const start = performance.now();
    const step = (now) => {
      const left = Math.exp(-Math.max(0, now - start) / 70);
      node.ease = left > 0.02
        ? { scale: 1 + (scale - 1) * left, x: x * left, y: y * left } : null;
      renderSheet(index);
      if (node.ease) requestAnimationFrame(step);
    };
    step(start);
  }

  /* ---------- Close look (zoom.js) ---------- */

  const zoomHooks = {
    stage: dom.stage,
    say: (text) => { dom.announcer.textContent = text; },
    announce,
    interrupt: cancelDrag,
    entering: () => drawer?.CloseViewEntering(),
    closed: () => drawer?.CloseViewLeft(),
    /* A flick in the close look: what to do once back in the folio. Null: no sheet that way. */
    turnFrom(index, step) {
      const target = index + step;
      if (target < 0 || target >= state.works.length) return null;
      return () => {
        if (target === state.index + 1) goForward();
        else if (target === state.index - 1) goBack();
        else goToSheet(target);   // does nothing if it's already the current sheet
      };
    },
    /* Which pile a pointer is over. Keys and wheel pass 'auto': right, else left. */
    sideAt: (x) => (x < dom.back.getBoundingClientRect().left ? 'left' : 'right'),
    pick(side) {
      // With the index out, only the current piece comes to the close look.
      if (drawer?.IsOut()) side = 'auto';
      if (side === 'left') return state.index > 0 ? state.index - 1 : null;
      if (state.index < state.works.length) return state.index;
      return side === 'auto' && state.index > 0 ? state.index - 1 : null;
    },
    /* Lend a resting sheet to the zoom layer. Blanks and moving covers say no. */
    borrow(index) {
      if (state.phase !== 'open' || state.turning || state.swing) return null;
      cancelDrag();
      const item = state.works[index];
      const node = state.mounted.get(index);
      if (!node || !item.previewSource || state.failed.has(index)) return null;
      const middle = () => {
        const box = node.el.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      };
      const motion = state.motion.get(index);
      let slip = null;
      if (motion) {
        const was = middle();
        cancelAnimationFrame(motion.raf);
        finishMotion(index);
        const is = middle();
        slip = { x: was.x - is.x, y: was.y - is.y };
      }
      return {
        slip,
        ease: (scale, x, y) => easeSheet(index, scale, x, y),
        title: item.title,
        alt: item.alt,
        width: item.width,
        height: item.height,
        inMM: item.inMM,
        preview: item.previewSource,
        loupe: item.loupeSource,
        place() {
          const box = node.el.getBoundingClientRect();
          const origin = dom.stage.getBoundingClientRect();
          return {
            cx: box.left + box.width / 2 - origin.left,
            cy: box.top + box.height / 2 - origin.top,
            w: node.w,
            h: node.h,
            rotate: node.offset.rotate,
          };
        },
        hide(on) { node.el.style.visibility = on ? 'hidden' : ''; },
      };
    },
  };

  /* ---------- Linked opening: ?sheet=N ---------- */

  /* Remove only `sheet`, leaving the path, other parameters and fragment as they were. */
  function dropSheetParam() {
    const url = new URL(window.location.href);
    url.search = url.search.slice(1).split('&')
      .filter((pair) => !new URLSearchParams(pair).has('sheet'))
      .join('&');
    window.history.replaceState(window.history.state, '', url);
  }

  function land(sequence) {
    const { landed } = sequence;
    sequence.landed = null;
    if (landed) landed();
  }

  function endSequence() {
    land(state.sequence);
    cancelAnimationFrame(state.sequence.raf);
    state.sequence = null;
    dom.stage.classList.remove('is-riffling');
    dropSheetParam();
    syncFolioLayout();
    if (state.phase === 'open') announce();
  }

  function startSequence() {
    const raw = new URLSearchParams(window.location.search).get('sheet');
    if (raw === null) return;
    const target = /^\d+$/.test(raw)
      ? state.works.findIndex((work) => work.sheet === Number(raw))
      : -1;
    if (target < 0) return dropSheetParam();     // no such sheet: an ordinary visit
    runSequence(target, true);
  }

  /* Turn sheets one after another until the target is on the right, opening the cover
     first for a link. Only sheets with images are seen: the few at each end. */
  function runSequence(target, linked, landed, { pause = CONFIG.goPause, arrived } = {}) {
    const start = state.index;
    const back = target < start;
    // [from, to) is left out.
    const from = (back ? target : start) + CONFIG.window + 1;
    const to = Math.max(from, (back ? start : target) - CONFIG.window);
    const flyers = Array.from(
      { length: Math.abs(target - start) },
      (_, i) => (back ? start - 1 - i : start + i),
    ).filter((i) => i < from || i >= to);
    const sequence = {
      start,
      target,
      back,
      from: reducedMotion.matches ? to : from,
      to,
      landed,                                    // called once, as the last sheet comes down
      arrived,                                   // called once, a little later
      raf: 0,
    };
    state.sequence = sequence;
    // A link keeps the index tab off screen on the way; "go" leaves it folded in place.
    if (linked) dom.stage.classList.add('is-riffling');
    syncFolioLayout();                           // start fetching the destination now

    // When each sheet leaves: unhurried at both ends, quickest in the middle.
    const count = flyers.length;
    const leaves = flyers.map((_, n) => (count > 1
      ? (CONFIG.riffleStep * (count - 1) * Math.acos(1 - (2 * n) / (count - 1))) / Math.PI
      : 0));
    const imagesReady = () => [...state.mounted.values()]
      .every((node) => [...node.el.getElementsByTagName('img')].every((img) => img.complete));

    // Time is counted in drawn frames, so a background tab waits until it is looked at.
    let previous = null;
    let waited = 0;
    let clock = linked ? -CONFIG.linkBeat : 0;
    let opened = false;
    let next = 0;                                // position in flyers
    const step = (now) => {
      const elapsed = previous === null ? 0 : clamp(now - previous, 0, 64);
      previous = now;

      if (!opened) {
        waited += elapsed;
        const hold = linked ? CONFIG.linkPause : pause;
        if (waited >= hold && (imagesReady() || waited >= CONFIG.linkWaitMax)) {
          opened = true;
          if (reducedMotion.matches) {
            state.index = target;                // no riffle: open at the sheet
            next = count;
          }
          if (linked) openFolio();
        }
      } else if (state.phase === 'open') {
        clock += elapsed;
        while (next < count && leaves[next] <= clock) settleSheetMove(flyers[next++], !back);
        if (next === count) {
          const within = (most) => [...state.motion]
            .every(([i, m]) => Math.abs(m.p - restingP(i)) < most);
          if (within(CONFIG.landing)) land(sequence);
          if (sequence.arrived && within(CONFIG.arrive)) {
            const back = sequence.arrived;
            sequence.arrived = null;
            back();
          }
          if (state.motion.size === 0) return endSequence();
        }
      }
      sequence.raf = requestAnimationFrame(step);
    };
    sequence.raf = requestAnimationFrame(step);
  }

  /* ---------- From the index: go and share ---------- */

  function goToSheet(target, landed, options = {}) {
    if (state.phase !== 'open' || state.sequence || target === state.index) return;
    cancelDrag();
    for (const m of state.motion.values()) cancelAnimationFrame(m.raf);
    state.motion.clear();                        // anything still in the air lands
    if (reducedMotion.matches) {
      state.index = target;
      syncFolioLayout();
      announce();
      if (landed) landed();
      if (options.arrived) options.arrived();
      return;
    }
    runSequence(target, false, landed, options);
  }

  /* Fetch, but don't show, what "go" would land on, so it need not wait. */
  function warmSheet(target) {
    const lo = Math.max(0, target - CONFIG.window);
    for (const work of state.works.slice(lo, target + CONFIG.window + 1)) {
      probePreview(state.works.indexOf(work));
    }
  }

  /* The same address a ?sheet= link uses, keeping any other parameters. */
  async function shareSheet(index) {
    const work = state.works[index];
    const url = new URL(window.location.href);
    url.searchParams.set('sheet', work.sheet);
    url.hash = '';
    if (navigator.share) {
      try {
        await navigator.share({ title: `${work.title}, ${state.title}`, url: url.href });
        return 'shared';
      } catch (error) {
        if (error.name === 'AbortError') return 'shared';   // closed without choosing
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      return 'copied';
    } catch (error) {
      console.error(error);
      return 'failed';
    }
  }

  /* The folio takes no input until a linked opening, or "go", has arrived. Browser shortcuts
     and Tab still work. */
  function holdInputDuringSequence() {
    const KEYS = new Set([
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
      'Enter', ' ', 'Escape', 'Home', '+', '=', '-', '_', 'i', 'I',
    ]);
    const hold = (event) => {
      if (!state.sequence) return;
      if (event.type === 'keydown'
        && (event.metaKey || event.ctrlKey || event.altKey || !KEYS.has(event.key))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of ['pointerdown', 'click', 'keydown', 'wheel',
      'gesturestart', 'gesturechange', 'gestureend']) {
      window.addEventListener(type, hold, { capture: true, passive: false });
    }
  }

  /* ---------- Start ---------- */

  async function init() {
    try {
      const { title, updated, works } = await loadFolioManifest();
      // The colophon runs from 2018 to the manifest's `updated` year, if it has a later one.
      if (/^\d{4}$/.test(updated) && updated > '2018') $('colophon-until').textContent = `–${updated}`;
      state.title = title;
      state.works = works;
    } catch (error) {
      console.error(error);
      dom.notice.textContent = 'The folio could not be loaded. Please refresh to try again.';
      dom.notice.hidden = false;
      return;
    }

    dom.logotype.textContent = state.title;
    dom.cover.setAttribute('aria-label', `Open ${state.title}`);
    dom.stage.setAttribute('aria-label', state.title);
    dom.back.setAttribute('aria-label', `Reopen ${state.title} at the end`);
    dom.folio.hidden = false;

    measure();
    setPhase('closed');
    renderCover();

    // A mouse press must not leave focus (and so a focus ring) on a cover.
    for (const el of [dom.cover, dom.back]) el.addEventListener('mousedown', (e) => e.preventDefault());
    for (const el of [dom.cover, dom.back]) {
      el.addEventListener('pointerdown', beginCoverDrag);
      el.addEventListener('pointermove', updateCoverDrag);
      el.addEventListener('pointerup', endCoverDrag);
      el.addEventListener('pointercancel', endCoverDrag);
      el.addEventListener('lostpointercapture', () => {
        const lost = state.coverDrag;
        setTimeout(() => { if (lost && state.coverDrag === lost) cancelCoverDrag(); }, 0);
      });
    }
    window.addEventListener('pointerup', endCoverDrag);
    window.addEventListener('pointercancel', endCoverDrag);
    window.addEventListener('click', (e) => { if (state.swallowClick) e.stopPropagation(); }, true);
    dom.cover.addEventListener('click', onFrontCoverClick);
    dom.back.addEventListener('click', onBackCoverClick);
    dom.stage.addEventListener('click', onStageClick);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('folio:settings', placeToggle);
    // Safety nets: a sheet must never be left part-way between the stacks.
    window.addEventListener('pointerup', endSheetDrag);
    window.addEventListener('pointercancel', endSheetDrag);
    window.addEventListener('blur', cancelDrag);
    window.addEventListener('contextmenu', cancelDrag);
    document.addEventListener('visibilitychange', cancelDrag);
    // Before the zoom layer, so that it too hears nothing during a linked opening.
    holdInputDuringSequence();
    // Before the zoom layer, so that it hears nothing while the drawer is out.
    if (window.createFolioDrawer) {
      drawer = window.createFolioDrawer({
        stage: dom.stage,
        say: zoomHooks.say,
        titles: state.works.map((work) => work.title),
        prices: state.works.map((work) => work.original),
        digital: state.works.map((work) => work.inMM === 0),
        current: currentSheet,
        go: goToSheet,
        share: shareSheet,
        warm: warmSheet,
        OpenCloseView: (index) => !!closeLook?.OpenCloseView(index),
        LeaveCloseView: (after, early, keep) => (closeLook ? closeLook.LeaveCloseView(after, early, keep) : after()),
        ReturnCloseView: (index, level) => closeLook?.ReturnCloseView(index, level),
      });
    }
    const markAll = () => state.works.forEach((_, i) => markIndex(i));
    markAll();                                   // whatever failed before the index existed
    window.addEventListener('offline', markAll);
    window.addEventListener('online', () => {
      markAll();
      for (const i of state.failed) probePreview(i);
    });
    // After the folio's own resize handler, so the zoom layer reads new positions.
    if (window.createFolioZoom) closeLook = window.createFolioZoom(zoomHooks);
    startSequence();
  }

  init();
})();
