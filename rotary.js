/* Rotary list: the sheet titles, ranged right and turning about one centre off to the
   right of the screen. Only the line in the middle is level, with its buttons beside
   it. drawer.js owns it and passes it the pointers, wheel and keys. Turning it only
   selects; the buttons act on the selection. "buy" does nothing yet. */
window.createFolioRotary = (hooks) => {
  'use strict';

  const { titles, say } = hooks;

  const ROTARY = {
    size: [15, 20],         // px, smallest and largest type, following window height
    floor: 11,              // px, the least it shrinks to so the longest title fits
    leading: 2.5,           // line pitch, in type sizes, measured at the right-hand ends
    step: 4.5,              // degrees between lines, less where the origin must be further off
    offscreen: 80,          // px the origin sits beyond the right edge of the window, at least
    bold: 0.045,            // extra stroke on the middle line, in type sizes
    gap: 24,                // px from the titles to the buttons
    pad: 20,                // px from the buttons to the sheet's right edge
    span: 241,              // px from the titles to that edge at least; spare goes to the left
    narrow: { gap: 10, pad: 8, span: 163 },   // the same on narrow screens
    throw: 0.3,             // seconds of travel a flick carries on for
    wheelIdle: 140,         // ms of quiet before a scroll settles on a line
    volume: 0.11,           // of the click
    faint: 0.12,            // of the ink left behind the credit line, on narrow screens
    fade: 32,               // px below the credit line over which it gets there
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const tight = window.matchMedia('(max-width: 600px)');         // as folio.css
  const last = titles.length - 1;

  const el = document.createElement('div');
  el.className = 'rotary';
  el.tabIndex = 0;
  el.setAttribute('role', 'listbox');
  el.setAttribute('aria-label', 'Sheets');
  const hit = document.createElement('div');      // where a swipe turns the list
  hit.className = 'rotary-hit';
  el.append(hit);
  const items = titles.map((title, i) => {
    const item = document.createElement('div');
    item.className = 'rotary-item';
    item.id = `rotary-${i}`;
    item.dataset.index = i;
    item.setAttribute('role', 'option');
    item.textContent = title;
    el.append(item);
    return item;
  });

  // Level with the middle line. .drawer-content keeps their presses from moving the drawer.
  const actions = document.createElement('div');
  actions.className = 'rotary-actions drawer-content';
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', 'Selected sheet');
  for (const name of ['go', 'share', 'buy']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = name;
    button.textContent = name;
    actions.append(button);
  }
  const [go, share, buy] = actions.children;

  /* "go" is for any other sheet; "share" and "buy" are for the one showing. */
  function enable() {
    const here = selected === current;
    go.disabled = here;
    share.disabled = buy.disabled = !here;
  }

  go.addEventListener('click', () => hooks.go(selected));

  let label = 0;
  share.addEventListener('click', async () => {
    const result = await hooks.share(selected);
    if (result === 'shared') return;              // the share menu said it all
    say(result === 'copied' ? 'Link copied' : 'The link could not be copied');
    share.style.width = `${share.offsetWidth}px`; // the sheet is sized round these
    share.textContent = result === 'copied' ? 'copied' : 'failed';
    clearTimeout(label);
    label = setTimeout(() => {
      share.textContent = 'share';
      share.style.width = '';
    }, 1600);
  });

  let pos = 0;              // which line is level; fractional only while moving
  let selected = -1;
  let current = 0;          // the sheet the folio is showing
  let home = -1;            // the sheet it was showing when the dial was last set
  let box = null;           // from drawer.js
  let pitch = 44;
  let radius = 560;
  let size = 16;
  let raf = 0;
  let aim = 0;              // the line being eased towards
  let drag = null;
  const wheel = { timer: 0, last: 0, from: 0, travel: 0 };

  /* ---------- Sound ---------- */

  let audio = null;
  let click = null;
  let clickedAt = 0;

  /* Browsers only allow sound once the visitor has pressed something. */
  function unlock() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!audio) {
      audio = new Context();
      // A very short, fast-dying tap of noise, like a tumbler dropping.
      const length = Math.round(audio.sampleRate * 0.012);
      click = audio.createBuffer(1, length, audio.sampleRate);
      const data = click.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp((-8 * i) / length);
    }
    if (audio.state !== 'running') audio.resume().catch(() => {});
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, unlock, true);

  function tick() {
    if (!audio || audio.state !== 'running') return;
    const now = performance.now();
    if (now - clickedAt < 28) return;             // a fast spin purrs rather than roars
    clickedAt = now;
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    source.buffer = click;
    filter.type = 'bandpass';
    filter.frequency.value = 2300;
    filter.Q.value = 1.4;
    gain.gain.value = ROTARY.volume;
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  }

  /* ---------- Drawing ---------- */

  function render() {
    if (!box) return;
    const step = pitch / radius;
    const reach = box.height / 2 + 200;
    items.forEach((item, i) => {
      const angle = (i - pos) * step;             // positive below the middle
      const y = radius * Math.sin(angle);
      const seen = Math.abs(angle) < 1.5 && Math.abs(y) < reach;
      item.style.visibility = seen ? '' : 'hidden';
      if (!seen) return;
      const x = box.cx + radius * (1 - Math.cos(angle));
      item.style.transform = `translate(${x}px, ${box.cy + y}px) translate(-100%, -50%) rotate(${-angle}rad)`;
      // Weight is an outline in the ink colour, so no letter moves or changes width.
      const weight = clamp(1 - Math.abs(i - pos), 0, 1);
      item.style.webkitTextStrokeWidth = `${(weight * ROTARY.bold * size).toFixed(3)}px`;
    });
  }

  function mark(index) {
    if (index === selected) return;
    if (items[selected]) items[selected].setAttribute('aria-selected', 'false');
    selected = index;
    if (!items[selected]) return;
    items[selected].setAttribute('aria-selected', 'true');
    el.setAttribute('aria-activedescendant', items[selected].id);
    enable();
  }

  /* Every movement by the visitor comes through here, so each line clicks as it passes. */
  function move(to) {
    pos = to;
    const index = clamp(Math.round(pos), 0, last);
    if (index !== selected) {
      mark(index);
      tick();
    }
    render();
  }

  /* The longest title and the buttons decide how wide the sheet is. Given the widest
     it may be, size the type and return the width it needs. */
  function fit(widest) {
    const { gap, pad, span } = tight.matches ? ROTARY.narrow : ROTARY;
    const beside = gap + actions.offsetWidth + pad;
    const margin = Math.max(0, span - beside);       // left of the longest title
    const room = Math.floor(widest - beside - margin);
    size = clamp(window.innerHeight * 0.019, ...ROTARY.size);
    el.classList.remove('is-capped');
    // To the fraction of a pixel: a title capped even slightly short loses its end.
    const measure = () => {
      el.style.fontSize = `${size}px`;
      return Math.ceil(Math.max(...items.map((item) => parseFloat(getComputedStyle(item).width))));
    };
    let longest = measure();
    if (longest > room) {
      size = Math.max(ROTARY.floor, Math.floor((size * room * 10) / longest) / 10);
      longest = measure();
    }
    // Only type already at its smallest is ever cut short.
    if (longest > room) {
      longest = room;
      el.style.setProperty('--room', `${room}px`);
      el.classList.add('is-capped');
    }
    const cx = margin + longest;                     // where the level line ends
    return { cx, gap, width: cx + beside };
  }

  function layout(next) {
    box = next;
    el.style.left = `${box.left}px`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    hit.style.width = `${box.width}px`;
    actions.style.left = `${box.left + box.cx + box.gap}px`;
    actions.style.top = `${box.cy}px`;
    const mask = box.credit
      ? `linear-gradient(rgb(0 0 0 / ${ROTARY.faint}) ${box.credit}px, #000 ${box.credit + ROTARY.fade}px)`
      : '';
    el.style.webkitMaskImage = mask;
    el.style.maskImage = mask;

    pitch = size * ROTARY.leading;
    radius = Math.max(
      pitch / ((ROTARY.step * Math.PI) / 180),
      box.clear + ROTARY.offscreen,
      box.height * 0.55,            // any tighter and the arc turns back before the edges
    );
    render();
  }

  /* ---------- Motion ---------- */

  const stop = () => {
    cancelAnimationFrame(raf);
    clearTimeout(wheel.timer);
    raf = 0;
    wheel.timer = 0;
  };

  /* The dial has come to rest. */
  function announce() {
    say(`Sheet ${selected + 1} of ${titles.length}: ${titles[selected]}`);
    if (selected !== current) hooks.warm(selected);    // ready in case of "go"
  }

  /* Ease onto a line, setting off at the speed it was thrown (lines per second). */
  function goTo(index, velocity = 0) {
    stop();
    const target = clamp(index, 0, last);
    aim = target;
    const from = pos;
    const distance = target - from;
    if (!distance) return move(target);
    if (reducedMotion.matches) {
      move(target);
      return announce();
    }
    const tau = velocity && distance / velocity > 0 ? clamp(distance / velocity, 0.07, 0.26) : 0.09;
    let start = null;
    const frame = (now) => {
      if (start === null) start = now - 16;
      const left = distance * Math.exp(-(now - start) / 1000 / tau);
      const done = Math.abs(left) < 0.012;
      move(done ? target : target - left);
      if (done) {
        raf = 0;
        announce();
      } else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  /* The list gives a little past either end. */
  const stretch = (n) => (n < 0 ? n * 0.3 : n > last ? last + (n - last) * 0.3 : n);

  return {
    el,
    actions,
    fit,
    layout,

    /* As the drawer is called out, silently: the dial is as it was left, unless the
       folio has since moved, when the sheet now showing comes to the middle. */
    sync(index) {
      stop();
      current = clamp(index, 0, last);
      pos = current === home ? clamp(Math.round(pos), 0, last) : current;
      home = current;
      mark(pos);
      enable();
      render();
    },

    /* The folio has turned to another sheet. */
    forget() {
      home = -1;
    },

    /* Put away while still moving: come to rest where it was heading. */
    rest() {
      if (!raf && !wheel.timer) return;
      pos = raf ? aim : clamp(Math.round(pos), 0, last);
      stop();
      mark(pos);
      render();
    },

    contains: (node) => node === hit || (node instanceof Element && node.parentNode === el),

    /* A finger down stops a spinning list, and that press selects nothing. */
    press(node) {
      const spinning = !!raf || !!wheel.timer;
      stop();
      const index = node.dataset.index;
      return { index: spinning || index === undefined ? null : Number(index) };
    },

    tap({ index }) {
      goTo(index === null ? Math.round(pos) : index);
    },

    dragStart(y, t) {
      drag = { y, from: pos, samples: [{ t, pos }] };
    },

    dragMove(y, t) {
      if (!drag) return;
      move(stretch(drag.from - (y - drag.y) / pitch));      // swipe up for later sheets
      drag.samples.push({ t, pos });
      if (drag.samples.length > 8) drag.samples.shift();
    },

    release(t) {
      if (!drag) return;
      const recent = drag.samples.filter((s) => t - s.t < 100);
      drag = null;
      let v = 0;
      if (recent.length > 1) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        if (b.t > a.t) v = clamp(((b.pos - a.pos) / (b.t - a.t)) * 1000, -60, 60);
      }
      goTo(Math.round(pos + v * ROTARY.throw), v);
    },

    /* Settle on the nearest line after an interrupted gesture. */
    snap() {
      drag = null;
      goTo(Math.round(pos));
    },

    step(by) {
      goTo((raf ? aim : Math.round(pos)) + by);      // quick presses add up
    },

    wheel(event) {
      if (event.ctrlKey || !event.deltaY) return;           // ctrl is a trackpad pinch
      const now = performance.now();
      if (!wheel.timer || now - wheel.last > ROTARY.wheelIdle) {
        stop();
        wheel.from = Math.round(pos);
        wheel.travel = 0;
      }
      wheel.last = now;
      cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(wheel.timer);
      const dy = event.deltaY * [1, 16, pitch][event.deltaMode];
      wheel.travel += dy;
      // One notch of a mouse wheel is never more than one line.
      move(clamp(pos + clamp(dy / pitch, -1, 1), -0.25, last + 0.25));
      wheel.timer = setTimeout(() => {
        wheel.timer = 0;
        let to = Math.round(pos);
        if (to === wheel.from) to += Math.sign(wheel.travel);   // a small notch still counts
        goTo(to);
      }, ROTARY.wheelIdle);
    },
  };
};
