/* Protractor: the ruler's partner in the close look. A half circle of degree ticks with
   the title at its centre; with "Text Descriptions" on, the words sit below and the
   shape becomes an arch. zoom.js creates it, draws it and passes it drags. */
window.CreateFolioProtractor = (text) => {
  'use strict';

  const PROTRACTOR = {
    pad: 14,              // px either side of the description, as under it (folio.css)
    measure: 32,          // the description's width, in its own type size: this sets the size
    screen: 8,            // px kept clear of the screen's sides and top
    inset: 14,            // px from the paper's edge to the ticks
    foot: 10,             // px of paper below the base line
    titleDrop: 8,         // px the title's box reaches below the base line
    // Tick lengths and places as shares of the radius, as the drawn gauge has them.
    whole: .12,           // every 10 degrees
    half: .10,            // every 5
    part: .067,           // every 1
    inner: [.625, .715],  // the inside ring, every 10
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
  const about = document.createElement('p');
  about.className = 'zoom-about';
  about.textContent = text;
  about.hidden = !text;
  el.append(paper, svg, grip, about);

  const offset = { x: 0, y: 0 };    // how far it has been dragged from bottom centre
  let limit = null;                 // how far it may go, from the last draw

  /* As wide as the description plus its padding, made smaller only to fit the screen. */
  function Size(vw, vh) {
    const type = parseFloat(getComputedStyle(about).fontSize) || 15;
    let width = Math.min(PROTRACTOR.measure * type + 2 * PROTRACTOR.pad, vw - 2 * PROTRACTOR.screen);
    let below = PROTRACTOR.foot;
    for (let pass = 0; pass < 2; pass++) {        // narrower words run longer
      about.style.width = `${width - 2 * PROTRACTOR.pad}px`;
      below = Math.max(PROTRACTOR.foot, about.offsetHeight);     // nothing while hidden
      width = Math.min(width, 2 * (vh - below - 20 - PROTRACTOR.screen));
    }
    return { width, below };
  }

  /* Degree ticks about (cx, cy). The inside ring leaves out any that would cross the title. */
  function Ticks(cx, cy, radius, title) {
    let fine = '';
    let bold = '';
    let inner = '';
    const line = (degrees, from, to) => {
      const a = (degrees * Math.PI) / 180;
      const at = (r) => `${(cx - r * Math.cos(a)).toFixed(2)} ${(cy - r * Math.sin(a)).toFixed(2)}`;
      return `M${at(from)}L${at(to)}`;
    };
    for (let degrees = 0; degrees <= 180; degrees++) {
      const length = degrees % 10 === 0 ? PROTRACTOR.whole : degrees % 5 === 0 ? PROTRACTOR.half : PROTRACTOR.part;
      const tick = line(degrees, radius, radius * (1 - length));
      if (degrees % 5 === 0) bold += tick;
      else fine += tick;
      if (degrees % 10 || !degrees || degrees === 180) continue;
      const [near, far] = PROTRACTOR.inner.map((share) => radius * share);
      const a = (degrees * Math.PI) / 180;
      const crosses = Math.abs(near * Math.cos(a)) < title.width / 2 + 6 && near * Math.sin(a) < title.height;
      if (!crosses) inner += line(degrees, near, far);
    }
    return `<path d="${fine}"/><path class="is-bold" d="${bold}"/><path d="${inner}"/>`;
  }

  return {
    el,

    /* Draw at lift `t` and set the title at the centre. */
    Draw(t, { vw, vh, title }) {
      const { width, below } = Size(vw, vh);
      const radius = width / 2;
      const height = radius + below;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
      el.style.marginLeft = `${-width / 2}px`;
      paper.style.height = `${height}px`;
      paper.style.borderRadius = `${radius}px ${radius}px 6px 6px`;
      about.style.top = `${radius}px`;

      const box = { width: title ? title.offsetWidth : 0, height: title ? title.offsetHeight : 0 };
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      svg.innerHTML = Ticks(radius, radius, radius - PROTRACTOR.inset, box);
      const row = Math.max(0, box.height - PROTRACTOR.titleDrop);
      grip.style.top = `${radius - row}px`;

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
