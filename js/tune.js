// Temporary: sliders for tuning the stroke background in the demo.
// Remove this file and its script tag before the site goes live.
(() => {
  const ink = window.ink;
  if (!ink) return;

  const sliders = [ // setting, label, min, max, step, brush; each default sits mid-slider
    ['strokes', 'Number of strokes', 0.02, 0.58, 0.01],
    ['trail', 'Trail length', 20, 140, 1],
    ['width', 'Stroke width', 0.01, 0.49, 0.01, 'fur nearby'],
    ['jitter', 'Jitter', 0, 16, 0.2],
    ['branch', 'Branch length', 0, 7.4, 0.1, 'fur'],
    ['hairs', 'Branch density', 2, 10, 1, 'fur'],
    ['distance', 'Connection distance', 100, 1900, 50, 'nearby shaded'],
    ['inset', 'Line inset', 0, 0.4, 0.01, 'nearby'],
    ['opacity', 'Line opacity', 0.01, 0.59, 0.01, 'nearby'],
    ['shadedOpacity', 'Line opacity', 0.01, 0.19, 0.01, 'shaded'],
    ['threads', 'Threads per stroke', 2, 22, 1, 'ribbon'],
    ['spread', 'Spread', 0.02, 0.38, 0.01, 'ribbon'],
    ['ribbonOpacity', 'Line opacity', 0.02, 0.22, 0.01, 'ribbon'],
    ['darkness', 'Darkness', 0.02, 0.38, 0.01, 'fur nearby'],
    ['speed', 'Speed', 0, 6, 0.1],
  ];
  const resized = ['strokes', 'trail', 'hairs', 'threads']; // these need new buffers
  const defaults = { ...ink.settings };

  const style = document.createElement('style');
  style.textContent = `
    #tune { position: fixed; right: 12px; bottom: 12px; z-index: 2; box-sizing: border-box;
      max-height: calc(100vh - 72px); overflow: auto; background: var(--bg); color: var(--text);
      border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.12);
      font: 13px/1.3 system-ui, sans-serif; }
    #tune summary { padding: 10px 14px; cursor: pointer; font-weight: 600; }
    #tune form { width: 220px; padding: 0 14px 10px; }
    #tune label { display: block; }
    #tune [hidden] { display: none !important; }
    #tune .choice { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-bottom: 6px; }
    #tune .choice label { white-space: nowrap; }
    #tune .choice input { margin: 0 5px 0 0; vertical-align: -1px; accent-color: var(--link); }
    #tune output { float: right; font-variant-numeric: tabular-nums; }
    #tune input[type=range] { display: block; width: 100%; height: 19px; margin: 0; accent-color: var(--link); }
    #tune textarea { box-sizing: border-box; width: 100%; height: 60px; margin: 6px 0; resize: none;
      font: 11px/1.3 ui-monospace, monospace; background: transparent; color: inherit;
      border: 1px solid var(--line); border-radius: 6px; }
    #tune button { font: inherit; padding: 6px 12px; margin-right: 6px; cursor: pointer;
      background: transparent; color: inherit; border: 1px solid var(--line); border-radius: 6px; }
    @media (max-width: 600px) { #tune { max-height: 55vh; } } /* leave room to watch the strokes */
  `;
  document.head.append(style);

  const panel = document.createElement('details');
  panel.id = 'tune';
  panel.innerHTML = `<summary>Tune strokes</summary><form>
    <div class="choice">Brush
      <label><input type="radio" name="brush" value="fur">Fur</label>
      <label><input type="radio" name="brush" value="nearby">Nearby</label>
      <label><input type="radio" name="brush" value="shaded">Shaded</label>
      <label><input type="radio" name="brush" value="ribbon">Ribbon</label></div>
    <div class="choice" data-brush="nearby shaded"><label><input type="checkbox" name="join">Join neighboring strokes</label></div>
    ${sliders.map(([key, label, min, max, step, brush = '']) =>
    `<label data-brush="${brush}">${label} <output></output><input type="range" name="${key}" min="${min}" max="${max}" step="${step}"></label>`
  ).join('')}<textarea readonly aria-label="Current settings"></textarea>
    <button type="button" name="copy">Copy settings</button><button type="button" name="restore">Reset</button></form>`;
  document.body.append(panel);

  const form = panel.querySelector('form');
  const text = form.querySelector('textarea');

  function show() {
    const { brush, join } = ink.settings;
    const applies = brushes => !brushes || brushes.split(' ').includes(brush);
    for (const element of form.querySelectorAll('[data-brush]')) element.hidden = !applies(element.dataset.brush);
    form.elements.brush.value = brush;
    form.elements.join.checked = join;
    const values = [`brush=${brush}`];
    for (const [key, , , , , only] of sliders) {
      const input = form.elements[key], value = ink.settings[key];
      input.value = value;
      input.previousElementSibling.textContent = key === 'strokes' ? `${value} (${ink.count})`
        : key === 'distance' ? `${value} (${Math.round(Math.sqrt(value))} px)` : value;
      if (applies(only)) values.push(`${key}=${value}`);
    }
    if (applies('nearby shaded')) values.push(`join=${join ? 'on' : 'off'}`);
    text.value = `${values.join(', ')} (${ink.count} strokes on a ${innerWidth}x${innerHeight} screen)`;
    form.elements.copy.textContent = 'Copy settings';
  }

  let queued = false;
  let rebuild = false;
  function apply(needsRebuild) {
    rebuild ||= needsRebuild;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      ink.apply(rebuild);
      queued = rebuild = false;
      show();
    });
  }

  form.addEventListener('input', ({ target }) => {
    ink.settings[target.name] = target.type === 'checkbox' ? target.checked
      : target.type === 'radio' ? target.value : Number(target.value);
    apply(resized.includes(target.name));
  });
  form.elements.restore.addEventListener('click', () => {
    Object.assign(ink.settings, defaults);
    apply(true);
  });
  form.elements.copy.addEventListener('click', async () => {
    const button = form.elements.copy;
    try {
      await navigator.clipboard.writeText(text.value);
      button.textContent = 'Copied';
    } catch {
      text.select(); // the clipboard is blocked here, so leave the text ready to copy by hand
      button.textContent = 'Selected, now copy';
    }
  });
  show();
})();
