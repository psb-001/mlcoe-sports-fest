import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { ScrollTrigger } from "./motion";

type LenisStore = {
  getSnapshot: () => Lenis | null;
  subscribe: (listener: () => void) => () => void;
  set: (next: Lenis | null) => void;
};

function createLenisStore(): LenisStore {
  let current: Lenis | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next) => {
      if (current === next) return;
      current = next;
      listeners.forEach((l) => l());
    },
  };
}

const fallbackStore: LenisStore = {
  getSnapshot: () => null,
  subscribe: () => () => {},
  set: () => {},
};

const LenisContext = createContext<LenisStore>(fallbackStore);

/**
 * Only public editorial routes use Lenis smooth scrolling.
 * Utility/app dashboards (`/app/*`, `/admin/*`, `/login`, `/studio/*`) keep
 * crisp native scrolling with zero scroll-hijacking overhead.
 */
export function isEditorialRoute(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname.startsWith("/sport/") ||
    pathname === "/gallery" ||
    pathname === "/volunteers"
  );
}

/**
 * Returns the active Lenis instance on public editorial routes, or `null`
 * on non-editorial routes (or outside `<SmoothScrollProvider>`).
 */
export function useLenis(): Lenis | null {
  const store = useContext(LenisContext);
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => null,
  );
}

type Props = {
  children: ReactNode;
};

/**
 * Route-scoped Lenis smooth-scroll provider.
 * - Instantiates Lenis ONLY on editorial routes and keeps the same instance
 *   alive across hash and editorial pathname changes (never tearing down on
 *   `location.hash` changes!).
 * - Uses Lenis `autoRaf: true` (on-demand rAF loop that halts completely when
 *   scroll is idle) synced to `ScrollTrigger.update` without keeping GSAP's
 *   ticker spinning at 60/120Hz or mutating `gsap.ticker.lagSmoothing`.
 * - Publishes the active instance through an external store so toggling Lenis
 *   never forces a cascading re-render of the entire app tree.
 */
export function SmoothScrollProvider({ children }: Props) {
  const location = useLocation();
  const enabled = isEditorialRoute(location.pathname);

  const [store] = useState(createLenisStore);

  const prevPathnameRef = useRef<string>(location.pathname);

  /* Effect 1: create/destroy Lenis ONLY when entering/leaving editorial routes
     on fine-pointer desktop devices (touch/coarse devices keep native momentum
     scrolling for zero-CPU 60/120fps touch feel). */
  useEffect(() => {
    const isCoarseOrTouch =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: none), (pointer: coarse)").matches;

    if (!enabled || isCoarseOrTouch) {
      store.set(null);
      return;
    }

    const instance = new Lenis({
      autoRaf: true,
      anchors: true,
      stopInertiaOnNavigate: true,
      respectReducedMotion: true,
    });
    const unsubscribeScroll = instance.on("scroll", ScrollTrigger.update);
    store.set(instance);

    return () => {
      unsubscribeScroll();
      instance.destroy();
      store.set(null);
    };
  }, [enabled, store]);

  /* Effect 2: handle pathname resets and hash scrolling without recreating Lenis. */
  useEffect(() => {
    const pathnameChanged = prevPathnameRef.current !== location.pathname;
    prevPathnameRef.current = location.pathname;

    const activeLenis = store.getSnapshot();
    let rafId = 0;
    let retryTimer: number | undefined;
    let refreshTimer: number | undefined;

    if (location.hash) {
      let targetId = "";
      try {
        targetId = decodeURIComponent(location.hash.slice(1));
      } catch {
        targetId = location.hash.slice(1);
      }

      const scrollToTarget = (attempt: number) => {
        const el = targetId ? document.getElementById(targetId) : null;
        if (el) {
          if (activeLenis) {
            activeLenis.resize();
            activeLenis.scrollTo(el, { offset: 0 });
          } else {
            el.scrollIntoView({ behavior: "auto" });
          }
          return;
        }
        if (attempt < 20) {
          retryTimer = window.setTimeout(() => scrollToTarget(attempt + 1), 50);
        } else if (targetId === "top") {
          if (activeLenis) {
            activeLenis.scrollTo(0, { offset: 0 });
          } else {
            window.scrollTo({ top: 0, behavior: "instant" });
          }
        }
      };

      rafId = requestAnimationFrame(() => scrollToTarget(0));
    } else if (pathnameChanged) {
      if (activeLenis) {
        /* `force: true` ensures scroll resets cleanly even if a route
           transition paused Lenis while swapping under the curtain. */
        activeLenis.scrollTo(0, { immediate: true, force: true });
        activeLenis.resize();
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    }

    if (pathnameChanged && enabled) {
      refreshTimer = window.setTimeout(() => {
        store.getSnapshot()?.resize();
        ScrollTrigger.refresh();
      }, 300);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    };
  }, [location.pathname, location.hash, location.key, enabled, store]);

  return (
    <LenisContext.Provider value={store}>{children}</LenisContext.Provider>
  );
}

export default SmoothScrollProvider;
