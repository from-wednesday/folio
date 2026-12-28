/* Accessibility toggle. Loaded first, so that its window listeners hear a press on the
   button before the index drawer or the close look can claim it. */
(() => {
  'use strict';

  const button = document.getElementById('a11y');
  const announcer = document.getElementById('announcer');
  const onButton = (event) => button.contains(event.target);

  function toggle() {
    const on = document.documentElement.classList.toggle('is-contrast');
    button.setAttribute('aria-pressed', String(on));
    announcer.textContent = on ? 'High contrast on' : 'High contrast off';
  }

  window.addEventListener('pointerdown', (event) => {
    if (onButton(event)) event.stopImmediatePropagation();
  }, true);
  window.addEventListener('click', (event) => {
    if (!onButton(event)) return;
    event.stopImmediatePropagation();
    toggle();
  }, true);
  /* Enter and Space keep their default, a click, and go no further. */
  window.addEventListener('keydown', (event) => {
    if (onButton(event) && (event.key === 'Enter' || event.key === ' ')) event.stopImmediatePropagation();
  }, true);
  /* A mouse press must not leave focus (and so a focus ring) behind. */
  button.addEventListener('mousedown', (event) => event.preventDefault());
})();
