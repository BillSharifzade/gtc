// WebThreads: a vanilla port of React Bits <WebThreads/> (MIT) — animated threads drawn in WebGL2.
// Loaded lazily by components/Threads.tsx, only where a page shows them.
//
// The picture is the original's; the work per frame is not. Every pixel of the canvas runs the fragment shader
// once per thread, so the shader keeps that inner loop short:
//   - what depends only on the pixel (envelope, mirror side, hub distance, sheen, pulse wave) is computed once per pixel;
//   - what depends only on the thread and the time (phase offsets, shimmer, pulse phase, colour) is computed once per
//     frame in JavaScript and handed over as uniforms; sin/cos of the thread angle come from the angle-addition formula,
//     so the steady state needs no trigonometry per thread at all.
// The canvas is drawn at most ~90 times a second (a 120 Hz screen gets 60), drops its resolution step by step when the
// device cannot keep up, and stops its loop while it is off screen or the tab is hidden.
/* eslint-disable */
// @ts-nocheck
export const WebThreads = (() => {
  const MAX_THREADS = 24, MAX_COLORS = 6, MAX_SURGES = 3, SURGE_SECONDS = 1.6, SURGE_STAGGER = 0.05, STROKE_SECONDS = 1.25, TAU = Math.PI * 2;
  const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;
  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uClock;
uniform int uCount;
uniform float uFrequency;
uniform float uSpread;
uniform float uPosition;
uniform float uPinch;
uniform float uNodes;
uniform vec2 uAngle;
uniform float uGlow;
uniform float uFalloff;
uniform float uThickness;
uniform float uBrightness;
uniform float uOpacity;
uniform float uMirror;
uniform float uDepth;
uniform float uPulses;
uniform float uFade;
uniform float uGrain;
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uBackground;
uniform float uOpaque;
uniform float uLight;
uniform vec4 uIntro;
uniform vec2 uFocusState;
uniform int uSurgeCount;
uniform vec4 uSurges[${MAX_SURGES}];
// Per thread, prepared in JavaScript once per frame:
// uTurn: cos/sin of the angle offset left of the pinch (side +1) and right of it (side -1)
// uWave: phase offset, shimmer, amplitude, focus
// uTint: palette colour; uPulse: cos/sin of the pulse phase
uniform vec4 uTurn[${MAX_THREADS}];
uniform vec4 uWave[${MAX_THREADS}];
uniform vec3 uTint[${MAX_THREADS}];
uniform vec2 uPulse[${MAX_THREADS}];
out vec4 outColor;

const float PI = 3.14159265;
// exp(-d / (w * 0.012)) == exp2(-(d / w) * LINE)
const float LINE = 120.22458674;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float easeInOut(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
}

vec2 envelope(float x) {
  float dx = x - uPinch;
  if (uNodes <= 1.0) return vec2(uSpread * abs(dx), uSpread * sign(dx));
  float k = PI * uNodes;
  float c = cos(k * (dx + 0.5));
  return vec2(uSpread * 0.5 * abs(c), -uSpread * 0.5 * k * sin(k * (dx + 0.5)) * sign(c));
}

vec2 space(vec2 p, float aspect) {
  vec2 q = (p - 0.5) * vec2(aspect, 1.0);
  q = vec2(q.x * uAngle.x + q.y * uAngle.y, -q.x * uAngle.y + q.y * uAngle.x);
  return vec2(q.x / aspect + 0.5, q.y + 0.5);
}

float hubAt(float x) {
  if (uNodes <= 1.0) return uPinch;
  float spacing = 1.0 / uNodes;
  return uPinch - 0.5 + (floor((x - uPinch + 0.5) / spacing) + 0.5) * spacing;
}

float sideAt(float x) {
  if (uMirror < 0.5) return 1.0;
  float lane = uNodes <= 1.0 ? x - uPinch : (x - uPinch + 0.5) * uNodes - 0.5;
  return mod(floor(lane), 2.0) < 0.5 ? -1.0 : 1.0;
}

// A thread at any x (used only while the intro draws the threads in): y, slope, cos(angle)
vec3 threadAt(float x, vec4 w) {
  vec2 env = envelope(x);
  float angle = x * uFrequency + w.x * sideAt(x) + w.y;
  float wave = sin(angle), c = cos(angle);
  return vec3(uPosition - env.x * w.z * wave, -(env.y * w.z * wave + env.x * w.z * c * uFrequency), c);
}

float pow8(float v) { v *= v; v *= v; return v * v; }

void main() {
  vec2 p = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 s = space(p, aspect);
  float x = s.x;
  float y = s.y;
  float pixel = 1.0 / uResolution.y;
  float presence = uFocusState.x;
  float settle = uFocusState.y;
  bool intro = uIntro.w > 0.5;

  // ---- everything that is the same for every thread at this pixel ----
  float hub = hubAt(x);
  float fromHub = abs(x - hub);
  bool left = sideAt(x) > 0.0;
  vec2 env = envelope(x);
  float xf = x * uFrequency;
  float sx = sin(xf), cx = cos(xf);
  float twistHere = uDepth * smoothstep(0.0, 0.07, fromHub);
  float bendK = smoothstep(0.0, 0.04, fromHub);
  float invAspect2 = 1.0 / (aspect * aspect);
  float floorD = pixel * 0.35;
  vec2 pulseWave = uPulses > 0.0 ? vec2(sin(fromHub * 16.0), cos(fromHub * 16.0)) : vec2(0.0);
  float sheen = 0.0;
  if (presence > 0.0) {
    float v = 0.5 + 0.5 * sin(fromHub * 11.0 + uClock * 1.4);
    sheen = pow8(v) * v * v;
  }

  vec3 color = vec3(0.0);
  float energy = 0.0;
  float ink = 0.0;
  vec3 inkColor = vec3(0.0);

  for (int idx = 0; idx < ${MAX_THREADS}; idx++) {
    if (idx >= uCount) break;
    float i = float(idx);
    vec4 w = uWave[idx];

    float head = 2.0;
    float bead = 0.0;
    float born = 1.0;
    if (intro) {
      float progress = clamp((uIntro.x - i * uIntro.y) / uIntro.z, 0.0, 1.0);
      head = mix(-0.06, 1.06, easeInOut(progress));
      bead = sin(PI * progress);
      born = progress > 0.0 ? smoothstep(-0.05, 0.03, head) : 0.0;
    }
    if (born <= 0.0) continue;

    bool tip = x > head;
    vec3 lead = bead > 0.0 || tip ? threadAt(head, w) : vec3(0.0);
    vec3 t;
    if (tip) {
      t = lead;
    } else {
      // sin/cos(x * f + offset) from sin/cos(x * f) and the thread's offset
      vec2 o = left ? uTurn[idx].xy : uTurn[idx].zw;
      float wave = sx * o.x + cx * o.y;
      float c = cx * o.x - sx * o.y;
      t = vec3(uPosition - env.x * w.z * wave, -(env.y * w.z * wave + env.x * w.z * c * uFrequency), c);
    }

    float focus = w.w;
    float twist = tip ? uDepth * smoothstep(0.0, 0.07, abs(head - hubAt(head))) : twistHere;
    float depth = 0.5 + 0.5 * t.z;
    float front = mix(1.0, 0.3 + 0.7 * depth, twist);
    float width = uThickness * mix(1.0, 0.55 + 0.7 * depth, twist) * (1.0 + 0.3 * focus * presence);

    float d;
    if (tip) {
      float back = head - 0.02;
      vec2 a = vec2(back * aspect, threadAt(back, w).x);
      vec2 b = vec2(head * aspect, lead.x);
      vec2 pa = vec2(x * aspect, y) - a;
      vec2 ba = b - a;
      d = length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0));
    } else {
      float bend = t.y * bendK;
      d = abs(y - t.x) * inversesqrt(1.0 + bend * bend * invAspect2);
    }
    float dw = d / width;
    float g = uGlow * exp2(-uFalloff * log2(max(dw, floorD))) * front * born;
    float onLine = exp2(-dw * LINE);

    if (bead > 0.0) {
      vec2 near = vec2((x - head) * aspect, y - lead.x);
      g *= 1.0 + bead * 1.6 * exp(-dot(near, near) / 0.0025);
    }

    if (uSurgeCount > 0) {
      float light = 0.0;
      for (int k = 0; k < ${MAX_SURGES}; k++) {
        if (k >= uSurgeCount) break;
        vec4 surge = uSurges[k];
        float progress = clamp((surge.y - i * ${SURGE_STAGGER.toFixed(3)}) / ${SURGE_SECONDS.toFixed(2)}, 0.0, 1.0);
        if (progress <= 0.0 || progress >= 1.0) continue;
        float front2 = mix(surge.x, surge.z > 0.0 ? 1.12 : -0.12, easeInOut(progress));
        float along = (x - front2) * surge.z * aspect;
        float trail = along < 0.0 ? exp(along / 0.24) : exp(-along * along / 0.0009);
        light += trail * sin(PI * progress);
      }
      g *= 1.0 + light * (0.12 + 2.8 * onLine);
    }

    if (uPulses > 0.0) {
      // pow(0.5 + 0.5 * sin(fromHub * 16 + clock * 2.2 + i * 1.9), 24)
      float v = 0.5 + 0.5 * (pulseWave.x * uPulse[idx].x + pulseWave.y * uPulse[idx].y);
      float v8 = pow8(v);
      g *= 1.0 + uPulses * 5.0 * (v8 * v8 * v8) * onLine;
    }

    float lift = focus * presence;
    g *= (1.0 - settle * (1.0 - focus)) * (1.0 + lift * (0.9 + 1.4 * sheen * onLine));

    vec3 tint = lift > 0.0 ? mix(uTint[idx], uCore, 0.3 * lift) : uTint[idx];
    color += g * tint;
    energy += g;
    if (uLight > 0.5) {
      float stroke = smoothstep(0.45, 1.3, g);
      inkColor += tint * stroke;
      ink += stroke;
    }
  }

  float fade = 1.0;
  if (uFade > 0.0) {
    float edge = min(x, 1.0 - x);
    float f = clamp(edge / max(uFade * 0.5, 0.001), 0.0, 1.0);
    fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  }
  float core = smoothstep(0.5, 2.2, energy);
  color = mix(color, uCore * energy, core * 0.5);
  color *= uBrightness * fade;
  float alpha = clamp(energy * fade, 0.0, 1.0) * uOpacity;
  float grain = (hash(gl_FragCoord.xy + fract(uClock) * 97.0) - 0.5) * uGrain;

  if (uLight < 0.5) {
    vec3 rgb = max(color * alpha * (1.0 + grain * 2.0), 0.0);
    if (uOpaque > 0.5) {
      outColor = vec4(min(uBackground * (1.0 - alpha) + rgb, 1.0), 1.0);
    } else {
      outColor = vec4(rgb, alpha);
    }
  } else {
    ink *= fade;
    vec3 hue = ink > 0.0001 ? inkColor / ink : uMid;
    float body = clamp(ink, 0.0, 1.0);
    float haze = clamp(1.0 - exp(-energy * fade * 0.3), 0.0, 1.0) * 0.12;
    float focal = smoothstep(2.0, 9.0, energy * fade) * 0.25;
    float cover = clamp((body * 0.9 + (haze + focal) * (1.0 - body)) * (1.0 + grain * 2.0), 0.0, 0.95) * uOpacity;
    vec3 stroke = hue;
    if (uOpaque > 0.5) {
      outColor = vec4(mix(uBackground, stroke, cover), 1.0);
    } else {
      outColor = vec4(stroke * cover, cover);
    }
  }
}`;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const mod = (value, base) => ((value % base) + base) % base;
  let probe = null;
  const parseColor = (value, fallback) => {
    if (value === 'transparent') return null;
    if (!probe) probe = document.createElement('canvas').getContext('2d');
    if (!probe) return fallback;
    probe.fillStyle = '#000000';
    probe.fillStyle = value;
    const text = probe.fillStyle;
    if (text.startsWith('#')) {
      const hex = parseInt(text.slice(1), 16);
      return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
    }
    const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(text);
    if (!match) return fallback;
    if (match[4] !== undefined && Number(match[4]) === 0) return null;
    return [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
  };
  // The colour of a thread at 0..1 along the palette (as the original shader's palette())
  const paletteAt = (palette, t) => {
    if (palette.length <= 1) return palette[0];
    const scaled = clamp(t, 0, 1) * (palette.length - 1), index = Math.min(Math.floor(scaled), palette.length - 2), f = scaled - index;
    const a = palette[index], b = palette[index + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
  const staggerFor = count => Math.min(0.12, 0.9 / Math.max(count - 1, 1));
  const toThreadSpace = (point, aspect, angle) => {
    const qx = (point[0] - 0.5) * aspect, qy = 0.5 - point[1], cos = Math.cos(angle), sin = Math.sin(angle);
    return [(qx * cos + qy * sin) / aspect + 0.5, -qx * sin + qy * cos + 0.5];
  };
  const threadY = (s, x, index, phase, clock) => {
    const lane = s.nodes <= 1 ? x - s.pinch : (x - s.pinch + 0.5) * s.nodes - 0.5;
    const side = s.mirror ? (mod(Math.floor(lane), 2) < 0.5 ? -1 : 1) : 1;
    const dx = x - s.pinch;
    const env = s.nodes <= 1 ? s.spread * Math.abs(dx) : s.spread * 0.5 * Math.abs(Math.cos(Math.PI * s.nodes * (dx + 0.5)));
    const shimmer = s.shimmer ? Math.sin(clock * 1.7 + index * 1.3) * 0.35 : 0;
    const angle = x * s.frequency + (phase + (index * TAU) / Math.max(s.count, 1)) * side + shimmer;
    return s.position - env * (1 + index * s.taper) * Math.sin(angle);
  };
  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
    return shader;
  };
  const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const DEFAULTS = { colors: ['#5227FF', '#FF9FFC'], coreColor: '#FFFFFF', backgroundColor: 'transparent', lightMode: false, threadCount: 6, speed: 0.2, frequency: 5, spread: 0.18, taper: 1, position: 0.5, pinch: 0.5, nodes: 1, angle: 0, glow: 0.02, falloff: 0.6, thickness: 1.1, brightness: 0.6, opacity: 1, depth: 0, pulses: 0, mirror: true, shimmer: false, fade: 0, grain: 0.05, intro: true, mouseInteraction: true, mouseStrength: 0.5, pulseOnClick: true, paused: false, dpr: 2, maxFps: 90, adaptive: true, minScale: 0.5 };
  const build = o => {
    const palette = o.colors.slice(0, MAX_COLORS).map(v => parseColor(v, [1, 1, 1]) ?? [1, 1, 1]);
    return {
      palette: palette.length ? palette : [[1, 1, 1]], core: parseColor(o.coreColor, [1, 1, 1]) ?? [1, 1, 1], paper: parseColor(o.backgroundColor, null),
      lightMode: o.lightMode, count: clamp(Math.round(o.threadCount), 1, MAX_THREADS), speed: o.speed, frequency: o.frequency, spread: o.spread,
      taper: o.taper, position: o.position, pinch: o.pinch, nodes: clamp(Math.round(o.nodes), 1, 6), angle: (o.angle * Math.PI) / 180,
      glow: Math.max(0, o.glow), falloff: Math.max(0.05, o.falloff), thickness: Math.max(0.05, o.thickness), brightness: Math.max(0, o.brightness),
      opacity: clamp(o.opacity, 0, 1), depth: clamp(o.depth, 0, 1), pulses: Math.max(0, o.pulses), mirror: o.mirror, shimmer: o.shimmer,
      fade: clamp(o.fade, 0, 1), grain: typeof o.grain === 'number' ? Math.max(0, o.grain) : o.grain ? 0.05 : 0, intro: o.intro,
      mouseInteraction: o.mouseInteraction, mouseStrength: clamp(o.mouseStrength, 0, 1), pulseOnClick: o.pulseOnClick, paused: o.paused, dpr: Math.max(0.5, o.dpr),
      frameMs: o.maxFps > 0 ? 1000 / o.maxFps : 0, adaptive: o.adaptive !== false, minScale: clamp(o.minScale, 0.25, 1),
    };
  };

  function mount(container, props = {}) {
    let opts = { ...DEFAULTS, ...props };
    const ref = { current: build(opts) };
    const noop = { set() {}, destroy() {} };
    const canvas = document.createElement('canvas');
    canvas.className = 'wt-canvas';
    container.appendChild(canvas);
    // A background decoration has no business waking up a second, power-hungry GPU
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) { canvas.remove(); container.classList.add('wt-fallback'); return noop; }
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX), fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT), program = gl.createProgram();
    if (!vertex || !fragment || !program) { canvas.remove(); container.classList.add('wt-fallback'); return noop; }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); canvas.remove(); container.classList.add('wt-fallback'); return noop; }
    const u = {};
    ['uResolution', 'uClock', 'uCount', 'uFrequency', 'uSpread', 'uPosition', 'uPinch', 'uNodes', 'uAngle', 'uGlow', 'uFalloff', 'uThickness', 'uBrightness', 'uOpacity', 'uMirror', 'uDepth', 'uPulses', 'uFade', 'uGrain', 'uCore', 'uMid', 'uBackground', 'uOpaque', 'uLight', 'uIntro', 'uFocusState', 'uSurgeCount', 'uSurges', 'uTurn', 'uWave', 'uTint', 'uPulse']
      .forEach(name => { u[name] = gl.getUniformLocation(program, name); });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(program);

    const surgeData = new Float32Array(MAX_SURGES * 4), focus = new Float32Array(MAX_THREADS);
    const turn = new Float32Array(MAX_THREADS * 4), wave = new Float32Array(MAX_THREADS * 4), tint = new Float32Array(MAX_THREADS * 3), pulse = new Float32Array(MAX_THREADS * 2);
    const state = {
      width: 1, height: 1, boxW: Math.max(1, container.clientWidth), boxH: Math.max(1, container.clientHeight), phase: 0, clock: 0, last: 0, drawn: 0, raf: 0,
      visible: false, introAt: -1, pointer: [0.5, 0.5], client: null, inside: false, presence: 0, settle: 0, target: -1, surges: [], quiet: 0, seen: null,
      uploaded: null, scale: 1, slow: 0, fast: 0, avg: 0, raised: false,
    };
    const resize = () => {
      const s = ref.current, ratio = Math.min(window.devicePixelRatio || 1, s.dpr) * state.scale;
      const width = Math.max(1, Math.round(state.boxW * ratio)), height = Math.max(1, Math.round(state.boxH * ratio));
      if (width === state.askedW && height === state.askedH) return;
      state.quiet = 0;
      canvas.width = width; canvas.height = height;
      // The browser may give a smaller buffer than asked for (memory limits): draw into what there is
      state.width = gl.drawingBufferWidth || width; state.height = gl.drawingBufferHeight || height;
      state.askedW = width; state.askedH = height;
      gl.viewport(0, 0, state.width, state.height);
      gl.uniform2f(u.uResolution, state.width, state.height);
    };
    const introLength = s => (s.count - 1) * staggerFor(s.count) + STROKE_SECONDS;
    // The pointer is read once per frame, so moving the mouse never makes the page measure itself more than that
    const readPointer = () => {
      if (!state.client) return;
      const [cx, cy] = state.client, rect = container.getBoundingClientRect();
      state.inside = cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom;
      if (state.inside) state.pointer = [(cx - rect.left) / Math.max(rect.width, 1), (cy - rect.top) / Math.max(rect.height, 1)];
      state.client = null;
    };
    const updateFocus = (s, dt, reduced) => {
      const wanted = s.mouseInteraction && state.inside;
      if (wanted) {
        const aspect = state.width / Math.max(state.height, 1), [cx, cy] = toThreadSpace(state.pointer, aspect, s.angle);
        let best = -1, bestDistance = Infinity;
        for (let index = 0; index < s.count; index++) {
          const distance = Math.abs(threadY(s, cx, index, state.phase, reduced ? 0 : state.clock) - cy);
          const reach = index === state.target ? 0.11 : 0.085;
          if (distance < reach && distance < bestDistance) { best = index; bestDistance = distance; }
        }
        state.target = best;
      } else state.target = -1;
      const ease = 1 - Math.exp(-dt / 0.22);
      let strongest = 0;
      for (let index = 0; index < MAX_THREADS; index++) {
        focus[index] += ((index === state.target ? 1 : 0) - focus[index]) * ease;
        strongest = Math.max(strongest, focus[index]);
      }
      state.presence += ((wanted ? 1 : 0) - state.presence) * (1 - Math.exp(-dt / 0.3));
      const settleGoal = s.mouseStrength * 0.65 * strongest * state.presence;
      state.settle += (settleGoal - state.settle) * (1 - Math.exp(-dt / 0.3));
      return strongest > 0.002 || state.presence > 0.002 || state.settle > 0.002;
    };
    // Settings change rarely: their uniforms are sent only when they do
    const uploadSettings = s => {
      gl.uniform1i(u.uCount, s.count);
      gl.uniform1f(u.uFrequency, s.frequency);
      gl.uniform1f(u.uSpread, s.spread);
      gl.uniform1f(u.uPosition, s.position);
      gl.uniform1f(u.uPinch, s.pinch);
      gl.uniform1f(u.uNodes, s.nodes);
      gl.uniform2f(u.uAngle, Math.cos(s.angle), Math.sin(s.angle));
      gl.uniform1f(u.uGlow, s.glow * Math.sqrt(6 / Math.max(s.count, 6)));
      gl.uniform1f(u.uFalloff, s.falloff);
      gl.uniform1f(u.uThickness, s.thickness);
      gl.uniform1f(u.uBrightness, s.brightness);
      gl.uniform1f(u.uOpacity, s.opacity);
      gl.uniform1f(u.uMirror, s.mirror ? 1 : 0);
      gl.uniform1f(u.uDepth, s.depth);
      gl.uniform1f(u.uPulses, s.pulses);
      gl.uniform1f(u.uFade, s.fade);
      gl.uniform1f(u.uGrain, s.grain);
      gl.uniform3f(u.uCore, s.core[0], s.core[1], s.core[2]);
      const mid = paletteAt(s.palette, 0.5);
      gl.uniform3f(u.uMid, mid[0], mid[1], mid[2]);
      const paper = s.paper ?? [0, 0, 0];
      gl.uniform3f(u.uBackground, paper[0], paper[1], paper[2]);
      gl.uniform1f(u.uOpaque, s.paper ? 1 : 0);
      gl.uniform1f(u.uLight, s.lightMode ? 1 : 0);
      tint.fill(0);
      for (let i = 0; i < s.count; i++) tint.set(paletteAt(s.palette, s.count > 1 ? i / (s.count - 1) : 0), i * 3);
      gl.uniform3fv(u.uTint, tint);
      state.uploaded = s;
    };
    const render = reduced => {
      const s = ref.current, clock = reduced ? 0 : state.clock, introClock = state.introAt < 0 ? 0 : state.clock - state.introAt;
      const introRunning = s.intro && !reduced && introClock < introLength(s);
      if (state.uploaded !== s) uploadSettings(s);
      gl.uniform1f(u.uClock, clock);
      gl.uniform4f(u.uIntro, introClock, staggerFor(s.count), STROKE_SECONDS, introRunning ? 1 : 0);
      gl.uniform2f(u.uFocusState, state.presence * (0.4 + 0.6 * s.mouseStrength), state.settle);
      // Each thread's offsets for this frame: angle = x * frequency + phase * side + shimmer
      const shimmerOn = s.shimmer && !reduced, step = TAU / Math.max(s.count, 1);
      for (let i = 0; i < s.count; i++) {
        const phase = state.phase + i * step, shimmer = shimmerOn ? Math.sin(clock * 1.7 + i * 1.3) * 0.35 : 0;
        const plus = phase + shimmer, minus = shimmer - phase, beat = clock * 2.2 + i * 1.9;
        turn[i * 4] = Math.cos(plus); turn[i * 4 + 1] = Math.sin(plus); turn[i * 4 + 2] = Math.cos(minus); turn[i * 4 + 3] = Math.sin(minus);
        wave[i * 4] = phase; wave[i * 4 + 1] = shimmer; wave[i * 4 + 2] = 1 + i * s.taper; wave[i * 4 + 3] = focus[i];
        pulse[i * 2] = Math.cos(beat); pulse[i * 2 + 1] = Math.sin(beat);
      }
      gl.uniform4fv(u.uTurn, turn);
      gl.uniform4fv(u.uWave, wave);
      gl.uniform2fv(u.uPulse, pulse);
      let surges = 0;
      for (const surge of state.surges) {
        if (surges === MAX_SURGES) break;
        surgeData.set([surge.x, state.clock - surge.at, surge.direction, 1], surges * 4);
        surges++;
      }
      gl.uniform1i(u.uSurgeCount, surges);
      if (surges) gl.uniform4fv(u.uSurges, surgeData);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // Dynamic resolution: when frames come late for a while, draw fewer pixels (the threads are soft, it barely shows);
    // when they have been on time for long, try a step back up
    const adapt = (s, interval) => {
      if (!s.adaptive || interval > 250) return;
      state.avg = state.avg ? state.avg * 0.9 + interval * 0.1 : interval;
      const budget = Math.max(s.frameMs, 1000 / 60);
      if (state.avg > budget * 1.45) { state.slow += interval; state.fast = 0; } else if (state.avg < budget * 1.12) { state.fast += interval; state.slow = 0; } else { state.slow = 0; state.fast = 0; }
      if (state.slow > 1500 && state.scale > s.minScale) {
        state.scale = Math.max(s.minScale, state.scale * 0.8); state.slow = 0; state.avg = 0;
      } else if (state.fast > 6000 && state.scale < 1 && !state.raised) {
        // one step back up only: a device that was slow at that size and is slow again stays at the smaller one
        state.scale = Math.min(1, state.scale / 0.8); state.fast = 0; state.avg = 0; state.raised = true;
      }
    };
    const tick = now => {
      state.raf = 0;
      if (!state.visible || document.hidden) { state.last = 0; return; }   // the loop restarts when the canvas is seen again
      state.raf = requestAnimationFrame(tick);
      const s = ref.current;
      // Slow threads look the same at 60 frames a second as at 120: skip every other frame of a fast screen
      if (state.drawn && now - state.drawn < s.frameMs - 1) return;
      const interval = state.drawn ? now - state.drawn : 0;
      state.drawn = now;
      const dt = state.last ? Math.min((now - state.last) / 1000, 0.1) : 1 / 60, reduced = reducedQuery.matches;
      state.last = now;
      state.clock += dt;
      if (state.introAt < 0) state.introAt = state.clock;
      if (!s.paused && !reduced) state.phase += dt * s.speed;
      readPointer();
      const focusing = updateFocus(s, dt, reduced);
      for (let i = state.surges.length - 1; i >= 0; i--) if (state.clock - state.surges[i].at >= SURGE_SECONDS + (s.count - 1) * SURGE_STAGGER) state.surges.splice(i, 1);
      const still = s.paused || reduced;
      const transient = state.surges.length > 0 || (s.intro && !reduced && state.clock - state.introAt < introLength(s)) || focusing;
      if (state.seen !== s || transient || !still) state.quiet = 0; else state.quiet += 1;
      state.seen = s;
      // Nothing moves (paused, or the visitor asked for reduced motion): stop until something changes
      if (state.quiet > 3) { cancelAnimationFrame(state.raf); state.raf = 0; return; }
      if (interval) adapt(s, interval);
      resize();
      render(reduced);
    };
    const wake = () => { if (!state.raf && state.visible && !document.hidden) { state.drawn = 0; state.raf = requestAnimationFrame(tick); } };
    const onMove = event => { state.client = [event.clientX, event.clientY]; if (!state.raf) { state.quiet = 0; wake(); } };
    const onLeave = () => { state.inside = false; state.client = null; };
    const onDown = event => {
      const s = ref.current;
      if (!s.pulseOnClick || event.button !== 0 || reducedQuery.matches) return;
      if (event.target instanceof Element && event.target.closest('a, button, input, textarea, select, label, [role="button"], dialog')) return;
      const rect = container.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      const point = [(event.clientX - rect.left) / Math.max(rect.width, 1), (event.clientY - rect.top) / Math.max(rect.height, 1)];
      const [x] = toThreadSpace(point, state.width / Math.max(state.height, 1), s.angle);
      state.surges.push({ x, direction: x <= s.pinch ? 1 : -1, at: state.clock });
      if (state.surges.length > MAX_SURGES) state.surges.shift();
      state.quiet = 0;
      wake();
    };
    const visibility = new IntersectionObserver(entries => { state.visible = entries.some(entry => entry.isIntersecting); wake(); });
    visibility.observe(container);
    // The size comes from the observer, so the animation loop never asks the page for its layout
    const sizes = new ResizeObserver(entries => {
      const box = entries[entries.length - 1].contentRect;
      state.boxW = Math.max(1, box.width); state.boxH = Math.max(1, box.height); state.quiet = 0;
      wake();
    });
    sizes.observe(container);
    const onVisible = () => wake();
    document.addEventListener('visibilitychange', onVisible);
    resize();
    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('pointerdown', onDown);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return {
      set(p) { opts = { ...opts, ...p }; ref.current = build(opts); state.quiet = 0; wake(); },
      destroy() {
        if (state.raf) cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.visible = false;
        visibility.disconnect();
        sizes.disconnect();
        document.removeEventListener('visibilitychange', onVisible);
        removeEventListener('pointermove', onMove);
        removeEventListener('pointerdown', onDown);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vao);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.remove();
      },
    };
  }
  return { mount };
})();
