// Shaky, furry ink strokes following the flow of Sprott case R (Phys. Rev. E 50, R647). They are re-seeded all
// over the page and Doppler-tinted towards blue-black or crimson-black along the line of sight.
(() => {
  const SAMPLE = 1 / 15;     // seconds between stored positions
  const SPEED = 0.13;        // attractor time per second
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;
  const STEPS = [2, 4, 7, 3, 10, 5, 13, 6, 16, 8]; // each hair reaches towards the position this many steps newer
  const FLOATS = 7;          // x, y, across, along, alpha, tint, seed
  const LINES = 200000;      // room for the lines of the nearby, shaded and ribbon brushes in one frame
  const WINDOW = 24;         // a joining brush looks this many positions along its own trail
  const JOINED = 8000;       // about this many positions take part in joining neighbouring strokes

  const settings = {
    brush: 'fur', // or 'nearby', 'shaded' or 'ribbon'
    strokes: 0.3,  // multiple of one stroke per 1800 square pixels (kept within 180 to 900)
    trail: 80,     // stored positions per stroke
    width: 0.25,
    jitter: 8,     // sideways shake
    branch: 3.7,   // hair length
    hairs: 6,      // hairs per position, up to STEPS.length
    darkness: 0.2,
    speed: 3,
    // The nearby and shaded brushes.
    distance: 1000, // join positions whose squared distance in pixels is below this
    inset: 0.2,     // share of each join left undrawn at both ends
    opacity: 0.3,
    shadedOpacity: 0.1,
    join: false,    // also join neighbouring strokes
    // The ribbon brush.
    threads: 12,    // per stroke
    spread: 0.2,    // how differently the threads are damped
    ribbonOpacity: 0.12,
  };

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;

  const vertex = `#version 300 es
    in vec2 point, shape;
    in vec3 paint;
    uniform vec2 view;
    out vec2 coord;
    out vec3 ink;
    void main() {
      coord = shape;
      ink = paint;
      gl_Position = vec4(point / view * 2.0 - 1.0, 0.0, 1.0);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec2 coord;
    in vec3 ink; // alpha, tint, seed
    uniform bool isHair;
    out vec4 result;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    float noise(float x) {
      float f = fract(x);
      return mix(hash(floor(x)), hash(floor(x) + 1.0), f * f * (3.0 - 2.0 * f));
    }
    void main() {
      vec3 dye = ink.y > 0.0 ? vec3(0.40, 0.07, 0.13) : vec3(0.07, 0.16, 0.34);
      vec3 color = mix(vec3(0.11, 0.09, 0.08), dye, abs(ink.y));
      if (isHair) {
        result = vec4(color, ink.x); // hairs build up where they cross
        return;
      }
      // Bristles separate and run dry towards the tail.
      float bristle = noise(coord.x * 3.5 + ink.z);
      float mask = smoothstep(1.0, 0.5, abs(coord.x)) * smoothstep(-0.15, 0.15, bristle + 0.35 - 0.7 * coord.y)
        * (1.0 - 0.6 * coord.y);
      vec3 paper = vec3(236.0, 227.0, 207.0) / 255.0; // --bg in style.css
      result = vec4(mix(paper, color, ink.x * mask), 1.0);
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
  const [uView, uIsHair] = ['view', 'isHair'].map(name => gl.getUniformLocation(program, name));

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  [['point', 2, 0], ['shape', 2, 2], ['paint', 3, 4]].forEach(([name, size, offset]) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());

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

  // Sized by build() from the settings.
  let count, trail, hairs, strokes, trails, firstHair, vertices, screen, run;
  let wobble; // sideways shake, brush pressure and a random x, y offset, per position
  let px, py; // where each position was last drawn
  let h;      // next free float for lines in the vertex array
  let fibres, threads, history; // ribbon brush: threads per stroke, their motion and past positions
  let owed = 0;       // spring steps due, at 60 a second
  let written = 0;    // the last sample put into the history
  let stale = true;   // the threads need gathering back onto their strokes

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
    for (let j = 0; j < trail; j++) {
      trails.set(start, (i * trail + j) * 3);
      wobble.set([0, 1, 0, 0], (i * trail + j) * 4);
    }
    Object.assign(strokes[i], {
      age: 0,
      filled: 1, // positions that differ; the rest still sit at the start
      fresh: true, // its threads still need gathering
      // Short, so strokes never pile up where the flow converges, but long enough for a long trail to unroll.
      life: 5 + 5 * Math.random() + Math.max(trail * SAMPLE - 6, 0),
      size: 1.6 + 2.2 * Math.random() ** 2, // pixels
      seed: 100 * Math.random(),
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
        const w = i * trail * 4;
        wobble.copyWithin(w + 4, w, w + (trail - 1) * 4);
        // A smoothed random walk: an unsteady hand that shakes sideways and presses unevenly.
        wobble[w] = 0.82 * wobble[w] + random(0.9);
        wobble[w + 1] = 0.6 * wobble[w + 1] + 0.4 * (1 + random(0.9));
        wobble[w + 2] = random(1);
        wobble[w + 3] = random(1);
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

  function put(x, y, along, alpha, tint, seed) {
    vertices[h++] = x;
    vertices[h++] = y;
    vertices[h++] = 0;
    vertices[h++] = along;
    vertices[h++] = alpha;
    vertices[h++] = tint;
    vertices[h++] = seed;
  }

  // Join two positions that are close. The "nearby" brush leaves a gap at both ends. The "shaded" brush, after
  // Mr. doob's Harmony, draws the whole line, darker the closer the two are.
  function link(a, b, alpha, tint) {
    const dx = px[b] - px[a], dy = py[b] - py[a];
    const d = dx * dx + dy * dy;
    if (d >= settings.distance || h >= vertices.length) return;
    const shaded = settings.brush === 'shaded';
    if (shaded) alpha *= 1 - d / settings.distance;
    const k = shaded ? 0 : settings.inset;
    put(px[a] + k * dx, py[a] + k * dy, 0, alpha, tint, 0);
    put(px[b] - k * dx, py[b] - k * dy, 0, alpha, tint, 0);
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

  // The "ribbon" brush, after Mr. doob's Harmony: threads chase each stroke's moving point like springs, each
  // damped a little differently, so they fan out on turns and gather on straight runs.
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
        if (stale || stroke.fresh) {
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
          put(fromX, fromY, 0, fromAlpha, stroke.tint, 0);
          put(history[at], history[at + 1], 0, alpha, stroke.tint, 0);
          fromX = history[at];
          fromY = history[at + 1];
          fromAlpha = alpha;
        }
      }
      stroke.fresh = false;
    });
    stale = false;
  }

  function draw() {
    const { brush } = settings;
    const fur = brush === 'fur', shaded = brush === 'shaded', joins = shaded || brush === 'nearby';
    const inked = fur || brush === 'nearby'; // whether the stroke itself is drawn
    let v = 0; // next trail vertex
    h = firstHair * FLOATS;
    strokes.forEach((stroke, i) => {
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
      for (let j = 1; j < trail; j++) {
        run[j] = run[j - 1] + Math.hypot(screen[j * 2] - screen[j * 2 - 2], screen[j * 2 + 1] - screen[j * 2 - 1]);
      }
      if (Math.abs(screen[0] / width - 0.5) > 0.65 || Math.abs(screen[1] / height - 0.5) > 0.65) {
        stroke.age = stroke.life; // drifted off the page
      }

      const [vx, vy, vz] = stroke.velocity;
      const speed = Math.hypot(vx, vy, vz) || 1;
      const tint = Math.min(Math.max(-(m[2] * vx + m[5] * vy + m[8] * vz) / speed * 1.3, -1), 1);
      const presence = smooth(0, 1.2, stroke.age) * smooth(0, 1.5, stroke.life - stroke.age)
        * smooth(0.5, 1, DISTANCE / headDepth);
      const alpha = Math.min(0.42 * settings.darkness * presence, 1);
      stroke.tint = tint;
      const opacity = shaded ? settings.shadedOpacity : joins ? settings.opacity : settings.ribbonOpacity;
      stroke.ink = opacity * presence; // for the line brushes
      const reach = 5 * stroke.size * settings.branch;

      for (let j = 0; j < trail; j++) {
        const before = Math.max(j - 1, 0), after = Math.min(j + 1, trail - 1);
        const dx = screen[before * 2] - screen[after * 2];
        const dy = screen[before * 2 + 1] - screen[after * 2 + 1];
        const length = Math.hypot(dx, dy) || 1;
        const along = run[trail - 1] ? run[j] / run[trail - 1] : 0;
        const w = (i * trail + j) * 4;
        // Pointed at both ends.
        const half = 0.55 * settings.width * stroke.size * wobble[w + 1] * Math.max(1 - along, 0) ** 0.6
          * Math.min(0.1 + 8 * along, 1);
        const shake = settings.jitter * wobble[w];
        const x = screen[j * 2] - shake * dy / length;
        const y = screen[j * 2 + 1] + shake * dx / length;
        px[i * trail + j] = x;
        py[i * trail + j] = y;
        for (let side = -1; side <= 1; side += 2) {
          vertices[v++] = x - side * half * dy / length;
          vertices[v++] = y + side * half * dx / length;
          vertices[v++] = side;
          vertices[v++] = along;
          vertices[v++] = alpha;
          vertices[v++] = tint;
          vertices[v++] = stroke.seed;
        }
        // Fur, after the neighbour-point brush of Mr. doob's Harmony: reach towards a nearby newer point,
        // loosely, and draw the hair the opposite way.
        for (let s = 0; fur && s < hairs; s++) {
          const n = j - STEPS[s];
          if (n < 0) continue;
          const q = (i * trail + n) * 4;
          const hx = 0.5 * (screen[n * 2] - screen[j * 2]) + reach * wobble[q + 2];
          const hy = 0.5 * (screen[n * 2 + 1] - screen[j * 2 + 1]) + reach * wobble[q + 3];
          // Where positions bunch up the hairs would pile into a blot, so they fade out there.
          const fade = alpha * (1 - 0.5 * along) * smooth(0.5, 3, run[j] - run[j - 1]);
          put(x + 0.1 * hx, y + 0.1 * hy, along, fade, tint, stroke.seed);
          put(x - 0.9 * hx, y - 0.9 * hy, along, 0, tint, stroke.seed);
        }
      }
      if (joins) joinOwnTrail(i);
    });
    if (joins && settings.join) joinNeighbours();
    if (brush === 'ribbon') ribbon();
    else stale = true;

    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, h);
    gl.uniform2f(uView, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendEquation(gl.FUNC_ADD);
    gl.uniform1i(uIsHair, true);
    gl.drawArrays(gl.LINES, firstHair, h / FLOATS - firstHair);
    // Keep the darker colour where ink overlaps, so strokes join without a blot.
    gl.blendEquation(gl.MIN);
    gl.uniform1i(uIsHair, false);
    if (inked) gl.drawElements(gl.TRIANGLES, count * (trail - 1) * 6, gl.UNSIGNED_INT, 0);
  }

  function build() {
    count = Math.round(Math.min(900, Math.max(180, innerWidth * innerHeight / 1800)) * settings.strokes);
    trail = settings.trail;
    hairs = settings.hairs;
    strokes = Array.from({ length: count }, () => ({ velocity: [0, 0, 0] }));
    trails = new Float32Array(count * trail * 3);
    wobble = new Float32Array(count * trail * 4);
    screen = new Float32Array(trail * 2);
    run = new Float32Array(trail); // distance along the stroke from its head
    px = new Float32Array(count * trail);
    py = new Float32Array(count * trail);
    fibres = settings.threads;
    threads = new Float32Array(count * fibres * 5);
    history = new Float32Array(count * fibres * trail * 2);
    stale = true;
    // Two vertices per stored position for the trails, then two per line of either brush.
    firstHair = count * trail * 2;
    vertices = new Float32Array((firstHair + Math.max(count * trail * hairs, LINES) * 2) * FLOATS);
    gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);

    const indices = new Uint32Array(count * (trail - 1) * 6);
    for (let i = 0, k = 0; i < count; i++) {
      for (let j = 0; j < trail - 1; j++, k += 6) {
        const v = (i * trail + j) * 2;
        indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);
      }
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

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
