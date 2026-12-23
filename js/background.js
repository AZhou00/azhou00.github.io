// Ink dots with shaky, furry brush trails, following the flow of Sprott case R (Phys. Rev. E 50, R647). They are
// re-seeded all over the page and Doppler-tinted towards blue-black or crimson-black along the line of sight.
(() => {
  const TRAIL = 40;          // stored positions per stroke
  const SAMPLE = 1 / 15;     // seconds between stored positions
  const SPEED = 0.13;        // attractor time per second
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;
  const HAIRS = [2, 4, 7];      // each position grows one hair per entry, shaped by the position that many steps newer
  const FLOATS = 7;          // x, y, across, along, alpha, tint, seed

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;

  const count = Math.round(Math.min(900, Math.max(180, innerWidth * innerHeight / 1800)));
  const trails = new Float32Array(count * TRAIL * 3);
  const strokes = Array.from({ length: count }, () => ({ velocity: [0, 0, 0] }));
  const wobble = new Float32Array(count * TRAIL * 4); // shake, brush pressure and a random x, y offset, per position
  // Two vertices per stored position for the trails, one per stroke for its dot, then two per hair.
  const firstDot = count * TRAIL * 2;
  const firstHair = firstDot + count;
  const vertices = new Float32Array((firstHair + count * TRAIL * HAIRS.length * 2) * FLOATS);

  const vertex = `#version 300 es
    in vec2 point, shape;
    in vec3 paint;
    uniform vec2 view;
    uniform float ratio;
    out vec2 coord;
    out vec3 ink;
    void main() {
      coord = shape;
      ink = paint;
      gl_Position = vec4(point / view * 2.0 - 1.0, 0.0, 1.0);
      gl_PointSize = shape.x * ratio; // used by dots only
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec2 coord;
    in vec3 ink; // alpha, tint, seed
    uniform int part; // 0 trail, 1 dot, 2 hair
    out vec4 result;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    float noise(float x) {
      float f = fract(x);
      return mix(hash(floor(x)), hash(floor(x) + 1.0), f * f * (3.0 - 2.0 * f));
    }
    void main() {
      vec3 dye = ink.y > 0.0 ? vec3(0.40, 0.07, 0.13) : vec3(0.07, 0.16, 0.34);
      vec3 color = mix(vec3(0.11, 0.09, 0.08), dye, abs(ink.y));
      if (part == 2) {
        result = vec4(color, ink.x); // hairs build up where they cross
        return;
      }
      float mask;
      if (part == 1) {
        mask = smoothstep(1.0, 0.7, length(gl_PointCoord * 2.0 - 1.0));
      } else {
        // Bristles separate and run dry towards the tail.
        float bristle = noise(coord.x * 3.5 + ink.z);
        mask = smoothstep(1.0, 0.5, abs(coord.x)) * smoothstep(-0.15, 0.15, bristle + 0.35 - 0.7 * coord.y)
          * (1.0 - 0.6 * coord.y);
      }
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
  const [uView, uRatio, uPart] = ['view', 'ratio', 'part'].map(name => gl.getUniformLocation(program, name));

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  [['point', 2, 0], ['shape', 2, 2], ['paint', 3, 4]].forEach(([name, size, offset]) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
  });

  const indices = new Uint32Array(count * (TRAIL - 1) * 6);
  for (let i = 0, k = 0; i < count; i++) {
    for (let j = 0; j < TRAIL - 1; j++, k += 6) {
      const v = (i * TRAIL + j) * 2;
      indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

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
    for (let j = 0; j < TRAIL; j++) {
      trails.set(start, (i * TRAIL + j) * 3);
      wobble.set([0, 1, 0, 0], (i * TRAIL + j) * 4);
    }
    Object.assign(strokes[i], {
      age: 0,
      life: 5 + 5 * Math.random(), // short, so strokes never pile up where the flow converges
      size: 1.6 + 2.2 * Math.random() ** 2, // half width in pixels
      seed: 100 * Math.random(),
    });
  }

  function advance(seconds) {
    pending += seconds;
    const store = pending >= SAMPLE;
    if (store) pending %= SAMPLE;
    strokes.forEach((stroke, i) => {
      const head = i * TRAIL * 3;
      if (store) {
        trails.copyWithin(head + 3, head, head + (TRAIL - 1) * 3);
        const w = i * TRAIL * 4;
        wobble.copyWithin(w + 4, w, w + (TRAIL - 1) * 4);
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
      const dt = seconds * SPEED * Math.min(Math.max(speed, 1.8), 4) / speed;
      trails[head] = x + v[0] * dt;
      trails[head + 1] = y + v[1] * dt;
      trails[head + 2] = z + v[2] * dt;
    });
  }

  const screen = new Float32Array(TRAIL * 2);
  const run = new Float32Array(TRAIL); // distance along the stroke from its head
  const smooth = (from, to, value) => Math.min(Math.max((value - from) / (to - from), 0), 1);

  function draw() {
    let v = 0;
    let h = firstHair * FLOATS;
    strokes.forEach((stroke, i) => {
      let headDepth = DISTANCE;
      for (let j = 0; j < TRAIL; j++) {
        const k = (i * TRAIL + j) * 3;
        const x = trails[k] - CENTER[0], y = trails[k + 1] - CENTER[1], z = trails[k + 2] - CENTER[2];
        const depth = Math.max(DISTANCE - (m[2] * x + m[5] * y + m[8] * z), 4);
        const scale = unit * DISTANCE / depth;
        screen[j * 2] = width / 2 + scale * (m[0] * x + m[3] * y + m[6] * z);
        screen[j * 2 + 1] = height / 2 + scale * (m[1] * x + m[4] * y + m[7] * z);
        if (j === 0) headDepth = depth;
      }
      // Slide the oldest point along so that the tail shortens smoothly.
      const tail = (TRAIL - 1) * 2, slide = pending / SAMPLE;
      screen[tail] += (screen[tail - 2] - screen[tail]) * slide;
      screen[tail + 1] += (screen[tail - 1] - screen[tail + 1]) * slide;
      for (let j = 1; j < TRAIL; j++) {
        run[j] = run[j - 1] + Math.hypot(screen[j * 2] - screen[j * 2 - 2], screen[j * 2 + 1] - screen[j * 2 - 1]);
      }
      if (Math.abs(screen[0] / width - 0.5) > 0.65 || Math.abs(screen[1] / height - 0.5) > 0.65) {
        stroke.age = stroke.life; // drifted off the page
      }

      const [vx, vy, vz] = stroke.velocity;
      const speed = Math.hypot(vx, vy, vz) || 1;
      const tint = Math.min(Math.max(-(m[2] * vx + m[5] * vy + m[8] * vz) / speed * 1.3, -1), 1);
      const alpha = 0.4 * smooth(0, 1.2, stroke.age) * smooth(0, 1.5, stroke.life - stroke.age)
        * smooth(0.5, 1, DISTANCE / headDepth);

      for (let j = 0; j < TRAIL; j++) {
        const before = Math.max(j - 1, 0), after = Math.min(j + 1, TRAIL - 1);
        const dx = screen[before * 2] - screen[after * 2];
        const dy = screen[before * 2 + 1] - screen[after * 2 + 1];
        const length = Math.hypot(dx, dy) || 1;
        const along = run[TRAIL - 1] ? run[j] / run[TRAIL - 1] : 0;
        const w = (i * TRAIL + j) * 4;
        const half = 0.5 * stroke.size * wobble[w + 1] * Math.max(1 - along, 0) ** 0.6;
        const x = screen[j * 2] - wobble[w] * dy / length;
        const y = screen[j * 2 + 1] + wobble[w] * dx / length;
        if (j === 0) {
          vertices.set([x, y, 1.6 * stroke.size, 0, alpha, tint, stroke.seed], (firstDot + i) * FLOATS);
        }
        // Fur, after the neighbour-point brush of Mr. doob's Harmony: reach towards a nearby newer point,
        // loosely, and draw the hair the opposite way.
        for (const step of HAIRS) {
          if (j < step) continue;
          const n = j - step;
          const reach = 5 * stroke.size;
          const hx = screen[n * 2] + reach * wobble[(i * TRAIL + n) * 4 + 2] - screen[j * 2];
          const hy = screen[n * 2 + 1] + reach * wobble[(i * TRAIL + n) * 4 + 3] - screen[j * 2 + 1];
          // Where positions bunch up the hairs would pile into a blot, so they fade out there.
          const fade = 0.8 * alpha * (1 - 0.7 * along) * smooth(0.5, 3, run[j] - run[j - 1]);
          vertices.set([x + 0.15 * hx, y + 0.15 * hy, 0, along, fade, tint, stroke.seed], h);
          vertices.set([x - 0.85 * hx, y - 0.85 * hy, 0, along, 0, tint, stroke.seed], h + FLOATS);
          h += 2 * FLOATS;
        }
        for (let side = -1; side <= 1; side += 2) {
          vertices[v++] = x - side * half * dy / length;
          vertices[v++] = y + side * half * dx / length;
          vertices[v++] = side;
          vertices[v++] = along;
          vertices[v++] = alpha;
          vertices[v++] = tint;
          vertices[v++] = stroke.seed;
        }
      }
    });

    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, h);
    gl.uniform2f(uView, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendEquation(gl.FUNC_ADD);
    gl.uniform1i(uPart, 2);
    gl.drawArrays(gl.LINES, firstHair, h / FLOATS - firstHair);
    // Keep the darker colour where ink overlaps, so a dot and its trail join without a blot.
    gl.blendEquation(gl.MIN);
    gl.uniform1i(uPart, 0);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
    gl.uniform1i(uPart, 1);
    gl.drawArrays(gl.POINTS, firstDot, count);
  }

  function measure() {
    const ratio = Math.min(devicePixelRatio, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    unit = Math.max(width, height) / 9;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    gl.uniform1f(uRatio, ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  measure();
  orient();
  strokes.forEach((stroke, i) => {
    spawn(i);
    stroke.age = stroke.life * Math.random(); // stagger the first generation
  });
  for (let i = 0; i < 200; i++) advance(0.05);
  draw();
  addEventListener('resize', () => {
    measure();
    draw();
  });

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
