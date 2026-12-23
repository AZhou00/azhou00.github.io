// Temporary: sliders for tuning the stroke background in the demo.
// Remove this file and its script tag before the site goes live.
(() => {
  const ink = window.ink;
  if (!ink) return;

  const sliders = [ // setting, label, min, max, step
    ['strokes', 'Number of strokes', 0.2, 2.5, 0.05],
    ['trail', 'Trail length', 8, 100, 1],
    ['width', 'Stroke width', 0, 3, 0.05],
    ['jitter', 'Jitter', 0, 8, 0.1],
    ['branch', 'Branch length', 0, 6, 0.1],
    ['hairs', 'Branch density', 0, 8, 1],
    ['darkness', 'Darkness', 0.2, 2.5, 0.05],
    ['speed', 'Speed', 0, 3, 0.05],
  ];
  const resized = ['strokes', 'trail', 'hairs']; // these need new buffers
  const defaults = { ...ink.settings };

  const style = document.createElement('style');
  style.textContent = `
    #tune { position: fixed; right: 12px; bottom: 12px; z-index: 2; box-sizing: border-box;
      max-height: calc(100vh - 80px); overflow: auto; background: var(--bg); color: var(--text);
      border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.12);
      font: 13px/1.4 system-ui, sans-serif; }
    #tune summary { padding: 11px 14px; cursor: pointer; font-weight: 600; }
    #tune form { width: 220px; padding: 0 14px 12px; }
    #tune label { display: block; margin-bottom: 4px; }
    #tune output { float: right; font-variant-numeric: tabular-nums; }
    #tune input { display: block; width: 100%; height: 26px; margin: 0; accent-color: var(--link); }
    #tune textarea { box-sizing: border-box; width: 100%; height: 96px; margin: 6px 0; resize: none;
      font: 12px/1.35 ui-monospace, monospace; background: transparent; color: inherit;
      border: 1px solid var(--line); border-radius: 6px; }
    #tune button { font: inherit; padding: 7px 12px; margin-right: 6px; cursor: pointer;
      background: transparent; color: inherit; border: 1px solid var(--line); border-radius: 6px; }
    @media (max-width: 600px) { #tune { max-height: 55vh; } } /* leave room to watch the strokes */
  `;
  document.head.append(style);

  const panel = document.createElement('details');
  panel.id = 'tune';
  panel.innerHTML = `<summary>Tune strokes</summary><form>${sliders.map(([key, label, min, max, step]) =>
    `<label>${label} <output></output><input type="range" name="${key}" min="${min}" max="${max}" step="${step}"></label>`
  ).join('')}<textarea readonly aria-label="Current settings"></textarea>
    <button type="button" name="copy">Copy settings</button><button type="button" name="restore">Reset</button></form>`;
  document.body.append(panel);

  const form = panel.querySelector('form');
  const text = form.querySelector('textarea');
  const inputs = sliders.map(([key]) => form.elements[key]);

  function show() {
    for (const input of inputs) {
      const value = ink.settings[input.name];
      input.value = value;
      input.previousElementSibling.textContent = input.name === 'strokes' ? `${value} (${ink.count})` : value;
    }
    text.value = sliders.map(([key]) => `${key}=${ink.settings[key]}`).join(', ')
      + ` (${ink.count} strokes on a ${innerWidth}x${innerHeight} screen)`;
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

  form.addEventListener('input', event => {
    ink.settings[event.target.name] = Number(event.target.value);
    apply(resized.includes(event.target.name));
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
