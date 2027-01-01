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
     [keys, what they do, whether "or" goes between them]. */
  const KEYS = [
    ['Folio', [
      [['Enter', 'Space'], 'Open the folio', true],
      [['←', '↓'], 'Next sheet', true],
      [['→', '↑'], 'Previous sheet', true],
      [['Esc', 'Home'], 'Close the folio', true],
    ]],
    ['Close look', [
      [['+'], 'Zoom in'],
      [['-'], 'Zoom out'],
      [['←', '↑', '↓', '→'], 'Pan around the artwork'],
      [['Esc'], 'Leave'],
    ]],
    ['Index', [
      [['I'], 'Open or close'],
      [['↑', '↓'], 'Move through the titles'],
      [['Tab'], 'Move on to the buttons'],
      [['Enter', 'Space'], 'Choose a title, <br/>or press a button', true],
      [['Esc'], 'Close'],
    ]],
  ];

  const SPOKEN = { '←': 'Left arrow', '→': 'Right arrow', '↑': 'Up arrow', '↓': 'Down arrow', '-': 'Minus', '+': 'Plus' };

  const cap = (key) => (SPOKEN[key]
    ? `<kbd><span aria-hidden="true">${key}</span><span class="sr-only">${SPOKEN[key]}</span></kbd>`
    : `<kbd>${key}</kbd>`);
  const rows = (list) => `<dl>${list.map(([keys, action, either]) => `<div><dt>${keys.map(cap).join(either ? '<span>or</span>' : '')}</dt><dd>${action}</dd></div>`).join('')}</dl>`;

  const SETTINGS = [
    ['contrast', 'High Contrast'],
    ['large', 'Large Type'],
    ['still', 'Reduce Motion'],
    ['described', 'Text Descriptions'],
    ['material', 'Tool Material'],
    ['left', 'Left-Handed Index'],
    ['sound', 'Index Sounds'],
  ];

  const panel = document.createElement('dialog');
  panel.className = 'a11y-panel';
  panel.setAttribute('aria-label', 'Accessibility settings');
  panel.innerHTML = `
    <div class="a11y-card" tabindex="-1" autofocus>
      <div class="a11y-frame">
        <div class="a11y-scroll" tabindex="0">
          <h2>Accessibility preferences:</h2>
          ${SETTINGS.map(([id, label]) => `
            <div class="a11y-row">
              <span id="a11y-label-${id}">${label}</span>
              <button type="button" role="switch" class="switch" data-setting="${id}"
                aria-labelledby="a11y-label-${id}" aria-checked="false">
                <span aria-hidden="true">ON</span><span aria-hidden="true">OFF</span>
              </button>
            </div>`).join('')}
          <h2>Keyboard navigation:</h2>
          <div class="a11y-keys">
            ${KEYS.map(([heading, list]) => `<h3>${heading}</h3>${rows(list)}`).join('')}
          </div>
        </div>
      </div>
      <div class="a11y-foot">
        <button type="button" data-close>Done</button>
      </div>
      <p class="a11y-toast" role="status"></p>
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
  const scroller = panel.querySelector('.a11y-scroll');
  const switchFor = (id) => panel.querySelector(`[data-setting="${id}"]`);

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

  /* The two main headings start level with the first key, "Enter". */
  function AlignHeadings() {
    if (!panel.open) return;
    const heading = scroller.querySelector('h2');
    const enterKey = scroller.querySelector('.a11y-keys kbd');
    // Layout positions, which the opening animation does not disturb.
    scroller.style.setProperty('--indent', `${enterKey.offsetLeft - heading.offsetLeft}px`);
  }
  window.addEventListener('resize', AlignHeadings);

  /* ---------- Dragging by the head or foot ---------- */

  const offset = { x: 0, y: 0 };     // from where the stylesheet puts it; kept for the visit
  let drag = null;
  let dragged = false;

  /* Move the panel, keeping the card and the badge (and its 5px ring) on screen. */
  function PlacePanel(x, y) {
    const box = card.getBoundingClientRect();
    const top = badge.getBoundingClientRect().top - 5;
    const { clientWidth, clientHeight } = root;
    const moveX = Math.max(-box.left, Math.min(x - offset.x, clientWidth - box.right));
    const moveY = Math.max(-top, Math.min(y - offset.y, clientHeight - box.bottom));
    offset.x += moveX;
    offset.y += moveY;
    panel.style.translate = `${offset.x}px ${offset.y}px`;
  }

  /* Only the card above the first rule or below the second, and never a button. */
  function CanDragFrom(event) {
    if (!card.contains(event.target) || event.target.closest('button')) return false;
    const rules = panel.querySelector('.a11y-frame').getBoundingClientRect();
    return event.clientY < rules.top || event.clientY > rules.bottom;
  }

  function StartPanelDrag(event) {
    if (closing || !event.isPrimary || event.button !== 0 || !CanDragFrom(event)) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX - offset.x, y: event.clientY - offset.y };
    card.setPointerCapture(event.pointerId);     // a release outside must not shut the panel
    card.classList.add('is-dragging');
  }

  function MovePanelDrag(event) {
    if (drag?.id === event.pointerId) {
      dragged = true;
      PlacePanel(event.clientX - drag.x, event.clientY - drag.y);
    } else if (!drag) card.style.cursor = CanDragFrom(event) ? 'grab' : '';
  }

  function EndPanelDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    card.classList.remove('is-dragging');
  }

  card.onlostpointercapture = EndPanelDrag;
  window.addEventListener('resize', () => { if (panel.open) PlacePanel(offset.x, offset.y); });

  function open() {
    closing = false;
    panel.showModal();
    const before = card.getBoundingClientRect().left;
    panel.classList.toggle('is-right', button.classList.contains('is-right'));
    // A dragged panel stays where it was left; otherwise it takes the button's side.
    const shift = before - card.getBoundingClientRect().left;
    if (dragged) PlacePanel(offset.x + shift, offset.y);   // the window may have changed since
    else PlacePanel(0, 0);
    scroller.scrollTop = 0;
    AlignHeadings();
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

  /* Large type needs this much window, in CSS px. Short of it, the index titles, their
     buttons and the words around them no longer fit. */
  const ROOM = { width: 700, height: 600 };
  const HasRoom = () => window.innerWidth >= ROOM.width && window.innerHeight >= ROOM.height;

  /* Says why a switch would not go on. */
  const toast = panel.querySelector('.a11y-toast');
  let toastTimer = 0;

  function Toast(text) {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toastTimer = setTimeout(() => { toast.textContent = ''; }, 4000);
  }
  panel.addEventListener('close', () => { clearTimeout(toastTimer); toast.textContent = ''; });

  function set(id, on) {
    root.classList.toggle(`is-${id}`, on);
    switchFor(id).setAttribute('aria-checked', String(on));
    window.dispatchEvent(new Event('folio:settings'));     // zoom.js redraws
  }

  set('contrast', !!saved.contrast);
  set('described', !!saved.described);
  set('material', saved.material ?? true);     // on unless switched off
  set('left', !!saved.left);
  set('sound', saved.sound ?? true);     // on unless switched off
  set('still', reducedMotion.matches);
  set('large', !!saved.large && HasRoom());
  /* A turned phone or a resized window: their choice is kept, and shown when it fits.
     Listens before the other scripts do, so they measure the type as it will be. */
  window.addEventListener('resize', () => {
    const on = !!saved.large && HasRoom();
    if (on === root.classList.contains('is-large')) return;
    set('large', on);
    AlignHeadings();
  });
  device.addEventListener('change', () => { if (chosen === null) set('still', device.matches); });

  /* A press outside the card swells "Done" until it lifts, long enough to be seen even
     from a quick tap. */
  const done = panel.querySelector('.a11y-foot button');
  let heldAt = 0;
  let release = 0;

  function HoldDone() {
    clearTimeout(release);
    heldAt = performance.now();
    done.classList.add('is-held');
  }

  function ReleaseDone() {
    clearTimeout(release);
    release = setTimeout(() => done.classList.remove('is-held'), Math.max(0, 120 - (performance.now() - heldAt)));
  }
  window.addEventListener('blur', ReleaseDone);
  panel.addEventListener('close', () => done.classList.remove('is-held'));

  function press(target) {
    if (closing) return;
    const control = target.closest('button');
    if (!control) return;
    const { setting } = control.dataset;
    if (setting) {
      const on = control.getAttribute('aria-checked') !== 'true';
      if (setting === 'large' && on && !HasRoom()) {
        Toast('Sorry, this screen is too small for Large Type.');
        return;
      }
      if (setting === 'still') chosen = on;
      set(setting, on);
      remember(setting, on);
      if (setting === 'large') AlignHeadings();
    } else shut();
  }

  /* While the panel is up, nothing behind hears anything. Defaults still happen: Tab,
     scrolling, Escape to close, and Enter or Space as a click. */
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click',
    'keydown', 'wheel', 'gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, (event) => {
      if (!panel.open) return;
      event.stopImmediatePropagation();
      if (type.startsWith('gesture')) event.preventDefault();   // zoom.js won't hear it
      if (type === 'click') press(event.target);
      else if (type === 'pointerdown') {
        // The dialog itself is only hit outside its card.
        if (event.target === panel && event.isPrimary && event.button === 0) HoldDone();
        else StartPanelDrag(event);
      }
      else if (type === 'pointermove') MovePanelDrag(event);
      else if (type === 'pointerup' || type === 'pointercancel') {
        if (event.isPrimary) ReleaseDone();
        EndPanelDrag(event);
      }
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
