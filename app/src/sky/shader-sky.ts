/* Vendored & optimized 23rd.dev Shader Sky volumetric cloud WebGL engine. */

export type ShaderSkyTheme = "auto" | "light" | "dark";

export interface ShaderSkyOptions {
  speed?: number;
  coverage?: number;
  intensity?: number;
  amount?: number;
  scale?: number;
  variation?: number;
  interactive?: boolean;
  lightning?: boolean;
  glass?: boolean;
  glassSize?: number;
  theme?: ShaderSkyTheme;
  colors?: readonly string[];
  paused?: boolean;
  onThemeChange?: (dark: boolean) => void;
  onFirstFrame?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface ShaderSkyController {
  setOptions(next: Partial<ShaderSkyOptions>): void;
  destroy(): void;
}

export const LIGHT_COLORS = ["#2478C8", "#8ECBF2", "#F7FBFF", "#C5D8EC"] as const;
export const DARK_COLORS = ["#9AA3AD", "#C8CED4", "#5C6570", "#3F4750"] as const;

export const LIGHT_FALLBACK = {
  backgroundColor: "#5BA3DC",
  backgroundImage: [
    "linear-gradient(180deg, #2478C8 0%, #5BA3DC 48%, #8ECBF2 100%)",
    "radial-gradient(28% 18% at 22% 68%, #F7FBFF 0%, transparent 70%)",
    "radial-gradient(24% 16% at 74% 42%, #F7FBFF 0%, transparent 68%)",
    "radial-gradient(20% 14% at 88% 76%, #C5D8EC 0%, transparent 70%)",
  ].join(", "),
};

export const DARK_FALLBACK = {
  backgroundColor: "#A8B0B8",
  backgroundImage: [
    "linear-gradient(180deg, #9AA3AD 0%, #B0B7BF 46%, #C8CED4 100%)",
    "radial-gradient(32% 22% at 24% 62%, #5C6570 0%, transparent 70%)",
    "radial-gradient(26% 18% at 76% 34%, #3F4750 0%, transparent 68%)",
    "radial-gradient(22% 16% at 58% 80%, #5C6570 0%, transparent 70%)",
  ].join(", "),
};

export function skyFallback(colors?: readonly string[], dark = false) {
  if (colors && colors.length > 0) {
    const c1 = colors[0] ?? LIGHT_COLORS[0];
    const c2 = colors[1] ?? LIGHT_COLORS[1];
    const c3 = colors[2] ?? LIGHT_COLORS[2];
    const c4 = colors[3] ?? LIGHT_COLORS[3];
    return {
      backgroundColor: c2,
      backgroundImage: [
        `linear-gradient(180deg, ${c1} 0%, ${c2} 100%)`,
        `radial-gradient(28% 18% at 22% 68%, ${c3} 0%, transparent 70%)`,
        `radial-gradient(24% 16% at 74% 42%, ${c3} 0%, transparent 68%)`,
        `radial-gradient(20% 14% at 88% 76%, ${c4} 0%, transparent 70%)`,
      ].join(", "),
    };
  }
  return dark ? DARK_FALLBACK : LIGHT_FALLBACK;
}

const VERT = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAG_BODY = `
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_speed;
uniform float u_coverage;
uniform float u_intensity;
uniform float u_amount;
uniform float u_scale;
uniform float u_variation;
uniform float u_glass;
uniform float u_glassSize;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;
uniform vec2 u_mouse;
uniform float u_flash;
uniform vec2 u_flashPos;
uniform sampler2D u_noise;

// Cloud slab, in world units above the viewer.
const float BASE = 1.0;
const float TOP = 1.9;
// Past this distance the layer is haze, not clouds.
const float FAR = 34.0;
// Horizon just inside the bottom edge, like a photo taken from a hill.
const float TILT = 0.46;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Value noise from a 256² random texture: one lookup per sample.
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return texture2D(u_noise, (i + f + 0.5) / 256.0).x;
}

// 3D value noise: the texture's green channel is red offset by (37, 239),
// so one lookup returns two neighbouring z slices.
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 uv = i.xy + vec2(37.0, 239.0) * i.z + f.xy;
  vec2 rg = texture2D(u_noise, (uv + 0.5) / 256.0).yx;
  return mix(rg.x, rg.y, f.z);
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Henyey-Greenstein, scaled so isotropic scattering is 1.
float phaseHG(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * mu, 1.5);
}

// Local coverage: a slow 2D weather map splits the sky into distinct
// clouds with clear gaps between them.
float coverageAt(vec2 xz) {
  float weather = noise2(xz * mix(0.14, 0.32, u_amount) + 13.7);
  float cov = mix(0.22, 0.72, u_coverage);
  return clamp(cov + (weather - 0.5) * mix(1.0, 0.55, u_amount), 0.0, 1.0);
}

// Cumulus density: 3D fbm shaped by a height profile (flat-ish base,
// billowing top), then cut back to the local coverage.
float density(vec3 q, float hf, float cov, float t, float fine) {
  float shape = smoothstep(0.0, 0.14, hf) * (1.0 - smoothstep(0.35, 1.0, hf));
  float n = noise3(q) * 0.52;
  n += noise3(q * 2.03 + 3.1) * 0.27;
  n += noise3(q * 4.07 + 7.7) * 0.14;
  n += fine * noise3(q * 8.3 + 1.9) * 0.1;
  n /= 0.93 + fine * 0.1;
  float d = n * shape;
  d = clamp((d - (1.0 - cov)) / max(cov, 0.05), 0.0, 1.0);
  if (fine > 0.5 && d > 0.0) {
    // Wispy erosion at the rims, rising slowly like convection.
    float e = noise3(q * 6.1 + vec3(0.0, -t * 0.6, 0.0));
    d = clamp(d - e * mix(0.08, 0.26, u_variation) * (1.0 - d), 0.0, 1.0);
  }
  return d;
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  float t = u_time * u_speed;
  float cell = max(u_glassSize, 2.0);

  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 glassLocal = fract(gl_FragCoord.xy / cell) - 0.5;
  if (u_glass > 0.5) {
    uv += glassLocal * 0.0032;
  }

  vec2 s = (uv - 0.5) * vec2(aspect, 1.0);
  s += (u_mouse - 0.5) * vec2(0.06, 0.03);
  vec3 dir = normalize(vec3(s.x, s.y + TILT, 1.0));
  vec3 sunDir = normalize(vec3(0.85, 0.95, 1.0));
  float mu = dot(dir, sunDir);

  // Storm palettes (cloud darker than the horizon) mute the sun.
  float storm = smoothstep(0.02, -0.12, luma(u_c3) - luma(u_c2));
  float sunAmt = 1.0 - storm * 0.75;
  vec3 sunTint = mix(vec3(1.0, 0.96, 0.88), u_c3, 0.3);

  // --- Sky ---------------------------------------------------------------
  // Below the horizon there is only haze.
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(u_c2, u_c1, pow(smoothstep(0.0, 0.85, up), 0.6));
  vec3 haze = mix(u_c2, vec3(1.0), 0.3 * luma(u_c2));
  sky = mix(sky, haze, exp(-up * 9.0) * 0.6);
  float glow = pow(max(mu, 0.0), 8.0) * 0.14 + pow(max(mu, 0.0), 120.0) * 0.3;
  sky += sunTint * glow * sunAmt;

  // --- Clouds ------------------------------------------------------------
  float freq = mix(2.2, 0.9, u_scale);
  // Wind carries the field sideways and toward the viewer.
  vec3 drift = vec3(t * 0.5, 0.0, t * 0.2);
  float sigma = mix(10.0, 26.0, u_intensity);
  vec3 sunLight = u_c3 * mix(1.12, 1.0, storm) * mix(vec3(1.0), sunTint, sunAmt * 0.5);
  float phase = mix(phaseHG(mu, -0.2), phaseHG(mu, 0.7), 0.12);

  vec3 L = vec3(0.0);
  float T = 1.0;
  float hitAt = 0.0;
  if (dir.y > 0.02) {
    float t0 = BASE / dir.y;
    if (t0 < FAR) {
      float t1 = min(TOP / dir.y, t0 + 5.0);
      float dt = (t1 - t0) / float(STEPS);
      // Jitter the start per pixel so the steps don't band.
      float tt = t0 + dt * hash(gl_FragCoord.xy);
      for (int i = 0; i < STEPS; i++) {
        vec3 p = dir * tt;
        vec3 q = p * freq + drift;
        float hf = (p.y - BASE) / (TOP - BASE);
        float cov = coverageAt(q.xz);
        float d = cov > 0.02 ? density(q, hf, cov, t, 1.0) : 0.0;
        if (d > 0.003) {
          if (hitAt == 0.0) hitAt = tt;
          // March toward the sun for self-shadowing.
          float od = 0.0;
          for (int j = 0; j < LIGHT_STEPS; j++) {
            vec3 lp = p + sunDir * (0.05 + float(j) * 0.12);
            float lh = (lp.y - BASE) / (TOP - BASE);
            od += density(lp * freq + drift, lh, cov, t, 0.0);
          }
          od *= 0.12 * sigma * 0.5;
          // Beer-Lambert with a softer tail standing in for multiple scattering.
          float beer = max(exp(-od), exp(-od * 0.25) * 0.6);
          float powder = 1.0 - exp(-d * 5.0);
          vec3 ambient = mix(u_c4 * mix(0.82, 0.62, storm), mix(u_c1, u_c3, 0.6), hf);
          vec3 lum = sunLight * beer * phase * mix(1.0, powder, 0.35) + ambient * 0.72;
          float dT = exp(-d * sigma * dt);
          L += T * (1.0 - dT) * lum;
          T *= dT;
          if (T < 0.02) break;
        }
        tt += dt;
      }
      // Aerial perspective: distant clouds melt into the horizon haze.
      float fog = 1.0 - exp(-max(hitAt, t0) * 0.05);
      L = mix(L, haze * (1.0 - T), fog * 0.85);
    }
  }

  vec3 col = sky * T + L;

  // Lightning, lit from inside the clouds it hits.
  if (u_flash > 0.0) {
    vec2 fp = vec2(u_flashPos.x * aspect, u_flashPos.y - 0.5);
    float bloom = exp(-dot(s - fp, s - fp) * 3.2);
    vec3 bolt = vec3(0.86, 0.9, 1.0);
    col += bolt * u_flash * (bloom * (1.0 - T) * 0.95 + 0.05);
  }

  if (u_glass > 0.5) {
    float pane = smoothstep(0.50, 0.22, length(glassLocal));
    col *= mix(0.93, 1.0, pane);
    vec2 hl = glassLocal - vec2(-0.16, 0.18);
    col += exp(-dot(hl, hl) * 55.0) * 0.035;
    col = mix(col, vec3(luma(col)), 0.04);
  }
  col += (hash(gl_FragCoord.xy + fract(u_time) * 91.0) - 0.5) * 0.008;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function buildFragmentShader(lowQuality: boolean): string {
  const steps = lowQuality ? 22 : 30;
  const lightSteps = lowQuality ? 2 : 3;
  return [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    `#define STEPS ${steps}`,
    `#define LIGHT_STEPS ${lightSteps}`,
    FRAG_BODY,
  ].join("\n");
}

const MAX_PIXELS_DESKTOP = 320_000;
const MAX_PIXELS_MOBILE = 140_000;
const NOISE_SIZE = 256;

function isDev(): boolean {
  return Boolean(import.meta.env?.DEV);
}

type RgbTuple = [number, number, number];

function hexToRgb(hex: string): RgbTuple {
  const h = hex.replace("#", "").trim();
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h.padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return [0.14, 0.47, 0.78];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function noiseTexels(): Uint8Array {
  const size = NOISE_SIZE;
  const data = new Uint8Array(size * size * 4);
  let seed = 573;
  const rand = () => {
    seed = (seed + 1831565813) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.floor(rand() * 256);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = ((y - 239) & (size - 1)) * size + ((x - 37) & (size - 1));
      const i = (y * size + x) * 4;
      data[i + 1] = data[from * 4];
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  return data;
}

export function isDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  if (root.classList.contains("dark")) return true;
  if (root.classList.contains("light")) return false;
  const dataTheme = root.getAttribute("data-theme");
  if (dataTheme === "dark") return true;
  if (dataTheme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveDark(theme: ShaderSkyTheme): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return isDarkTheme();
}

function compile(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    if (isDev()) {
      console.warn(
        "ShaderSky: shader failed to compile\n",
        gl.getShaderInfoLog(shader),
      );
    }
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createShaderSky(
  canvas: HTMLCanvasElement,
  initial: ShaderSkyOptions = {},
): ShaderSkyController | null {
  let options: ShaderSkyOptions = {
    speed: 0.1,
    coverage: 0.5,
    intensity: 0.9,
    amount: 0.5,
    scale: 0.4,
    variation: 0.7,
    interactive: false,
    lightning: false,
    glass: false,
    glassSize: 7,
    theme: "auto",
    ...initial,
  };

  const mobileMedia = window.matchMedia("(pointer: coarse), (max-width: 800px)");
  const lowQualityShader = mobileMedia.matches;

  const mouse = { x: 0.5, y: 0.5 };
  const targetMouse = { x: 0.5, y: 0.5 };
  let reduce = false;
  let dark = resolveDark(options.theme ?? "auto");
  options.onThemeChange?.(dark);

  /* low-power prevents waking discrete GPUs on dual-GPU laptops. */
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let program: WebGLProgram | null = null;
  let buf: WebGLBuffer | null = null;
  let noiseTex: WebGLTexture | null = null;

  let uResolution: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uSpeed: WebGLUniformLocation | null = null;
  let uCoverage: WebGLUniformLocation | null = null;
  let uIntensity: WebGLUniformLocation | null = null;
  let uAmount: WebGLUniformLocation | null = null;
  let uScale: WebGLUniformLocation | null = null;
  let uVariation: WebGLUniformLocation | null = null;
  let uGlass: WebGLUniformLocation | null = null;
  let uGlassSize: WebGLUniformLocation | null = null;
  let uC1: WebGLUniformLocation | null = null;
  let uC2: WebGLUniformLocation | null = null;
  let uC3: WebGLUniformLocation | null = null;
  let uC4: WebGLUniformLocation | null = null;
  let uMouse: WebGLUniformLocation | null = null;
  let uFlash: WebGLUniformLocation | null = null;
  let uFlashPos: WebGLUniformLocation | null = null;

  /* Cached static uniforms + parsed RGB palette so tick() only uploads uTime
     (plus uMouse/uFlash only when interactive/lightning are active). */
  let uniformsDirty = true;
  let cachedPalette: [RgbTuple, RgbTuple, RgbTuple, RgbTuple] = [
    hexToRgb(LIGHT_COLORS[0]),
    hexToRgb(LIGHT_COLORS[1]),
    hexToRgb(LIGHT_COLORS[2]),
    hexToRgb(LIGHT_COLORS[3]),
  ];

  const recomputePalette = () => {
    const src = options.colors ?? (dark ? DARK_COLORS : LIGHT_COLORS);
    cachedPalette = [
      hexToRgb(src[0 % src.length] ?? LIGHT_COLORS[0]),
      hexToRgb(src[1 % src.length] ?? LIGHT_COLORS[1]),
      hexToRgb(src[2 % src.length] ?? LIGHT_COLORS[2]),
      hexToRgb(src[3 % src.length] ?? LIGHT_COLORS[3]),
    ];
  };

  const initGl = () => {
    vs = compile(gl, gl.VERTEX_SHADER, VERT);
    fs = compile(gl, gl.FRAGMENT_SHADER, buildFragmentShader(lowQualityShader));
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return false;
    }
    program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (isDev()) {
        console.warn(
          "ShaderSky: program failed to link\n",
          gl.getProgramInfoLog(program),
        );
      }
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }
    gl.useProgram(program);
    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    noiseTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      NOISE_SIZE,
      NOISE_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      noiseTexels(),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.uniform1i(gl.getUniformLocation(program, "u_noise"), 0);

    uResolution = gl.getUniformLocation(program, "u_resolution");
    uTime = gl.getUniformLocation(program, "u_time");
    uSpeed = gl.getUniformLocation(program, "u_speed");
    uCoverage = gl.getUniformLocation(program, "u_coverage");
    uIntensity = gl.getUniformLocation(program, "u_intensity");
    uAmount = gl.getUniformLocation(program, "u_amount");
    uScale = gl.getUniformLocation(program, "u_scale");
    uVariation = gl.getUniformLocation(program, "u_variation");
    uGlass = gl.getUniformLocation(program, "u_glass");
    uGlassSize = gl.getUniformLocation(program, "u_glassSize");
    uC1 = gl.getUniformLocation(program, "u_c1");
    uC2 = gl.getUniformLocation(program, "u_c2");
    uC3 = gl.getUniformLocation(program, "u_c3");
    uC4 = gl.getUniformLocation(program, "u_c4");
    uMouse = gl.getUniformLocation(program, "u_mouse");
    uFlash = gl.getUniformLocation(program, "u_flash");
    uFlashPos = gl.getUniformLocation(program, "u_flashPos");
    uniformsDirty = true;
    return true;
  };

  if (!initGl()) return null;
  recomputePalette();

  let raf = 0;
  let destroyed = false;
  let lost = false;
  let onScreen = true;
  let transitionPaused = false;
  let hasDrawnFirstFrame = false;
  let restoredPendingCallback = false;
  let forceDraw = true;
  let last = 0;
  let clock = 0;

  const strike = { at: 0, next: 0, x: 0, y: 0 };
  const pulse = (s: number) => (s < 0 ? 0 : Math.exp(-s * 14));
  const flashAt = (now: number) => {
    if (!options.lightning || reduce) {
      strike.next = 0;
      return 0;
    }
    if (strike.next === 0) strike.next = now + 1500 + Math.random() * 2500;
    if (now >= strike.next) {
      strike.at = now;
      strike.next = now + 4e3 + Math.random() * 6e3;
      strike.x = (Math.random() - 0.5) * 0.9;
      strike.y = 0.55 + Math.random() * 0.35;
    }
    if (strike.at === 0) return 0;
    const s = (now - strike.at) / 1e3;
    return Math.min(1, pulse(s) + 0.65 * pulse(s - 0.16));
  };

  const shown = () =>
    onScreen && document.visibilityState !== "hidden" && !transitionPaused;
  const moving = () => shown() && !reduce && !options.paused;

  let pixelScale = 1;
  /* Adaptive quality enabled on ALL devices: if sustained draw intervals blow
     the frame budget on a weak GPU, shrink the backing store smoothly via
     bilinear upscaling instead of stalling animations or scrolling. */
  let adaptiveScale = 1;
  let frameEma: number | null = null;
  let lastDrawAt: number | null = null;
  let drawsSinceAdapt = 0;

  const haltRaf = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    lastDrawAt = null;
  };

  const uploadStaticUniforms = () => {
    const glassPx = Math.max(2, options.glassSize ?? 7) * pixelScale;
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.uniform1f(
      uSpeed,
      reduce || options.paused || transitionPaused ? 0 : (options.speed ?? 0.1),
    );
    gl.uniform1f(uCoverage, Math.min(1, Math.max(0, options.coverage ?? 0.5)));
    gl.uniform1f(uIntensity, Math.min(1, Math.max(0, options.intensity ?? 0.9)));
    gl.uniform1f(uAmount, Math.min(1, Math.max(0, options.amount ?? 0.5)));
    gl.uniform1f(uScale, Math.min(1, Math.max(0, options.scale ?? 0.4)));
    gl.uniform1f(uVariation, Math.min(1, Math.max(0, options.variation ?? 0.7)));
    gl.uniform1f(uGlass, options.glass ? 1 : 0);
    gl.uniform1f(uGlassSize, glassPx);
    gl.uniform3f(uC1, cachedPalette[0][0], cachedPalette[0][1], cachedPalette[0][2]);
    gl.uniform3f(uC2, cachedPalette[1][0], cachedPalette[1][1], cachedPalette[1][2]);
    gl.uniform3f(uC3, cachedPalette[2][0], cachedPalette[2][1], cachedPalette[2][2]);
    gl.uniform3f(uC4, cachedPalette[3][0], cachedPalette[3][1], cachedPalette[3][2]);
    if (!options.interactive) {
      gl.uniform2f(uMouse, 0.5, 0.5);
    }
    if (!options.lightning) {
      gl.uniform1f(uFlash, 0);
      gl.uniform2f(uFlashPos, 0, 0);
    }
  };

  function wake(force = false) {
    if (destroyed || lost || !shown()) return;
    if (force || !hasDrawnFirstFrame) forceDraw = true;
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  const resize = () => {
    const parent = canvas.parentElement;
    if (!parent) return false;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w <= 0 || h <= 0) return false;
    const isMobile = mobileMedia.matches;
    const maxPixels = isMobile ? MAX_PIXELS_MOBILE : MAX_PIXELS_DESKTOP;
    const baseDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 0.75 : 1.5);
    pixelScale =
      Math.min(baseDpr, Math.sqrt(maxPixels / (w * h))) * adaptiveScale;
    const width = Math.max(1, Math.floor(w * pixelScale));
    const height = Math.max(1, Math.floor(h * pixelScale));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (width === canvas.width && height === canvas.height) {
      wake();
      return false;
    }
    canvas.width = width;
    canvas.height = height;
    if (!lost) gl.viewport(0, 0, canvas.width, canvas.height);
    uniformsDirty = true;
    wake(true);
    return true;
  };

  const onMobileChange = () => {
    adaptiveScale = 1;
    frameEma = null;
    lastDrawAt = null;
    drawsSinceAdapt = 0;
    resize();
  };
  mobileMedia.addEventListener("change", onMobileChange);

  const mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const onReduce = () => {
    reduce = mqReduce.matches;
    uniformsDirty = true;
    if (reduce) {
      haltRaf();
      if (shown()) wake(true);
    } else {
      wake(true);
    }
  };
  mqReduce.addEventListener("change", onReduce);

  /* Theme watchers: ONLY attach when options.theme === "auto". */
  let mo: MutationObserver | null = null;
  let mqDark: MediaQueryList | null = null;
  const syncTheme = () => {
    const next = resolveDark(options.theme ?? "auto");
    if (next === dark) return;
    dark = next;
    recomputePalette();
    uniformsDirty = true;
    options.onThemeChange?.(dark);
    wake(true);
  };
  const syncThemeWatchers = () => {
    const needAuto = (options.theme ?? "auto") === "auto";
    if (needAuto && !mo) {
      mo = new MutationObserver(syncTheme);
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme", "style"],
      });
      mqDark = window.matchMedia("(prefers-color-scheme: dark)");
      mqDark.addEventListener("change", syncTheme);
    } else if (!needAuto && mo) {
      mo.disconnect();
      mo = null;
      mqDark?.removeEventListener("change", syncTheme);
      mqDark = null;
    }
  };
  syncThemeWatchers();

  /* Interactive pointer listener: ONLY attach when options.interactive === true. */
  let pointerAttached = false;
  const onMove = (e: PointerEvent) => {
    if (!options.interactive) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    targetMouse.x = (e.clientX - rect.left) / rect.width;
    targetMouse.y = 1 - (e.clientY - rect.top) / rect.height;
    if (shown()) wake();
  };
  const syncPointerListener = () => {
    const needPointer = Boolean(options.interactive);
    if (needPointer && !pointerAttached) {
      window.addEventListener("pointermove", onMove, { passive: true });
      pointerAttached = true;
    } else if (!needPointer && pointerAttached) {
      window.removeEventListener("pointermove", onMove);
      pointerAttached = false;
    }
  };
  syncPointerListener();

  /* Pause WebGL during full-screen route transitions so animations get 100% GPU headroom. */
  const onTransitionStart = () => {
    transitionPaused = true;
    haltRaf();
  };
  const onTransitionEnd = () => {
    transitionPaused = false;
    uniformsDirty = true;
    wake();
  };
  window.addEventListener("vt:start", onTransitionStart);
  window.addEventListener("vt:end", onTransitionEnd);

  const tick = (now: number) => {
    raf = 0;
    if (destroyed || lost || !shown()) return;

    /* Cap FPS on ALL devices: 30fps mobile/coarse, 36fps desktop.
       Subtract 4ms headroom so 60Hz displays never oscillate 30 -> 20fps. */
    const targetFps = mobileMedia.matches ? 30 : 36;
    const frameBudget = 1000 / targetFps;
    if (!forceDraw && moving() && now - last < frameBudget - 4) {
      raf = requestAnimationFrame(tick);
      return;
    }
    forceDraw = false;

    const dt = Math.min(0.25, Math.max(0, (now - last) / 1e3));
    last = now;
    const live = moving();
    if (live) clock += dt;

    if (uniformsDirty) {
      uploadStaticUniforms();
      uniformsDirty = false;
    }

    gl.uniform1f(uTime, clock);

    let easing = false;
    if (options.interactive) {
      mouse.x += (targetMouse.x - mouse.x) * 0.03;
      mouse.y += (targetMouse.y - mouse.y) * 0.03;
      easing =
        Math.abs(targetMouse.x - mouse.x) + Math.abs(targetMouse.y - mouse.y) >
        1e-3;
      gl.uniform2f(uMouse, mouse.x, mouse.y);
    }

    if (options.lightning) {
      gl.uniform1f(uFlash, flashAt(clock * 1e3));
      gl.uniform2f(uFlashPos, strike.x, strike.y);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (!hasDrawnFirstFrame) {
      hasDrawnFirstFrame = true;
      if (restoredPendingCallback) {
        restoredPendingCallback = false;
        options.onContextRestored?.();
      } else {
        options.onFirstFrame?.();
      }
    }

    /* Adaptive resolution scaling across ALL devices: measure actual intervals
       between draws (ignoring tab/offscreen gaps > 500ms). React quickly after
       10 slow frames so weak GPUs smoothly downscale without stutter. */
    const nowDraw = performance.now();
    if (lastDrawAt !== null) {
      const interval = nowDraw - lastDrawAt;
      if (interval < 500) {
        frameEma =
          frameEma === null ? interval : frameEma * 0.8 + interval * 0.2;
      }
    }
    lastDrawAt = nowDraw;
    drawsSinceAdapt++;
    const adaptWindow = 10;
    const adaptThreshold = mobileMedia.matches ? 55 : 52;
    if (
      drawsSinceAdapt >= adaptWindow &&
      frameEma !== null &&
      frameEma > adaptThreshold &&
      adaptiveScale > 0.45
    ) {
      adaptiveScale = Math.max(0.45, adaptiveScale * 0.75);
      frameEma = null;
      drawsSinceAdapt = 0;
      resize();
    } else if (drawsSinceAdapt >= adaptWindow) {
      drawsSinceAdapt = 0;
    }

    if (live || (easing && shown() && !options.paused)) {
      raf = requestAnimationFrame(tick);
    }
  };

  const redraw = () => {
    if (destroyed || lost || !shown()) return;
    haltRaf();
    forceDraw = true;
    last = performance.now();
    tick(last);
  };

  resize();
  const ro = new ResizeObserver(() => {
    if (resize()) redraw();
  });
  if (canvas.parentElement) ro.observe(canvas.parentElement);

  reduce = mqReduce.matches;
  uniformsDirty = true;

  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    if (!onScreen) {
      haltRaf();
      return;
    }
    wake();
  });
  io.observe(canvas);

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      haltRaf();
      return;
    }
    wake();
  };
  document.addEventListener("visibilitychange", onVisibility);

  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    haltRaf();
    options.onContextLost?.();
  };
  const onRestored = () => {
    if (destroyed || !initGl()) return;
    lost = false;
    hasDrawnFirstFrame = false;
    restoredPendingCallback = true;
    gl.viewport(0, 0, canvas.width, canvas.height);
    wake(true);
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  wake(true);

  return {
    setOptions(next) {
      const prevTheme = options.theme;
      const prevColors = options.colors;
      options = { ...options, ...next };
      if (options.theme !== prevTheme) {
        syncThemeWatchers();
        dark = resolveDark(options.theme ?? "auto");
        options.onThemeChange?.(dark);
      }
      if (options.colors !== prevColors || options.theme !== prevTheme) {
        recomputePalette();
      }
      syncPointerListener();
      uniformsDirty = true;
      if (options.paused) {
        haltRaf();
        if (shown()) wake(true);
      } else {
        wake(true);
      }
    },
    destroy() {
      destroyed = true;
      haltRaf();
      ro.disconnect();
      io.disconnect();
      mo?.disconnect();
      mqDark?.removeEventListener("change", syncTheme);
      document.removeEventListener("visibilitychange", onVisibility);
      mqReduce.removeEventListener("change", onReduce);
      mobileMedia.removeEventListener("change", onMobileChange);
      if (pointerAttached) window.removeEventListener("pointermove", onMove);
      window.removeEventListener("vt:start", onTransitionStart);
      window.removeEventListener("vt:end", onTransitionEnd);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
      gl.deleteTexture(noiseTex);
      const lose = gl.getExtension("WEBGL_lose_context");
      queueMicrotask(() => {
        if (!canvas.isConnected && !gl.isContextLost()) lose?.loseContext();
      });
    },
  };
}
