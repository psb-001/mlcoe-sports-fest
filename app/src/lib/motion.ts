import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/* Register ScrollTrigger once for the entire application. */
gsap.registerPlugin(ScrollTrigger);

export { gsap, ScrollTrigger };

/**
 * Returns true when the user prefers reduced motion.
 * SSR-safe: returns false when `window.matchMedia` is unavailable.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type CachedPointerTiltOptions = {
  /** Skip pointer updates while paused (e.g. LandingPage "Pause motion" toggle). */
  isPaused?: () => boolean;
  /** Toggle `.is-tilting` on `pointerenter`/`pointerleave` (default: true). */
  addTiltingClass?: boolean;
};

/* Shared window invalidation listeners so binding 8+ tilted cards attaches
   only ONE passive scroll listener and ONE passive resize listener globally. */
const invalidators = new Set<() => void>();

function markAllDirty() {
  invalidators.forEach((fn) => fn());
}

function subscribeInvalidation(fn: () => void): () => void {
  if (invalidators.size === 0 && typeof window !== "undefined") {
    window.addEventListener("scroll", markAllDirty, { passive: true });
    window.addEventListener("resize", markAllDirty, { passive: true });
  }
  invalidators.add(fn);
  return () => {
    invalidators.delete(fn);
    if (invalidators.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("scroll", markAllDirty);
      window.removeEventListener("resize", markAllDirty);
    }
  };
}

/**
 * High-frequency pointer tilt / parallax helper with zero forced reflows:
 * - Ignores touch pointers via `e.pointerType !== "touch"` (no per-event matchMedia).
 * - Caches `el.getBoundingClientRect()` on `pointerenter` and invalidates lazily on
 *   `ResizeObserver` / `scroll` / `resize` (never measuring on every `pointermove`).
 * - Coalesces pointer moves into a single `requestAnimationFrame` slot.
 * - Adds `.is-tilting` on `pointerenter` and removes it on `pointerleave` so CSS
 *   spring return transitions do not fight 60/120Hz pointer tracking.
 *
 * `nx` and `ny` are normalized centered coordinates in `[-0.5, 0.5]`.
 */
export function bindCachedPointerTilt(
  el: HTMLElement,
  onUpdate: (nx: number, ny: number) => void,
  onLeave: () => void,
  options?: CachedPointerTiltOptions,
): () => void {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: none), (pointer: coarse)").matches
  ) {
    return () => {};
  }

  const addTiltingClass = options?.addTiltingClass ?? true;
  const isPaused = options?.isPaused;

  let rect: DOMRect | null = null;
  let dirty = true;
  let active = false;
  let rafId = 0;
  let lastX = 0;
  let lastY = 0;

  const invalidate = () => {
    dirty = true;
  };

  const unsubscribeGlobal = subscribeInvalidation(invalidate);
  const ro =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(invalidate)
      : null;
  ro?.observe(el);

  const flush = () => {
    rafId = 0;
    if (!active || isPaused?.()) return;
    if (dirty || !rect) {
      rect = el.getBoundingClientRect();
      dirty = false;
    }
    if (rect.width <= 0 || rect.height <= 0) return;
    const rawX = (lastX - rect.left) / rect.width - 0.5;
    const rawY = (lastY - rect.top) / rect.height - 0.5;
    const nx = Math.max(-0.5, Math.min(0.5, rawX));
    const ny = Math.max(-0.5, Math.min(0.5, rawY));
    onUpdate(nx, ny);
  };

  const onEnter = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    if (isPaused?.()) return;
    active = true;
    /* Read before write to avoid forced synchronous layout. */
    rect = el.getBoundingClientRect();
    dirty = false;
    if (addTiltingClass) el.classList.add("is-tilting");
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    if (isPaused?.()) return;
    if (!active) {
      active = true;
      dirty = true;
      if (addTiltingClass) el.classList.add("is-tilting");
    }
    lastX = e.clientX;
    lastY = e.clientY;
    if (!rafId) {
      rafId = requestAnimationFrame(flush);
    }
  };

  const handleLeave = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    active = false;
    rect = null;
    dirty = true;
    if (addTiltingClass) el.classList.remove("is-tilting");
    onLeave();
  };

  el.addEventListener("pointerenter", onEnter, { passive: true });
  el.addEventListener("pointermove", onMove, { passive: true });
  el.addEventListener("pointerleave", handleLeave, { passive: true });
  el.addEventListener("pointercancel", handleLeave, { passive: true });

  return () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    el.removeEventListener("pointerenter", onEnter);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerleave", handleLeave);
    el.removeEventListener("pointercancel", handleLeave);
    if (addTiltingClass) el.classList.remove("is-tilting");
    ro?.disconnect();
    unsubscribeGlobal();
  };
}
