// MLCI Sports Fest hero — Shader Sky init, starfield, pointer parallax, motion pause.
// Sky behaviour (reduced-motion still frame, hidden-tab pause, context loss) is
// handled by the adapted 23rd.dev Shader Sky engine in shader-sky.js.
import { createShaderSky } from "./shader-sky.js";

const hero = document.querySelector(".hero");
const toggle = document.getElementById("motionToggle");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = window.matchMedia("(pointer: fine)");

/* ---------- Shader sky (light theme, locked) ---------- */
const canvas = document.getElementById("sky");
let sky = null;
try {
  sky = createShaderSky(canvas, {
    theme: "light",
    speed: 0.12,
    coverage: 0.52,
    intensity: 0.92,
    amount: 0.5,
    scale: 0.42,
    variation: 0.75,
    interactive: false,
  });
} catch {
  sky = null; // hero CSS gradient fallback stays visible
}

/* ---------- Starfield (deterministic positions) ---------- */
const field = document.getElementById("starfield");
if (field) {
  let seed = 0x4d4c49;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 30; i++) {
    const s = document.createElement("span");
    s.className = "star-dot" + (i % 4 === 0 ? " is-yellow" : "");
    const size = 6 + rand() * 14;
    s.style.width = `${size}px`;
    s.style.height = `${size}px`;
    s.style.left = `${rand() * 98}%`;
    s.style.top = `${rand() * 72}%`;
    s.style.setProperty("--d", `${(-rand() * 3.4).toFixed(2)}s`);
    frag.appendChild(s);
  }
  field.appendChild(frag);
}

/* ---------- Pointer parallax (fine pointers, motion allowed) ---------- */
let parallaxOn = finePointer.matches && !reduceMotion.matches;
function applySkyOptions(paused) {
  sky?.setOptions?.({ speed: paused ? 0 : 0.12 });
}
function setPaused(paused) {
  document.documentElement.classList.toggle("motion-paused", paused);
  toggle.querySelector(".motion-icon").textContent = paused ? "\u25B6" : "\u275A\u275A";
  document.getElementById("motionToggleLabel").textContent = paused ? "Play motion" : "Pause motion";
  applySkyOptions(paused);
  if (paused && hero) hero.style.setProperty("--mx", 0), hero.style.setProperty("--my", 0);
}

// Reduced-motion users start static (opt-in via the toggle), per motion guidance.
let paused = reduceMotion.matches;
setPaused(paused);

toggle.addEventListener("click", () => {
  paused = !paused;
  setPaused(paused);
});

reduceMotion.addEventListener?.("change", (e) => {
  paused = e.matches;
  setPaused(paused);
});

if (finePointer.matches && hero) {
  hero.addEventListener("pointermove", (e) => {
    if (paused || reduceMotion.matches) return;
    const r = hero.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    hero.style.setProperty("--mx", x.toFixed(3));
    hero.style.setProperty("--my", y.toFixed(3));
  });
}
