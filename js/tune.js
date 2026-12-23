// The wrench in the footer: sliders for the background strokes, styled in style.css.
// Changes are for this visit only; a reload brings back the defaults set in background.js.
(() => {
  const ink = window.ink;
  if (!ink) return; // no WebGL, so nothing to tune

  const percent = value => `${Math.round(value * 100)}%`;
  const sliders = [ // setting, label, min, max, step, how the value reads
    ['strokes', 'Strokes', 0.01, 0.31, 0.01, () => ink.count],
    ['trail', 'Trail length', 20, 160, 1],
    ['jitter', 'Noise', 0, 16, 0.5],
    ['distance', 'Neighborhood size', 100, 3800, 50, value => `${Math.round(Math.sqrt(value))} px`],
    ['shadedOpacity', 'Ink strength', 0.01, 0.31, 0.01, percent],
    ['speed', 'Speed', 0, 14, 0.2],
    ['behindText', 'Ink behind content', 0, 0.4, 0.05, percent],
  ];
  const resized = ['strokes', 'trail']; // these need new buffers
  const defaults = { ...ink.settings };

  document.querySelector('footer').insertAdjacentHTML('beforeend', `
    <button type="button" id="tune-toggle" aria-label="Background settings" title="Background settings"
      aria-controls="tune" aria-expanded="false">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6
        6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg>
    </button>
    <form id="tune" role="dialog" aria-labelledby="tune-title" autocomplete="off">
      <div class="head"><p id="tune-title">Background ink</p>
        <button type="button" name="close" aria-label="Close">&times;</button></div>
      ${sliders.map(([key, label, min, max, step]) => `<label>${label} <output></output>
        <input type="range" name="${key}" min="${min}" max="${max}" step="${step}"></label>`).join('')}
      <label class="check"><input type="checkbox" name="join"> Link neighboring strokes</label>
      <p class="actions"><button type="button" name="restore">Reset</button>
        <button type="button" name="copy">Copy settings</button></p>
      <textarea readonly hidden aria-label="Current settings"></textarea>
    </form>`);

  const toggle = document.getElementById('tune-toggle');
  const form = document.getElementById('tune');
  const text = form.querySelector('textarea');

  function show() {
    form.elements.join.checked = ink.settings.join;
    for (const [key, , min, max, , read = value => value] of sliders) {
      const input = form.elements[key], value = ink.settings[key];
      input.value = value;
      input.style.setProperty('--fill', percent((value - min) / (max - min)));
      input.previousElementSibling.textContent = read(value);
    }
    form.elements.copy.textContent = 'Copy settings';
    text.hidden = true;
  }

  function settingsText() {
    const { brush, join } = ink.settings;
    const values = sliders.map(([key]) => `${key}=${ink.settings[key]}`).join(', ');
    return `brush=${brush}, ${values}, join=${join ? 'on' : 'off'} `
      + `(${ink.count} strokes on a ${innerWidth}x${innerHeight} screen)`;
  }

  const isOpen = () => form.classList.contains('open');

  function open(wanted) {
    // Sit just above the wrench, and stay there while the page scrolls.
    if (wanted) {
      const lift = Math.max(innerHeight - toggle.getBoundingClientRect().top + 8, 12);
      form.style.setProperty('--lift', `${lift}px`);
    }
    form.classList.toggle('open', wanted);
    toggle.setAttribute('aria-expanded', wanted);
  }

  function close() {
    open(false);
    toggle.focus({ preventScroll: true });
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

  toggle.addEventListener('click', () => open(!isOpen()));
  form.elements.close.addEventListener('click', close);
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && isOpen()) close();
  });
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', ({ target }) => {
    if (target === text) return;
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
      await navigator.clipboard.writeText(settingsText());
      button.textContent = 'Copied';
    } catch {
      text.value = settingsText(); // the clipboard is blocked here, so show the text to copy by hand
      text.hidden = false;
      text.select();
      button.textContent = 'Select and copy';
    }
  });
  show();
})();
