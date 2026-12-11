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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let sky: ReturnType<typeof createShaderSky> = null;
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
    return () => {
      sky?.destroy?.();
      skyRef.current = null;
    };
  }, []);

  useEffect(() => {
    /* Freeze the engine clock while paused: speed 0 alone still let
       the time-based grain shimmer, a paused option halts the clock
       and frame scheduling entirely (one redraw, then still). */
    skyRef.current?.setOptions?.({ paused });
  }, [paused]);

  return <canvas ref={canvasRef} className={className ?? "sky-canvas"} aria-hidden="true" />;
}
