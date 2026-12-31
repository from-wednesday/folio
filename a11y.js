/* Accessibility settings. Loaded first, so that its window listeners hear a press on the
   button or the panel before the index drawer or the close look can claim it, and so
   that the other scripts can ask it whether to move. */
window.folioA11y = (() => {
  'use strict';

  const root = document.documentElement;
  const button = document.getElementById('a11y');
  const device = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STORE = 'folio-a11y';  // only what the visitor has switched is kept

  function remembered() {
    try {
      return JSON.parse(localStorage.getItem(STORE)) || {};
    } catch (error) {
      return {};                 // storage can be blocked
    }
  }

  const saved = remembered();
  let chosen = saved.still ?? null;    // their own choice on motion; null follows the device

  function remember(id, on) {
    saved[id] = on;
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch (error) {
      console.error(error);      // the switch still works for this visit
    }
  }

  /* Stands in for the media query in the other scripts. */
  const reducedMotion = { get matches() { return chosen ?? device.matches; } };

  /* Every keyboard action, as folio.js, drawer.js and zoom.js have them. Each row is
     [keys, what they do]. */
  const KEYS = [
    ['The folio', [
      [['Enter', 'Space'], 'Open the folio'],
      [['←', '↓'], 'Next sheet'],
      [['→', '↑'], 'Previous sheet'],
      [['Esc', 'Home'], 'Close the folio'],
    ]],
    ['Close look', [
      [['+', '='], 'Open, then zoom in'],
      [['-', '_'], 'Zoom out, then leave'],
      [['←', '↑', '↓', '→'], 'Move around the artwork'],
      [['Esc'], 'Leave'],
    ]],
    ['Index', [
      [['I'], 'Open or close'],
      [['↑', '↓'], 'Move through the titles'],
      [['Tab'], 'Reach the list and buttons'],
      [['Enter', 'Space'], 'Choose a title, or press a button'],
      [['Esc'], 'Close'],
    ]],
  ];

  /* Not keys, but reached by them: the bar beside the index's chosen title. */
  const BUTTONS = [
    ['go', 'Turn to the chosen sheet'],
    ['info', 'Price and details, in close look'],
    ['share', 'Share or copy a link'],
    ['buy', 'Email about buying'],
    ['enquire', 'Email a question'],
  ];

  const SPOKEN = { '←': 'Left arrow', '→': 'Right arrow', '↑': 'Up arrow', '↓': 'Down arrow', '-': 'Minus', '_': 'Underscore', '+': 'Plus', '=': 'Equals' };

  const cap = (key) => (SPOKEN[key]
    ? `<kbd><span aria-hidden="true">${key}</span><span class="sr-only">${SPOKEN[key]}</span></kbd>`
    : `<kbd>${key}</kbd>`);
  const rows = (list, term) => `<dl>${list.map(([keys, action]) => `<div><dt>${term(keys)}</dt><dd>${action}</dd></div>`).join('')}</dl>`;

  const SETTINGS = [
    ['contrast', 'High Contrast'],
    ['still', 'Reduce Motion'],
    ['described', 'Text Descriptions'],
  ];

  const panel = document.createElement('dialog');
  panel.className = 'a11y-panel';
  panel.setAttribute('aria-label', 'Accessibility settings');
  panel.innerHTML = `
    <div class="a11y-card" tabindex="-1" autofocus>
      <div class="a11y-views" role="group" aria-label="Show">
        <button type="button" data-view="main" aria-pressed="true">Preferences</button>
        <button type="button" data-view="keys" aria-pressed="false">Keyboard</button>
      </div>
      <div class="a11y-main">
        ${SETTINGS.map(([id, label]) => `
          <div class="a11y-row">
            <span id="a11y-label-${id}">${label}</span>
            <button type="button" role="switch" class="switch" data-setting="${id}"
              aria-labelledby="a11y-label-${id}" aria-checked="false">
              <span aria-hidden="true">ON</span><span aria-hidden="true">OFF</span>
            </button>
          </div>`).join('')}
      </div>
      <div class="a11y-keys" tabindex="0" hidden>
        ${KEYS.map(([heading, list]) => `<h3>${heading}</h3>${rows(list, (keys) => keys.map(cap).join(''))}`).join('')}
        <h3>Index buttons</h3>
        ${rows(BUTTONS, (name) => `<span class="a11y-pill">${name}</span>`)}
      </div>
      <div class="a11y-foot">
        <button type="button" data-close>Done</button>
      </div>
    </div>`;
  /* The corner button, grown to head the panel. A press puts it back. */
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'a11y-badge';
  badge.dataset.close = '';
  badge.setAttribute('aria-label', 'Close accessibility settings');
  badge.append(button.querySelector('svg').cloneNode(true));
  panel.append(badge);
  document.body.append(panel);

  const card = panel.querySelector('.a11y-card');
  const main = panel.querySelector('.a11y-main');
  const keys = panel.querySelector('.a11y-keys');
  const switchFor = (id) => panel.querySelector(`[data-setting="${id}"]`);

  function show(list) {
    main.hidden = list;
    keys.hidden = !list;
    keys.scrollTop = 0;
    for (const tab of panel.querySelectorAll('[data-view]')) {
      tab.setAttribute('aria-pressed', String((tab.dataset.view === 'keys') === list));
    }
  }

  /* ---------- Growing out of the corner, and back ---------- */

  let closing = false;

  /* The keyframes that put the badge and the card back in the button's place. */
  function tucked() {
    const from = button.firstElementChild.getBoundingClientRect();
    const to = badge.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    const box = card.getBoundingClientRect();
    card.style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
    return {
      badge: { transform: `translate(${x - to.left - to.width / 2}px, ${y - to.top - to.height / 2}px) scale(${from.width / to.width})` },
      card: { transform: 'scale(.05)', opacity: 0 },
    };
  }

  function open() {
    show(false);
    closing = false;
    panel.showModal();
    if (!reducedMotion.matches) {
      const start = tucked();
      const timing = { duration: 340, easing: 'cubic-bezier(.25, 1, .35, 1)' };
      badge.animate([start.badge, { transform: 'none' }], timing);
      card.animate([start.card, { transform: 'none', opacity: 1 }], timing);
    }
    button.classList.add('is-risen');          // after it has been measured
  }

  function shut() {
    if (closing) return;
    if (reducedMotion.matches) {
      panel.close();
      return;
    }
    closing = true;
    const end = tucked();
    const timing = { duration: 240, easing: 'cubic-bezier(.5, 0, .7, .4)', fill: 'forwards' };
    const moves = [
      badge.animate([{ transform: 'none' }, end.badge], timing),
      card.animate([{ transform: 'none', opacity: 1 }, end.card], timing),
    ];
    moves[0].onfinish = () => {
      panel.close();
      for (const move of moves) move.cancel();
    };
  }

  panel.addEventListener('cancel', (event) => { event.preventDefault(); shut(); });   // Escape
  panel.addEventListener('close', () => { closing = false; button.classList.remove('is-risen'); });

  function set(id, on) {
    root.classList.toggle(`is-${id}`, on);
    switchFor(id).setAttribute('aria-checked', String(on));
    window.dispatchEvent(new Event('folio:settings'));     // zoom.js redraws
  }

  set('contrast', !!saved.contrast);
  set('described', !!saved.described);
  set('still', reducedMotion.matches);
  device.addEventListener('change', () => { if (chosen === null) set('still', device.matches); });

  function press(target) {
    if (closing) return;
    const control = target.closest('button');
    if (!control) {
      if (target === panel) shut();            // the dialog itself is only hit outside its card
      return;
    }
    const { setting, view } = control.dataset;
    if (setting) {
      const on = control.getAttribute('aria-checked') !== 'true';
      if (setting === 'still') chosen = on;
      set(setting, on);
      remember(setting, on);
    } else if (view) show(view === 'keys');
    else shut();
  }

  /* While the panel is up, nothing behind hears anything. Defaults still happen: Tab,
     scrolling, Escape to close, and Enter or Space as a click. */
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click',
    'keydown', 'wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, (event) => {
      if (!panel.open) return;
      event.stopImmediatePropagation();
      if (type === 'click') press(event.target);
    }, true);
  }

  window.addEventListener('pointerdown', (event) => {
    if (button.contains(event.target)) event.stopImmediatePropagation();
  }, true);
  window.addEventListener('click', (event) => {
    if (!button.contains(event.target)) return;
    event.stopImmediatePropagation();
    open();
  }, true);
  /* Enter and Space keep their default, a click, and go no further. */
  window.addEventListener('keydown', (event) => {
    if (button.contains(event.target) && (event.key === 'Enter' || event.key === ' ')) event.stopImmediatePropagation();
  }, true);
  /* A mouse press must not leave focus (and so a focus ring) behind. */
  button.addEventListener('mousedown', (event) => event.preventDefault());

  return { reducedMotion };
})();
