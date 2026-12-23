// Ink brush strokes carried by the Sprott case R flow (Phys. Rev. E 50, R647),
// Doppler-tinted towards blue-black or crimson-black along the line of sight.
(() => {
  const TRAIL = 20;          // stored positions per stroke
  const SAMPLE = 1 / 15;     // seconds between stored positions
  const SPEED = 0.17;        // attractor time per second
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;
  const FOCAL = 1.9;
  const FLOATS = 7;          // x, y, across, along, alpha, tint, seed

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;

  const count = Math.round(Math.min(420, Math.max(150, innerWidth * innerHeight / 3400)));
  const trails = new Float32Array(count * TRAIL * 3);
  const strokes = Array.from({ length: count }, () => ({ velocity: [0, 0, 0] }));
  // Two vertices per stored position for the ribbons, then one per stroke for the drop at its head.
  const firstDrop = count * TRAIL * 2;
  const vertices = new Float32Array((firstDrop + count) * FLOATS);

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
      gl_PointSize = shape.x * ratio; // used by drops only
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec2 coord;
    in vec3 ink; // alpha, tint, seed
    uniform bool isDrop;
    out vec4 result;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    float noise(float x) {
      float f = fract(x);
      return mix(hash(floor(x)), hash(floor(x) + 1.0), f * f * (3.0 - 2.0 * f));
    }
    void main() {
      float mask;
      if (isDrop) {
        vec2 d = gl_PointCoord * 2.0 - 1.0;
        float a = atan(d.y, d.x);
        float edge = 0.82 + 0.07 * sin(3.0 * a + ink.z) + 0.04 * sin(5.0 * a + 2.3 * ink.z);
        mask = smoothstep(edge, edge - 0.2, length(d));
      } else {
        // Bristles separate and run dry towards the tail.
        float bristle = noise(coord.x * 3.5 + ink.z);
        mask = smoothstep(1.0, 0.6, abs(coord.x)) * smoothstep(-0.15, 0.15, bristle + 0.15 - 0.8 * coord.y)
          * (1.0 - 0.6 * coord.y);
      }
      vec3 dye = ink.y > 0.0 ? vec3(0.40, 0.07, 0.13) : vec3(0.07, 0.16, 0.34);
      result = vec4(mix(vec3(0.11, 0.09, 0.08), dye, abs(ink.y)), ink.x * mask);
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
  const uniform = name => gl.getUniformLocation(program, name);
  const [uView, uRatio, uIsDrop] = ['view', 'ratio', 'isDrop'].map(uniform);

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

  const random = half => (Math.random() - 0.5) * 2 * half;

  function spawn(i) {
    const start = [random(6), random(6), random(6)];
    for (let j = 0; j < TRAIL; j++) trails.set(start, (i * TRAIL + j) * 3);
    Object.assign(strokes[i], {
      age: 0,
      life: 6 + 12 * Math.random(),
      width: 0.5 + 1.1 * Math.random() ** 2, // mostly fine strokes, a few bold ones
      seed: 100 * Math.random(),
    });
  }

  let pending = 0;

  function advance(seconds) {
    pending += seconds;
    const store = pending >= SAMPLE;
    if (store) pending %= SAMPLE;
    const dt = seconds * SPEED;
    strokes.forEach((stroke, i) => {
      const head = i * TRAIL * 3;
      if (store) trails.copyWithin(head + 3, head, head + (TRAIL - 1) * 3);
      const x = trails[head], y = trails[head + 1], z = trails[head + 2];
      stroke.age += seconds;
      // About half of all starting points escape to infinity, so recycle them.
      if (stroke.age > stroke.life || Math.abs(x) + Math.abs(y) + Math.abs(z) > 30) return spawn(i);
      const v = stroke.velocity;
      v[0] = 0.9 - y;
      v[1] = 0.4 + z;
      v[2] = x * y - z;
      trails[head] = x + v[0] * dt;
      trails[head + 1] = y + v[1] * dt;
      trails[head + 2] = z + v[2] * dt;
    });
  }

  const pointer = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  addEventListener('pointermove', event => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  }, { passive: true });

  const screen = new Float32Array(TRAIL * 2);
  const smooth = (from, to, value) => Math.min(Math.max((value - from) / (to - from), 0), 1);

  function draw(time) {
    tilt.x += (pointer.x - tilt.x) * 0.03;
    tilt.y += (pointer.y - tilt.y) * 0.03;
    const a = tilt.y * 0.8;
    const b = tilt.x * 0.8 + 0.35 * Math.sin(time * 0.05) + scrollY * 0.00015;
    const c = time * 0.025;
    const [sa, ca, sb, cb, sc, cc] = [a, b, c].flatMap(t => [Math.sin(t), Math.cos(t)]);
    const m = [ // column-major Rx(a) Ry(b) Rz(c)
      cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc,
      -cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc,
      sb, -sa * cb, ca * cb,
    ];
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const aspect = width / height;
    const scaleX = FOCAL / Math.max(aspect, 0.7) * width / 2;
    const scaleY = FOCAL * aspect / Math.max(aspect, 0.7) * height / 2;

    strokes.forEach((stroke, i) => {
      let headDepth = DISTANCE;
      for (let j = 0; j < TRAIL; j++) {
        const k = (i * TRAIL + j) * 3;
        const x = trails[k] - CENTER[0], y = trails[k + 1] - CENTER[1], z = trails[k + 2] - CENTER[2];
        const depth = Math.max(DISTANCE - (m[2] * x + m[5] * y + m[8] * z), 4);
        screen[j * 2] = width / 2 + scaleX * (m[0] * x + m[3] * y + m[6] * z) / depth;
        screen[j * 2 + 1] = height / 2 + scaleY * (m[1] * x + m[4] * y + m[7] * z) / depth;
        if (j === 0) headDepth = depth;
      }

      const [vx, vy, vz] = stroke.velocity;
      const speed = Math.hypot(vx, vy, vz);
      const tint = Math.min(Math.max(-(m[2] * vx + m[5] * vy + m[8] * vz) * 0.4, -1), 1);
      const near = Math.min(DISTANCE / headDepth, 2);
      // Strokes lingering near the slow centre are faint so the text stays readable.
      const alpha = 0.85 * smooth(0, 1.2, stroke.age) * smooth(0, 2, stroke.life - stroke.age)
        * smooth(-0.1, 0.9, near - 0.2) * (0.25 + 0.75 * smooth(0.3, 3, speed)) * (1 - smooth(9, 16, speed));
      const size = stroke.width * near;

      for (let j = 0; j < TRAIL; j++) {
        const before = Math.max(j - 1, 0), after = Math.min(j + 1, TRAIL - 1);
        const dx = screen[before * 2] - screen[after * 2];
        const dy = screen[before * 2 + 1] - screen[after * 2 + 1];
        const length = Math.hypot(dx, dy) || 1;
        const along = j / (TRAIL - 1);
        const half = size * (0.8 + 3.4 * (1 - along) ** 0.7);
        for (const side of [-1, 1]) {
          vertices.set([
            screen[j * 2] - side * half * dy / length,
            screen[j * 2 + 1] + side * half * dx / length,
            side, along, alpha, tint, stroke.seed,
          ], ((i * TRAIL + j) * 2 + (side + 1) / 2) * FLOATS);
        }
      }
      vertices.set([screen[0], screen[1], 9.5 * size, 0, alpha, tint, stroke.seed], (firstDrop + i) * FLOATS);
    });

    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
    gl.uniform2f(uView, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1i(uIsDrop, false);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
    gl.uniform1i(uIsDrop, true);
    gl.drawArrays(gl.POINTS, firstDrop, count);
  }

  let time = 0;

  function resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uRatio, ratio);
    draw(time);
  }

  strokes.forEach((stroke, i) => spawn(i));
  for (let i = 0; i < 400; i++) advance(0.05);
  addEventListener('resize', resize);
  resize();

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let last = performance.now();
  requestAnimationFrame(function frame(now) {
    const elapsed = Math.min(Math.max(now - last, 0) / 1000, 0.05); // the first frame can predate "last"
    last = now;
    time += elapsed;
    advance(elapsed);
    draw(time);
    requestAnimationFrame(frame);
  });
})();
