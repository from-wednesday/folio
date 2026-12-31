/* Rotary list: the sheet titles, ranged right and turning about one centre off to the
   right of the screen. Only the line in the middle is level, with its buttons beside
   it. drawer.js owns it and passes it the pointers, wheel and keys. Turning it only
   selects; the buttons act on the selection, and pressing the chosen title again visits
   it with the index left out. A fixed dot marks the chosen place. "info" opens info mode. */
window.createFolioRotary = (hooks) => {
  'use strict';

  const { titles, prices, digital = [], say } = hooks;

  const ROTARY = {
    size: [15, 20],         // px, smallest and largest type, following window height
    floor: 11,              // px, the least it shrinks to so the longest title fits
    leading: 2.5,           // line pitch, in type sizes, measured at the right-hand ends
    step: 4.5,              // degrees between lines, less where the origin must be further off
    offscreen: 80,          // px the origin sits beyond the right edge of the window, at least
    bold: 0.045,            // extra stroke on the middle line, in type sizes
    share: 3,               // the sheet is this many times the list's width, room permitting
    most: 0.7,              // of the window: as wide as it goes for the sake of looks
    margin: 26,             // px left of the longest title
    gap: 24,                // px at least between the titles and the button bar
    pad: 20,                // px at least from the bar to the sheet's right edge
    noteGap: 24,            // px between the button bar and each block of info text
    dot: 12,                // px from where the level line ends to the middle of the dot
    narrow: { margin: 12, gap: 14, pad: 8, dot: 7 },   // the same on narrow screens
    throw: 0.3,             // seconds of travel a flick carries on for
    wheelIdle: 140,         // ms of quiet before a scroll settles on a line
    morph: 240,             // ms for the bar to change faces after a visit
    settle: 180,            // ms of stillness on the showing sheet before "go" gives way
    volume: 0.08,           // of the click
    faint: 0.12,            // of the ink left behind the credit line, on narrow screens
    fade: 32,               // px below the credit line over which it gets there
  };

  const ENQUIRY = {
    address: 'hello@from-wednesday.au',
    subject: 'an enquiry from your folio',
    body: 'Hello Wednesday. I have a question about one of your artworks: ',   // the title follows
  };

  const PURCHASE = {
    subject: "I'd like to make a purchase from your folio",
    body: "Hello Wednesday. I'm interested in purchasing one of your artworks: ",   // the title follows
  };

  const { reducedMotion } = window.folioA11y;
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
  const dot = document.createElement('div');      // marks the chosen place; the list moves past it
  dot.className = 'rotary-dot';
  dot.setAttribute('aria-hidden', 'true');
  el.append(dot);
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

  // Level with the middle line: one bar with two faces. .drawer-content keeps its
  // presses from moving the drawer.
  const actions = document.createElement('div');
  actions.className = 'rotary-actions drawer-content';
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', 'Selected sheet');
  actions.innerHTML = `
    <svg aria-hidden="true"><path class="rotary-outline"/><path class="rotary-split"/></svg>
    <button type="button" data-action="go">go</button>
    <button type="button" data-action="info">info</button>
    <button type="button" data-action="share">share</button>`;
  const outline = actions.querySelector('.rotary-outline');
  const split = actions.querySelector('.rotary-split');
  const [go, info, share] = actions.querySelectorAll('button');
  const bar = { w: 0, h: 0 };

  /* Info mode's words, one block above the bar and its mirror below. */
  const notes = ['above', 'below'].map((place) => {
    const note = document.createElement('div');
    note.className = `rotary-note rotary-note-${place}`;
    return note;
  });
  const [above, below] = notes;
  above.innerHTML = '<p class="rotary-price"><span></span> plus postage</p><p></p>';
  below.textContent = 'Interested in an archival print, custom framing, or something specific about this piece? Get in touch to discuss options.';
  const [priceLine, status] = above.children;
  const dollars = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });
  let infoContent = false;

  /* A second press on "enquire" or "buy" suggests the email never opened, so the
     address is written out instead. */
  let emailTried = false;
  let purchaseTried = false;
  let soldOut = false;        // the original has gone: "buy" only gives under the finger
  const contact = document.createElement('dialog');
  contact.className = 'contact';
  contact.setAttribute('aria-label', 'Email address');
  contact.innerHTML = `
    <div class="contact-box">
      <div class="contact-row">
        <span class="contact-address">${ENQUIRY.address}</span>
        <button type="button" aria-live="polite" autofocus>copy</button>
      </div>
      <p></p>
    </div>`;
  document.body.append(contact);
  const address = contact.querySelector('.contact-address');
  const copy = contact.querySelector('button');
  const message = contact.querySelector('p');

  function showContact(text) {
    copy.textContent = 'copy';
    message.textContent = text;
    contact.showModal();
  }

  function email({ subject, body }) {
    const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + titles[current])}`;
    window.location.href = `mailto:${ENQUIRY.address}?${query}`;
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(ENQUIRY.address);
      copy.textContent = 'copied';
    } catch (error) {
      console.error(error);
      window.getSelection().selectAllChildren(address);   // ready to copy by hand
      copy.textContent = 'failed';
    }
  }

  /* While it is up, nothing behind hears anything. These listen before drawer.js and
     zoom.js do, so the modal's own presses are dealt with here too. */
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click',
    'keydown', 'wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, (event) => {
      if (!contact.open) return;
      event.stopImmediatePropagation();
      const escape = type === 'keydown' && event.key === 'Escape';
      if (escape) event.preventDefault();
      // The dialog itself is only hit outside its box.
      if (escape || (type === 'click' && event.target === contact)) contact.close();
      else if (type === 'click' && event.target === copy) copyAddress();
    }, true);
  }

  /* Swap the bar between info | share and buy | enquire, with the words to match. */
  function SetInfoContent(on) {
    infoContent = on;
    emailTried = false;
    purchaseTried = false;
    hold(false);
    clearTimeout(label);
    info.textContent = on ? 'buy' : 'info';
    share.textContent = on ? 'enquire' : 'share';
    const price = prices[current];
    const isDigital = digital[current];
    status.textContent = isDigital
      ? 'This is a digital painting. No physical original exists. This work is available exclusively as an archival print.'
      : price > 0
        ? 'This original is available for purchase. Ships flat in rigid archival packaging.'
        : 'The original of this work is no longer available (private collection / retained by artist).';
    status.hidden = !isDigital && price === null;
    soldOut = on && !isDigital && price === 0;
    info.classList.toggle('is-unavailable', soldOut);
    if (soldOut) info.setAttribute('aria-disabled', 'true');
    else info.removeAttribute('aria-disabled');
    priceLine.hidden = isDigital || !(price > 0);
    priceLine.firstElementChild.textContent = price > 0 ? `AU$${dollars.format(price)}` : '';
    for (const note of notes) note.classList.toggle('is-shown', on);
    render();
  }

  /* m runs from 0, the sheet showing (info | share), to 1, any other (go). The left
     end sharpens from a round cap to a point, towards the title, as the split closes. */
  function morph(m) {
    const w = bar.w - 0.5;
    const h = bar.h - 0.5;
    const r = (bar.h - 1) / 2;
    const mid = bar.h / 2;
    const left = 0.5;
    const shoulder = left + r;
    const mix = (round, point) => (round + (point - round) * m).toFixed(2);
    const k = 0.5523 * r;                          // a quarter circle, as a curve
    // Each half of the left end: the two control points of a curve to the tip.
    const x1 = mix(shoulder - k, shoulder - r / 3);
    const x2 = mix(left, left + r / 3);
    const y1 = mix(0.5, 0.5 + r / 3);
    const y2 = mix(mid - k, mid - r / 3);
    outline.setAttribute('d', `M${shoulder} 0.5H${w - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${shoulder}`
      + `C${x1} ${(bar.h - y1).toFixed(2)} ${x2} ${(bar.h - y2).toFixed(2)} ${left} ${mid}`
      + `C${x2} ${y2} ${x1} ${y1} ${shoulder} 0.5Z`);
    const half = (r * clamp(1 - 2 * m, 0, 1));     // the divider draws in from the middle
    split.setAttribute('d', half ? `M${bar.w / 2} ${mid - half}V${mid + half}` : '');
    for (const [button, seen] of [[go, 2 * m - 1], [info, 1 - 2 * m], [share, 1 - 2 * m]]) {
      const shown = clamp(seen, 0, 1);
      if (!shown && document.activeElement === button) el.focus({ preventScroll: true });
      button.style.opacity = shown;
      button.style.visibility = shown ? '' : 'hidden';
    }
    actions.classList.toggle('is-go', m > 0.5);
    // The words belong to the sheet showing, so they leave as the dial turns away.
    for (const note of notes) note.style.opacity = clamp(1 - 2 * m, 0, 1);
  }

  /* While a sold "buy" is held, its label shrinks and the words saying why swell. */
  function hold(on) {
    info.classList.toggle('is-held', on);
    status.classList.toggle('is-held', on);
  }
  // On the window, as drawer.js keeps the bar's presses from reaching the button.
  const holdKey = (event) => event.key === 'Enter' || event.key === ' ';
  window.addEventListener('pointerdown', (event) => {
    if (soldOut && event.button === 0 && info.contains(event.target)) hold(true);
  }, true);
  window.addEventListener('keydown', (event) => {
    if (soldOut && holdKey(event) && event.target === info) hold(true);
  }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => hold(false), true);
  }
  window.addEventListener('blur', () => hold(false));    // the window only, not focus moving
  window.addEventListener('keyup', (event) => { if (holdKey(event)) hold(false); }, true);

  go.addEventListener('click', () => hooks.go(selected));
  info.addEventListener('click', () => {
    if (!infoContent) return hooks.info();
    if (soldOut) return say(status.textContent);     // for those who can't see it swell
    if (purchaseTried) {
      return showContact(`Please email me to let me know you'd like to purchase "${titles[current]}". I will reply from my personal email.`);
    }
    purchaseTried = true;
    email(PURCHASE);
  });

  let label = 0;
  share.addEventListener('click', async () => {
    if (infoContent) {                            // "enquire": an email about the sheet showing
      if (emailTried) {
        return showContact(`email me and let me know what I can help with concerning this piece ${titles[current]} I will reply from my personal email.`);
      }
      emailTried = true;
      email(ENQUIRY);
      return;
    }
    const result = await hooks.share(selected);
    if (infoContent) return;
    if (result === 'shared') return;              // the share menu said it all
    say(result === 'copied' ? 'Link copied' : 'The link could not be copied');
    share.textContent = result === 'copied' ? 'copied' : 'failed';
    clearTimeout(label);
    label = setTimeout(() => { share.textContent = 'share'; }, 1600);
  });

  let pos = 0;              // which line is level; fractional only while moving
  let selected = -1;
  let current = 0;          // the sheet the folio is showing
  let home = -1;            // the sheet it was showing when the dial was last set
  let box = null;           // from drawer.js
  // Left-handed, x is mirrored within the list: everything else is worked out unflipped.
  const across = (x) => (box.flip ? box.width - x : x);
  let pitch = 44;
  let radius = 560;
  let size = 16;
  let raf = 0;
  let fading = 0;           // how much "go" is left in the bar after a visit
  let fadeRaf = 0;
  let visits = 0;           // so a late landing can't disturb a newer state
  let visiting = false;     // the bar waits for the sheet to land
  let settling = 0;         // timer before "go" gives way
  let aim = 0;              // the line being eased towards
  let tapped = null;        // the line a press has just sent for, while on its way
  let following = false;    // turning after the folio, so the bar holds still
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
    const m = Math.max(fading, following ? 0 : clamp(Math.abs(pos - current), 0, 1));
    const words = infoContent ? clamp(1 - 2 * m, 0, 1) : 0;
    // Where the words are, in the list's own coordinates.
    const areas = words ? notes.map((note, i) => {
      const middle = across(parseFloat(note.style.left) - box.left);
      return {
        left: middle - note.offsetWidth / 2,
        y: parseFloat(note.style.top) + (i ? 1 : -1) * note.offsetHeight / 2,   // its middle
        half: note.offsetHeight / 2,
      };
    }) : [];
    items.forEach((item, i) => {
      const angle = (i - pos) * step;             // positive below the middle
      const y = radius * Math.sin(angle);
      const seen = Math.abs(angle) < 1.5 && Math.abs(y) < reach;
      item.style.visibility = seen ? '' : 'hidden';
      if (!seen) return;
      const x = box.cx + radius * (1 - Math.cos(angle));
      item.style.transform = `translate(${across(x)}px, ${box.cy + y}px) `
        + `translate(${box.flip ? 0 : -100}%, -50%) rotate(${box.flip ? angle : -angle}rad)`;
      // A title curving into the words fades back while they are there.
      const under = Math.max(0, ...areas.map((a) => clamp((x - a.left + 12) / 24, 0, 1)
        * clamp((a.half + pitch / 2 - Math.abs(box.cy + y - a.y)) / 12, 0, 1)));
      item.style.opacity = under ? (1 - (1 - ROTARY.faint) * under * words).toFixed(3) : '';
      // Weight is an outline in the ink colour, so no letter moves or changes width.
      const weight = clamp(1 - Math.abs(i - pos), 0, 1);
      item.style.webkitTextStrokeWidth = `${(weight * ROTARY.bold * size).toFixed(3)}px`;
      item.style.setProperty('--weight', `${(weight * 100).toFixed(1)}%`);    // and its blackness
    });
    // The bar follows the dial, as the weight does.
    morph(m);
  }

  function mark(index) {
    if (index === selected) return;
    if (items[selected]) items[selected].setAttribute('aria-selected', 'false');
    selected = index;
    if (!items[selected]) return;
    items[selected].setAttribute('aria-selected', 'true');
    el.setAttribute('aria-activedescendant', items[selected].id);
  }

  /* Every movement by the visitor comes through here, so each line clicks as it passes. */
  function move(to) {
    pos = to;
    const index = clamp(Math.round(pos), 0, last);
    if (index !== selected) {
      mark(index);
      tick();
    }
    // Once a whole line away, "go" stays until the dial is still on the showing sheet again.
    if (!following && Math.abs(pos - current) >= 1) {
      cancelAnimationFrame(fadeRaf);
      fading = 1;
    }
    settleBar();
    render();
  }

  /* Each movement starts the wait afresh, so passing the showing sheet changes nothing. */
  function settleBar() {
    clearTimeout(settling);
    if (visiting || fading < 1 || Math.round(pos) !== current) return;
    settling = setTimeout(fadeGo, ROTARY.settle);
  }

  /* The bar is being set afresh: drop anything pending. */
  function resetBar() {
    clearTimeout(settling);
    cancelAnimationFrame(fadeRaf);
    visits++;
    visiting = false;
    fading = 0;
  }

  /* The list takes about a third of the sheet, the bar sitting centred in the rest.
     Given the widest the sheet may be, size the type and return the width; with `fill`,
     the sheet is that wide. */
  function fit(widest, fill) {
    const { margin, gap, pad } = tight.matches ? { ...ROTARY, ...ROTARY.narrow } : ROTARY;
    bar.w = actions.offsetWidth;
    bar.h = actions.offsetHeight;
    actions.querySelector('svg').setAttribute('viewBox', `0 0 ${bar.w} ${bar.h}`);
    const beside = gap + bar.w + pad;
    const room = Math.floor(widest - margin - beside);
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
    const wished = Math.min(ROTARY.share * cx, ROTARY.most * window.innerWidth);
    const width = fill ? widest : Math.min(widest, Math.max(cx + beside, wished));
    return { cx, width, bar: Math.round(cx + Math.max(gap, (width - cx - bar.w) / 2)) };
  }

  function layout(next) {
    box = next;
    el.style.left = `${box.left}px`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    hit.style.width = `${box.width}px`;
    dot.style.left = `${across(box.cx + (tight.matches ? ROTARY.narrow : ROTARY).dot)}px`;
    dot.style.top = `${box.cy}px`;
    actions.style.left = `${box.left + (box.flip ? box.width - box.bar - bar.w : box.bar)}px`;
    // The point of "go" is towards the titles.
    if (box.flip) outline.setAttribute('transform', `translate(${bar.w} 0) scale(-1 1)`);
    else outline.removeAttribute('transform');
    actions.style.top = `${box.cy}px`;
    // Each note is centred on the bar, a set gap above or below it.
    const middle = box.bar + bar.w / 2;
    const room = 2 * Math.min(middle - box.cx - 16, box.width - middle - 8);
    notes.forEach((note, i) => {
      note.style.left = `${box.left + across(middle)}px`;
      note.style.top = `${box.cy + (i ? 1 : -1) * (bar.h / 2 + ROTARY.noteGap)}px`;
      note.style.width = `${clamp(room, bar.w, 300)}px`;
    });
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
    following = false;
  };

  /* The dial has come to rest. */
  function announce() {
    say(`Sheet ${selected + 1} of ${titles.length}: ${titles[selected]}`);
    if (selected !== current) hooks.warm(selected);    // ready in case of "go"
  }

  /* Ease onto a line, setting off at the speed it was thrown (lines per second). */
  function goTo(index, velocity = 0) {
    stop();
    tapped = null;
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
        following = false;
        announce();
      } else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  /* The chosen title has been pressed: travel there with the index still out. As the
     sheet lands, the bar eases across to info | share. */
  function visit(index) {
    if (index === current) return;
    current = home = index;
    resetBar();
    visiting = true;
    fading = 1;                                  // "go" stays until the sheet is there
    render();
    const visit = visits;
    hooks.visit(index, () => {
      if (visit !== visits) return;
      visiting = false;
      // At once if the dial is at rest there; otherwise it waits to settle.
      if (!raf && !drag && !wheel.timer && pos === current) fadeGo();
      else settleBar();
    });
  }

  function fadeGo() {
    cancelAnimationFrame(fadeRaf);
    let start = null;
    const frame = (now) => {
      if (start === null) start = now;
      const t = reducedMotion.matches ? 1 : clamp((now - start) / ROTARY.morph, 0, 1);
      fading = 1 - t * t * (3 - 2 * t);
      render();
      if (t < 1) fadeRaf = requestAnimationFrame(frame);
    };
    frame(performance.now());
  }

  /* The list gives a little past either end. */
  const stretch = (n) => (n < 0 ? n * 0.3 : n > last ? last + (n - last) * 0.3 : n);

  return {
    el,
    actions,
    notes,
    SetInfoContent,
    fit,
    layout,

    /* Strike a title through while its picture can't be had. It can still be chosen. */
    unavailable(index, on) {
      const item = items[index];
      item.classList.toggle('is-unavailable', on);
      if (on) item.setAttribute('aria-label', `${titles[index]}, unavailable`);
      else item.removeAttribute('aria-label');
    },

    /* As the drawer is called out, silently: the dial is as it was left, unless the
       folio has since moved, when the sheet now showing comes to the middle. */
    sync(index) {
      stop();
      resetBar();
      current = clamp(index, 0, last);
      pos = current === home ? clamp(Math.round(pos), 0, last) : current;
      home = current;
      mark(pos);
      render();
    },

    /* Roll back to the sheet being looked at. */
    recall(index) {
      const to = clamp(index, 0, last);
      current = home = to;
      if (to !== pos) goTo(to);
      else settleBar();
    },

    /* The folio has been turned by hand with the list out: turn to match. */
    follow(index) {
      if (index === current) {
        home = index;
        return;
      }
      resetBar();
      current = home = index;
      goTo(index);
      following = !!raf;
      render();
    },

    /* The folio has turned to another sheet with the list put away. */
    forget() {
      home = -1;
    },

    /* Put away while still moving: come to rest where it was heading. */
    rest() {
      if (!raf && !wheel.timer) return;
      pos = raf ? aim : clamp(Math.round(pos), 0, last);
      stop();
      mark(pos);
      settleBar();
      render();
    },

    /* Is this screen x left of the button bar? */
    turnsAt: (x) => across(x - el.getBoundingClientRect().left) < box.bar,

    contains: (node) => node === hit || (node instanceof Element && node.parentNode === el),

    /* A finger down stops a spinning list, and that press selects nothing. */
    press(node) {
      const spinning = !!raf || !!wheel.timer;
      const index = node.dataset.index === undefined ? null : Number(node.dataset.index);
      // The middle title at rest, or a quick second press on one still on its way there.
      const chosen = index !== null && !wheel.timer
        && (raf ? index === tapped : index === Math.round(pos));
      stop();
      return { index: spinning ? null : index, chosen };
    },

    tap({ index, chosen }) {
      const to = index === null ? Math.round(pos) : index;
      const again = chosen && to === current;      // the title of the sheet already showing
      goTo(to);
      if (chosen) visit(to);
      else if (raf) tapped = to;
      return again;
    },

    /* Enter or Space: the same as pressing the middle title. */
    choose() {
      const to = raf ? aim : Math.round(pos);
      const again = to === current;
      goTo(to);
      visit(to);
      return again;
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
