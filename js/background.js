// Soft ink shading that follows the flow of Sprott case R (Phys. Rev. E 50, R647). Trails are carried by the
// flow, re-seeded all over the page, Doppler-tinted towards blue-black or crimson-black along the line of sight,
// and filled in with faint lines between nearby points, after the "shaded" brush of Mr. doob's Harmony.
(() => {
  const SAMPLE = 1 / 15;     // seconds between stored positions
  const SPEED = 0.13;        // attractor time per second
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;
  const WINDOW = 24;         // positions joined along a stroke's own trail
  const JOINED = 8000;       // about this many positions take part in joining neighbouring strokes
  const LINES = 200000;      // most lines in one frame
  const FLOATS = 4;          // x, y, alpha, tint

  const settings = {
    brush: 'shaded',     // or 'ribbon', which is kept for later and has no control on the page
    strokes: 0.16,       // multiple of one stroke per 1800 square pixels (kept within 180 to 900)
    trail: 90,           // stored positions per stroke
    jitter: 0,           // sideways shake
    speed: 7,
    behindText: 0.4,     // how strong the strokes stay across the text column
    // Shaded brush.
    distance: 1950,      // join positions whose squared distance in pixels is below this
    shadedOpacity: 0.16,
    join: true,          // also join neighbouring strokes
    // Ribbon brush.
    threads: 12,         // per stroke
    spread: 0.2,         // how differently the threads are damped
    ribbonOpacity: 0.12,
  };

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;

  const vertex = `#version 300 es
    in vec2 point, paint; // paint is alpha, tint
    uniform vec2 view;
    uniform vec3 quiet; // left and right edges of the text column, and the strength left inside it
    out vec2 ink;
    void main() {
      float inside = smoothstep(quiet.x - 140.0, quiet.x + 20.0, point.x)
        * (1.0 - smoothstep(quiet.y - 20.0, quiet.y + 140.0, point.x));
      ink = vec2(paint.x * mix(1.0, quiet.z, inside), paint.y);
      gl_Position = vec4(point / view * 2.0 - 1.0, 0.0, 1.0);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec2 ink;
    out vec4 result;
    void main() {
      vec3 dye = ink.y > 0.0 ? vec3(0.40, 0.07, 0.13) : vec3(0.07, 0.16, 0.34);
      result = vec4(mix(vec3(0.11, 0.09, 0.08), dye, abs(ink.y)), ink.x);
    }`;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return console.error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uView = gl.getUniformLocation(program, 'view');
  const uQuiet = gl.getUniformLocation(program, 'quiet');
  const column = document.querySelector('header'); // as wide as the text

  const vertices = new Float32Array(LINES * 2 * FLOATS);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  ['point', 'paint'].forEach((name, i) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, FLOATS * 4, i * 2 * 4);
  });

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(236 / 255, 227 / 255, 207 / 255, 1); // paper is --bg in style.css

  const pointer = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  addEventListener('pointermove', event => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  }, { passive: true });

  let width, height, unit; // page size, and pixels per attractor unit
  let m;                   // column-major view rotation
  let time = 0;
  let pending = 0;
  let samples = 0;         // positions stored so far
  let h = 0;               // next free float in the vertex array

  // Sized by build() from the settings.
  let count, trail, strokes, trails, screen;
  let shakes;              // sideways shake of each position
  let px, py;              // where each position was last drawn
  let fibres, threads, history; // ribbon brush: threads per stroke, their motion and past positions
  let owed = 0;            // ribbon spring steps due, at 60 a second
  let written = 0;         // the last sample put into the ribbon history

  function orient() {
    tilt.x += (pointer.x - tilt.x) * 0.03;
    tilt.y += (pointer.y - tilt.y) * 0.03;
    const a = tilt.y * 0.4;
    const b = tilt.x * 0.4 + 0.3 * Math.sin(time * 0.05) + scrollY * 0.0001;
    const c = time * 0.012;
    const [sa, ca, sb, cb, sc, cc] = [a, b, c].flatMap(t => [Math.sin(t), Math.cos(t)]);
    m = [ // Rx(a) Ry(b) Rz(c)
      cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc,
      -cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc,
      sb, -sa * cb, ca * cb,
    ];
  }

  const random = half => (Math.random() - 0.5) * 2 * half;

  // Seed evenly over the page: pick a point on screen and a depth, then map back into attractor space.
  function spawn(i) {
    const z = random(3);
    const spread = (DISTANCE - z) / DISTANCE / unit;
    const x = random(0.55 * width) * spread, y = random(0.55 * height) * spread;
    const start = CENTER.map((center, k) => center + m[3 * k] * x + m[3 * k + 1] * y + m[3 * k + 2] * z);
    for (let j = 0; j < trail; j++) trails.set(start, (i * trail + j) * 3);
    shakes.fill(0, i * trail, (i + 1) * trail);
    Object.assign(strokes[i], {
      age: 0,
      filled: 1,   // positions that differ; the rest still sit at the start
      fresh: true, // its ribbon threads still need gathering
      // Short, so strokes never pile up where the flow converges, but long enough for a long trail to unroll.
      life: 5 + 5 * Math.random() + Math.max(trail * SAMPLE - 6, 0),
    });
  }

  function advance(seconds) {
    pending += seconds;
    owed += seconds * 60;
    const store = pending >= SAMPLE;
    if (store) {
      pending %= SAMPLE;
      samples++;
    }
    strokes.forEach((stroke, i) => {
      const head = i * trail * 3;
      if (store) {
        stroke.filled = Math.min(stroke.filled + 1, trail);
        trails.copyWithin(head + 3, head, head + (trail - 1) * 3);
        shakes.copyWithin(i * trail + 1, i * trail, (i + 1) * trail - 1);
        shakes[i * trail] = 0.82 * shakes[i * trail] + random(0.9); // a smoothed random walk: an unsteady hand
      }
      const x = trails[head], y = trails[head + 1], z = trails[head + 2];
      stroke.age += seconds;
      if (stroke.age > stroke.life) return spawn(i);
      const v = stroke.velocity;
      v[0] = 0.9 - y;
      v[1] = 0.4 + z;
      v[2] = x * y - z;
      // Keep the flow's direction but even out its speed, so no region looks busier than another.
      const speed = Math.hypot(...v) || 1;
      const dt = seconds * SPEED * settings.speed * Math.min(Math.max(speed, 1.8), 4) / speed;
      trails[head] = x + v[0] * dt;
      trails[head + 1] = y + v[1] * dt;
      trails[head + 2] = z + v[2] * dt;
    });
  }

  const smooth = (from, to, value) => Math.min(Math.max((value - from) / (to - from), 0), 1);

  // Project a stroke onto the page, shake it sideways, and set its colour and strength.
  function place(stroke, i) {
    let headDepth = DISTANCE;
    for (let j = 0; j < trail; j++) {
      const k = (i * trail + j) * 3;
      const x = trails[k] - CENTER[0], y = trails[k + 1] - CENTER[1], z = trails[k + 2] - CENTER[2];
      const depth = Math.max(DISTANCE - (m[2] * x + m[5] * y + m[8] * z), 4);
      const scale = unit * DISTANCE / depth;
      screen[j * 2] = width / 2 + scale * (m[0] * x + m[3] * y + m[6] * z);
      screen[j * 2 + 1] = height / 2 + scale * (m[1] * x + m[4] * y + m[7] * z);
      if (j === 0) headDepth = depth;
    }
    // Slide the oldest point along so that the tail shortens smoothly.
    const tail = (trail - 1) * 2, slide = pending / SAMPLE;
    screen[tail] += (screen[tail - 2] - screen[tail]) * slide;
    screen[tail + 1] += (screen[tail - 1] - screen[tail + 1]) * slide;
    if (Math.abs(screen[0] / width - 0.5) > 0.65 || Math.abs(screen[1] / height - 0.5) > 0.65) {
      stroke.age = stroke.life; // drifted off the page
    }

    for (let j = 0; j < trail; j++) {
      const before = Math.max(j - 1, 0), after = Math.min(j + 1, trail - 1);
      const dx = screen[before * 2] - screen[after * 2];
      const dy = screen[before * 2 + 1] - screen[after * 2 + 1];
      const shake = settings.jitter * shakes[i * trail + j] / (Math.hypot(dx, dy) || 1);
      px[i * trail + j] = screen[j * 2] - shake * dy;
      py[i * trail + j] = screen[j * 2 + 1] + shake * dx;
    }

    const [vx, vy, vz] = stroke.velocity;
    const speed = Math.hypot(vx, vy, vz) || 1;
    const opacity = settings.brush === 'ribbon' ? settings.ribbonOpacity : settings.shadedOpacity;
    stroke.tint = Math.min(Math.max(-(m[2] * vx + m[5] * vy + m[8] * vz) / speed * 1.3, -1), 1);
    stroke.ink = opacity * smooth(0, 1.2, stroke.age) * smooth(0, 1.5, stroke.life - stroke.age)
      * smooth(0.5, 1, DISTANCE / headDepth);
  }

  function line(x1, y1, alpha1, x2, y2, alpha2, tint) {
    if (h >= vertices.length) return;
    vertices[h++] = x1;
    vertices[h++] = y1;
    vertices[h++] = alpha1;
    vertices[h++] = tint;
    vertices[h++] = x2;
    vertices[h++] = y2;
    vertices[h++] = alpha2;
    vertices[h++] = tint;
  }

  // The shaded brush: join two positions that are close, darker the closer they are.
  function link(a, b, alpha, tint) {
    const dx = px[b] - px[a], dy = py[b] - py[a];
    const d = dx * dx + dy * dy;
    if (d >= settings.distance) return;
    const faded = alpha * (1 - d / settings.distance);
    line(px[a], py[a], faded, px[b], py[b], faded, tint);
  }

  function joinOwnTrail(i) {
    const { ink, tint, filled } = strokes[i];
    const end = i * trail + filled;
    for (let a = i * trail; a < end; a++) {
      for (let b = a + 1; b < Math.min(a + WINDOW, end); b++) {
        link(a, b, ink * (1 - 0.6 * (b - i * trail) / trail), tint);
      }
    }
  }

  // The same joins between different strokes, found through a grid with cells as wide as the reach.
  function joinNeighbours() {
    const cell = Math.sqrt(settings.distance);
    const columns = Math.ceil(width / cell) + 1, rows = Math.ceil(height / cell) + 1;
    const first = new Int32Array(columns * rows).fill(-1);
    const next = new Int32Array(count * trail);
    const clamp = (value, limit) => Math.min(Math.max(value, 0), limit - 1);
    const stride = Math.max(3, Math.ceil(count * trail / JOINED)); // thins out when there is a lot to join
    strokes.forEach(({ ink, tint, filled }, i) => {
      for (let j = samples % stride; j < filled; j += stride) {
        const a = i * trail + j;
        const column = clamp(Math.floor(px[a] / cell), columns), row = clamp(Math.floor(py[a] / cell), rows);
        for (let y = Math.max(row - 1, 0); y <= Math.min(row + 1, rows - 1); y++) {
          for (let x = Math.max(column - 1, 0); x <= Math.min(column + 1, columns - 1); x++) {
            for (let b = first[y * columns + x]; b >= 0; b = next[b]) {
              const other = Math.floor(b / trail);
              if (other !== i) link(a, b, Math.min(ink, strokes[other].ink) * (1 - 0.6 * j / trail), tint);
            }
          }
        }
        next[a] = first[row * columns + column];
        first[row * columns + column] = a;
      }
    });
  }

  // The ribbon brush, after Harmony's: threads chase each stroke's moving point like springs, each damped a
  // little differently, so they fan out on turns and gather on straight runs.
  function ribbon() {
    const steps = Math.min(Math.floor(owed), 4);
    owed %= 1;
    const slot = samples % trail, store = samples !== written;
    written = samples;
    const skip = Math.max(1, Math.ceil(count * fibres * trail / (0.9 * LINES))); // coarser when there is a lot
    strokes.forEach((stroke, i) => {
      const tx = px[i * trail], ty = py[i * trail];
      for (let n = 0; n < fibres; n++) {
        const t = (i * fibres + n) * 5, own = (i * fibres + n) * trail * 2;
        if (stroke.fresh) {
          threads.set([tx, ty, 0, 0, Math.random() - 0.5], t);
          for (let k = 0; k < trail * 2; k += 2) {
            history[own + k] = tx;
            history[own + k + 1] = ty;
          }
        }
        const ease = 0.7 + settings.spread * threads[t + 4];
        let x = threads[t], y = threads[t + 1], ax = threads[t + 2], ay = threads[t + 3];
        for (let s = 0; s < steps; s++) {
          ax = (ax + (x - tx) * 0.1) * ease;
          ay = (ay + (y - ty) * 0.1) * ease;
          x -= ax;
          y -= ay;
        }
        threads[t] = x;
        threads[t + 1] = y;
        threads[t + 2] = ax;
        threads[t + 3] = ay;
        if (store) {
          history[own + slot * 2] = x;
          history[own + slot * 2 + 1] = y;
        }
        let fromX = x, fromY = y, fromAlpha = stroke.ink;
        for (let k = samples % skip; k < trail; k += skip) { // k samples ago
          const at = own + ((slot - k + trail) % trail) * 2;
          const alpha = stroke.ink * (1 - 0.6 * k / trail);
          line(fromX, fromY, fromAlpha, history[at], history[at + 1], alpha, stroke.tint);
          fromX = history[at];
          fromY = history[at + 1];
          fromAlpha = alpha;
        }
      }
      stroke.fresh = false;
    });
  }

  function draw() {
    const ribbons = settings.brush === 'ribbon';
    h = 0;
    strokes.forEach((stroke, i) => {
      place(stroke, i);
      if (!ribbons) joinOwnTrail(i);
    });
    if (ribbons) ribbon();
    else if (settings.join) joinNeighbours();

    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!h) return;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, h);
    gl.uniform2f(uView, width, height);
    // On phones the text fills the screen, so everything fades, a little less.
    const { left, right } = column.getBoundingClientRect(), phone = width <= 600, faint = settings.behindText;
    gl.uniform3f(uQuiet, phone ? -1e4 : left, phone ? 1e4 : right, phone ? faint + (1 - faint) / 4 : faint);
    gl.drawArrays(gl.LINES, 0, h / FLOATS);
  }

  function build() {
    count = Math.round(Math.min(900, Math.max(180, innerWidth * innerHeight / 1800)) * settings.strokes);
    trail = settings.trail;
    strokes = Array.from({ length: count }, () => ({ velocity: [0, 0, 0] }));
    trails = new Float32Array(count * trail * 3);
    shakes = new Float32Array(count * trail);
    screen = new Float32Array(trail * 2);
    px = new Float32Array(count * trail);
    py = new Float32Array(count * trail);
    fibres = settings.threads;
    threads = new Float32Array(count * fibres * 5);
    history = new Float32Array(count * fibres * trail * 2);

    strokes.forEach((stroke, i) => {
      spawn(i);
      stroke.age = stroke.life * Math.random(); // stagger the first generation
    });
    for (let i = 0; i < 200; i++) advance(0.05);
  }

  function measure() {
    const ratio = Math.min(devicePixelRatio, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    unit = Math.max(width, height) / 9;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  measure();
  orient();
  build();
  draw();
  addEventListener('resize', () => {
    measure();
    draw();
  });

  // For the tuning panel in tune.js.
  window.ink = {
    settings,
    get count() { return count; },
    apply(rebuild) {
      if (rebuild) build();
      draw();
    },
  };

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let last = performance.now();
  requestAnimationFrame(function frame(now) {
    const elapsed = Math.min(Math.max(now - last, 0) / 1000, 0.05); // the first frame can predate "last"
    last = now;
    time += elapsed;
    orient();
    advance(elapsed);
    draw();
    requestAnimationFrame(frame);
  });
})();
