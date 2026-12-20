import { useEffect, useRef, useState } from "react";
import { createShaderSky, type ShaderSkyController } from "./shader-sky";

type Props = {
  /** When true the clouds freeze (speed 0); CSS loops are paused by the parent too. */
  paused?: boolean;
  className?: string;
};

/**
 * Dawn-sky WebGL canvas (23rd.dev Shader Sky engine).
 * Smoothly fades in over the parent CSS sky gradient right after the first
 * WebGL frame draws, self-pauses off-screen / during route transitions / in
 * hidden tabs, and holds a still frame under prefers-reduced-motion.
 */
export default function ShaderSkyCanvas({ paused = false, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyRef = useRef<ShaderSkyController | null>(null);
  const pausedRef = useRef(paused);
  const [ready, setReady] = useState(false);

  useEffect(() => {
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
    };
  }, []);

  useEffect(() => {
    pausedRef.current = paused;
    skyRef.current?.setOptions({ paused });
  }, [paused]);

  const baseClass = className ? `sky-canvas ${className}` : "sky-canvas";

  return (
    <canvas
      ref={canvasRef}
      className={ready ? `${baseClass} is-ready` : baseClass}
      aria-hidden="true"
    />
  );
}
