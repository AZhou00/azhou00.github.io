// Ink drops carried by the Sprott case R flow (Phys. Rev. E 50, R647), Doppler-tinted blue or crimson.
// Pass 1 adds up ink density per colour off screen; pass 2 paints that density onto the paper.
(() => {
  const LIFE = 28;            // seconds a drop stays on the page
  const SPEED = 0.045;        // attractor time per second
  const PER_DROP = 500;
  const CENTER = [-0.5, 0.9, -0.4];
  const DISTANCE = 15;
  const FOCAL = 2.6;

  const canvas = document.getElementById('background');
  const gl = canvas.getContext('webgl2', { alpha: false });
  if (!gl) return;

  const dropCount = innerWidth < 600 ? 10 : 18;
  const data = new Float32Array(dropCount * PER_DROP * 6);  // position, velocity
  const burst = new Float32Array(dropCount * PER_DROP * 2); // splash direction

  const vertex = `#version 300 es
    in vec3 position, velocity;
    uniform mat3 rotation;
    uniform vec2 scale;
    uniform float size, amount;
    out vec2 ink; // blue, crimson
    void main() {
      vec3 p = rotation * (position - vec3(${CENTER}));
      float depth = ${DISTANCE}.0 - p.z;
      float crimson = clamp(0.5 - (rotation * velocity).z * 0.8, 0.0, 1.0);
      ink = amount * vec2(1.0 - crimson, crimson);
      gl_Position = vec4(p.xy * scale, 0.0, depth);
      gl_PointSize = size * (0.6 + 0.8 * fract(float(gl_VertexID) * 0.618)) * min(${DISTANCE}.0 / depth, 1.8);
    }`;

  const fragment = `#version 300 es
    precision mediump float;
    in vec2 ink;
    out vec4 result;
    void main() {
      vec2 d = gl_PointCoord * 2.0 - 1.0;
      result = vec4(ink * max(1.0 - dot(d, d), 0.0), 0.0, 1.0);
    }`;

  const screenVertex = `#version 300 es
    out vec2 uv;
    void main() {
      uv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
      gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    }`;

  const screenFragment = `#version 300 es
    precision mediump float;
    in vec2 uv;
    uniform sampler2D density;
    out vec4 result;
    void main() {
      vec2 ink = texture(density, uv).rg;
      float total = ink.r + ink.g;
      vec3 color = (ink.r * vec3(0.10, 0.25, 0.52) + ink.g * vec3(0.60, 0.07, 0.19)) / max(total, 0.001);
      float cover = 0.55 * smoothstep(0.02, 0.3, total) + 0.3 * smoothstep(0.3, 1.0, total);
      result = vec4(mix(vec3(236.0, 227.0, 207.0) / 255.0, color, cover), 1.0); // paper is --bg in style.css
    }`;

  function compile(vertexSource, fragmentSource) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(program));
    return program;
  }

  const particles = compile(vertex, fragment);
  const painter = compile(screenVertex, screenFragment);
  const uniform = name => gl.getUniformLocation(particles, name);
  const [uRotation, uScale, uSize, uAmount] = ['rotation', 'scale', 'size', 'amount'].map(uniform);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  ['position', 'velocity'].forEach((name, i) => {
    const location = gl.getAttribLocation(particles, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, i * 12);
  });

  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const offscreen = gl.createFramebuffer();
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 1);

  const random = half => (Math.random() - 0.5) * 2 * half;
  const flow = (x, y, z) => [0.9 - y, 0.4 + z, x * y - z];

  // Many starting points run off to infinity or race across the page; do not put a drop there.
  function unsuitable([x, y, z]) {
    const dt = LIFE * SPEED / 80;
    for (let i = 0; i < 80; i++) {
      const [vx, vy, vz] = flow(x, y, z);
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;
      if (Math.hypot(vx, vy) > 9 || Math.abs(z) > 9) return true;
    }
    return false;
  }

  // Clip-space units per attractor unit at unit depth.
  function viewScale() {
    const aspect = canvas.clientWidth / canvas.clientHeight;
    return [FOCAL / Math.max(aspect, 0.7), FOCAL * aspect / Math.max(aspect, 0.7)];
  }

  function release(drop) {
    let center;
    const [sx, sy] = viewScale();
    do {
      center = [CENTER[0] + random(DISTANCE / sx), CENTER[1] + random(DISTANCE / sy), random(3)];
    } while (unsuitable(center));
    const fingers = 4 + Math.floor(Math.random() * 5);
    const phase = random(Math.PI);
    for (let i = drop.first; i < drop.first + PER_DROP; i++) {
      const angle = random(Math.PI);
      const reach = Math.sqrt(Math.random()) * (1 + 0.6 * Math.sin(fingers * angle + phase));
      data.set([...center.map(c => c + random(0.1)), 0, 0, 0], i * 6);
      burst.set([reach * Math.cos(angle), reach * Math.sin(angle)], i * 2);
    }
    drop.age = 0;
  }

  function advance(drop, seconds) {
    drop.age += seconds;
    if (drop.age > LIFE) release(drop);
    const dt = seconds * SPEED;
    const push = 1.3 * Math.exp(-2 * drop.age) * seconds; // the initial splash
    const jitter = 0.06 * Math.sqrt(seconds);
    for (let i = drop.first; i < drop.first + PER_DROP; i++) {
      const k = i * 6;
      const x = data[k], y = data[k + 1], z = data[k + 2];
      if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 30) continue;
      const vx = 0.9 - y, vy = 0.4 + z, vz = x * y - z; // flow(), inlined to avoid allocating
      data[k] = x + vx * dt + burst[i * 2] * push + random(jitter);
      data[k + 1] = y + vy * dt + burst[i * 2 + 1] * push + random(jitter);
      data[k + 2] = z + vz * dt + random(jitter);
      data[k + 3] = vx;
      data[k + 4] = vy;
      data[k + 5] = vz;
    }
  }

  const pointer = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  addEventListener('pointermove', event => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  }, { passive: true });

  const drops = Array.from({ length: dropCount }, (_, i) => ({ first: i * PER_DROP, age: 0 }));
  let time = 0;
  let width = 0;
  let height = 0;

  function draw() {
    tilt.x += (pointer.x - tilt.x) * 0.02;
    tilt.y += (pointer.y - tilt.y) * 0.02;
    const a = tilt.y * 0.5;
    const b = tilt.x * 0.5 + 0.25 * Math.sin(time * 0.04) + scrollY * 0.0001;
    const c = time * 0.01;
    const [sa, ca, sb, cb, sc, cc] = [a, b, c].flatMap(t => [Math.sin(t), Math.cos(t)]);
    gl.useProgram(particles);
    gl.uniformMatrix3fv(uRotation, false, [ // column-major Rx(a) Ry(b) Rz(c)
      cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc,
      -cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc,
      sb, -sa * cb, ca * cb,
    ]);
    gl.uniform2f(uScale, ...viewScale());
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);

    gl.bindFramebuffer(gl.FRAMEBUFFER, offscreen);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    const pixel = width / canvas.clientWidth;
    for (const drop of drops) {
      const t = drop.age / LIFE;
      const fadeOut = 1 - Math.min(Math.max((t - 0.5) * 2, 0), 1);
      gl.uniform1f(uSize, pixel * (15 + 30 * Math.sqrt(t)));
      gl.uniform1f(uAmount, 0.15 * Math.min(drop.age / 0.4, 1) * fadeOut / (1 + 0.12 * drop.age));
      gl.drawArrays(gl.POINTS, drop.first, PER_DROP);
    }

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(painter);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function resize() {
    // Half resolution is enough for soft ink and keeps phones cool.
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    width = Math.ceil(canvas.width / 2);
    height = Math.ceil(canvas.height / 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, offscreen);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    draw();
  }

  drops.forEach((drop, i) => {
    release(drop);
    const age = (i + 0.5) / dropCount * LIFE * 0.6;
    while (drop.age < age) advance(drop, 0.1);
  });
  addEventListener('resize', resize);
  resize();

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let last = performance.now();
  requestAnimationFrame(function frame(now) {
    const elapsed = Math.min(Math.max(now - last, 0) / 1000, 0.05); // the first frame can predate "last"
    last = now;
    time += elapsed;
    for (const drop of drops) advance(drop, elapsed);
    draw();
    requestAnimationFrame(frame);
  });
})();
