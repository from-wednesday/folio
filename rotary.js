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
    toolGap: 10,            // px at least either side of the tool button, to sit beside the bar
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

  /* The measuring tool button. Each icon is its drawing over its own silhouette, which is
     the first outline in the drawing. folio.css gives them the bar's line and fill. */
  const TOOLS = {
    protractor: {
      name: 'Protractor',
      silhouette: 'M243.57,927.84l-.47-.48L927.37,243.09l.48.48,11.2-11.2-6.06-6.06c-191.12-191.12-505.08-188.05-699.91,6.78-194.83,194.82-197.86,508.82-6.78,699.91l6.06,6.05L243.57,927.84Z',
      drawing: '<path d="M243.57,927.84l-.47-.48L927.37,243.09l.48.48,11.2-11.2-6.06-6.06c-191.12-191.12-505.08-188.05-699.91,6.78-194.83,194.82-197.86,508.82-6.78,699.91l6.06,6.05L243.57,927.84ZM590.74,283.92v-125.88c31.69,1.2,63.16,6.1,93.77,14.63l-32.42,121C631.91,288.33,611.39,285.05,590.74,283.92ZM648.01,308.98l-38.77,144.78c-6.11-1.02-12.27-1.66-18.47-1.84v-152.14C610.01,300.91,629.15,303.98,648.01,308.98ZM574.89,283.27c-20.98-.06-41.9,2.21-62.39,6.5l-32.39-120.9c31.19-7.34,63-11.05,94.81-11.08L574.89,283.27ZM574.92,299.13v153.24c-6.1.52-12.15,1.29-18.1,2.64l-40.21-149.9C535.78,301.16,555.29,299.07,574.92,299.13ZM541.55,459.49c-5.67,1.99-11.26,4.39-16.68,7.12l-78.96-136.74c17.7-9.17,36.23-16.17,55.21-21.23L541.55,459.49ZM511.15,474.55c-4.97,3.31-9.66,7.14-14.2,11.19l-112.17-112.17c14.72-13.86,30.61-25.76,47.42-35.76L511.15,474.55ZM579.64,568.43l-71.47-71.47c41.9-36.62,104.41-39.13,149.01-6.07L579.64,568.43ZM624.67,457.34h0s38.58-144.04,38.58-144.04c18.1,5.89,35.71,13.62,52.64,23.13l-73.52,127.32C636.63,461.2,630.68,459.12,624.67,457.34ZM668.46,479.61c-3.92-3.01-7.91-5.77-12.05-8.31l73.12-126.68q21.95,13.94,41.72,32.2L668.46,479.61ZM667.38,297.97l32.36-120.69c29.66,9.54,58.36,22.6,85.48,39.17h0s-61.38,106.28-61.38,106.28C705.65,312.51,686.79,304.2,667.38,297.97ZM866.37,281.7l-83.9,83.9c-14.2-13.1-29.2-24.73-44.99-34.7l61.16-105.94c21.41,14.29,41.75,30.76,60.61,49.63L866.37,281.7ZM872.83,195.12l-16.5,21.47c-1.99,2.61-1.5,6.35,1.11,8.34,2.39,1.84,5.73,1.57,7.82-.52.18-.18.36-.37.52-.58l16.5-21.47c11.62,9.23,22.94,19.08,33.83,29.6l-38.52,38.52-7.12-7.11c-19.9-19.85-41.31-37.21-63.92-52.21h0l25.24-43.71Q852.91,180.11,872.83,195.12ZM762.58,133.45l-8.8,21.19c-1.26,2.98.22,6.47,3.25,7.73h0c2.3.95,4.85.37,6.5-1.29.56-.55.99-1.16,1.29-1.9l8.78-21.23q22.72,9.57,44.53,21.6l-24.93,43.21c-28.32-17.26-58.34-30.85-89.32-40.73l11.84-44.23C731.57,122.13,747.22,127.4,762.58,133.45ZM639.91,103.59l-2.92,22.18c-.43,3.25,1.87,6.23,5.13,6.66,1.9.24,3.74-.43,5-1.69.88-.89,1.53-2.09,1.71-3.44l2.95-22.39q24.47,3.22,48.52,9.02l-11.62,43.46c-31.97-8.89-64.81-13.95-97.88-15.18v-41.22C607.18,100.99,623.59,101.88,639.91,103.59ZM514.11,106.66l2.36,17.89c.46,3.28,3.44,5.58,6.69,5.15h0c1.35-.19,2.51-.8,3.43-1.72,1.26-1.26,1.97-3.07,1.69-5l-2.36-17.94c16.25-2.15,32.6-3.47,48.95-3.99v40.86c-33.16.03-66.34,3.89-98.89,11.59l-9.87-36.81C481.96,112.55,498,109.21,514.11,106.66ZM350.07,163.96c14.27-8.07,28.87-15.37,43.68-21.9l6.66,16.04c1.32,3.04,4.78,4.48,7.82,3.22h0c.73-.31,1.38-.77,1.9-1.29,1.66-1.65,2.24-4.2,1.29-6.5l-6.72-16.23q22.78-9.34,46.16-16.22l9.76,36.44c-31.87,8.8-62.97,21.25-92.63,37.48L350.07,163.96ZM464.75,172.77l32.3,120.51c-20.34,5.43-40.15,12.98-59.02,22.82l-62.08-107.41C404.38,193.14,434.17,181.2,464.75,172.77ZM250.05,238.83q17.71-17.16,36.65-32.17l9.72,12.66c2,2.61,5.74,3.1,8.35,1.11.21-.15.4-.34.58-.52,2.09-2.09,2.36-5.43.52-7.82l-9.78-12.73q19.64-14.86,40.33-27.45l17.82,30.88c-28.16,16.81-54.78,37.18-79.35,60.89L250.05,238.83ZM286.06,274.85c23.58-22.73,49.1-42.23,76.09-58.37l62.14,107.66c-17.97,10.67-34.96,23.37-50.7,38.25L286.06,274.85ZM365.58,782.49l-83.9,83.89-7.11-7.11c-18.86-18.87-35.34-39.2-49.63-60.61l105.95-61.16Q345.84,761.19,365.58,782.49ZM216.42,785.23c-16.57-27.11-29.63-55.82-39.17-85.48l120.69-32.36c6.23,19.41,14.57,38.31,24.76,56.46L216.42,785.23ZM337.8,432.23c10-16.81,21.9-32.7,35.76-47.42l112.14,112.13c-4.02,4.57-7.82,9.3-11.17,14.23h0S337.8,432.23,337.8,432.23ZM324.09,424.34l-107.61-62.14c16.14-26.99,35.65-52.51,58.37-76.1l87.51,87.51C347.49,389.35,334.76,406.37,324.09,424.34ZM466.59,524.88q-4.14,8.19-7.12,16.69h0s-150.84-40.43-150.84-40.43c5.09-19.01,12.09-37.54,21.23-55.21L466.59,524.88ZM454.97,556.81c-1.29,5.95-2.09,12.03-2.58,18.1h0s-153.3,0-153.3,0c-.06-19.63,2-39.1,5.95-58.27L454.97,556.81ZM453.77,609.24l-144.77,38.77c-5-18.86-8.07-38-9.21-57.24h152.14C452.11,596.97,452.73,603.1,453.77,609.24ZM283.25,574.91h-125.45c0-31.78,3.72-63.58,11.05-94.78l120.91,32.39C285.43,533.04,283.19,553.93,283.25,574.91ZM283.9,590.77c1.16,20.61,4.41,41.16,9.75,61.34l-121,32.42c-8.53-30.61-13.44-62.08-14.63-93.76h125.88ZM479.59,668.48l-102.79,102.79q-18.22-19.79-32.2-41.72h0s126.67-73.12,126.67-73.12C473.76,660.57,476.55,664.59,479.59,668.48ZM463.77,642.42h0s-127.32,73.52-127.32,73.52c-9.51-16.93-17.27-34.56-23.16-52.66l144.04-38.59C459.11,630.7,461.2,636.65,463.77,642.42ZM568.41,579.66l-77.54,77.54c-33.06-44.6-30.55-107.11,6.08-149.01L568.41,579.66ZM199.31,296.07l12.8,9.78c2.39,1.84,5.73,1.57,7.82-.52.18-.18.36-.37.52-.58,1.99-2.61,1.5-6.35-1.11-8.34l-12.66-9.73q15.04-18.91,32.17-36.65l24.82,24.81c-23.75,24.6-44.11,51.23-60.92,79.38l-30.89-17.82Q184.47,315.7,199.31,296.07ZM316.11,438.02c-9.85,18.93-17.39,38.68-22.82,59.02l-120.51-32.3c8.4-30.55,20.36-60.37,35.89-88.77L316.11,438.02ZM137.27,404.73h0s16.22,6.72,16.22,6.72c2.3.95,4.85.37,6.51-1.29.55-.55.98-1.16,1.28-1.9,1.26-3.03-.18-6.5-3.22-7.76l-16.04-6.65q9.76-22.27,21.9-43.68l31.04,17.91c-16.22,29.66-28.71,60.73-37.45,92.6l-36.44-9.75Q128.02,427.51,137.27,404.73ZM105.06,525.95h0s17.95,2.36,17.95,2.36c1.9.25,3.74-.42,5-1.68.89-.89,1.5-2.06,1.68-3.41.43-3.25-1.87-6.22-5.12-6.65l-17.88-2.36q3.82-24.16,10.03-48.01l36.8,9.88c-7.69,32.54-11.56,65.73-11.59,98.89h-40.86Q101.86,550.35,105.06,525.95ZM104.86,651.77l22.39-2.94c1.35-.19,2.51-.8,3.4-1.69,1.26-1.26,1.97-3.07,1.69-5-.43-3.25-3.4-5.55-6.66-5.12l-22.17,2.91q-2.49-24.48-2.61-49.17h41.22c1.23,33.07,6.32,65.89,15.19,97.88l-43.43,11.65Q108.13,676.23,104.86,651.77ZM137.91,773.57l21.22-8.77c.74-.31,1.38-.77,1.91-1.29,1.65-1.66,2.23-4.2,1.28-6.5-1.25-3.04-4.72-4.48-7.76-3.22l-21.16,8.77c-6.01-15.4-11.29-31.04-15.64-46.87l44.23-11.84c9.9,31.01,23.46,61.01,40.73,89.32l-43.22,24.93C151.43,803.6,144.29,788.72,137.91,773.57ZM202.35,882.3h0s21.47-16.5,21.47-16.5c.21-.16.4-.34.58-.52,2.09-2.09,2.36-5.43.52-7.83-1.99-2.6-5.73-3.09-8.34-1.1l-21.47,16.5q-15.05-19.92-27.67-41.04l43.71-25.24c14.97,22.57,32.36,44.01,52.2,63.86l7.12,7.12-38.52,38.52C221.43,905.24,211.58,893.92,202.35,882.3Z"/>',
    },
    ruler: {
      name: 'Ruler',
      silhouette: 'M953.72,845.06L183.82,62.96c-4.2-4.28-10.52-4.28-14.72,0l-98.89,100.48c-4.2,4.28-4.2,10.69,0,14.97l770.42,782.63c4.21,4.28,10.52,4.28,14.73,0l98.88-100.48C957.93,855.75,957.93,849.33,953.72,845.06Z',
      drawing: '<ellipse cx="850.6" cy="854.37" rx="20.52" ry="20.85"/><path d="M953.72,845.06L183.82,62.96c-4.2-4.28-10.52-4.28-14.72,0l-98.89,100.48c-4.2,4.28-4.2,10.69,0,14.97l770.42,782.63c4.21,4.28,10.52,4.28,14.73,0l98.88-100.48C957.93,855.75,957.93,849.33,953.72,845.06ZM847.48,945.54h-.01S85.46,170.93,85.46,170.93l91-92.47,24.72,25.12c-1.05.54-2.11,1.07-3.15,2.14l-17.36,16.57c-3.15,3.2-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.07,1.58-2.14,2.11-3.2l27.35,27.79c-1.05.53-2.11,1.06-3.15,2.14l-17.36,17.64c-3.15,3.2-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.07,1.57-2.14,2.1-3.2l26.83,27.25-31.56,31.53c-3.16,3.21-3.16,8.02,0,11.23,3.15,3.2,7.89,3.2,11.04,0l31.04-31.53,26.82,27.25c-1.05.54-2.11,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.06,1.58-2.13,2.11-3.2l27.35,27.79c-1.05.54-2.11,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.06,1.58-2.13,2.11-3.2l26.82,27.25-31.04,31.54c-3.15,3.2-3.15,8.02,0,11.22,3.16,3.21,7.89,3.21,11.05,0l31.03-31.53,26.82,27.25c-1.05.54-2.1,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.23,3.16,3.2,7.89,3.2,11.05,0l17.35-17.64c1.06-1.07,1.58-2.14,2.11-3.21l27.35,27.79c-1.05.54-2.1,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.23,3.16,3.2,7.89,3.2,11.05,0l17.35-17.64c1.06-1.07,1.58-2.14,2.11-3.21l26.82,27.26-31.03,31.53c-3.16,3.21-3.16,8.02,0,11.23,3.15,3.2,7.89,3.2,11.04,0l31.04-31.54,24.04,24.75c-1.05.53-2.1,1.06-3.15,2.13l-17.36,16.57c-3.15,3.21-3.15,8.02,0,11.23,3.16,3.2,7.89,3.2,11.05,0l17.35-17.64c1.06-1.07,1.58-2.14,2.11-3.21l27.35,27.79c-1.05.54-2.11,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.23,3.16,3.2,7.89,3.2,11.04,0l17.36-17.64c1.05-1.07,1.58-2.14,2.11-3.21l26.82,27.26-31.56,31.53c-3.15,3.2-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l31.04-31.53,26.82,27.26c-1.05.53-2.1,1.06-3.15,2.13l-17.36,17.65c-3.15,3.2-3.15,8.01,0,11.22,3.16,3.2,7.89,3.2,11.05,0l17.35-17.64c1.06-1.07,1.58-2.14,2.11-3.21l27.35,27.8c-1.05.53-2.1,1.06-3.15,2.13l-17.36,17.65c-3.15,3.2-3.15,8.01,0,11.22,3.16,3.2,7.89,3.2,11.05,0l17.35-17.64c1.06-1.07,1.58-2.14,2.11-3.21l26.82,27.26-31.03,31.53c-3.16,3.21-3.16,8.02,0,11.23,3.15,3.2,7.89,3.2,11.04,0l31.03-31.54,26.83,27.26c-1.06.54-2.11,1.07-3.16,2.14l-17.35,17.64c-3.16,3.2-3.16,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.06,1.57-2.14,2.1-3.2l27.36,27.79c-1.06.54-2.11,1.07-3.16,2.14l-17.35,17.64c-3.16,3.2-3.16,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l17.36-17.64c1.05-1.06,1.57-2.14,2.1-3.2l26.83,27.25-31.04,31.54c-3.15,3.2-3.15,8.02,0,11.22,3.15,3.21,7.89,3.21,11.04,0l31.04-31.53,26.82,27.25c-1.05.54-2.11,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.23,3.15,3.2,7.89,3.2,11.04,0l17.36-17.64c1.05-1.07,1.58-2.14,2.11-3.21l27.35,27.79c-1.05.54-2.11,1.07-3.15,2.14l-17.36,17.64c-3.15,3.21-3.15,8.02,0,11.23,3.15,3.2,7.89,3.2,11.04,0l17.36-17.64c1.05-1.07,1.58-2.14,2.11-3.21l23.14,23.51L847.48,945.54Z"/>',
    },
  };
  const tool = document.createElement('button');
  tool.type = 'button';
  tool.className = 'rotary-tool drawer-content';
  tool.innerHTML = Object.entries(TOOLS).map(([id, { silhouette, drawing }]) => `
    <svg data-tool="${id}" viewBox="0 0 1024 1024" aria-hidden="true">
      <path class="rotary-tool-fill" d="${silhouette}"/>
      <g class="rotary-tool-line">${drawing}</g>
    </svg>`).join('');
  let offeredTool = 'protractor';     // the one a press brings out; the close look starts with the ruler
  let toolBelow = null;     // its place and size, while it sits under the bar

  function ShowMeasuringTool() {
    for (const icon of tool.children) icon.classList.toggle('is-offered', icon.dataset.tool === offeredTool);
    tool.setAttribute('aria-label', `Show ${TOOLS[offeredTool].name.toLowerCase()}`);
  }
  ShowMeasuringTool();
  tool.hidden = true;                 // only for the close look
  window.addEventListener('folio:offer-tool', (event) => {
    offeredTool = event.detail;
    ShowMeasuringTool();
  });
  /* Held, the icon winds back (folio.css). On the window, as with "buy" below. Space
     clicks as it lifts; Enter clicks at once, so has nothing to hold. */
  const HoldTool = (on) => tool.classList.toggle('is-held', on);
  window.addEventListener('pointerdown', (event) => {
    if (event.button === 0 && tool.contains(event.target)) HoldTool(true);
  }, true);
  window.addEventListener('keydown', (event) => {
    if (event.key === ' ' && event.target === tool) HoldTool(true);
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'keyup']) {
    window.addEventListener(type, () => HoldTool(false), true);
  }
  window.addEventListener('blur', () => HoldTool(false));
  tool.onclick = () => {
    const chosen = offeredTool;
    offeredTool = chosen === 'protractor' ? 'ruler' : 'protractor';
    ShowMeasuringTool();
    window.dispatchEvent(new CustomEvent('folio:tool', { detail: chosen }));
    say(`${TOOLS[chosen].name} selected`);
  };

  /* Beside the bar, half way to the sheet's edge. Short of room there, under the bar's
     centre, half way from the end of the lower words to the foot of the sheet. The words
     keep their place while hidden, so the button doesn't move between the two modes. */
  function PlaceMeasuringTool() {
    toolBelow = null;
    if (!box || tool.hidden) return;
    const size = tool.offsetWidth;
    const barEnd = box.bar + bar.w;
    const edge = Math.min(box.width, box.cx + box.clear);     // what is on screen
    let x = (barEnd + edge) / 2;
    let y = box.cy;
    const beside = edge - barEnd >= size + 2 * ROTARY.toolGap;
    if (!beside) {
      const wordsEnd = box.cy + bar.h / 2 + ROTARY.noteGap + below.offsetHeight;
      x = box.bar + bar.w / 2;
      y = Math.min((wordsEnd + box.height) / 2, box.height - size / 2);
    }
    tool.style.left = `${box.left + across(x)}px`;
    tool.style.top = `${y}px`;
    toolBelow = beside ? null : { x, y, size };
  }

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
      if (type.startsWith('gesture')) event.preventDefault();   // zoom.js won't hear it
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
    tool.hidden = !on;
    PlaceMeasuringTool();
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

  /* How far a title, ending at x, y and sloping down to its left, runs behind the tool button. */
  function behindTool(item, x, y, angle) {
    if (!toolBelow) return 0;
    const { x: middle, y: level, size: wide } = toolBelow;
    const into = clamp((x - (middle - wide / 2) + 6) / 12, 0, 1);
    if (!into) return 0;
    const at = clamp(middle, x - item.offsetWidth, x);
    const apart = Math.abs(y + (x - at) * Math.tan(angle) - level);
    return into * clamp((wide / 2 + pitch / 3 - apart) / 12, 0, 1);
  }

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
      const hidden = Math.max(under * words, behindTool(item, x, box.cy + y, angle));
      item.style.opacity = hidden ? (1 - (1 - ROTARY.faint) * hidden).toFixed(3) : '';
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

  /* 1, or more with "Large Type" (folio.css). */
  const TypeScale = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--type')) || 1;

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
    const type = TypeScale();
    size = clamp(window.innerHeight * 0.019, ...ROTARY.size) * type;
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
      note.style.width = `${clamp(room, bar.w, 300 * TypeScale())}px`;
    });
    PlaceMeasuringTool();          // after the words have their width, before the titles are drawn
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
    tool,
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
