/* Protractor: the ruler's partner in the close look. A half circle of degree ticks with
   the title at its centre; with "Text Descriptions" on, the words sit below and the
   shape becomes an arch. Along the foot runs a rule to the artwork's scale, in mm, or px for a digital painting. zoom.js creates it, draws it and passes it drags, and is told
   of every turn so that the artwork can follow. */
window.CreateFolioProtractor = (text, reducedMotion, onTurn) => {
  'use strict';

  const PROTRACTOR = {
    pad: 14,              // px either side of the description, as under it (folio.css)
    measure: 32,          // the description's width, in its own type size: this sets the size
    screen: 8,            // px kept clear of the screen's sides and top
    inset: 14,            // px from the paper's edge to the ticks
    foot: 10,             // px of paper below the base line
    titleDrop: 8,         // px the title's box reaches below the base line
    // The rule along the foot.
    strip: 30,            // px it adds to the height, before "Large Type"
    ruleTicks: { whole: 10, half: 7, part: 4 },
    ruleGap: 3,           // px, finer divisions than this are left out
    ruleLabel: 30,        // px at least between numbers, before "Large Type"
    // Tick lengths and places as shares of the radius, as the drawn gauge has them.
    whole: .12,           // every 10 degrees
    half: .10,            // every 5
    part: .067,           // every 1
    inner: [.625, .715],  // the inside ring, every 10
    quarter: .805,        // its 12 and 6 o'clock dashes reach further out
    snap: 3,              // degrees: heading for zero and this near, it goes there
    spring: { stiffness: 320, damping: 17 },   // overshoots a little, so the snap is felt
  };

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const SVG = 'http://www.w3.org/2000/svg';

  const el = document.createElement('div');
  el.className = 'zoom-protractor';
  el.setAttribute('aria-hidden', 'true');
  const paper = document.createElement('div');    // the ruler's material, cut to this shape
  paper.className = 'zoom-ruler-paper';
  const svg = document.createElementNS(SVG, 'svg');
  const grip = document.createElement('div');     // the title row and below: drags it
  grip.className = 'zoom-protractor-grip';
  const rule = document.createElementNS(SVG, 'svg');
  rule.setAttribute('class', 'zoom-protractor-rule');
  const about = document.createElement('p');
  about.className = 'zoom-about';
  about.textContent = text;
  about.hidden = !text;
  const dial = document.createElement('div');     // the half circle above the X: swipe to turn
  dial.className = 'zoom-protractor-dial';
  const readout = document.createElement('div');  // the angle, above the X
  readout.className = 'zoom-protractor-angle';
  // The signs hang off either side, so the number alone is centred.
  const Sign = (text, side) => {
    const sign = document.createElement('span');
    sign.textContent = text;
    sign.style.cssText = `position: absolute; ${side}: 100%`;
    return sign;
  };
  const minus = Sign('\u2212', 'right');
  const degree = Sign('°', 'left');
  el.append(paper, svg, dial, grip, readout, about, rule);

  let turn = 0;             // degrees, clockwise; fractional only while moving
  let told = 0;             // the turn zoom.js last heard of
  let from = null;          // where the present swipe set out from
  let frame = 0;
  let face = null;          // what the ticks are drawn from, set by each draw

  const offset = { x: 0, y: 0 };    // how far it has been dragged from bottom centre
  let limit = null;                 // how far it may go, from the last draw

  /* As wide as the description plus its padding, made smaller only to fit the screen. */
  function Size(vw, vh, strip) {
    const type = parseFloat(getComputedStyle(about).fontSize) || 15;
    let width = Math.min(PROTRACTOR.measure * type + 2 * PROTRACTOR.pad, vw - 2 * PROTRACTOR.screen);
    let below = PROTRACTOR.foot;
    for (let pass = 0; pass < 2; pass++) {        // narrower words run longer
      about.style.width = `${width - 2 * PROTRACTOR.pad}px`;
      below = Math.max(PROTRACTOR.foot, about.offsetHeight);     // nothing while hidden
      width = Math.min(width, 2 * (vh - below - strip - 20 - PROTRACTOR.screen));
    }
    return { width, below };
  }

  /* Degree ticks about (cx, cy), those of a whole turned dial that are above the base
     line. The inside ring leaves out any that would cross the title. */
  function Ticks(cx, cy, radius, title) {
    let fine = '';
    let bold = '';
    let inner = '';
    const line = (degrees, from, to) => {
      const a = (degrees * Math.PI) / 180;
      const at = (r) => `${(cx - r * Math.cos(a)).toFixed(2)} ${(cy - r * Math.sin(a)).toFixed(2)}`;
      return `M${at(from)}L${at(to)}`;
    };
    for (let mark = 0; mark < 360; mark++) {
      let degrees = (((mark + turn) % 360) + 360) % 360;    // where it has turned to
      if (degrees > 359.99) degrees = 0;
      if (degrees > 180.01) continue;
      const length = mark % 10 === 0 ? PROTRACTOR.whole : mark % 5 === 0 ? PROTRACTOR.half : PROTRACTOR.part;
      const tick = line(degrees, radius, radius * (1 - length));
      if (mark % 5 === 0) bold += tick;
      else fine += tick;
      if (mark % 10 || degrees < 1 || degrees > 179) continue;
      const [near, far] = PROTRACTOR.inner.map((share) => radius * share);
      const a = (degrees * Math.PI) / 180;
      const crosses = Math.abs(near * Math.cos(a)) < title.width / 2 + 6 && near * Math.sin(a) < title.height;
      // By the dial's own mark, so the long dashes turn with it.
      const end = mark % 180 === 90 ? radius * PROTRACTOR.quarter : far;
      if (!crosses) inner += line(degrees, near, end);
    }
    return `<path d="${fine}"/><path class="is-bold" d="${bold}"/><path d="${inner}"/>`;
  }

  /* Ticks standing on the bottom edge, numbers above, the unit's name in place of the
     zero. `length` is the screen length of one `name`: a millimetre or a pixel. */
  function Rule(width, strip, scale, type) {
    rule.style.display = strip ? '' : 'none';
    if (!strip) return;
    const { name, length } = scale;
    const dpr = window.devicePixelRatio || 1;
    const { pad, ruleTicks, ruleGap, ruleLabel } = PROTRACTOR;
    const span = width - 2 * pad;
    const part = [1, 5, 10, 50, 100, 500].find((n) => n * length >= ruleGap) || 1000;
    const every = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000]
      .find((n) => n % part === 0 && n * length >= ruleLabel * type) || 5000;
    const whole = [10, 100, 1000].find((n) => n > part) || 10000;    // the long ticks
    let d = '';
    let numbers = '';
    for (let mark = 0; mark * length <= span + 0.01; mark += part) {
      const x = pad + mark * length;
      const h = mark % whole === 0 ? ruleTicks.whole
        : mark % (whole / 2) === 0 ? ruleTicks.half : ruleTicks.part;
      d += `M${Math.round((x - 0.5) * dpr) / dpr} ${strip}h1v${-h}h-1z`;
      if (mark % every === 0) {
        numbers += `<text x="${x}" y="${strip - ruleTicks.whole - 4}" text-anchor="middle">${mark || name}</text>`;
      }
    }
    rule.setAttribute('width', width);
    rule.setAttribute('height', strip);
    rule.innerHTML = `<path d="${d}"/>${numbers}`;
  }

  /* The whole degrees shown: from -179 to 180. */
  function Angle() {
    const whole = ((Math.round(turn) % 360) + 360) % 360;
    return whole > 180 ? whole - 360 : whole;
  }

  /* The dial's face: ticks and angle. All that changes as it turns. */
  function Paint() {
    if (!face) return;
    const { radius, title, cross } = face;
    const angle = Angle();
    readout.textContent = angle ? Math.abs(angle) : '';
    if (angle) readout.append(degree);
    if (angle < 0) readout.prepend(minus);
    const reach = radius - PROTRACTOR.inset;
    svg.innerHTML = Ticks(radius, radius, reach, title);
    // Half way between the foot of the inside ring and the top of the close X.
    const ring = radius - reach * PROTRACTOR.inner[0];
    readout.style.top = `${(ring + cross - readout.offsetHeight) / 2}px`;
    Tell();
  }

  /* Pass on how far the dial has turned, and the point the ticks turn about. */
  function Tell() {
    const by = turn - told;
    if (!by) return;
    told = turn;                  // first, as the redraw that follows comes back here
    onTurn(by, {
      x: el.offsetLeft + face.radius + offset.x,
      y: el.offsetTop + face.radius + offset.y,
    });
  }

  function Stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /* Come to rest on `target`, springing past it and back. */
  function Settle(target) {
    Stop();
    if (reducedMotion.matches) {
      turn = target;
      return Paint();
    }
    let velocity = 0;
    let previous = performance.now();
    const step = (now) => {
      let remaining = clamp((now - previous) / 1000, 0, 0.064);
      previous = now;
      const { stiffness, damping } = PROTRACTOR.spring;
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        velocity += (-stiffness * (turn - target) - damping * velocity) * dt;
        turn += velocity * dt;
        remaining -= dt;
      }
      const done = Math.abs(turn - target) < 0.05 && Math.abs(velocity) < 0.5;
      if (done) turn = target;
      Paint();
      frame = done ? 0 : requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  return {
    el,
    dial,

    /* Where it has been dragged and turned to, to carry to the next sheet. */
    Save: () => ({ x: offset.x, y: offset.y, turn: Angle() || 0 }),

    /* Before the first draw. The sheet is given its angle separately, so don't swing it. */
    Restore(saved) {
      offset.x = saved.x;
      offset.y = saved.y;
      turn = told = saved.turn;
    },

    /* A swipe on the dial: `TurnBy` takes its whole sideways travel in px, and the ticks
       at the top keep pace with it. */
    TurnStart() {
      Stop();
      turn = Angle() || 0;
      from = turn;
    },

    TurnBy(travel) {
      if (from === null || !face) return;
      turn = from + (travel / (face.radius - PROTRACTOR.inset)) * (180 / Math.PI);
      Paint();
    },

    /* Let go heading for zero and close to it, it snaps there. Setting out from zero,
       a degree or two stays as it was put. Otherwise it rests on a whole degree. */
    TurnEnd() {
      if (from === null) return;
      const angle = Angle();
      const homing = Math.abs(angle) <= PROTRACTOR.snap && Math.abs(angle) < Math.abs(from);
      from = null;
      turn = angle;
      if (!homing) return Paint();
      Settle(0);
    },

    /* Draw at lift `t` and set the title at the centre. */
    Draw(t, { vw, vh, title, scale }) {
      // No scale: no rule, and no room for one.
      const type = parseFloat(getComputedStyle(about).getPropertyValue('--type')) || 1;
      const strip = scale ? Math.round(PROTRACTOR.strip * type) : 0;
      const { width, below } = Size(vw, vh, strip);
      const radius = width / 2;
      const height = radius + below + strip;
      Rule(width, strip, scale, type);
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.marginLeft = `${-width / 2}px`;
      paper.style.height = `${height}px`;
      paper.style.borderRadius = `${radius}px ${radius}px 6px 6px`;
      about.style.top = `${radius}px`;

      const box = { width: title ? title.offsetWidth : 0, height: title ? title.offsetHeight : 0 };
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      const row = Math.max(0, box.height - PROTRACTOR.titleDrop);
      grip.style.top = `${radius - row}px`;
      dial.style.height = `${radius - row}px`;
      dial.style.clipPath = `circle(${radius}px at ${radius}px ${radius}px)`;
      // The top of the close X, from the top of the protractor.
      const icon = title?.querySelector('.zoom-dismiss');
      const cross = icon
        ? radius + PROTRACTOR.titleDrop - box.height
          + icon.getBoundingClientRect().top - title.getBoundingClientRect().top
        : radius - row;
      face = { radius, title: box, cross };
      Paint();

      // The title stays on screen at the top, and the foot at the bottom.
      const base = el.offsetTop + radius;
      limit = {
        x: vw / 2,
        top: Math.min(0, row + PROTRACTOR.screen - base),
        bottom: Math.max(0, vh - el.offsetTop - height),
      };
      offset.x = clamp(offset.x, -limit.x, limit.x);
      offset.y = clamp(offset.y, limit.top, limit.bottom);
      el.style.opacity = t;
      el.style.transform = `translate(${offset.x}px, ${offset.y}px)`;

      if (!title) return;
      Object.assign(title.style, {
        left: `${vw / 2 + offset.x}px`,
        top: `${base + offset.y + PROTRACTOR.titleDrop - box.height}px`,
        bottom: 'auto',
        translate: '-50% 0',
        clipPath: '',
      });
    },

    Move(dx, dy) {
      if (!limit) return;
      offset.x = clamp(offset.x + dx, -limit.x, limit.x);
      offset.y = clamp(offset.y + dy, limit.top, limit.bottom);
    },
  };
};
