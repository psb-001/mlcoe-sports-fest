import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { gsap, prefersReducedMotion } from "../lib/motion";
import { useLenis } from "../lib/SmoothScrollProvider";
import "./VolunteerTransition.css";

/* Cinematic route transition for the Volunteers page.
   Clicking any Volunteers link sweeps five skewed colour panels across the
   screen using GPU-composited scaleX, slams a giant VOLUNTEERS sticker in
   with a star burst, swaps the route underneath the cover (waiting briefly
   if the lazy chunk is still arriving), then peels the panels away to reveal
   the new page mid-entrance. */
export const VOLUNTEER_REVEAL_KEY = "vt-volunteers-at";
const REVEAL_DELAY_MS = 1500;
const MAX_PREFETCH_HOLD_MS = 400;

const DEFAULT_WORD = "Volunteers";
const DEFAULT_SUB = "the crew assembles…";

let playing = false;
let safetyResetTimer: number | undefined;
let volunteersPrefetch: Promise<unknown> | null = null;

const SAFETY_RESET_MS = 4500;

function clearSafetyReset() {
  if (safetyResetTimer !== undefined) {
    window.clearTimeout(safetyResetTimer);
    safetyResetTimer = undefined;
  }
}

function armSafetyReset() {
  clearSafetyReset();
  safetyResetTimer = window.setTimeout(() => {
    playing = false;
    safetyResetTimer = undefined;
  }, SAFETY_RESET_MS);
}

function prefetchVolunteers(): Promise<unknown> {
  if (!volunteersPrefetch) {
    volunteersPrefetch = import("../pages/Volunteers").catch(() => {
      volunteersPrefetch = null;
    });
  }
  return volunteersPrefetch;
}

/* Panel colours, left -> right through the wipe — design tokens only. */
const PANEL_COLORS = [
  "var(--ink)",
  "var(--flame)",
  "var(--canary)",
  "var(--sky-zenith)",
  "var(--paper)",
];
const STAR_COLORS = [
  "var(--canary)",
  "var(--flame)",
  "var(--paper)",
  "var(--sky-mid)",
];

/* Deterministic star-burst vectors so every run bursts identically. */
const STAR_VECTORS = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.35;
  const dist = 130 + ((i * 67) % 240);
  return {
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist * 0.72,
    r: ((i * 97) % 260) - 130,
  };
});

type PlayDetail = {
  navigate: () => void;
  word?: string;
  sub?: string;
  prefetch?: Promise<unknown>;
};

/** Start the wipe, then run `navigate` while the screen is fully covered.
    Returns false when the caller should fall back to a plain navigation.
    `options.word/sub` swap the slam sticker text for sub-routes. */
export function playVolunteerTransition(
  navigate: () => void,
  options?: { word?: string; sub?: string },
): boolean {
  if (playing) return true;
  const prefetch = prefetchVolunteers();
  if (prefersReducedMotion()) return false;
  playing = true;
  armSafetyReset();
  try {
    sessionStorage.setItem(
      VOLUNTEER_REVEAL_KEY,
      String(Date.now() + REVEAL_DELAY_MS),
    );
  } catch {
    /* private mode — the page entrance simply plays on mount */
  }
  window.dispatchEvent(
    new CustomEvent<PlayDetail>("vt:play", {
      detail: { navigate, prefetch, ...options },
    }),
  );
  return true;
}

type VolunteerLinkProps = Omit<ComponentProps<typeof Link>, "to">;

/** A /volunteers link that prefetches the route on hover/focus and opens
    with the GPU-composited full-screen transition. Modified clicks (new
    tab/window) and reduced-motion users keep native, instant behaviour. */
export function VolunteerLink({
  onClick,
  onPointerEnter,
  onFocus,
  children,
  ...rest
}: VolunteerLinkProps) {
  const navigate = useNavigate();

  const handlePointerEnter = (event: PointerEvent<HTMLAnchorElement>) => {
    onPointerEnter?.(event);
    void prefetchVolunteers();
  };

  const handleFocus = (event: FocusEvent<HTMLAnchorElement>) => {
    onFocus?.(event);
    void prefetchVolunteers();
  };

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    if (prefersReducedMotion()) return;
    event.preventDefault();
    playVolunteerTransition(() => navigate("/volunteers"));
  };

  return (
    <Link
      to="/volunteers"
      onPointerEnter={handlePointerEnter}
      onFocus={handleFocus}
      onClick={handleClick}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function VolunteerTransitionOverlay() {
  const rootRef = useRef<HTMLDivElement>(null);

  const lenis = useLenis();
  const lenisRef = useRef(lenis);
  useEffect(() => {
    lenisRef.current = lenis;
  }, [lenis]);

  const [copy, setCopy] = useState({ word: DEFAULT_WORD, sub: DEFAULT_SUB });

  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    let activeTimeline: gsap.core.Timeline | null = null;
    let holdTimer: number | undefined;
    let currentRunId = 0;
    let activeRun = false;

    const finish = () => {
      if (holdTimer !== undefined) {
        window.clearTimeout(holdTimer);
        holdTimer = undefined;
      }
      clearSafetyReset();
      rootEl.classList.remove("is-playing");
      rootEl.style.visibility = "hidden";
      rootEl.style.pointerEvents = "none";
      activeTimeline = null;
      playing = false;
      if (activeRun) {
        activeRun = false;
        lenisRef.current?.start();
        window.dispatchEvent(new CustomEvent("vt:end"));
      }
    };

    const play = ({ navigate, word: wordText, sub: subText, prefetch }: PlayDetail) => {
      try {
        const panels = gsap.utils.toArray<HTMLElement>(".vt-panel", rootEl);
        const word = rootEl.querySelector<HTMLElement>(".vt-word");
        const sub = rootEl.querySelector<HTMLElement>(".vt-sub");
        const stars = gsap.utils.toArray<HTMLElement>(".vt-star", rootEl);
        if (!panels.length || !word || !sub) {
          clearSafetyReset();
          playing = false;
          navigate();
          return;
        }

        setCopy({
          word: wordText ?? DEFAULT_WORD,
          sub: subText ?? DEFAULT_SUB,
        });

        const runId = ++currentRunId;
        activeTimeline?.kill();
        if (holdTimer !== undefined) {
          window.clearTimeout(holdTimer);
          holdTimer = undefined;
        }

        activeRun = true;
        armSafetyReset();
        lenisRef.current?.stop();
        window.dispatchEvent(new CustomEvent("vt:start"));
        rootEl.classList.add("is-playing");

        const chunkReady = prefetch ?? prefetchVolunteers();

        /* Phase 1: sweep 5 skewed panels in with GPU-composited scaleX, slam the
           word + star burst, and swap the route underneath the solid cover. */
        const enterTl = gsap.timeline({
          onComplete: () => {
            if (runId !== currentRunId) return;

            const startPeelOut = () => {
              if (runId !== currentRunId) return;
              const exitTl = gsap.timeline({ onComplete: finish });
              activeTimeline = exitTl;
              exitTl
                .to(
                  word,
                  {
                    y: -70,
                    opacity: 0,
                    scale: 1.12,
                    rotation: -9,
                    duration: 0.3,
                    ease: "power3.in",
                    force3D: true,
                  },
                  0,
                )
                .to(
                  sub,
                  {
                    opacity: 0,
                    y: -26,
                    duration: 0.22,
                    ease: "power2.in",
                    force3D: true,
                  },
                  0.02,
                )
                .set(panels, { transformOrigin: "right center" }, 0.1)
                .to(
                  panels,
                  {
                    scaleX: 0,
                    duration: 0.5,
                    stagger: 0.055,
                    ease: "power4.inOut",
                    force3D: true,
                  },
                  0.1,
                );
            };

            /* Wait for the Volunteers chunk if still in flight (bounded to 400ms)
               so peeling panels never reveal the Suspense "Loading…" fallback. */
            const cap = new Promise<void>((resolve) => {
              holdTimer = window.setTimeout(() => {
                holdTimer = undefined;
                resolve();
              }, MAX_PREFETCH_HOLD_MS);
            });

            void Promise.race([chunkReady, cap]).then(() => {
              if (holdTimer !== undefined) {
                window.clearTimeout(holdTimer);
                holdTimer = undefined;
              }
              startPeelOut();
            });
          },
        });

        activeTimeline = enterTl;
        enterTl
          .set(rootEl, { visibility: "visible", pointerEvents: "auto" })
          .set(panels, { transformOrigin: "left center", scaleX: 0, force3D: true })
          /* panels sweep in, skewed like a stack of posters sliding across */
          .to(
            panels,
            {
              scaleX: 1,
              duration: 0.5,
              stagger: 0.055,
              ease: "power4.inOut",
              force3D: true,
            },
            0,
          )
          /* the sticker word slams down on top of the cover */
          .fromTo(
            word,
            { x: 0, y: 0, scale: 2.8, rotation: -16, opacity: 0, force3D: true },
            {
              x: 0,
              y: 0,
              scale: 1,
              rotation: -3,
              opacity: 1,
              duration: 0.42,
              ease: "back.out(1.7)",
              force3D: true,
            },
            0.3,
          )
          .fromTo(
            sub,
            { y: 18, opacity: 0, rotation: 5, force3D: true },
            {
              y: 0,
              opacity: 1,
              rotation: 2,
              duration: 0.3,
              ease: "back.out(2)",
              force3D: true,
            },
            0.55,
          )
          .fromTo(
            stars,
            { x: 0, y: 0, scale: 0, opacity: 1, rotation: 0, force3D: true },
            {
              x: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].x,
              y: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].y,
              rotation: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].r,
              scale: 1,
              opacity: 0,
              duration: 0.7,
              ease: "power2.out",
              stagger: 0.008,
              force3D: true,
            },
            0.32,
          )
          /* swap route underneath the full cover */
          .add(() => {
            try {
              navigate();
            } catch {
              /* route swap is best-effort; the curtain still lifts */
            }
          }, 0.8)
          /* hold full cover until t = 1.32s (matching original peel-out beat) */
          .to({}, { duration: 0.52 }, 0.8);
      } catch {
        try {
          navigate();
        } catch {
          /* ignore */
        }
        finish();
      }
    };

    const handler = (event: Event) => {
      const detail = (event as CustomEvent<PlayDetail>).detail;
      if (detail) play(detail);
    };

    window.addEventListener("vt:play", handler);
    return () => {
      window.removeEventListener("vt:play", handler);
      currentRunId++;
      activeTimeline?.kill();
      finish();
    };
  }, []);

  return (
    <div className="vt-overlay" ref={rootRef} aria-hidden="true">
      <div className="vt-panels">
        {PANEL_COLORS.map((color) => (
          <div
            className="vt-panel"
            key={color}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      <div className="vt-stars">
        {STAR_VECTORS.map((_, i) => (
          <span
            className="vt-star"
            key={i}
            style={{ backgroundColor: STAR_COLORS[i % STAR_COLORS.length] }}
          />
        ))}
      </div>
      <div className="vt-wordwrap">
        <div className="vt-word">
          {copy.word}{" "}
          <span className="vt-word-star">★</span>
        </div>
        <div className="vt-sub">{copy.sub}</div>
      </div>
    </div>
  );
}
