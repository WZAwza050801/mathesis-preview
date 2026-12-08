/* Mathematical scenes from the Mathesis homepage design. */
(function () {
  "use strict";

  var hero = document.getElementById("hero");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduced) hero.classList.add("motion-enter");

  /* =====================================================================
     背景引擎 · 数学场景画廊
     aurora / level sets / flow field / fluid(N–S) / kaleidoscope /
     lorenz / koch / phyllotaxis
  ===================================================================== */
  var canvas = document.getElementById("aurora");
  var gl = null;
  try {
    gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" })
      || canvas.getContext("experimental-webgl", { antialias: false, alpha: false });
  } catch (e) { gl = null; }
  if (!gl) return;

  canvas.addEventListener("webglcontextlost", function () {
    hero.classList.remove("motion-ready");
  });

  var isGL2 = !!(window.WebGL2RenderingContext && gl instanceof window.WebGL2RenderingContext);
  var derivExt = isGL2 ? true : !!gl.getExtension("OES_standard_derivatives");
  var DPR = Math.min(window.devicePixelRatio || 1, 1.5);

  function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
  function smoothstep(a, b, x) {
    x = clamp01((x - a) / (b - a));
    return x * x * (3 - 2 * x);
  }
  function mix3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  /* 墨线色板：与 dreamPal 同色相的加深版本，用于白纸上的线条与点 */
  var COLOR_DRIFT = 0;
  /* 背景渐变四相位：玫红 / 钴蓝 / 紫罗兰 / 海蓝，每 24 秒交叉淡入下一相。
     色值取自 minimax.io 首页实测：顶部饱和 → 中段 → 底部白 */
  var GRADS = [
    { top: [0.961, 0.173, 0.420], mid: [1.000, 0.439, 0.271] },  /* #F52C6B → #FF7045 */
    { top: [0.392, 0.529, 0.980], mid: [0.282, 0.553, 0.984] },  /* #6487FA → #488DFB */
    { top: [0.435, 0.173, 0.961], mid: [0.718, 0.471, 0.969] },  /* #6F2CF5 → #B778F7 */
    { top: [0.086, 0.663, 0.953], mid: [0.459, 0.851, 0.941] }   /* #16A9F3 → #75D9F0 */
  ];
  function gradAt(t) {
    var gp = (t / 24) % 4, gi = Math.floor(gp), gf = smoothstep(0.72, 1.0, gp - gi);
    var a = GRADS[gi], b = GRADS[(gi + 1) % 4];
    return {
      top: [a.top[0] + (b.top[0] - a.top[0]) * gf, a.top[1] + (b.top[1] - a.top[1]) * gf, a.top[2] + (b.top[2] - a.top[2]) * gf],
      mid: [a.mid[0] + (b.mid[0] - a.mid[0]) * gf, a.mid[1] + (b.mid[1] - a.mid[1]) * gf, a.mid[2] + (b.mid[2] - a.mid[2]) * gf]
    };
  }
  var INK = [
    [0.090, 0.569, 0.671],  /* #1791AB 深青 */
    [0.231, 0.557, 0.847],  /* #3B8ED8 深青蓝 */
    [0.310, 0.498, 0.890],  /* #4F7FE3 靛蓝 */
    [0.435, 0.388, 0.847],  /* #6F63D8 深薰衣草 */
    [0.557, 0.345, 0.800],  /* #8E58CC 深紫 */
    [0.851, 0.357, 0.494],  /* #D95B7E 深玫瑰 */
    [0.847, 0.439, 0.298]   /* #D8704C 深杏 */
  ];
  function inkPal(t) {
    t = t + COLOR_DRIFT - Math.floor(t + COLOR_DRIFT);
    var tri = 1 - Math.abs(1 - 2 * t);
    var n = INK.length - 1;
    var f = tri * n;
    var i = Math.min(n - 1, Math.floor(f));
    var u = f - i;
    u = u * u * (3 - 2 * u);
    return mix3(INK[i], INK[i + 1], u);
  }
  function pal(t) { return dreamPal(t); }
  /* 梦幻色板：档 2 柔和色值，按色相排列；往返循环，避开橙→青的互补穿越 */
  var DREAM = [
    [0.027, 0.749, 0.871],  /* #07BFDE 浅青 */
    [0.314, 0.710, 0.953],  /* #50B5F3 青蓝 */
    [0.471, 0.671, 0.988],  /* #78ABFC 冰晴蓝 */
    [0.655, 0.616, 0.973],  /* #A79DF8 薰衣草紫 */
    [0.745, 0.584, 0.925],  /* #BE95EC 浅紫 */
    [0.941, 0.525, 0.596],  /* #F08698 玫瑰粉 */
    [0.941, 0.549, 0.431]   /* #F08C6E 暖杏 */
  ];
  function dreamPal(t) {
    t = t - Math.floor(t);
    var tri = 1 - Math.abs(1 - 2 * t);
    var n = DREAM.length - 1;
    var f = tri * n;
    var i = Math.min(n - 1, Math.floor(f));
    var u = f - i;
    u = u * u * (3 - 2 * u);
    return mix3(DREAM[i], DREAM[i + 1], u);
  }

  /* ---------- GLSL ---------- */
  var EXT_PRELUDE = (!isGL2 && derivExt) ? "#extension GL_OES_standard_derivatives : enable\n" : "";
  var HAS_DERIV = derivExt ? 1 : 0;

  var VS_FLAT = [
    "attribute vec2 aPos;",
    "varying vec2 vUv;",
    "void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }"
  ].join("\n");

  var GLSL_COMMON =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform vec2 uRes;\n" +
    "uniform float uTime;\n" +
    "uniform vec2 uMouse;\n" +
    "uniform float uDrift;\n" +
    "float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }\n" +
    "float noise(vec2 p){\n" +
    "  vec2 i = floor(p); vec2 f = fract(p);\n" +
    "  vec2 u = f * f * (3.0 - 2.0 * f);\n" +
    "  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),\n" +
    "             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);\n" +
    "}\n" +
    "float fbm(vec2 p){\n" +
    "  float v = 0.0; float a = 0.5;\n" +
    "  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);\n" +
    "  for (int i = 0; i < 5; i++){ v += a * noise(p); p = r * p * 2.03 + vec2(3.1, 1.7); a *= 0.5; }\n" +
    "  return v;\n" +
    "}\n" +
    "vec3 dreamStop(float i){\n" +
    "  if (i < 0.5) return vec3(0.027, 0.749, 0.871);\n" +
    "  if (i < 1.5) return vec3(0.314, 0.710, 0.953);\n" +
    "  if (i < 2.5) return vec3(0.471, 0.671, 0.988);\n" +
    "  if (i < 3.5) return vec3(0.655, 0.616, 0.973);\n" +
    "  if (i < 4.5) return vec3(0.745, 0.584, 0.925);\n" +
    "  if (i < 5.5) return vec3(0.941, 0.525, 0.596);\n" +
    "  return vec3(0.941, 0.549, 0.431);\n" +
    "}\n" +
    "vec3 inkStop(float i){\n" +
    "  if (i < 0.5) return vec3(0.090, 0.569, 0.671);\n" +
    "  if (i < 1.5) return vec3(0.231, 0.557, 0.847);\n" +
    "  if (i < 2.5) return vec3(0.310, 0.498, 0.890);\n" +
    "  if (i < 3.5) return vec3(0.435, 0.388, 0.847);\n" +
    "  if (i < 4.5) return vec3(0.557, 0.345, 0.800);\n" +
    "  if (i < 5.5) return vec3(0.851, 0.357, 0.494);\n" +
    "  return vec3(0.847, 0.439, 0.298);\n" +
    "}\n" +
    "vec3 palette(float t){\n" +
    "  t = fract(t + uDrift);\n" +
    "  float tri = 1.0 - abs(1.0 - 2.0 * t);\n" +
    "  float f = tri * 6.0;\n" +
    "  float i = min(5.0, floor(f));\n" +
    "  float u = f - i;\n" +
    "  u = u * u * (3.0 - 2.0 * u);\n" +
    "  return mix(dreamStop(i), dreamStop(i + 1.0), u);\n" +
    "}\n" +
    "vec3 inkPalette(float t){\n" +
    "  t = fract(t + uDrift);\n" +
    "  float tri = 1.0 - abs(1.0 - 2.0 * t);\n" +
    "  float f = tri * 6.0;\n" +
    "  float i = min(5.0, floor(f));\n" +
    "  float u = f - i;\n" +
    "  u = u * u * (3.0 - 2.0 * u);\n" +
    "  return mix(inkStop(i), inkStop(i + 1.0), u);\n" +
    "}\n";

  /* ---------- 场场景（极光 / 等高线 / 流线） ---------- */
  var FS_FIELD =
    "uniform float uScene;\n" +
    "uniform float uShift;\n" +
    "uniform float uHover;\n" +
    "uniform vec2 uPtrV;\n" +
    "void main(){\n" +
    "  float aspect = uRes.x / uRes.y;\n" +
    "  vec2 uv = vUv;\n" +
    "  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 1.55;\n" +
    "  p += (uMouse - 0.5) * 0.22;\n" +
    "  vec2 mp = (uMouse - 0.5) * vec2(aspect, 1.0) * 1.55;\n" +
    "  vec2 dpm = p - mp;\n" +
    "  float lens = exp(-dot(dpm, dpm) * 3.4) * uHover;\n" +
    "  p -= normalize(dpm + vec2(1e-4)) * lens * 0.09;\n" +
    "  float t = uTime * 0.05;\n" +
    "  vec3 paper = vec3(1.0, 1.0, 0.995);\n" +
    "  vec3 col;\n" +
    "  if (uScene < 0.5) {\n" +
    /* 极光：curl 噪声（无散度）做 domain warp —— 带状像流体而不是噪声 */
    "    float e = 0.07;\n" +
    "    vec2 w0 = p * 1.15 + vec2(t * 0.9, -t * 0.6);\n" +
    "    float psi0 = fbm(w0);\n" +
    "    float psiX = fbm(w0 + vec2(e, 0.0));\n" +
    "    float psiY = fbm(w0 + vec2(0.0, e));\n" +
    "    vec2 curl = vec2(psiY - psi0, -(psiX - psi0)) / e;\n" +
    "    vec2 q = p + curl * 0.55;\n" +
    "    float bandN = fbm(q * 1.35 + vec2(3.1, 7.7) + t * 0.4);\n" +
    "    float rays = 0.5 + 0.5 * sin(q.x * 9.0 + bandN * 7.0 + t * 2.4);\n" +
    "    float band = 0.5 + 0.5 * sin((q.y * 1.05 + bandN * 5.2) * 1.35 + t * 1.6);\n" +
    "    float glow = pow(band, 3.0) * (0.78 + 0.22 * rays) + lens * 0.35;\n" +
    "    float hue = clamp((bandN - 0.26) * 1.75 + band * 0.42 - 0.30 + lens * 0.22, 0.0, 1.0);\n" +
    "    col = mix(paper, palette(hue * 0.9 + uShift), clamp(0.17 + glow * 0.78, 0.0, 1.0));\n" +
    "    col = mix(col, vec3(0.90, 0.95, 1.0), smoothstep(0.55, 0.95, bandN) * 0.20);\n" +
    "  } else if (uScene < 1.5) {\n" +
    /* 等高线：Hénon–Heiles 势 V = ½(x²+y²) + x²y − y³/3，鞍点与逃逸边界都是真实结构 */
    "    vec2 h = p * 1.5;\n" +
    "    float kq = 0.5 + 0.05 * sin(t * 1.3);\n" +
    "    float V = kq * dot(h, h) + h.x * h.x * h.y - h.y * h.y * h.y / 3.0;\n" +
    "    V += lens * 0.16 + (uMouse.y - 0.5) * 0.10 * uHover;\n" +
    "    float fk = V * 11.0;\n" +
    "    float dist = abs(fract(fk) - 0.5);\n" +
    (HAS_DERIV
      ? "    float w = fwidth(fk) * 1.6 + 0.004;\n"
      : "    float w = 0.05;\n") +
    "    float line = 1.0 - smoothstep(0.0, w, dist);\n" +
    "    float bound = 1.0 - smoothstep(0.166, 0.20, V);\n" +
    (HAS_DERIV
      ? "    float escLine = 1.0 - smoothstep(0.0, fwidth(V) * 2.2 + 0.002, abs(V - 0.1667));\n"
      : "    float escLine = 1.0 - smoothstep(0.0, 0.01, abs(V - 0.1667));\n") +
    "    col = mix(paper, palette(V * 0.9 + uShift), 0.15 + 0.12 * bound);\n" +
    "    col = mix(col, inkPalette(V * 1.3 + uShift), line * (0.32 + 0.36 * bound));\n" +
    "    col = mix(col, inkPalette(0.52 + uShift), escLine * 0.55);\n" +
    "  } else {\n" +
    /* 流线场：单摆相图，流函数 ψ = H = ½y² − cos x，速度 v = (y, −sin x) */
    "    vec2 h = p * 3.4;\n" +
    "    vec2 a = h;\n" +
    "    for (int i = 0; i < 6; i++){\n" +
    "      a -= vec2(a.y, -sin(a.x)) * 0.07;\n" +
    "    }\n" +
    "    float streak = fbm(a * 1.3 + 11.0);\n" +
    "    float H = 0.5 * h.y * h.y - cos(h.x) + lens * 0.9;\n" +
    "    float fk = H * 6.0;\n" +
    "    float dist = abs(fract(fk) - 0.5);\n" +
    (HAS_DERIV
      ? "    float w = fwidth(fk) * 1.6 + 0.004;\n"
      : "    float w = 0.05;\n") +
    "    float line = 1.0 - smoothstep(0.0, w, dist);\n" +
    "    col = mix(paper, palette(H * 0.6 + uShift), 0.18);\n" +
    "    col = mix(col, inkPalette(H * 0.8 + uShift + 0.15), line * 0.42);\n" +
    "    col = mix(col, inkPalette(H * 0.8 + uShift + 0.32), smoothstep(0.44, 0.80, streak) * 0.24);\n" +
    "  }\n" +
    /* 白底上的彩色柔光 */
    "  float t2 = uTime * 0.04;\n" +
    "  vec2 pp = (uv - 0.5) * vec2(aspect, 1.0);\n" +
    "  vec2 b1 = vec2(cos(t2) * 0.34, sin(t2 * 0.8) * 0.26 + 0.08);\n" +
    "  vec2 b2 = vec2(cos(t2 * 0.9 + 2.1) * 0.42, sin(t2 * 0.7 + 1.2) * 0.3 - 0.06);\n" +
    "  vec2 b3 = vec2(cos(t2 * 1.1 + 4.2) * 0.3, sin(t2 * 0.9 + 3.4) * 0.22);\n" +
    "  float i1 = exp(-dot(pp - b1, pp - b1) * 6.0);\n" +
    "  float i2 = exp(-dot(pp - b2, pp - b2) * 7.0);\n" +
    "  float i3 = exp(-dot(pp - b3, pp - b3) * 8.0);\n" +
    "  vec3 bl = palette(uShift + 0.05) * i1 + palette(uShift + 0.35) * i2 + palette(uShift + 0.55) * i3;\n" +
    "  float bs = i1 + i2 + i3;\n" +
    "  col = mix(col, bl / max(bs, 0.0001), clamp(bs * 0.42, 0.0, 0.46));\n" +
    /* 蜜桃暖区 */
    "  vec2 wp = pp - vec2(0.26 + cos(t2 * 0.7) * 0.13, -0.14 + sin(t2 * 0.5) * 0.11);\n" +
    "  col = mix(col, vec3(1.0, 0.83, 0.70), exp(-dot(wp, wp) * 3.1) * 0.30);\n" +
    "  gl_FragColor = vec4(col, 1.0);\n" +
    "}\n";

  /* ---------- 万花筒：对称编织 ---------- */
  /* 双曲 {p,q} 万花筒的几何：基本三角形 (2, p, q)，顶点 O 在圆盘中心
     cosh(OA) = cot(π/p)·cot(π/q)，a = tanh(OA/2)；镜 C 是与单位圆正交、
     过 A 且在 A 处与 x 轴成 π/q 的圆，其圆心恰好落在镜 B（过原点、倾角 π/p）上 */
  var KAL_P = 7, KAL_Q = 3;
  var KAL_A = Math.tanh(Math.acosh(1 / Math.tan(Math.PI / KAL_P) / Math.tan(Math.PI / KAL_Q)) / 2);
  var KAL_CX = (KAL_A * KAL_A + 1) / (2 * KAL_A);
  var KAL_CY = (KAL_CX - KAL_A) / Math.tan(Math.PI / KAL_Q);
  var KAL_R = Math.sqrt(KAL_CX * KAL_CX + KAL_CY * KAL_CY - 1);
  function glslf(x) { return x.toFixed(6); }

  var FS_KALEIDO =
    "uniform float uShift;\n" +
    "uniform float uHover;\n" +
    "uniform vec2 uMob;\n" +
    "const float ANG = " + glslf(Math.PI / KAL_P) + ";\n" +
    "const vec2 C = vec2(" + glslf(KAL_CX) + ", " + glslf(KAL_CY) + ");\n" +
    "const float RC = " + glslf(KAL_R) + ";\n" +
    "vec2 cmul(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }\n" +
    "vec2 cdiv(vec2 a, vec2 b){ float d = dot(b, b) + 1e-9; return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d; }\n" +
    "void main(){\n" +
    "  float aspect = uRes.x / uRes.y;\n" +
    "  vec2 pp = (vUv - 0.5) * vec2(aspect, 1.0);\n" +
    "  float R = 0.48;\n" +
    "  vec2 z = pp / R;\n" +
    "  float rr = length(z);\n" +
    "  vec3 paper = vec3(1.0, 0.999, 0.994);\n" +
    "  vec3 col = paper;\n" +
    "  if (rr < 1.0) {\n" +
    /* 先绕圆心慢转（保角等距），再施加 Möbius 平移：图案整体流动而角度不变 */
    "    float ra = uTime * 0.03;\n" +
    "    z = mat2(cos(ra), -sin(ra), sin(ra), cos(ra)) * z;\n" +
    "    z = cdiv(z + uMob, vec2(1.0, 0.0) + cmul(vec2(uMob.x, -uMob.y), z));\n" +
    /* 折叠：三条镜（x 轴、过原点倾角 π/p 的直线、圆 C）反复反射，直到落进基本三角形 */
    "    vec2 nB = vec2(sin(ANG), -cos(ANG));\n" +
    "    float cnt = 0.0;\n" +
    "    for (int i = 0; i < 12; i++){\n" +
    "      bool moved = false;\n" +
    "      if (z.y < 0.0) { z.y = -z.y; cnt += 1.0; moved = true; }\n" +
    "      float dB = dot(z, nB);\n" +
    "      if (dB < 0.0) { z -= 2.0 * dB * nB; cnt += 1.0; moved = true; }\n" +
    "      vec2 dc = z - C;\n" +
    "      float d2 = dot(dc, dc);\n" +
    "      if (d2 < RC * RC) { z = C + dc * (RC * RC / max(d2, 1e-6)); cnt += 1.0; moved = true; }\n" +
    "      if (!moved) break;\n" +
    "    }\n" +
    /* 折叠后的欧氏距离就是屏幕距离（等距变换保双曲度量） */
    "    float dA = z.y;\n" +
    "    float dB2 = dot(z, nB);\n" +
    "    float dC = length(z - C) - RC;\n" +
    "    float dmin = min(min(dA, dB2), dC);\n" +
    "    float fade = 1.0 - smoothstep(0.84, 1.0, rr);\n" +
    "    float lw = 0.0065 + 0.008 * (1.0 - rr);\n" +
    "    float line = 1.0 - smoothstep(0.0, lw, dmin);\n" +
    "    float hue = cnt * 0.085 + dmin * 0.55 + uShift;\n" +
    "    col = mix(paper, palette(hue), 0.10 + 0.16 * fade);\n" +
    "    col = mix(col, inkPalette(hue + 0.12), line * 0.55 * fade);\n" +
    "    float inner = 1.0 - smoothstep(0.0, 0.02, abs(dmin - 0.10 - 0.03 * sin(uTime * 0.6 + cnt)));\n" +
    "    col = mix(col, palette(hue + 0.30), inner * 0.18 * fade);\n" +
    "  }\n" +
    "  float edge = 1.0 - smoothstep(0.0, 0.012, abs(rr - 1.0));\n" +
    "  col = mix(col, inkPalette(0.55 + uShift), edge * 0.32);\n" +
    "  col = mix(col, vec3(1.0, 0.84, 0.70), exp(-rr * rr * 30.0) * 0.35);\n" +
    "  gl_FragColor = vec4(col, 1.0);\n" +
    "}\n";

  /* ---------- 通用底雾（明亮纸面 + 彩晕） ---------- */
  var FS_HAZE =
    "uniform float uVariant;\n" +
    "uniform float uHover;\n" +
    "void main(){\n" +
    "  float aspect = uRes.x / uRes.y;\n" +
    "  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);\n" +
    "  float t = uTime * 0.03;\n" +
    "  float d = length(p);\n" +
    "  vec3 col = mix(vec3(0.87, 0.93, 1.0), vec3(1.0, 0.999, 0.992), smoothstep(0.0, 0.85, d));\n" +
    "  col = mix(col, palette(0.12 + uVariant * 0.17), (1.0 - smoothstep(0.0, 1.0, d)) * 0.12);\n" +
    "  vec2 wp = p - vec2(0.34 + 0.1 * uVariant, -0.20);\n" +
    "  col = mix(col, vec3(0.99, 0.80, 0.66), exp(-dot(wp, wp) * 3.4) * 0.38);\n" +
    "  vec2 bp = p - vec2(-0.36, -0.08 + 0.12 * uVariant);\n" +
    "  col = mix(col, vec3(0.72, 0.85, 0.98), exp(-dot(bp, bp) * 4.2) * 0.34);\n" +
    "  col = mix(col, palette(0.55 + uVariant * 0.08), fbm(p * 1.35 + vec2(t, -t * 0.7)) * 0.05);\n" +
    "  vec2 mp = (uMouse - 0.5) * vec2(aspect, 1.0);\n" +
    "  col = mix(col, palette(0.08 + uVariant * 0.17), exp(-dot(p - mp, p - mp) * 4.5) * 0.15 * uHover);\n" +
    "  gl_FragColor = vec4(col, 1.0);\n" +
    "}\n";

  /* ---------- 合成 ---------- */
  var FS_COMPOSITE =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uSceneTex;\n" +
    "uniform sampler2D uPrevTex;\n" +
    "uniform vec2 uRes;\n" +
    "uniform float uFade;\n" +
    "uniform float uTime;\n" +
    "uniform vec3 uTop;\n" +
    "uniform vec3 uMid;\n" +
    "float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }\n" +
    "void main(){\n" +
    "  vec3 s = texture2D(uSceneTex, vUv).rgb;\n" +
    "  vec3 p = texture2D(uPrevTex, vUv).rgb;\n" +
    "  float m = smoothstep(0.0, 1.0, uFade);\n" +
    "  vec3 col = mix(p, s, m);\n" +
    "  /* 场景把墨色按覆盖率混在纸白上；这里把覆盖率反推出来，\n" +
    "     纸面部分换成背景渐变，墨线与丝带叠在渐变之上 */\n" +
    "  vec3 paper = vec3(0.996, 0.995, 0.989);\n" +
    "  float dmax = max(paper.r - col.r, max(paper.g - col.g, paper.b - col.b));\n" +
    "  float ink = clamp((dmax - 0.012) / 0.42, 0.0, 1.0);\n" +
    "  vec3 src = max(col - paper * (1.0 - ink), 0.0);\n" +
    "  /* 背景：顶部饱和 → 中段 → 底部白 */\n" +
    "  float t = 1.0 - vUv.y;\n" +
    "  vec3 grad = mix(uTop, uMid, smoothstep(0.0, 0.52, t));\n" +
    "  grad = mix(grad, vec3(1.0), smoothstep(0.52, 0.88, t));\n" +
    "  /* 缓慢流动的丝绸光带，避免大面积纯色发闷 */\n" +
    "  float w = sin(vUv.x * 5.0 + uTime * 0.55 + sin(vUv.y * 3.6 + uTime * 0.35) * 1.6);\n" +
    "  grad += w * 0.030 * (1.0 - smoothstep(0.30, 0.80, t));\n" +
    "  vec3 outc = src + (1.0 - ink) * grad;\n" +
    "  outc += (hash2(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0 * 0.9;\n" +
    "  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);\n" +
    "}\n";

  /* ---------- 流体 ---------- */
  var FS_SPLAT =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uTarget;\n" +
    "uniform vec2 uPoint;\n" +
    "uniform vec3 uColor;\n" +
    "uniform float uRadius;\n" +
    "uniform float uAspect;\n" +
    "uniform float uIsVel;\n" +
    "uniform float uDens;\n" +
    "uniform float uMax;\n" +
    "void main(){\n" +
    "  vec2 p = vUv - uPoint;\n" +
    "  p.x *= uAspect;\n" +
    "  float g = exp(-dot(p, p) / uRadius);\n" +
    "  vec4 base = texture2D(uTarget, vUv);\n" +
    "  if (uIsVel > 0.5) {\n" +
    "    vec3 s = g * uColor;\n" +
    "    gl_FragColor = vec4(clamp(base.rgb + s, 0.0, 1.0), 0.5);\n" +
    "  } else {\n" +
    "    gl_FragColor = vec4(clamp(base.rgb + g * uColor * uDens, 0.0, uMax),\n" +
    "                        clamp(base.a + g * uDens, 0.0, uMax));\n" +
    "  }\n" +
    "}\n";

  var FS_ADVECT =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uVelocity;\n" +
    "uniform sampler2D uSource;\n" +
    "uniform float uDt;\n" +
    "uniform float uDissipation;\n" +
    "uniform float uMax;\n" +
    "uniform float uIsVel;\n" +
    "void main(){\n" +
    "  vec2 vel = texture2D(uVelocity, vUv).xy * 2.0 - 1.0;\n" +
    "  vel = clamp(vel, vec2(-0.5, -0.5), vec2(0.5, 0.5));\n" +
    "  vec2 coord = clamp(vUv - uDt * vel, vec2(0.001, 0.001), vec2(0.999, 0.999));\n" +
    "  vec4 sd = texture2D(uSource, coord);\n" +
    "  if (uIsVel > 0.5) {\n" +
    "    vec2 v2 = (sd.xy * 2.0 - 1.0) * uDissipation;\n" +
    "    gl_FragColor = vec4(clamp(v2 * 0.5 + 0.5, 0.0, 1.0), 0.5, 1.0);\n" +
    "  } else {\n" +
    "    gl_FragColor = vec4(clamp(sd * uDissipation, 0.0, uMax));\n" +
    "  }\n" +
    "}\n";

  var FS_DIVERGENCE =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uVelocity;\n" +
    "uniform vec2 uTexel;\n" +
    "void main(){\n" +
    "  float L = (texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).x * 2.0 - 1.0);\n" +
    "  float R = (texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).x * 2.0 - 1.0);\n" +
    "  float T = (texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).y * 2.0 - 1.0);\n" +
    "  float B = (texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).y * 2.0 - 1.0);\n" +
    "  float div = 0.5 * (R - L + T - B);\n" +
    "  gl_FragColor = vec4(clamp(div * 0.5 + 0.5, 0.0, 1.0), 0.5, 0.5, 1.0);\n" +
    "}\n";

  var FS_JACOBI =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uPressure;\n" +
    "uniform sampler2D uDivergence;\n" +
    "uniform vec2 uTexel;\n" +
    "void main(){\n" +
    "  float L = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x * 2.0 - 1.0;\n" +
    "  float R = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x * 2.0 - 1.0;\n" +
    "  float T = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  float B = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  float div = texture2D(uDivergence, vUv).x * 2.0 - 1.0;\n" +
    "  float p = (L + R + B + T - div) * 0.25;\n" +
    "  gl_FragColor = vec4(clamp(p * 0.5 + 0.5, 0.0, 1.0), 0.5, 0.5, 1.0);\n" +
    "}\n";

  var FS_GRADIENT =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uPressure;\n" +
    "uniform sampler2D uVelocity;\n" +
    "uniform vec2 uTexel;\n" +
    "void main(){\n" +
    "  float pL = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x * 2.0 - 1.0;\n" +
    "  float pR = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x * 2.0 - 1.0;\n" +
    "  float pT = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  float pB = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  vec2 vel = texture2D(uVelocity, vUv).xy * 2.0 - 1.0;\n" +
    "  vel -= 0.5 * vec2(pR - pL, pT - pB);\n" +
    "  gl_FragColor = vec4(clamp(vel * 0.5 + 0.5, 0.0, 1.0), 0.5, 1.0);\n" +
    "}\n";

  var FS_BLUR =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uSrc;\n" +
    "uniform vec2 uTexel;\n" +
    "uniform float uAmt;\n" +
    "void main(){\n" +
    "  vec4 c = texture2D(uSrc, vUv);\n" +
    "  vec4 n = texture2D(uSrc, vUv + vec2(uTexel.x, 0.0)) + texture2D(uSrc, vUv - vec2(uTexel.x, 0.0))\n" +
    "         + texture2D(uSrc, vUv + vec2(0.0, uTexel.y)) + texture2D(uSrc, vUv - vec2(0.0, uTexel.y));\n" +
    "  gl_FragColor = mix(c, n * 0.25, uAmt);\n" +
    "}\n";

  var FS_FLUID_DISPLAY =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uDye;\n" +
    "uniform vec2 uTexel;\n" +
    "uniform float uGlow;\n" +
    "void main(){\n" +
    "  vec4 d = texture2D(uDye, vUv);\n" +
    "  vec4 b = d;\n" +
    "  for (int i = 0; i < 8; i++){\n" +
    "    float a = float(i) * 0.7853982;\n" +
    "    vec2 o = vec2(cos(a), sin(a));\n" +
    "    b += texture2D(uDye, vUv + o * uTexel * 8.0);\n" +
    "    b += texture2D(uDye, vUv + o * uTexel * 22.0);\n" +
    "  }\n" +
    "  b /= 17.0;\n" +
    "  vec3 paper = vec3(0.996, 0.995, 0.989);\n" +
    "  float a = max(d.a, 0.0001);\n" +
    "  vec3 c = clamp(d.rgb / a, 0.0, 1.0);\n" +
    "  vec3 col = mix(paper, c, 1.0 - exp(-a * 2.0));\n" +
    "  float ba = max(b.a, 0.0001);\n" +
    "  vec3 bc = clamp(b.rgb / ba, 0.0, 1.0);\n" +
    "  vec3 glow = mix(paper, bc, 1.0 - exp(-ba * 2.0));\n" +
    "  col = mix(col, glow, uGlow);\n" +
    "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n" +
    "}\n";

  /* ---------- 涡量约束 ---------- */
  var FS_CURL =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uVelocity;\n" +
    "uniform vec2 uTexel;\n" +
    "void main(){\n" +
    "  float L = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).y * 2.0 - 1.0;\n" +
    "  float R = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).y * 2.0 - 1.0;\n" +
    "  float B = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  float T = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).x * 2.0 - 1.0;\n" +
    "  float curl = 0.5 * ((R - L) - (T - B));\n" +
    "  gl_FragColor = vec4(0.5 + curl * 0.25, 0.0, 0.0, 1.0);\n" +
    "}\n";

  var FS_VORT =
    "precision highp float;\n" +
    "varying vec2 vUv;\n" +
    "uniform sampler2D uVelocity;\n" +
    "uniform sampler2D uCurl;\n" +
    "uniform vec2 uTexel;\n" +
    "uniform float uEps;\n" +
    "uniform float uDt;\n" +
    "float cAt(vec2 p){ return abs(texture2D(uCurl, p).r - 0.5) * 4.0; }\n" +
    "void main(){\n" +
    "  vec2 g = vec2(cAt(vUv + vec2(uTexel.x, 0.0)) - cAt(vUv - vec2(uTexel.x, 0.0)),\n" +
    "                cAt(vUv + vec2(0.0, uTexel.y)) - cAt(vUv - vec2(0.0, uTexel.y))) * 0.5;\n" +
    "  float gl = length(g);\n" +
    "  vec2 N = gl > 1e-5 ? g / gl : vec2(0.0);\n" +
    "  float w = (texture2D(uCurl, vUv).r - 0.5) * 4.0;\n" +
    "  vec2 f = vec2(N.y, -N.x) * w * uEps;\n" +
    "  vec2 vel = texture2D(uVelocity, vUv).xy * 2.0 - 1.0 + f * uDt;\n" +
    "  gl_FragColor = vec4(clamp(vel * 0.5 + 0.5, 0.0, 1.0), 0.5, 1.0);\n" +
    "}\n";

  /* ---------- 程序 ---------- */
  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("shader error:", gl.getShaderInfoLog(sh), "\n", src.slice(0, 600));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }
  function program(vsSrc, fsSrc, uNames) {
    var vs = compile(gl.VERTEX_SHADER, vsSrc);
    var fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    var p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error("link error:", gl.getProgramInfoLog(p));
      return null;
    }
    var u = {};
    (uNames || []).forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
    return { p: p, u: u };
  }
  function locs(prog, names) {
    var o = {};
    names.forEach(function (n) { o[n] = gl.getUniformLocation(prog.p, n); });
    return o;
  }

  var quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  var enabledAttribs = [];
  function useAttribs(list) {
    var used = [];
    list.forEach(function (a) {
      if (a.loc < 0) return;
      used.push(a.loc);
      gl.bindBuffer(gl.ARRAY_BUFFER, a.buf);
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, a.stride, a.offset);
    });
    enabledAttribs.forEach(function (loc) {
      if (used.indexOf(loc) === -1) gl.disableVertexAttribArray(loc);
    });
    enabledAttribs = used;
  }
  function drawFSProgram(prog) {
    gl.useProgram(prog.p);
    useAttribs([{ loc: gl.getAttribLocation(prog.p, "aPos"), buf: quadBuf, size: 2, stride: 0, offset: 0 }]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- 浮点渲染目标：可用则用，否则整站回退 RGBA8 ---------- */
  var FLOAT_OK = false, FLOAT_FMT = gl.RGBA, FLOAT_TYPE = gl.UNSIGNED_BYTE;
  (function () {
    if (isGL2) {
      if (gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")) {
        FLOAT_OK = true; FLOAT_FMT = gl.RGBA16F; FLOAT_TYPE = gl.HALF_FLOAT;
      }
    } else {
      var hf = gl.getExtension("OES_texture_half_float");
      var chf = gl.getExtension("EXT_color_buffer_half_float");
      var hfl = gl.getExtension("OES_texture_half_float_linear");
      if (hf && chf && hfl) { FLOAT_OK = true; FLOAT_FMT = gl.RGBA; FLOAT_TYPE = hf.HALF_FLOAT_OES; }
    }
    /* 调试：?nofloat=1 强制走 RGBA8 回退路径 */
    if (/[?&]nofloat=1/.test(location.search || "")) FLOAT_OK = false;
  })();

  function makeTarget(w, h, useFloat) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (useFloat && FLOAT_OK) {
      gl.texImage2D(gl.TEXTURE_2D, 0, FLOAT_FMT, w, h, 0, gl.RGBA, FLOAT_TYPE, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    var complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete && useFloat && FLOAT_OK) {
      FLOAT_OK = false;
      gl.deleteTexture(tex); gl.deleteFramebuffer(fb);
      return makeTarget(w, h, false);
    }
    return { fb: fb, tex: tex, w: w, h: h, isFloat: !!(useFloat && FLOAT_OK) };
  }
  function freeTarget(t) {
    if (!t) return;
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fb);
  }
  function bindTarget(t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    if (t) gl.viewport(0, 0, t.w, t.h);
  }
  function bindTex(unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  var progField = program(VS_FLAT, EXT_PRELUDE + (HAS_DERIV ? "#define HAS_DERIV 1\n" : "") + GLSL_COMMON + FS_FIELD,
    ["uRes", "uTime", "uMouse", "uScene", "uShift", "uHover", "uPtrV", "uDrift"]);
  var progKaleido = program(VS_FLAT, GLSL_COMMON + FS_KALEIDO, ["uRes", "uTime", "uMouse", "uShift", "uHover", "uDrift", "uMob"]);
  var progHaze = program(VS_FLAT, GLSL_COMMON + FS_HAZE, ["uRes", "uTime", "uMouse", "uVariant", "uHover", "uDrift"]);
  var progComposite = program(VS_FLAT, FS_COMPOSITE, ["uSceneTex", "uPrevTex", "uRes", "uFade", "uTime", "uTop", "uMid"]);
  var progCopy = program(VS_FLAT,
    "precision highp float; varying vec2 vUv; uniform sampler2D uSrc; void main(){ gl_FragColor = texture2D(uSrc, vUv); }",
    ["uSrc"]);
  var progSplat = program(VS_FLAT, FS_SPLAT, ["uTarget", "uPoint", "uColor", "uRadius", "uAspect", "uIsVel", "uDens", "uMax"]);
  var progAdvect = program(VS_FLAT, FS_ADVECT, ["uVelocity", "uSource", "uDt", "uDissipation", "uIsVel", "uMax"]);
  var progDivergence = program(VS_FLAT, FS_DIVERGENCE, ["uVelocity", "uTexel"]);
  var progJacobi = program(VS_FLAT, FS_JACOBI, ["uPressure", "uDivergence", "uTexel"]);
  var progGradient = program(VS_FLAT, FS_GRADIENT, ["uPressure", "uVelocity", "uTexel"]);
  var progBlur = program(VS_FLAT, FS_BLUR, ["uSrc", "uTexel", "uAmt"]);
  var progFluidDisplay = program(VS_FLAT, FS_FLUID_DISPLAY, ["uDye", "uTexel", "uGlow"]);
  var progCurl = program(VS_FLAT, FS_CURL, ["uVelocity", "uTexel"]);
  var progVort = program(VS_FLAT, FS_VORT, ["uVelocity", "uCurl", "uTexel", "uEps", "uDt"]);

  if (!progField || !progKaleido || !progHaze || !progComposite || !progCopy ||
      !progSplat || !progAdvect || !progDivergence || !progJacobi || !progGradient ||
      !progBlur || !progFluidDisplay || !progCurl || !progVort) {
    return;
  }

  /* =====================================================================
     场景实现
  ===================================================================== */

  /* ---------- 洛伦兹吸引子：轨迹丝带束 ---------- */
  var lorenz = (function () {
    var VS = [
      "attribute vec3 aPos;",
      "attribute vec4 aCol;",
      "uniform mat3 uRot;",
      "uniform float uScale;",
      "uniform float uAspect;",
      "varying vec4 vCol;",
      "void main(){",
      "  vec3 p = uRot * (aPos - vec3(0.0, 0.0, 25.0)) / 22.0;",
      "  float persp = 1.8 / (2.4 + p.z * 0.8);",
      "  vec2 xy = p.xy * persp;",
      "  xy.x /= uAspect;",
      "  gl_Position = vec4(xy * uScale, 0.0, 1.0);",
      "  vCol = aCol;",
      "}"
    ].join("\n");
    var FSF = "precision mediump float; varying vec4 vCol; void main(){ gl_FragColor = vCol; }";
    var prog = program(VS, FSF, []);
    if (!prog) return null;
    var U = locs(prog, ["uRot", "uScale", "uAspect"]);
    var aPos = gl.getAttribLocation(prog.p, "aPos");
    var aCol = gl.getAttribLocation(prog.p, "aCol");

    /* 柔光晕：同一批顶点以点精灵铺一层低透明度光雾，线条不再是干硬的 1px */
    var VSG = [
      "attribute vec3 aPos;",
      "attribute vec4 aCol;",
      "uniform mat3 uRot;",
      "uniform float uScale;",
      "uniform float uAspect;",
      "uniform float uPS;",
      "varying vec4 vCol;",
      "void main(){",
      "  vec3 p = uRot * (aPos - vec3(0.0, 0.0, 25.0)) / 22.0;",
      "  float persp = 1.8 / (2.4 + p.z * 0.8);",
      "  vec2 xy = p.xy * persp;",
      "  xy.x /= uAspect;",
      "  gl_Position = vec4(xy * uScale, 0.0, 1.0);",
      "  gl_PointSize = uPS * (0.55 + 0.75 * persp);",
      "  vCol = aCol;",
      "}"
    ].join("\n");
    var FSG = "precision mediump float; varying vec4 vCol; uniform float uGA;" +
      " void main(){ float f = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));" +
      " gl_FragColor = vec4(vCol.rgb, vCol.a * uGA * f * f); }";
    var progG = program(VSG, FSG, []);
    var UG = progG ? locs(progG, ["uRot", "uScale", "uAspect", "uPS", "uGA"]) : null;
    var gPos = progG ? gl.getAttribLocation(progG.p, "aPos") : -1;
    var gCol = progG ? gl.getAttribLocation(progG.p, "aCol") : -1;

    var TRAJ = 6, PTS = 2400, SUB = 3, DT = 0.005;
    var TOTAL = TRAJ * PTS;
    var pos = new Float32Array(TOTAL * 3);
    var col = new Float32Array(TOTAL * 4);
    var hue = new Float32Array(TOTAL);
    var heads = new Int32Array(TRAJ);
    var states = [];

    var posBuf = gl.createBuffer();
    var colBuf = gl.createBuffer();

    /* Poincaré 截面：轨迹穿过平面 z = ρ−1 = 27 时记一个点。
       这个平面正好穿过两个非零不动点，截面上的点集会落成一条清晰的曲线 */
    var SEC = 700, Z0 = 27.0;
    var secPos = new Float32Array(SEC * 3);
    var secCol = new Float32Array(SEC * 4);
    var secBorn = new Int32Array(SEC);
    var secHead = 0, secTotal = 0;
    var secBuf = gl.createBuffer();
    var secColBuf = gl.createBuffer();

    var SIG = 10.0, RHO = 28.0, BET = 8.0 / 3.0;
    function step(s) {
      var dx = SIG * (s.y - s.x);
      var dy = s.x * (RHO - s.z) - s.y;
      var dz = s.x * s.y - BET * s.z;
      s.x += dx * DT; s.y += dy * DT; s.z += dz * DT;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    for (var k = 0; k < TRAJ; k++) {
      var s = { x: 0.6 + k * 0.45 + Math.random() * 0.3, y: 0.3 + k * 0.35, z: 23 + k * 0.9 };
      for (var w = 0; w < 900; w++) step(s);
      states.push(s);
    }
    /* 预热填满环形缓冲，避免初始从原点拉线 */
    for (var ph = 0; ph < PTS; ph++) {
      for (var pj = 0; pj < TRAJ; pj++) pushPoint(pj, step(states[pj]));
    }

    function pushPoint(k, speed) {
      var s = states[k];
      var idx = k * PTS + heads[k];
      pos[idx * 3] = s.x; pos[idx * 3 + 1] = s.y; pos[idx * 3 + 2] = s.z;
      hue[idx] = clamp01(speed * 0.011 + k * 0.05);
      heads[k] = (heads[k] + 1) % PTS;
    }

    var rot = new Float32Array(9);
    function render(t, ptr) {
      var e = ptr ? ptr.energy : 0;
      var px = ptr ? ptr.sx - 0.5 : 0, py = ptr ? ptr.sy - 0.5 : 0;
      /* 悬停扰动：指针速度给轨道状态一个小冲量，轨迹偏离后再被吸引子拉回 */
      if (e > 0.02) {
        var kv = e * 0.055;
        var kx = Math.max(-0.22, Math.min(0.22, ptr.vx * kv));
        var ky = Math.max(-0.22, Math.min(0.22, ptr.vy * kv));
        var kz = Math.max(-0.18, Math.min(0.18, (ptr.vx - ptr.vy) * kv * 0.6));
        for (var kq = 0; kq < TRAJ; kq++) {
          states[kq].x += kx; states[kq].y += ky; states[kq].z += kz;
        }
      }
      for (var i = 0; i < SUB; i++) {
        for (var kk = 0; kk < TRAJ; kk++) {
          var st = states[kk];
          var x0 = st.x, y0 = st.y, z0 = st.z;
          pushPoint(kk, step(st));
          var a0 = z0 - Z0, a1 = st.z - Z0;
          if ((a0 > 0) !== (a1 > 0)) {
            var tt = a0 / (a0 - a1);
            var si = secHead;
            secPos[si * 3] = x0 + (st.x - x0) * tt;
            secPos[si * 3 + 1] = y0 + (st.y - y0) * tt;
            secPos[si * 3 + 2] = Z0;
            secBorn[si] = secTotal++;
            secHead = (secHead + 1) % SEC;
          }
        }
      }
      for (var k3 = 0; k3 < TRAJ; k3++) {
        var head = heads[k3];
        for (var j = 0; j < PTS; j++) {
          var idx = k3 * PTS + j;
          var age = ((head - j + PTS) % PTS) / PTS;
          var b = Math.pow(1 - age, 1.7) * 0.85;
          var c = inkPal(hue[idx] + 0.35 + px * 0.35 * e);
          col[idx * 4] = c[0];
          col[idx * 4 + 1] = c[1];
          col[idx * 4 + 2] = c[2];
          col[idx * 4 + 3] = b;
        }
      }
      /* 截面点：按"多久之前穿过"淡出，颜色与丝带错开一个色相 */
      var sc0 = inkPal(0.52 + px * 0.30 * e);
      for (var sq = 0; sq < SEC; sq++) {
        var ageS = secTotal - secBorn[sq];
        var fadeS = secTotal === 0 ? 0 : clamp01(1 - ageS / SEC);
        secCol[sq * 4] = sc0[0]; secCol[sq * 4 + 1] = sc0[1]; secCol[sq * 4 + 2] = sc0[2];
        secCol[sq * 4 + 3] = fadeS * fadeS;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, secBuf);
      gl.bufferData(gl.ARRAY_BUFFER, secPos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, secColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, secCol, gl.DYNAMIC_DRAW);

      var ry = (reduced ? 0.25 : 0.25 + Math.sin(t * 0.07) * 0.62 + t * 0.015) + px * 1.5 * e;
      var rx = 0.36 + (reduced ? 0 : Math.sin(t * 0.1) * 0.06) + py * 0.8 * e;
      var cy = Math.cos(ry), sy = Math.sin(ry);
      var cx = Math.cos(rx), sx = Math.sin(rx);
      rot[0] = cy; rot[1] = 0; rot[2] = -sy;
      rot[3] = sx * sy; rot[4] = cx; rot[5] = sx * cy;
      rot[6] = cx * sy; rot[7] = -sx; rot[8] = cx * cy;

      gl.useProgram(prog.p);
      gl.uniformMatrix3fv(U.uRot, false, rot);
      var aspect = canvas.width / canvas.height;
      gl.uniform1f(U.uScale, Math.min(aspect, 1.25) * 0.8);
      gl.uniform1f(U.uAspect, aspect);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);

      useAttribs([
        { loc: aPos, buf: posBuf, size: 3, stride: 0, offset: 0 },
        { loc: aCol, buf: colBuf, size: 4, stride: 0, offset: 0 }
      ]);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (progG) {
        gl.useProgram(progG.p);
        gl.uniformMatrix3fv(UG.uRot, false, rot);
        gl.uniform1f(UG.uScale, Math.min(aspect, 1.25) * 0.8);
        gl.uniform1f(UG.uAspect, aspect);
        gl.uniform1f(UG.uPS, Math.max(5.0, DPR * 7.0));
        gl.uniform1f(UG.uGA, 0.15);
        useAttribs([
          { loc: gPos, buf: posBuf, size: 3, stride: 0, offset: 0 },
          { loc: gCol, buf: colBuf, size: 4, stride: 0, offset: 0 }
        ]);
        gl.drawArrays(gl.POINTS, 0, TOTAL);
        /* Poincaré 截面点 */
        gl.uniform1f(UG.uPS, Math.max(3.2, DPR * 4.6));
        gl.uniform1f(UG.uGA, 0.95);
        useAttribs([
          { loc: gPos, buf: secBuf, size: 3, stride: 0, offset: 0 },
          { loc: gCol, buf: secColBuf, size: 4, stride: 0, offset: 0 }
        ]);
        gl.drawArrays(gl.POINTS, 0, SEC);
        gl.useProgram(prog.p);
        useAttribs([
          { loc: aPos, buf: posBuf, size: 3, stride: 0, offset: 0 },
          { loc: aCol, buf: colBuf, size: 4, stride: 0, offset: 0 }
        ]);
      }
      for (var k4 = 0; k4 < TRAJ; k4++) {
        var h = heads[k4];
        var base = k4 * PTS;
        if (h > 1) gl.drawArrays(gl.LINE_STRIP, base, h - 1);
        if (h < PTS - 1) gl.drawArrays(gl.LINE_STRIP, base + h, PTS - h);
      }
      gl.disable(gl.BLEND);
    }
    return { render: render };
  })();

  /* ---------- 科赫雪花 ---------- */
  var koch = (function () {
    var VS = [
      "attribute vec2 aP0;",
      "attribute vec2 aP1;",
      "attribute vec2 aSE;",
      "varying float vEdge;",
      "uniform mat2 uRot;",
      "uniform float uScale;",
      "uniform float uWidth;",
      "uniform float uAspect;",
      "uniform vec2 uShift;",
      "void main(){",
      "  vec2 pa = uRot * (aP0 * uScale) + uShift;",
      "  vec2 pb = uRot * (aP1 * uScale) + uShift;",
      "  vec2 d = pb - pa;",
      "  vec2 n = normalize(vec2(-d.y, d.x) + 1e-6);",
      "  vec2 p = mix(pa, pb, aSE.y) + n * aSE.x * uWidth;",
      "  vEdge = aSE.x;",
      "  p.x /= uAspect;",
      "  gl_Position = vec4(p, 0.0, 1.0);",
      "}"
    ].join("\n");
    var FSF = "precision mediump float; varying float vEdge; uniform vec3 uColor; uniform float uAlpha;" +
      " void main(){ float a = uAlpha * (1.0 - smoothstep(0.50, 1.0, abs(vEdge))); gl_FragColor = vec4(uColor, a); }";
    var prog = program(VS, FSF, []);
    if (!prog) return null;
    var U = locs(prog, ["uRot", "uScale", "uWidth", "uAspect", "uShift", "uColor", "uAlpha"]);
    var aP0 = gl.getAttribLocation(prog.p, "aP0");
    var aP1 = gl.getAttribLocation(prog.p, "aP1");
    var aSE = gl.getAttribLocation(prog.p, "aSE");

    /* L-system：并行重写 + 海龟解释。三条规则共用同一个解释器 */
    var RULES = [
      { name: "koch", axiom: "F--F--F", rules: { F: "F+F--F+F" }, ang: 60, levels: [3, 4, 5] },
      { name: "dragon", axiom: "FX", rules: { X: "X+YF+", Y: "-FX-Y" }, ang: 90, levels: [8, 10, 12] },
      { name: "levy", axiom: "F", rules: { F: "+F--F+" }, ang: 45, levels: [8, 10, 12] }
    ];
    function rewrite(s, rules, n) {
      for (var it = 0; it < n; it++) {
        var out = "";
        for (var i = 0; i < s.length; i++) {
          var c = s.charAt(i);
          out += rules[c] || c;
        }
        s = out;
      }
      return s;
    }
    function turtle(s, angDeg) {
      var ang = -Math.PI / 2, x = 0, y = 0;
      var pts = [[0, 0]];
      var rad = angDeg * Math.PI / 180;
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        if (c === "F") { x += Math.cos(ang); y += Math.sin(ang); pts.push([x, y]); }
        else if (c === "+") ang += rad;
        else if (c === "-") ang -= rad;
      }
      return pts;
    }
    function normalize(pts, R) {
      var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, i;
      for (i = 0; i < pts.length; i++) {
        minX = Math.min(minX, pts[i][0]); maxX = Math.max(maxX, pts[i][0]);
        minY = Math.min(minY, pts[i][1]); maxY = Math.max(maxY, pts[i][1]);
      }
      var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      var sc = (2 * R) / Math.max(maxX - minX, maxY - minY, 1e-6);
      var out = [];
      for (i = 0; i < pts.length; i++) out.push([(pts[i][0] - cx) * sc, (pts[i][1] - cy) * sc]);
      return out;
    }

    function buildLevel(pts) {
      var segs = pts.length - 1;
      var verts = segs * 6;
      var p0 = new Float32Array(verts * 2);
      var p1 = new Float32Array(verts * 2);
      var se = new Float32Array(verts * 2);
      var combos = [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]];
      for (var s = 0; s < segs; s++) {
        for (var t = 0; t < 6; t++) {
          var idx = s * 6 + t;
          p0[idx * 2] = pts[s][0]; p0[idx * 2 + 1] = pts[s][1];
          p1[idx * 2] = pts[s + 1][0]; p1[idx * 2 + 1] = pts[s + 1][1];
          se[idx * 2] = combos[t][1];
          se[idx * 2 + 1] = combos[t][0];
        }
      }
      var b0 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b0);
      gl.bufferData(gl.ARRAY_BUFFER, p0, gl.STATIC_DRAW);
      var b1 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b1);
      gl.bufferData(gl.ARRAY_BUFFER, p1, gl.STATIC_DRAW);
      var b2 = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b2);
      gl.bufferData(gl.ARRAY_BUFFER, se, gl.STATIC_DRAW);
      return { count: verts, b0: b0, b1: b1, b2: b2 };
    }

    var levels = RULES.map(function (r) {
      return r.levels.map(function (n) {
        return buildLevel(normalize(turtle(rewrite(r.axiom, r.rules, n), r.ang), 0.8));
      });
    });

    function renderLevel(L, alpha, colorT, rotM, scale, width, aspect) {
      if (!L) return;
      gl.useProgram(prog.p);
      gl.uniformMatrix2fv(U.uRot, false, rotM);
      gl.uniform1f(U.uScale, scale);
      gl.uniform1f(U.uWidth, width);
      gl.uniform1f(U.uAspect, aspect);
      gl.uniform2f(U.uShift, 0, 0.02);
      var c = inkPal(colorT + 0.25);
      gl.uniform3f(U.uColor, c[0], c[1], c[2]);
      gl.uniform1f(U.uAlpha, alpha);
      useAttribs([
        { loc: aP0, buf: L.b0, size: 2, stride: 0, offset: 0 },
        { loc: aP1, buf: L.b1, size: 2, stride: 0, offset: 0 },
        { loc: aSE, buf: L.b2, size: 2, stride: 0, offset: 0 }
      ]);
      gl.drawArrays(gl.TRIANGLES, 0, L.count);
    }

    function render(t, ptr) {
      var aspect = canvas.width / canvas.height;
      var e = ptr ? ptr.energy : 0;
      var px = ptr ? ptr.sx - 0.5 : 0, py = ptr ? ptr.sy - 0.5 : 0;
      /* 规则循环：每 20 秒换一条 L-system 规则（Koch → Dragon → Lévy C），交叉淡入 */
      var cyc = reduced ? 0 : (t / 20) % RULES.length;
      var ra = Math.floor(cyc), rb = (ra + 1) % RULES.length;
      var blend = smoothstep(0.72, 1.0, cyc - ra);
      /* 层级：自动呼吸；悬停时由指针高度接管 —— 越往上，细节长得越细 */
      var phase = reduced ? 0.35 : (t % 22) / 22;
      var wave = 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
      var Lauto = wave * 1.85;
      var Lhover = clamp01(ptr ? ptr.sy : 0.5) * 2.0;
      var L = Lauto + (Lhover - Lauto) * e;
      var li = Math.min(1, Math.floor(L)), lf = L - li;
      var ang = (reduced ? 0.2 : t * 0.055) + px * 0.9 * e;
      var ca = Math.cos(ang), sa = Math.sin(ang);
      var rotM = new Float32Array([ca, sa, -sa, ca]);
      var scale = 0.72 + 0.02 * Math.sin(t * 0.4) + py * 0.05;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      /* 线宽随层级收窄：细层级保持锐利，才读得出分形 */
      var w = 0.0030, wn = 0.0020;
      function drawRule(ri, wgt) {
        if (wgt < 0.01) return;
        var lv = levels[ri];
        var hue = ri * 0.17;
        /* 柔光晕只铺在粗层级上，并随层级变细变淡 */
        var hk = 1 / (1 + li);
        renderLevel(lv[li], 0.08 * hk * wgt, 0.10 + hue, rotM, scale, w * 3.2 * hk, aspect);
        renderLevel(lv[li], (0.90 - 0.30 * lf) * wgt, 0.14 + hue, rotM, scale, w * 1.15, aspect);
        if (lf > 0.02) {
          renderLevel(lv[li + 1], (0.25 + 0.70 * lf) * wgt, 0.60 + hue, rotM, scale, wn, aspect);
        }
      }
      drawRule(ra, 1 - blend);
      drawRule(rb, blend);
      gl.disable(gl.BLEND);
    }
    return { render: render };
  })();

  /* ---------- 星系：E8 根系统的 Coxeter 平面投影 ----------
     240 个根投影到 Coxeter 平面；动画不是"让它转"，而是让 Coxeter 元 C（阶 30）
     作用在根上，再投影 —— 群作用驱动的运动。 */
  var galaxy = (function () {
    var VS = [
      "attribute vec2 aPos;",
      "attribute float aBri;",
      "attribute vec3 aCol;",
      "uniform mat2 uRot;",
      "uniform float uScale;",
      "uniform float uAspect;",
      "uniform float uPS;",
      "uniform vec2 uOff;",
      "varying vec3 vCol;",
      "varying float vBri;",
      "void main(){",
      "  vec2 p = uRot * aPos * uScale;",
      "  p.x /= uAspect;",
      "  p += uOff;",
      "  gl_Position = vec4(p, 0.0, 1.0);",
      "  gl_PointSize = uPS;",
      "  vCol = aCol;",
      "  vBri = aBri;",
      "}"
    ].join("\n");
    var FSP = [
      "precision mediump float;",
      "varying vec3 vCol;",
      "varying float vBri;",
      "void main(){",
      "  float f = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));",
      "  gl_FragColor = vec4(vCol, vBri * f * 1.35);",
      "}"
    ].join("\n");
    var FSL = "precision mediump float; varying vec3 vCol; varying float vBri; uniform float uEdge;" +
      " void main(){ gl_FragColor = vec4(vCol, vBri * uEdge); }";
    var progP = program(VS, FSP, []);
    var progL = program(VS, FSL, []);
    if (!progP || !progL) return null;
    var UP = locs(progP, ["uRot", "uScale", "uAspect", "uPS", "uOff"]);
    var UL = locs(progL, ["uRot", "uScale", "uAspect", "uPS", "uEdge", "uOff"]);
    var pPos = gl.getAttribLocation(progP.p, "aPos");
    var pBri = gl.getAttribLocation(progP.p, "aBri");
    var pCol = gl.getAttribLocation(progP.p, "aCol");
    var lPos = gl.getAttribLocation(progL.p, "aPos");
    var lBri = gl.getAttribLocation(progL.p, "aBri");
    var lCol = gl.getAttribLocation(progL.p, "aCol");

    /* 1. E8 的 240 个根：112 个 (±1,±1,0,0,0,0,0,0) 的排列 + 128 个偶数负号的 (±½)^8 */
    var roots = [];
    (function () {
      var i, j, s, t, m;
      for (i = 0; i < 8; i++) for (j = i + 1; j < 8; j++) {
        for (s = -1; s <= 1; s += 2) for (t = -1; t <= 1; t += 2) {
          var v = new Float64Array(8); v[i] = s; v[j] = t; roots.push(v);
        }
      }
      for (m = 0; m < 256; m++) {
        var bits = 0;
        for (i = 0; i < 8; i++) if (m & (1 << i)) bits++;
        if (bits % 2 === 0) {
          var w = new Float64Array(8);
          for (i = 0; i < 8; i++) w[i] = ((m & (1 << i)) ? -0.5 : 0.5);
          roots.push(w);
        }
      }
    })();
    var N = roots.length;

    /* 2. 简单根（Bourbaki 编号）与反射 s(v) = v − (v·α)α （根的平方长为 2） */
    var simple = [
      [0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5],
      [1, 1, 0, 0, 0, 0, 0, 0],
      [-1, 1, 0, 0, 0, 0, 0, 0],
      [0, -1, 1, 0, 0, 0, 0, 0],
      [0, 0, -1, 1, 0, 0, 0, 0],
      [0, 0, 0, -1, 1, 0, 0, 0],
      [0, 0, 0, 0, -1, 1, 0, 0],
      [0, 0, 0, 0, 0, -1, 1, 0]
    ];
    function reflect(v, a) {
      var d = 0, i;
      for (i = 0; i < 8; i++) d += v[i] * a[i];
      var o = new Float64Array(8);
      for (i = 0; i < 8; i++) o[i] = v[i] - d * a[i];
      return o;
    }
    /* Coxeter 元 C = s1 s2 … s8（阶 30），写成 8×8 矩阵 */
    var C = new Float64Array(64);
    (function () {
      var i, k, col;
      for (i = 0; i < 8; i++) C[i * 8 + i] = 1;
      for (k = 0; k < 8; k++) {
        var a = simple[k];
        for (col = 0; col < 8; col++) {
          var v = new Float64Array(8);
          for (i = 0; i < 8; i++) v[i] = C[i * 8 + col];
          var r = reflect(v, a);
          for (i = 0; i < 8; i++) C[i * 8 + col] = r[i];
        }
      }
    })();

    /* 3. 投影到 Coxeter 平面：P = (1/30) Σ e^{-iθk} C^k，θ = 2π/30
       P 的值域就是 C 的 e^{iθ} 特征空间；取范数最大的一列，其实部与虚部张成该平面 */
    var H = 30, TH = 2 * Math.PI / H;
    var u = new Float64Array(8), v = new Float64Array(8), nrm = new Float64Array(8);
    (function () {
      var i, k, r0, c0, m0;
      var Pre = new Float64Array(64), Pim = new Float64Array(64);
      var Ck = new Float64Array(64);
      for (i = 0; i < 8; i++) Ck[i * 8 + i] = 1;
      for (k = 0; k < H; k++) {
        var c = Math.cos(TH * k) / H, s = -Math.sin(TH * k) / H;
        for (i = 0; i < 64; i++) { Pre[i] += c * Ck[i]; Pim[i] += s * Ck[i]; }
        var nk = new Float64Array(64);
        for (r0 = 0; r0 < 8; r0++) for (c0 = 0; c0 < 8; c0++) {
          var acc = 0;
          for (m0 = 0; m0 < 8; m0++) acc += C[r0 * 8 + m0] * Ck[m0 * 8 + c0];
          nk[r0 * 8 + c0] = acc;
        }
        Ck = nk;
      }
      var best = 0, bestN = -1;
      for (c0 = 0; c0 < 8; c0++) {
        var n2 = 0;
        for (i = 0; i < 8; i++) n2 += Pre[i * 8 + c0] * Pre[i * 8 + c0] + Pim[i * 8 + c0] * Pim[i * 8 + c0];
        if (n2 > bestN) { bestN = n2; best = c0; }
      }
      for (i = 0; i < 8; i++) { u[i] = Pre[i * 8 + best]; v[i] = Pim[i * 8 + best]; }
      function norm(a) { var t = 0; for (var q = 0; q < 8; q++) t += a[q] * a[q]; return Math.sqrt(t); }
      var nu = norm(u);
      for (i = 0; i < 8; i++) u[i] /= nu;
      var d = 0;
      for (i = 0; i < 8; i++) d += u[i] * v[i];
      for (i = 0; i < 8; i++) v[i] -= d * u[i];
      var nv = norm(v);
      for (i = 0; i < 8; i++) v[i] /= nv;
      /* 垂直于 Coxeter 平面的第三个方向，用来给每个根定"高度" */
      for (i = 0; i < 8; i++) nrm[i] = (i % 2 === 0 ? 1 : -1) * (1 + i * 0.13);
      var d1 = 0, d2 = 0;
      for (i = 0; i < 8; i++) { d1 += nrm[i] * u[i]; d2 += nrm[i] * v[i]; }
      for (i = 0; i < 8; i++) nrm[i] -= d1 * u[i] + d2 * v[i];
      var nn = norm(nrm);
      for (i = 0; i < 8; i++) nrm[i] /= nn;
    })();

    /* 4. 预计算 30 帧：C^k 作用在每个根上再投影 (x, y, 高度) */
    var frames = new Float32Array(H * N * 3);
    var maxR = 0, maxH = 0;
    (function () {
      var i, k, q, r0, m0;
      var cur = roots.map(function (r) { return new Float64Array(r); });
      for (k = 0; k < H; k++) {
        for (q = 0; q < N; q++) {
          var r = cur[q], x = 0, y = 0, h = 0;
          for (i = 0; i < 8; i++) { x += r[i] * u[i]; y += r[i] * v[i]; h += r[i] * nrm[i]; }
          frames[(k * N + q) * 3] = x;
          frames[(k * N + q) * 3 + 1] = y;
          frames[(k * N + q) * 3 + 2] = h;
          var rad = Math.sqrt(x * x + y * y);
          if (rad > maxR) maxR = rad;
          if (Math.abs(h) > maxH) maxH = Math.abs(h);
        }
        for (q = 0; q < N; q++) {
          var src = cur[q], dst = new Float64Array(8);
          for (r0 = 0; r0 < 8; r0++) {
            var acc = 0;
            for (m0 = 0; m0 < 8; m0++) acc += C[r0 * 8 + m0] * src[m0];
            dst[r0] = acc;
          }
          cur[q] = dst;
        }
      }
    })();

    /* 5. 连边：内积为 1（距离 √2）的根对 —— 经典的 E8 投影图 */
    var edgeIdx = [];
    (function () {
      var i, j, m;
      for (i = 0; i < N; i++) for (j = i + 1; j < N; j++) {
        var dot = 0;
        for (m = 0; m < 8; m++) dot += roots[i][m] * roots[j][m];
        if (Math.abs(dot - 1) < 1e-9) edgeIdx.push(i, j);
      }
    })();
    var edgeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edgeBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(edgeIdx), gl.STATIC_DRAW);

    var pos = new Float32Array(N * 2);
    var bri = new Float32Array(N);
    var col = new Float32Array(N * 3);
    var posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    var briBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, briBuf);
    gl.bufferData(gl.ARRAY_BUFFER, bri, gl.DYNAMIC_DRAW);
    var colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);

    var rot = new Float32Array([1, 0, 0, 1]);
    var NORM = 0.92 / maxR;
    /* 图样整体右移，把左侧留给标题文字 */
    var OFFX = 0.22, OFFY = 0.0;

    function render(t, ptr) {
      var tt = reduced ? 5.0 : t;
      var e = ptr ? ptr.energy : 0;
      var px = ptr ? ptr.sx - 0.5 : 0, py = ptr ? ptr.sy - 0.5 : 0;
      /* 群作用的相位：缓慢自转 + 指针横向拖动 Coxeter 元 */
      var ph = (reduced ? 0 : tt * 0.045) + px * 1.6 * e;
      var f = (((ph % 1) + 1) % 1) * H;
      var k0 = Math.floor(f) % H, k1 = (k0 + 1) % H, fr = f - Math.floor(f);
      var aspect = canvas.width / canvas.height;
      var sc = Math.min(aspect, 1) * 1.02 * (1 + py * 0.22 * e);
      var mx = px * 2, my = py * 2;
      var shift = px * 0.30 * e;
      for (var i = 0; i < N; i++) {
        var a0 = (k0 * N + i) * 3, a1 = (k1 * N + i) * 3;
        var x = (frames[a0] + (frames[a1] - frames[a0]) * fr) * NORM;
        var y = (frames[a0 + 1] + (frames[a1 + 1] - frames[a0 + 1]) * fr) * NORM;
        var h = (frames[a0 + 2] + (frames[a1 + 2] - frames[a0 + 2]) * fr) / maxH;
        pos[i * 2] = x; pos[i * 2 + 1] = y;
        var sx = x * sc / aspect + OFFX, sy = y * sc + OFFY;
        var dx = sx - mx, dy = sy - my;
        var near = e > 0.01 ? Math.exp(-(dx * dx + dy * dy) * 5.0) * e : 0;
        var twinkle = 0.90 + 0.10 * Math.sin(tt * 1.7 + i * 2.3);
        bri[i] = (0.50 + 0.42 * (0.5 + 0.5 * h)) * twinkle * (1 + near * 1.9);
        var c = inkPal(0.62 + 0.52 * h + 0.16 * Math.sqrt(x * x + y * y) + shift);
        col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, briBuf);
      gl.bufferData(gl.ARRAY_BUFFER, bri, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      /* 连边：极淡的网，亮度跟着两端走 */
      gl.useProgram(progL.p);
      gl.uniformMatrix2fv(UL.uRot, false, rot);
      gl.uniform1f(UL.uScale, sc);
      gl.uniform1f(UL.uAspect, aspect);
      gl.uniform1f(UL.uPS, 1.0);
      gl.uniform1f(UL.uEdge, 0.085);
      gl.uniform2f(UL.uOff, OFFX, OFFY);
      useAttribs([
        { loc: lPos, buf: posBuf, size: 2, stride: 0, offset: 0 },
        { loc: lBri, buf: briBuf, size: 1, stride: 0, offset: 0 },
        { loc: lCol, buf: colBuf, size: 3, stride: 0, offset: 0 }
      ]);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edgeBuf);
      gl.drawElements(gl.LINES, edgeIdx.length, gl.UNSIGNED_SHORT, 0);
      /* 根：点精灵 */
      gl.useProgram(progP.p);
      gl.uniformMatrix2fv(UP.uRot, false, rot);
      gl.uniform1f(UP.uScale, sc);
      gl.uniform1f(UP.uAspect, aspect);
      gl.uniform1f(UP.uPS, Math.max(3.0, DPR * 3.6) * (1 + 0.25 * e));
      gl.uniform2f(UP.uOff, OFFX, OFFY);
      useAttribs([
        { loc: pPos, buf: posBuf, size: 2, stride: 0, offset: 0 },
        { loc: pBri, buf: briBuf, size: 1, stride: 0, offset: 0 },
        { loc: pCol, buf: colBuf, size: 3, stride: 0, offset: 0 }
      ]);
      gl.drawArrays(gl.POINTS, 0, N);
      gl.disable(gl.BLEND);
    }
    return { render: render };
  })();

  /* ---------- 流体求解器 ---------- */
  var fluid = (function () {
    var SIM = 192, DYE = 512;
    var vel = makeTarget(SIM, SIM, true), velTmp = makeTarget(SIM, SIM, true);
    var dye = makeTarget(DYE, DYE, true), dyeTmp = makeTarget(DYE, DYE, true);
    var div = makeTarget(SIM, SIM, true), prs = makeTarget(SIM, SIM, true), prsTmp = makeTarget(SIM, SIM, true);
    var curlT = makeTarget(SIM, SIM, true);
    var texelX = 1 / SIM, texelY = 1 / SIM;
    var dyeTexelX = 1 / DYE, dyeTexelY = 1 / DYE;
    var DYE_MAX = dye.isFloat ? 8.0 : 1.0;
    /* 8 位回退时双线性采样本身就在扩散，耗散与模糊都要收紧，否则染料会摊成一片 */
    var DYE_DECAY = dye.isFloat ? 0.9935 : 0.986;
    var DYE_BLUR = dye.isFloat ? 0.020 : 0.006;

    function splatPair(target, tmp, point, color, radius, isVel, dens) {
      bindTarget(tmp);
      gl.useProgram(progSplat.p);
      bindTex(0, target.tex);
      gl.uniform1i(progSplat.u.uTarget, 0);
      gl.uniform2f(progSplat.u.uPoint, point[0], point[1]);
      gl.uniform3f(progSplat.u.uColor, color[0], color[1], color[2]);
      gl.uniform1f(progSplat.u.uRadius, radius);
      gl.uniform1f(progSplat.u.uAspect, canvas.width / canvas.height);
      gl.uniform1f(progSplat.u.uIsVel, isVel ? 1 : 0);
      gl.uniform1f(progSplat.u.uDens, dens || 0);
      gl.uniform1f(progSplat.u.uMax, DYE_MAX);
      drawFSProgram(progSplat);
    }

    function sim(dt) {
      /* 速度自平流 */
      bindTarget(velTmp);
      gl.useProgram(progAdvect.p);
      bindTex(0, vel.tex); bindTex(1, vel.tex);
      gl.uniform1i(progAdvect.u.uVelocity, 0);
      gl.uniform1i(progAdvect.u.uSource, 1);
      gl.uniform1f(progAdvect.u.uDt, dt);
      gl.uniform1f(progAdvect.u.uDissipation, Math.pow(0.985, dt * 60));
      gl.uniform1f(progAdvect.u.uIsVel, 1);
      gl.uniform1f(progAdvect.u.uMax, DYE_MAX);
      drawFSProgram(progAdvect);
      var tv = vel; vel = velTmp; velTmp = tv;

      /* 涡量约束：数值耗散会抹掉小涡，用 f = ε (N × ω) 把它们找回来 */
      bindTarget(curlT);
      gl.useProgram(progCurl.p);
      bindTex(0, vel.tex);
      gl.uniform1i(progCurl.u.uVelocity, 0);
      gl.uniform2f(progCurl.u.uTexel, texelX, texelY);
      drawFSProgram(progCurl);
      bindTarget(velTmp);
      gl.useProgram(progVort.p);
      bindTex(0, vel.tex); bindTex(1, curlT.tex);
      gl.uniform1i(progVort.u.uVelocity, 0);
      gl.uniform1i(progVort.u.uCurl, 1);
      gl.uniform2f(progVort.u.uTexel, texelX, texelY);
      gl.uniform1f(progVort.u.uEps, 0.30);
      gl.uniform1f(progVort.u.uDt, dt);
      drawFSProgram(progVort);
      var tvc = vel; vel = velTmp; velTmp = tvc;

      /* 散度 */
      bindTarget(div);
      gl.useProgram(progDivergence.p);
      bindTex(0, vel.tex);
      gl.uniform1i(progDivergence.u.uVelocity, 0);
      gl.uniform2f(progDivergence.u.uTexel, texelX, texelY);
      drawFSProgram(progDivergence);

      /* 压力 Jacobi */
      bindTarget(prs);
      gl.clearColor(0.5, 0.5, 0.5, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (var i = 0; i < 26; i++) {
        bindTarget(prsTmp);
        gl.useProgram(progJacobi.p);
        bindTex(0, prs.tex); bindTex(1, div.tex);
        gl.uniform1i(progJacobi.u.uPressure, 0);
        gl.uniform1i(progJacobi.u.uDivergence, 1);
        gl.uniform2f(progJacobi.u.uTexel, texelX, texelY);
        drawFSProgram(progJacobi);
        var tp = prs; prs = prsTmp; prsTmp = tp;
      }

      /* 减梯度 */
      bindTarget(velTmp);
      gl.useProgram(progGradient.p);
      bindTex(0, prs.tex); bindTex(1, vel.tex);
      gl.uniform1i(progGradient.u.uPressure, 0);
      gl.uniform1i(progGradient.u.uVelocity, 1);
      gl.uniform2f(progGradient.u.uTexel, texelX, texelY);
      drawFSProgram(progGradient);
      var tv2 = vel; vel = velTmp; velTmp = tv2;

      /* 染料平流 */
      bindTarget(dyeTmp);
      gl.useProgram(progAdvect.p);
      bindTex(0, vel.tex); bindTex(1, dye.tex);
      gl.uniform1i(progAdvect.u.uVelocity, 0);
      gl.uniform1i(progAdvect.u.uSource, 1);
      gl.uniform1f(progAdvect.u.uDt, dt);
      gl.uniform1f(progAdvect.u.uDissipation, Math.pow(DYE_DECAY, dt * 60));
      gl.uniform1f(progAdvect.u.uIsVel, 0);
      gl.uniform1f(progAdvect.u.uMax, DYE_MAX);
      drawFSProgram(progAdvect);
      var td = dye; dye = dyeTmp; dyeTmp = td;

      /* 染料扩散：把色带边缘揉软，去掉硬边 */
      bindTarget(dyeTmp);
      gl.useProgram(progBlur.p);
      bindTex(0, dye.tex);
      gl.uniform1i(progBlur.u.uSrc, 0);
      gl.uniform2f(progBlur.u.uTexel, dyeTexelX, dyeTexelY);
      gl.uniform1f(progBlur.u.uAmt, DYE_BLUR);
      drawFSProgram(progBlur);
      var tbd = dye; dye = dyeTmp; dyeTmp = tbd;
    }

    function splat(x, y, dx, dy, color, rVel, rDye, dens) {
      splatPair(vel, velTmp, [x, y], [dx, dy, 0], rVel, true, 0);
      var tv = vel; vel = velTmp; velTmp = tv;
      splatPair(dye, dyeTmp, [x, y], color, rDye, false, dens);
      var td = dye; dye = dyeTmp; dyeTmp = td;
    }

    /* 色源由 Lorenz 轨迹驱动：混沌轨道决定染料在哪里出现，
       屏幕上同时有"轨迹"和"被它搅动的流体" */
    var LOR = [];
    for (var li = 0; li < 5; li++) {
      LOR.push({ x: 0.6 + li * 0.7, y: 0.3 + li * 0.5, z: 23 + li * 1.1, t: li / 5, sx: -1, sy: -1 });
    }
    function emit(time, dt) {
      var k = Math.min(1, dt * 60);
      for (var i = 0; i < LOR.length; i++) {
        var s = LOR[i];
        for (var j = 0; j < 4; j++) {
          var dx = 10.0 * (s.y - s.x);
          var dy = s.x * (28.0 - s.z) - s.y;
          var dz = s.x * s.y - (8.0 / 3.0) * s.z;
          s.x += dx * 0.0011; s.y += dy * 0.0011; s.z += dz * 0.0011;
        }
        /* (x, z) 投影到屏幕：x ∈ [-20, 20]，z ∈ [5, 45] */
        var x = 0.5 + clamp01((s.x + 20) / 40) * 0.72 - 0.36;
        var y = 0.5 + clamp01((s.z - 5) / 40) * 0.60 - 0.30;
        /* 注入量按这一帧走过的屏幕距离归一化：轨道在不动点附近慢下来时
           不会堆成一坨，飞快掠过时也不会断成点 —— 染料密度沿轨道处处相等 */
        var seg = s.sx < 0 ? 0.0087 : Math.sqrt((x - s.sx) * (x - s.sx) + (y - s.sy) * (y - s.sy));
        var w = Math.min(1, seg / 0.0087);
        s.sx = x; s.sy = y;
        var ang = time * 0.21 + i * 2.1;
        var c = dreamPal(s.t + time * 0.012);
        splat(x, y, Math.cos(ang) * 0.034 * k, Math.sin(ang) * 0.034 * k,
          [c[0], c[1], c[2]], 0.0016, 0.00022, 0.30 * w * k);
      }
    }

    /* 悬停扰动：指针停着不动也会搅出一圈缓慢变色的光。
       这是个静止色源，平衡峰值 = 注入量 / (1 − 耗散)，所以注入量必须很小，
       否则会在指针处堆成一坨、再被自己的涡旋摊满半个屏幕 */
    function poke(x, y, vx, vy, time, k) {
      var c = dreamPal(0.15 + time * 0.09);
      splat(x, y, vx, vy, [c[0], c[1], c[2]], 0.0024, 0.0006, 0.036 * k);
    }

    function render(ctx) {
      if (!reduced) {
        var sdt = Math.min(ctx.dt, 1 / 45);
        emit(ctx.t, sdt);
        sim(sdt);
      }
      bindTarget(ctx.target);
      gl.useProgram(progFluidDisplay.p);
      bindTex(0, dye.tex);
      gl.uniform1i(progFluidDisplay.u.uDye, 0);
      gl.uniform2f(progFluidDisplay.u.uTexel, dyeTexelX, dyeTexelY);
      gl.uniform1f(progFluidDisplay.u.uGlow, 0.14);
      drawFSProgram(progFluidDisplay);
    }

    function warmup() {
      var seeds = [
        [0.28, 0.62, 0.22, 0.16, 0.02],
        [0.72, 0.55, -0.19, -0.20, 0.34],
        [0.50, 0.35, 0.06, -0.17, 0.62],
        [0.62, 0.68, -0.09, 0.13, 0.80]
      ];
      for (var i = 0; i < seeds.length; i++) {
        var s = seeds[i];
        var c = dreamPal(s[4]);
        splat(s[0], s[1], s[2], s[3], [c[0], c[1], c[2]], 0.0016, 0.0022, 0.20);
      }
      for (var k = 0; k < 110; k++) { emit(k / 60, 1 / 60); sim(1 / 60); }
    }

    return { splat: splat, poke: poke, render: render, warmup: warmup };
  })();

  /* =====================================================================
     场景注册 · 画廊
  ===================================================================== */
  var sceneTarget = null, prevTarget = null;
  var current = 0;
  /* 指针状态：x/y 为画布归一化坐标，sx/sy 为平滑后的跟随值，
     vx/vy 为平滑速度（归一化单位/秒），energy 为悬停强度 0..1 */
  var ptr = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, vx: 0, vy: 0, inside: false, energy: 0 };
  var simTime = 0;

  function renderField(mode, shift) {
    return function (ctx) {
      bindTarget(ctx.target);
      gl.useProgram(progField.p);
      gl.uniform2f(progField.u.uRes, ctx.target.w, ctx.target.h);
      gl.uniform1f(progField.u.uTime, ctx.t);
      gl.uniform2f(progField.u.uMouse, ptr.sx, ptr.sy);
      gl.uniform1f(progField.u.uScene, mode);
      gl.uniform1f(progField.u.uShift, shift);
      gl.uniform1f(progField.u.uHover, ptr.energy);
      gl.uniform2f(progField.u.uPtrV, ptr.vx, ptr.vy);
      gl.uniform1f(progField.u.uDrift, COLOR_DRIFT);
      drawFSProgram(progField);
    };
  }

  function drawHaze(ctx, variant) {
    gl.useProgram(progHaze.p);
    gl.uniform2f(progHaze.u.uRes, ctx.target.w, ctx.target.h);
    gl.uniform1f(progHaze.u.uTime, ctx.t);
    gl.uniform2f(progHaze.u.uMouse, ptr.sx, ptr.sy);
    gl.uniform1f(progHaze.u.uVariant, variant);
    gl.uniform1f(progHaze.u.uHover, ptr.energy);
    gl.uniform1f(progHaze.u.uDrift, COLOR_DRIFT);
    drawFSProgram(progHaze);
  }

  var scenes = [
    { id: "fluid", zh: "流体", en: "navier–stokes", dur: 60,
      hint: "悬停或移动指针搅动颜色；染料由 Lorenz 轨迹驱动注入 — stir the field",
      render: function (ctx) { fluid.render(ctx); } },
    { id: "aurora", zh: "极光", en: "aurora", dur: 60,
      hint: "移动指针，掀起一道光幕 — lift the curtain", render: renderField(0, 0.0) },
    { id: "contours", zh: "等高线", en: "level sets", dur: 60,
      hint: "指针所在处隆起一座小山 — raise a hill", render: renderField(1, 0.30) },
    { id: "flow", zh: "流线场", en: "flow field", dur: 60,
      hint: "指针卷起一个涡旋 — spin a vortex", render: renderField(2, 0.62) },
    { id: "kaleido", zh: "万花筒", en: "symmetry", dur: 60,
      hint: "移动指针，整片双曲镶嵌随之流动 — drag the hyperbolic tiling",
      render: function (ctx) {
        bindTarget(ctx.target);
        gl.useProgram(progKaleido.p);
        gl.uniform2f(progKaleido.u.uRes, ctx.target.w, ctx.target.h);
        gl.uniform1f(progKaleido.u.uTime, ctx.t);
        gl.uniform2f(progKaleido.u.uMouse, ptr.sx, ptr.sy);
        gl.uniform1f(progKaleido.u.uShift, 0.18);
        gl.uniform1f(progKaleido.u.uHover, ptr.energy);
        gl.uniform1f(progKaleido.u.uDrift, COLOR_DRIFT);
        /* Möbius 参数：缓慢自转 + 指针拖动，模长必须 < 1 才是圆盘自同构 */
        var mth = simTime * 0.05;
        var mx = 0.26 * Math.cos(mth) + (ptr.sx - 0.5) * 0.95 * ptr.energy;
        var my = 0.26 * Math.sin(mth * 0.8) + (ptr.sy - 0.5) * 0.95 * ptr.energy;
        var ml = Math.sqrt(mx * mx + my * my);
        if (ml > 0.82) { mx *= 0.82 / ml; my *= 0.82 / ml; }
        gl.uniform2f(progKaleido.u.uMob, mx, my);
        drawFSProgram(progKaleido);
      } },
    { id: "lorenz", zh: "吸引子", en: "lorenz", dur: 60,
      hint: "移动指针转动视角并扰动轨迹；亮点是 Poincaré 截面 z=27 — perturb the attractor",
      render: function (ctx) {
        if (!lorenz) return;
        bindTarget(ctx.target);
        drawHaze(ctx, 0);
        lorenz.render(ctx.t, ptr);
      } },
    { id: "koch", zh: "科赫雪花", en: "fractal", dur: 60,
      hint: "指针高度控制迭代层级，规则在 Koch / Dragon / Lévy 之间轮换 — grow the fractal",
      render: function (ctx) {
        if (!koch) return;
        bindTarget(ctx.target);
        drawHaze(ctx, 1);
        koch.render(ctx.t, ptr);
      } },
    { id: "galaxy", zh: "星系", en: "phyllotaxis", dur: 60,
      hint: "指针横向拖动 Coxeter 元，附近的根被点亮 — turn the group element",
      render: function (ctx) {
        if (!galaxy) return;
        bindTarget(ctx.target);
        drawHaze(ctx, 2);
        galaxy.render(ctx.t, ptr);
      } }
  ];

  /* ---------- 尺寸 ---------- */
  function resize() {
    if (gl.isContextLost()) return;
    var w = Math.max(1, Math.round(canvas.clientWidth * DPR));
    var h = Math.max(1, Math.round(canvas.clientHeight * DPR));
    var maxPixels = 2.4e6;
    var sc = Math.min(1, Math.sqrt(maxPixels / (w * h)));
    w = Math.round(w * sc);
    h = Math.round(h * sc);
    if (canvas.width !== w || canvas.height !== h || !sceneTarget) {
      canvas.width = w;
      canvas.height = h;
      freeTarget(sceneTarget); freeTarget(prevTarget);
      sceneTarget = makeTarget(w, h);
      prevTarget = makeTarget(w, h);
      bindTarget(prevTarget);
      gl.clearColor(0.02, 0.03, 0.05, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      bindTarget(null);
      if (reduced && hero.classList.contains("motion-ready")) drawStatic();
    }
  }
  window.addEventListener("resize", resize, { passive: true });
  resize();

  /* ---------- 指针 ----------
     绑在 window 上：指针压在标题、按钮上方时同样有效；坐标一律按画布矩形归一化 */
  var lastPX = null, lastPY = null;
  window.addEventListener("pointermove", function (e) {
    if (gl.isContextLost()) return;
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left) / rect.width;
    var y = 1.0 - (e.clientY - rect.top) / rect.height;
    var inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    ptr.inside = inside;
    if (!inside) { lastPX = null; return; }
    ptr.x = x; ptr.y = y;
    if (lastPX === null) { lastPX = x; lastPY = y; return; }
    var dx = x - lastPX, dy = y - lastPY;
    lastPX = x; lastPY = y;
    if (Math.abs(dx) + Math.abs(dy) < 0.0004) return;
    if (reduced || scenes[current].id !== "fluid") return;
    var c = dreamPal(0.15 + simTime * 0.09);
    /* 注入量按指针位移归一化：慢速划过不会堆叠，快速划过也不会断线 */
    var seg = Math.sqrt(dx * dx + dy * dy);
    fluid.splat(x, y, dx * 9, dy * 9, [c[0], c[1], c[2]], 0.0018, 0.0008, 0.20 * Math.min(1, seg / 0.012));
  }, { passive: true });
  window.addEventListener("pointerleave", function () { ptr.inside = false; lastPX = null; });
  document.addEventListener("mouseleave", function () { ptr.inside = false; lastPX = null; });

  /* 平滑跟随 + 悬停强度：让所有场景的响应都慢半拍、有呼吸感，不产生眩晕 */
  function updatePointer(dt) {
    var k = 1 - Math.exp(-dt * 3.0);
    var ox = ptr.sx, oy = ptr.sy;
    ptr.sx += (ptr.x - ptr.sx) * k;
    ptr.sy += (ptr.y - ptr.sy) * k;
    var inv = 1 / Math.max(dt, 1e-3);
    var vx = Math.max(-2.5, Math.min(2.5, (ptr.sx - ox) * inv));
    var vy = Math.max(-2.5, Math.min(2.5, (ptr.sy - oy) * inv));
    var kv = 1 - Math.exp(-dt * 6.0);
    ptr.vx += (vx - ptr.vx) * kv;
    ptr.vy += (vy - ptr.vy) * kv;
    var target = ptr.inside ? 1 : 0;
    var ke = target > ptr.energy ? 2.6 : 1.3;
    ptr.energy += (target - ptr.energy) * (1 - Math.exp(-dt * ke));
    if (ptr.energy < 0.001) ptr.energy = 0;
  }

  /* 悬停扰动：指针停着不动也会持续搅动，并晕开一圈缓慢变色的光 */
  function ambient(dt) {
    if (reduced || scenes[current].id !== "fluid" || !ptr.inside) return;
    var k = Math.min(1, dt * 60);
    var ang = simTime * 0.9;
    fluid.poke(ptr.x, ptr.y, Math.cos(ang) * 0.055 * k, Math.sin(ang) * 0.055 * k, simTime, k);
  }

  /* ---------- 画廊 UI ---------- */
  var dock = document.getElementById("sceneDock");
  var hintEl = document.getElementById("sceneHint");
  var pillEls = [];
  scenes.forEach(function (s, i) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "scene-pill" + (i === 0 ? " is-active" : "");
    b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
    b.setAttribute("aria-label", s.zh + " · " + s.en);
    b.innerHTML = '<span class="zh">' + s.zh + '</span><i class="en">' + s.en + '</i><span class="bar" aria-hidden="true"></span>';
    b.addEventListener("click", function () { goTo(i); });
    dock.appendChild(b);
    pillEls.push(b);
  });

  function setHint() {
    var h = scenes[current].hint;
    if (h) { hintEl.textContent = scenes[current].zh + " · " + h; hintEl.hidden = false; }
    else { hintEl.textContent = ""; hintEl.hidden = true; }
  }

  var fade = 1, FADE_DUR = 5.0, sceneElapsed = 0;

  function goTo(i) {
    if (i === current && fade >= 1) return;
    if (sceneTarget) {
      bindTarget(prevTarget);
      gl.useProgram(progCopy.p);
      bindTex(0, sceneTarget.tex);
      gl.uniform1i(progCopy.u.uSrc, 0);
      drawFSProgram(progCopy);
      bindTarget(null);
    }
    current = i;
    fade = 0;
    sceneElapsed = 0;
    pillEls.forEach(function (b, k) {
      b.classList.toggle("is-active", k === i);
      b.setAttribute("aria-pressed", k === i ? "true" : "false");
      if (k !== i) b.style.setProperty("--p", "0");
    });
    setHint();
    if (reduced) drawStatic();
  }

  function composite() {
    bindTarget(null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(progComposite.p);
    bindTex(0, sceneTarget.tex);
    bindTex(1, prevTarget.tex);
    gl.uniform1i(progComposite.u.uSceneTex, 0);
    gl.uniform1i(progComposite.u.uPrevTex, 1);
    gl.uniform2f(progComposite.u.uRes, canvas.width, canvas.height);
    gl.uniform1f(progComposite.u.uFade, fade);
    gl.uniform1f(progComposite.u.uTime, simTime * 0.1);
    var gq = gradAt(reduced ? 24 * 3 + 1 : simTime);
    gl.uniform3f(progComposite.u.uTop, gq.top[0], gq.top[1], gq.top[2]);
    gl.uniform3f(progComposite.u.uMid, gq.mid[0], gq.mid[1], gq.mid[2]);
    drawFSProgram(progComposite);
  }

  /* ---------- 主循环 ---------- */
  var running = true;
  var heroVisible = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      heroVisible = entries[0].isIntersecting;
    }, { threshold: 0.02 }).observe(hero);
  }

  var last = null;
  function frame(now) {
    if (gl.isContextLost()) return;
    var realDt = last === null ? 0 : Math.min(0.6, (now - last) / 1000);
    var dt = Math.min(0.05, realDt);
    last = now;
    running = heroVisible && !document.hidden;
    if (!running) { requestAnimationFrame(frame); return; }

    simTime += dt;

    /* 背景固定每 60 秒换一次场景，不因指针移动而暂停 */
    sceneElapsed += realDt;
    if (sceneElapsed > scenes[current].dur) {
      goTo((current + 1) % scenes.length);
    }
    if (fade < 1) fade = Math.min(1, fade + realDt / FADE_DUR);

    updatePointer(dt);
    COLOR_DRIFT = (simTime * 0.0055) % 1;
    ambient(dt);

    gl.disable(gl.BLEND);
    var ctx = { t: simTime, dt: dt, target: sceneTarget };
    scenes[current].render(ctx);
    composite();

    var p = clamp01(sceneElapsed / scenes[current].dur);
    pillEls[current].style.setProperty("--p", p.toFixed(4));

    requestAnimationFrame(frame);
  }

  function drawStatic() {
    gl.disable(gl.BLEND);
    var ctx = { t: 9.3, dt: 0, target: sceneTarget };
    scenes[current].render(ctx);
    fade = 1;
    composite();
  }

  fluid.warmup();
  setHint();
  drawStatic();
  if (!gl.isContextLost()) {
    hero.classList.add("motion-ready");
    if (!reduced) requestAnimationFrame(frame);
  }
})();
