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

  /* Every keyboard action, as folio.js, drawer.js and zoom.js have them. */
  const KEYS = [
    ['The folio', [
      ['Enter or Space', 'Open the folio'],
      ['Left or Down arrow', 'Next sheet'],
      ['Right or Up arrow', 'Previous sheet'],
      ['Escape or Home', 'Close the folio'],
    ]],
    ['Close look', [
      ['+ or =', 'Open, then zoom in'],
      ['- or _', 'Zoom out, then leave'],
      ['Arrow keys', 'Move around the artwork'],
      ['Escape', 'Leave'],
    ]],
    ['Index', [
      ['I', 'Open or close'],
      ['Up or Down arrow', 'Move through the titles'],
      ['Enter or Space', 'Choose the title in the middle'],
      ['Escape', 'Close'],
    ]],
  ];

  const SETTINGS = [
    ['contrast', 'High Contrast'],
    ['still', 'Reduce Motion'],
    ['described', 'Text Descriptions'],
  ];

  const panel = document.createElement('dialog');
  panel.className = 'a11y-panel';
  panel.setAttribute('aria-labelledby', 'a11y-heading');
  panel.innerHTML = `
    <div class="a11y-box">
      <h2 id="a11y-heading" tabindex="-1" autofocus>Accessibility</h2>
      <div class="a11y-main">
        ${SETTINGS.map(([id, label]) => `
          <div class="a11y-row">
            <span id="a11y-label-${id}">${label}</span>
            <button type="button" role="switch" class="switch" data-setting="${id}"
              aria-labelledby="a11y-label-${id}" aria-checked="false">
              <span aria-hidden="true">ON</span><span aria-hidden="true">OFF</span>
            </button>
          </div>`).join('')}
        <hr>
        <button type="button" class="a11y-link" data-view="keys">Keyboard Actions list</button>
      </div>
      <div class="a11y-keys" tabindex="-1" hidden>
        ${KEYS.map(([heading, list]) => `
          <h3>${heading}</h3>
          <dl>${list.map(([key, action]) => `<div><dt>${key}</dt><dd>${action}</dd></div>`).join('')}</dl>`).join('')}
      </div>
      <div class="a11y-foot">
        <button type="button" data-view="main" hidden>Back</button>
        <button type="button" data-close>Done</button>
      </div>
    </div>`;
  document.body.append(panel);

  const heading = panel.querySelector('h2');
  const main = panel.querySelector('.a11y-main');
  const keys = panel.querySelector('.a11y-keys');
  const back = panel.querySelector('[data-view="main"]');
  const more = panel.querySelector('[data-view="keys"]');
  const switchFor = (id) => panel.querySelector(`[data-setting="${id}"]`);

  function show(list) {
    heading.textContent = list ? 'Keyboard Actions' : 'Accessibility';
    main.hidden = list;
    keys.hidden = !list;
    back.hidden = !list;
  }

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
    const control = target.closest('button');
    if (!control) {
      if (target === panel) panel.close();     // the dialog itself is only hit outside its box
      return;
    }
    const { setting, view } = control.dataset;
    if (setting) {
      const on = control.getAttribute('aria-checked') !== 'true';
      if (setting === 'still') chosen = on;
      set(setting, on);
      remember(setting, on);
    } else if (view) {
      show(view === 'keys');
      (view === 'keys' ? keys : more).focus();
    } else panel.close();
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
    show(false);
    panel.showModal();
  }, true);
  /* Enter and Space keep their default, a click, and go no further. */
  window.addEventListener('keydown', (event) => {
    if (button.contains(event.target) && (event.key === 'Enter' || event.key === ' ')) event.stopImmediatePropagation();
  }, true);
  /* A mouse press must not leave focus (and so a focus ring) behind. */
  button.addEventListener('mousedown', (event) => event.preventDefault());

  return { reducedMotion };
})();
