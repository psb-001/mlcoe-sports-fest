import { useEffect, useRef, useState } from "react";
import { createShaderSky, type ShaderSkyController } from "./shader-sky";

type NavigatorWithHints = Navigator & {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
};

function shouldSkipWebGL(): boolean {
  if (typeof window === "undefined") return true;
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  ) {
    return true;
  }
  const nav = navigator as NavigatorWithHints;
  if (nav.connection?.saveData === true) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) return true;
  if (
    typeof nav.hardwareConcurrency === "number" &&
    nav.hardwareConcurrency <= 4
  ) {
    return true;
  }
  return false;
}

type Props = {
  /** When true the clouds freeze (speed 0); CSS loops are paused by the parent too. */
  paused?: boolean;
  /** When true, skips WebGL completely and leaves the parent CSS sky gradient visible. */
  disabled?: boolean;
  className?: string;
};

/**
 * Dawn-sky WebGL canvas (23rd.dev Shader Sky engine).
 * Smoothly fades in over the parent CSS sky gradient right after the first
 * WebGL frame draws, skips WebGL entirely on touch/low-spec/save-data devices,
 * gracefully reveals the CSS fallback if WebGL context is lost, self-pauses
 * off-screen / during route transitions / in hidden tabs, and holds a still
 * frame under prefers-reduced-motion.
 */
export default function ShaderSkyCanvas({
  paused = false,
  disabled = false,
  className,
}: Props) {
  const [deviceSkipsWebGL] = useState(shouldSkipWebGL);
  const skip = disabled || deviceSkipsWebGL;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyRef = useRef<ShaderSkyController | null>(null);
  const pausedRef = useRef(paused);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (skip) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    let sky: ShaderSkyController | null = null;
    let cancelled = false;

    /* Defer engine creation gently so first paint and LCP settle first;
       the parent's CSS sky gradient stands in seamlessly until WebGL fades in. */
    const start = () => {
      if (cancelled) return;
      try {
        sky = createShaderSky(canvas, {
          theme: "light", // sunny blue sky, white clouds (zero MutationObserver overhead)
          speed: 0.12,
          coverage: 0.52,
          intensity: 0.92,
          amount: 0.5,
          scale: 0.42,
          variation: 0.75,
          interactive: false,
          paused: pausedRef.current,
          onFirstFrame: () => {
            if (!cancelled) setReady(true);
          },
          onContextLost: () => {
            if (!cancelled) setReady(false);
          },
          onContextRestored: () => {
            if (!cancelled) setReady(true);
          },
        });
      } catch {
        sky = null; // CSS gradient fallback on the parent stays visible
      }
      skyRef.current = sky;
    };

    const ric = (
      window as unknown as {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number },
        ) => number;
      }
    ).requestIdleCallback;
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (ric) {
      idleId = ric.call(window, start, { timeout: 600 });
    } else {
      timer = setTimeout(start, 220);
    }

    return () => {
      cancelled = true;
      const cic = (
        window as unknown as { cancelIdleCallback?: (id: number) => void }
      ).cancelIdleCallback;
      if (idleId !== undefined && cic) cic.call(window, idleId);
      if (timer !== undefined) clearTimeout(timer);
      sky?.destroy();
      skyRef.current = null;
      setReady(false);
    };
  }, [skip]);

  useEffect(() => {
    pausedRef.current = paused;
    skyRef.current?.setOptions({ paused });
  }, [paused]);

  if (skip) return null;

  const baseClass = className ? `sky-canvas ${className}` : "sky-canvas";

  return (
    <canvas
      ref={canvasRef}
      className={ready ? `${baseClass} is-ready` : baseClass}
      aria-hidden="true"
    />
  );
}
