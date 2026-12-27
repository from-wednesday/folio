/* A tuning panel for the index drawer's material and shadow. It exists only when
   the address carries ?tune, and keeps its values in this browser alone.
   Delete this file and its script tag once the settings are final. */
if (new URLSearchParams(window.location.search).has('tune')) {
  window.createFolioTuner = ({ el, DRAWER, SHADOW, EDGE, redraw }) => {

    const STORE = 'folio.tune';
    const paper = el.querySelector('.drawer-paper');
    const all = (selector) => [...el.querySelectorAll(selector)];

    const stops = (id, ...indexes) => {
      const list = all(`#${id} stop`);
      return {
        value: +list[indexes[0]].getAttribute('stop-opacity'),
        apply: (v) => indexes.forEach((i) => list[i].setAttribute('stop-opacity', v)),
      };
    };
    const softness = (id) => {
      const blur = el.querySelector(`#${id} feGaussianBlur`);
      return { value: +blur.getAttribute('stdDeviation'), apply: (v) => blur.setAttribute('stdDeviation', v) };
    };
    const geometry = (source, key) => ({ value: source[key], apply: (v) => { source[key] = v; redraw(); } });
    const shape = (key) => geometry(SHADOW, key);

    // Each row: name, what it does, min, max, step, and where the value lives.
    const GROUPS = [
      ['Material', [
        ['White', 'How milky the sheet is', 0, 0.6, 0.01, {
          value: 0.19, apply: (v) => { paper.style.background = `rgb(255 255 255 / ${v})`; },
        }],
        ['Blur (px)', 'Softens the whole sheet', 0, 10, 0.5, {
          value: 3,
          apply: (v) => {
            paper.style.backdropFilter = `blur(${v}px)`;
            paper.style.webkitBackdropFilter = `blur(${v}px)`;
          },
        }],
        ['Edge blur (px)', 'Extra blur at the sides', 0, 24, 0.5, geometry(EDGE, 'blur')],
        ['Edge blur reach', 'How far in from each side', 0, 0.5, 0.01, geometry(EDGE, 'reach')],
        ['Grain', 'Tooth of the paper', 0, 0.3, 0.01, {
          value: 0.07, apply: (v) => el.style.setProperty('--grain-opacity', v),
        }],
      ]],
      ['Edge light', [
        ['Top highlight', 'Brightness of the lit edge', 0, 1, 0.02, stops('drawer-light', 0)],
        ['Side highlight', 'How far light carries down', 0, 0.4, 0.01, stops('drawer-light', 1)],
        ['Bottom shade', 'Darkness of the bottom edge', 0, 0.6, 0.01, stops('drawer-light', 3)],
      ]],
      ['Shadow shape', [
        ['Corner lift (px)', 'How bowed the sheet looks', 0, 40, 1, shape('drop')],
        ['Side spread (px)', 'Reach past the sides', -10, 24, 1, shape('spread')],
        ['Side softness', 'Blur at the sides', 0, 24, 0.5, softness('drawer-wide')],
        ['Middle softness', 'Blur down the centre', 0, 14, 0.5, softness('drawer-soft')],
        ['Contact softness', 'Crispness of the contact line', 0, 6, 0.2, softness('drawer-tight')],
      ]],
      ['Shadow strength', [
        ['Side edges', 'Darkness at the very sides', 0, 0.4, 0.005, stops('drawer-outer', 0, 4)],
        ['Inside the sides', 'Darkness just within them', 0, 0.4, 0.005, stops('drawer-outer', 1, 3)],
        ['Middle', 'Darkening down the centre', 0, 0.3, 0.005, stops('drawer-inner', 2)],
        ['Beside the middle', 'How widely that spreads', 0, 0.3, 0.005, stops('drawer-inner', 1, 3)],
        ['Contact line', 'Where top and bottom touch', 0, 0.5, 0.01, stops('drawer-touch', 1)],
      ]],
    ];

    let saved = {};
    try { saved = JSON.parse(window.localStorage.getItem(STORE)) || {}; } catch { saved = {}; }

    const panel = document.createElement('div');
    panel.className = 'drawer-content drawer-tune';
    const rows = [];

    const make = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    for (const [title, settings] of GROUPS) {
      const group = make('section');
      group.append(make('h2', '', title));
      for (const [name, note, min, max, step, control] of settings) {
        const row = make('label', 'tune-row');
        const output = make('output');
        const input = make('input');
        Object.assign(input, { type: 'range', min, max, step });
        const show = (v, keep) => {
          input.value = v;
          output.textContent = String(+v);
          control.apply(+v);
          if (!keep) return;
          if (+v === control.value) delete saved[name];
          else saved[name] = +v;
          try { window.localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* not kept */ }
        };
        input.addEventListener('input', () => show(input.value, true));
        row.append(make('span', '', name), output, input, make('small', '', `${note}. ${min} to ${max}`));
        group.append(row);
        rows.push({ name, title, input, control, show });
        if (name in saved) show(saved[name]);
        else { input.value = control.value; output.textContent = String(control.value); }
      }
      panel.append(group);
    }

    const actions = make('div', 'tune-actions');
    const copy = make('button', '', 'Copy values');
    const reset = make('button', '', 'Reset');
    const report = make('textarea');
    copy.type = reset.type = 'button';
    report.readOnly = true;
    report.hidden = true;
    report.rows = 6;
    copy.addEventListener('click', async () => {
      report.value = rows.map((r) => `${r.title} / ${r.name}: ${+r.input.value}`).join('\n');
      try {
        await navigator.clipboard.writeText(report.value);
        copy.textContent = 'Copied';
        window.setTimeout(() => { copy.textContent = 'Copy values'; }, 1500);
      } catch {
        report.hidden = false;
        report.select();
      }
    });
    reset.addEventListener('click', () => rows.forEach((r) => r.show(r.control.value, true)));
    actions.append(copy, reset, report);
    panel.append(actions);

    el.append(panel);
    const sync = () => { panel.inert = !el.classList.contains('is-open'); };
    new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ['class'] });
    sync();

    // Room for the columns, without taking the whole window.
    DRAWER.minWidth = Math.round(Math.min(780, window.innerWidth * 0.85));
    redraw();
  };
}
