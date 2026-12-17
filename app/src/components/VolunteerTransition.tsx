import { useEffect, useRef, type ComponentProps, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import gsap from "gsap";
import "./VolunteerTransition.css";

/* Cinematic route transition for the Volunteers page.
   Clicking any Volunteers link sweeps five skewed colour panels across the
   screen, slams a giant VOLUNTEERS sticker in with a star burst, swaps the
   route underneath the cover, then peels the panels away to reveal the new
   page mid-entrance. The reveal timestamp is handed to the Volunteers page
   via sessionStorage so its entrance timeline starts exactly as the curtain
   lifts (and plays instantly on a direct load / refresh). */
export const VOLUNTEER_REVEAL_KEY = "vt-volunteers-at";
const REVEAL_DELAY_MS = 1500;

let playing = false;

/* Panel colours, left -> right through the wipe — design tokens only. */
const PANEL_COLORS = ["var(--ink)", "var(--flame)", "var(--canary)", "var(--sky-zenith)", "var(--paper)"];
const STAR_COLORS = ["var(--canary)", "var(--flame)", "var(--paper)", "var(--sky-mid)"];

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

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Start the wipe, then run `navigate` while the screen is fully covered.
    Returns false when the caller should fall back to a plain navigation.
    `options.word/sub` swap the slam sticker text for sub-routes. */
export function playVolunteerTransition(
  navigate: () => void,
  options?: { word?: string; sub?: string },
): boolean {
  if (playing) return true;
  if (prefersReducedMotion()) return false;
  playing = true;
  try {
    sessionStorage.setItem(VOLUNTEER_REVEAL_KEY, String(Date.now() + REVEAL_DELAY_MS));
  } catch {
    /* private mode — the page entrance simply plays on mount */
  }
  window.dispatchEvent(new CustomEvent("vt:play", { detail: { navigate, ...options } }));
  return true;
}

type VolunteerLinkProps = Omit<ComponentProps<typeof Link>, "to">;

/** A /volunteers link that opens with the full-screen transition.
    Modified clicks (new tab/window) and reduced-motion users keep the
    native, instant behaviour. */
export function VolunteerLink({ onClick, children, ...rest }: VolunteerLinkProps) {
  const navigate = useNavigate();
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (prefersReducedMotion()) return;
    event.preventDefault();
    playVolunteerTransition(() => navigate("/volunteers"));
  };
  return (
    <Link to="/volunteers" onClick={handleClick} {...rest}>
      {children}
    </Link>
  );
}

export function VolunteerTransitionOverlay() {
  const rootRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);

  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const play = (navigate: () => void, wordText?: string, subText?: string) => {
      const panels = gsap.utils.toArray<HTMLElement>(".vt-panel", rootEl);
      const word = rootEl.querySelector<HTMLElement>(".vt-word");
      const sub = rootEl.querySelector<HTMLElement>(".vt-sub");
      const stars = gsap.utils.toArray<HTMLElement>(".vt-star", rootEl);
      if (!panels.length || !word || !sub) {
        navigate();
        playing = false;
        return;
      }
      if (wordText && word.firstChild) word.firstChild.textContent = `${wordText} `;
      if (subText) sub.textContent = subText;
      const prevOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      timelineRef.current?.kill();
      const tl = gsap.timeline({
        onComplete: () => {
          rootEl.style.visibility = "hidden";
          rootEl.style.pointerEvents = "none";
          document.documentElement.style.overflow = prevOverflow;
          playing = false;
          timelineRef.current = null;
        },
      });
      timelineRef.current = tl;
      tl.set(rootEl, { visibility: "visible", pointerEvents: "auto" })
        /* panels sweep in, skewed like a stack of posters sliding across */
        .fromTo(
          panels,
          { clipPath: "inset(0% 100% 0% 0%)" },
          { clipPath: "inset(0% 0% 0% 0%)", duration: 0.5, stagger: 0.055, ease: "power4.inOut" },
          0,
        )
        /* the sticker word slams down on top of the cover */
        .fromTo(
          word,
          { scale: 2.8, rotation: -16, opacity: 0 },
          { scale: 1, rotation: -3, opacity: 1, duration: 0.42, ease: "back.out(1.7)" },
          0.3,
        )
        .fromTo(
          sub,
          { y: 18, opacity: 0, rotation: 5 },
          { y: 0, opacity: 1, rotation: 2, duration: 0.3, ease: "back.out(2)" },
          0.55,
        )
        .fromTo(
          stars,
          { x: 0, y: 0, scale: 0, opacity: 1, rotation: 0 },
          {
            x: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].x,
            y: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].y,
            rotation: (i: number) => STAR_VECTORS[i % STAR_VECTORS.length].r,
            scale: 1,
            opacity: 0,
            duration: 0.7,
            ease: "power2.out",
            stagger: 0.008,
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
        /* word launches off, panels peel away to reveal the new page */
        .to(word, { y: -70, opacity: 0, scale: 1.12, rotation: -9, duration: 0.3, ease: "power3.in" }, 1.32)
        .to(sub, { opacity: 0, y: -26, duration: 0.22, ease: "power2.in" }, 1.34)
        .fromTo(
          panels,
          { clipPath: "inset(0% 0% 0% 0%)" },
          { clipPath: "inset(0% 0% 0% 100%)", duration: 0.5, stagger: 0.055, ease: "power4.inOut" },
          1.42,
        );
    };

    const handler = (event: Event) => {
      const { navigate, word, sub } = (event as CustomEvent<{ navigate: () => void; word?: string; sub?: string }>).detail;
      play(navigate, word, sub);
    };
    window.addEventListener("vt:play", handler);
    return () => {
      window.removeEventListener("vt:play", handler);
      timelineRef.current?.kill();
      timelineRef.current = null;
      playing = false;
    };
  }, []);

  return (
    <div className="vt-overlay" ref={rootRef} aria-hidden="true">
      <div className="vt-panels">
        {PANEL_COLORS.map((color) => (
          <div className="vt-panel" key={color} style={{ backgroundColor: color }} />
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
          Volunteers <span className="vt-word-star">★</span>
        </div>
        <div className="vt-sub">the crew assembles…</div>
      </div>
    </div>
  );
}
