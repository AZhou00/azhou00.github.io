// Sprott case R attractor (Phys. Rev. E 50, R647), Doppler-shifted along the line of sight.
(() => {
  const TRAIL = 22;          // stored positions per particle
  const SAMPLE = 1 / 30;     // seconds between stored positions
  const SPEED = 0.22;        // attractor time per second
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;

  const count = Math.round(Math.min(1800, Math.max(700, innerWidth * innerHeight / 700)));
  const data = new Float32Array(count * TRAIL * 6); // position, velocity

  const vertex = `#version 300 es
    in vec3 position, velocity;
    uniform mat3 rotation;
    uniform vec2 scale;
    uniform float pointSize;
    out vec4 color;
    void main() {
      float age = float(gl_VertexID % ${TRAIL}) / ${TRAIL - 1}.0;
      vec3 p = rotation * (position - vec3(${CENTER}));
      float depth = ${DISTANCE}.0 - p.z;
      float los = clamp(-(rotation * velocity).z * 0.4, -1.0, 1.0);
      vec3 shifted = los > 0.0 ? vec3(1.0, 0.36, 0.34) : vec3(0.36, 0.56, 1.0);
      float fade = pow(1.0 - age, 1.6) * clamp(${DISTANCE}.0 / depth - 0.3, 0.0, 1.0);
      // Particles lingering near the slow centre are dimmed so the text stays readable.
      fade *= mix(0.2, 1.0, smoothstep(0.3, 3.0, length(velocity)));
      color = vec4(mix(vec3(1.0), shifted, abs(los)), fade);
      gl_Position = vec4(p.xy * scale, 0.0, depth);
      gl_PointSize = pointSize * (1.0 - 0.7 * age) * min(${DISTANCE}.0 / depth, 2.5);
    }`;

  const fragment = `#version 300 es
    precision mediump float;
    in vec4 color;
    uniform bool isPoint;
    out vec4 result;
    void main() {
      float alpha = isPoint ? smoothstep(1.0, 0.1, length(gl_PointCoord - 0.5) * 2.0) : 0.6;
      result = vec4(color.rgb, color.a * alpha * 0.8);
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
  const [uRotation, uScale, uPointSize, uIsPoint] = ['rotation', 'scale', 'pointSize', 'isPoint'].map(uniform);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  ['position', 'velocity'].forEach((name, i) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, i * 12);
  });

  const segments = new Uint32Array(count * (TRAIL - 1) * 2);
  for (let i = 0, k = 0; i < count; i++) {
    for (let j = 0; j < TRAIL - 1; j++) {
      segments[k++] = i * TRAIL + j;
      segments[k++] = i * TRAIL + j + 1;
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, segments, gl.STATIC_DRAW);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.clearColor(5 / 255, 5 / 255, 5 / 255, 1);

  const random = half => (Math.random() - 0.5) * 2 * half;

  function spawn(i) {
    const start = [random(6), random(6), random(6)];
    for (let j = 0; j < TRAIL; j++) data.set([...start, 0, 0, 0], (i * TRAIL + j) * 6);
  }

  function step(dt, store) {
    for (let i = 0; i < count; i++) {
      const head = i * TRAIL * 6;
      if (store) data.copyWithin(head + 6, head, head + (TRAIL - 1) * 6);
      const x = data[head], y = data[head + 1], z = data[head + 2];
      // About half of all starting points escape to infinity, so recycle them.
      if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 30 || Math.random() < 0.07 * dt / SPEED) {
        spawn(i);
        continue;
      }
      const vx = 0.9 - y, vy = 0.4 + z, vz = x * y - z;
      data[head] = x + vx * dt;
      data[head + 1] = y + vy * dt;
      data[head + 2] = z + vz * dt;
      data[head + 3] = vx;
      data[head + 4] = vy;
      data[head + 5] = vz;
    }
  }

  const pointer = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  addEventListener('pointermove', event => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  }, { passive: true });

  function draw(time) {
    tilt.x += (pointer.x - tilt.x) * 0.03;
    tilt.y += (pointer.y - tilt.y) * 0.03;
    const a = tilt.y * 0.8;
    const b = tilt.x * 0.8 + 0.35 * Math.sin(time * 0.05) + scrollY * 0.00015;
    const c = time * 0.025;
    const [sa, ca, sb, cb, sc, cc] = [a, b, c].flatMap(t => [Math.sin(t), Math.cos(t)]);
    gl.uniformMatrix3fv(uRotation, false, [ // column-major Rx(a) Ry(b) Rz(c)
      cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc,
      -cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc,
      sb, -sa * cb, ca * cb,
    ]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1i(uIsPoint, false);
    gl.drawElements(gl.LINES, segments.length, gl.UNSIGNED_INT, 0);
    gl.uniform1i(uIsPoint, true);
    gl.drawArrays(gl.POINTS, 0, count * TRAIL);
  }

  let time = 0;

  function resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
    const focal = 1.9;
    const aspect = canvas.width / canvas.height;
    gl.uniform2f(uScale, focal / Math.max(aspect, 0.7), focal * aspect / Math.max(aspect, 0.7));
    gl.uniform1f(uPointSize, 3 * ratio);
    draw(time);
  }

  for (let i = 0; i < count; i++) spawn(i);
  for (let i = 0; i < 400; i++) step(0.01, i % 3 === 0);
  addEventListener('resize', resize);
  resize();

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let last = performance.now();
  let pending = 0;
  requestAnimationFrame(function frame(now) {
    const elapsed = Math.min((now - last) / 1000, 0.05);
    last = now;
    time += elapsed;
    pending += elapsed;
    const store = pending >= SAMPLE;
    if (store) pending %= SAMPLE;
    step(elapsed * SPEED, store);
    draw(time);
    requestAnimationFrame(frame);
  });
})();
