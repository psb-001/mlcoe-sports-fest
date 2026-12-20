import { useSyncExternalStore } from "react";
import { Toaster } from "sonner";

const NARROW_MEDIA_QUERY = "(max-width: 980px)";

function subscribeNarrow(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(NARROW_MEDIA_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}

function getNarrowSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(NARROW_MEDIA_QUERY).matches;
}

/**
 * Branded Sonner toast container styled with MLCOE Sports Fest CSS tokens.
 * Uses `top-center` on narrow viewports (< 980px) so toasts never collide
 * with the sticky mobile bottom `.tabbar`, and `bottom-right` on desktop.
 * Mount once at the app root.
 */
export function AppToaster() {
  const isNarrow = useSyncExternalStore(subscribeNarrow, getNarrowSnapshot, () => false);

  return (
    <Toaster
      position={isNarrow ? "top-center" : "bottom-right"}
      closeButton
      duration={3500}
      toastOptions={{
        style: {
          background: "var(--paper)",
          color: "var(--ink)",
          border: "1.5px solid var(--ink)",
          borderRadius: "14px",
          boxShadow: "4px 4px 0 var(--ink)",
          fontFamily: "var(--font-body)",
          fontSize: "14.5px",
          fontWeight: 600,
        },
      }}
    />
  );
}

export default AppToaster;
