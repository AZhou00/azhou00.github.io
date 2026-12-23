// Temporary: sliders for tuning the stroke background in the demo.
// Remove this file and its script tag before the site goes live.
(() => {
  const ink = window.ink;
  if (!ink) return;

  const sliders = [ // setting, label, min, max, step; defaults sit mid-slider (jitter's is zero, its lowest)
    ['strokes', 'Number of strokes', 0.01, 0.31, 0.01],
    ['trail', 'Trail length', 20, 160, 1],
    ['jitter', 'Jitter', 0, 16, 0.5],
    ['distance', 'Connection distance', 100, 3800, 50],
    ['shadedOpacity', 'Line opacity', 0.01, 0.31, 0.01],
    ['speed', 'Speed', 0, 14, 0.2],
    ['behindText', 'Strength behind intro', 0, 0.8, 0.05],
  ];
  const resized = ['strokes', 'trail']; // these need new buffers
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
    #tune .check { margin-bottom: 6px; }
    #tune .check input { margin: 0 5px 0 0; vertical-align: -1px; accent-color: var(--link); }
    #tune output { float: right; font-variant-numeric: tabular-nums; }
    #tune input[type=range] { display: block; width: 100%; height: 19px; margin: 0; accent-color: var(--link); }
    #tune textarea { box-sizing: border-box; width: 100%; height: 72px; margin: 6px 0; resize: none;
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
    <label class="check"><input type="checkbox" name="join">Join neighboring strokes</label>
    ${sliders.map(([key, label, min, max, step]) =>
    `<label>${label} <output></output><input type="range" name="${key}" min="${min}" max="${max}" step="${step}"></label>`
  ).join('')}<textarea readonly aria-label="Current settings"></textarea>
    <button type="button" name="copy">Copy settings</button><button type="button" name="restore">Reset</button></form>`;
  document.body.append(panel);

  const form = panel.querySelector('form');
  const text = form.querySelector('textarea');

  function show() {
    const { brush, join } = ink.settings;
    form.elements.join.checked = join;
    const values = [`brush=${brush}`];
    for (const [key] of sliders) {
      const input = form.elements[key], value = ink.settings[key];
      input.value = value;
      input.previousElementSibling.textContent = key === 'strokes' ? `${value} (${ink.count})`
        : key === 'distance' ? `${value} (${Math.round(Math.sqrt(value))} px)` : value;
      values.push(`${key}=${value}`);
    }
    values.push(`join=${join ? 'on' : 'off'}`);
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
    ink.settings[target.name] = target.type === 'checkbox' ? target.checked : Number(target.value);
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
