import { useEffect, useRef } from "react";
// @ts-ignore - vendored engine, types stripped at build copy time
import { createShaderSky } from "./shader-sky";

type Props = {
  /** When true the clouds freeze (speed 0); CSS loops are paused by the parent too. */
  paused?: boolean;
  className?: string;
};

/**
 * Dawn-sky WebGL canvas (23rd.dev Shader Sky engine).
 * Custom warm palette: dusty-blue zenith -> peach horizon, warm clouds.
 * The engine self-pauses off-screen / in hidden tabs and holds a still
 * frame under prefers-reduced-motion.
 */
export default function ShaderSkyCanvas({ paused = false, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyRef = useRef<{ setOptions?: (o: Record<string, unknown>) => void; destroy?: () => void } | null>(null);

  const pausedRef = useRef(paused);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let sky: ReturnType<typeof createShaderSky> = null;
    let cancelled = false;
    /* Defer engine creation (shader compile + first frames) until the
       browser is idle so it never blocks first paint or the first tap.
       The parent's CSS gradient stands in until the sky starts. */
    const start = () => {
      if (cancelled) return;
      try {
        sky = createShaderSky(canvas, {
          theme: "light", // engine's sunny default palette: blue sky, white clouds
          speed: 0.12,
          coverage: 0.52,
          intensity: 0.92,
          amount: 0.5,
          scale: 0.42,
          variation: 0.75,
          interactive: false,
        });
      } catch {
        sky = null; // CSS gradient fallback on the parent stays visible
      }
      skyRef.current = sky;
      sky?.setOptions?.({ paused: pausedRef.current });
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (ric) {
      idleId = ric.call(window, start, { timeout: 1500 });
    } else {
      timer = setTimeout(start, 600);
    }
    return () => {
      cancelled = true;
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idleId !== undefined && cic) cic.call(window, idleId);
      if (timer !== undefined) clearTimeout(timer);
      sky?.destroy?.();
      skyRef.current = null;
    };
  }, []);

  useEffect(() => {
    /* Freeze the engine clock while paused: speed 0 alone still let
       the time-based grain shimmer, a paused option halts the clock
       and frame scheduling entirely (one redraw, then still). */
    pausedRef.current = paused;
    skyRef.current?.setOptions?.({ paused });
  }, [paused]);

  return <canvas ref={canvasRef} className={className ?? "sky-canvas"} aria-hidden="true" />;
}
