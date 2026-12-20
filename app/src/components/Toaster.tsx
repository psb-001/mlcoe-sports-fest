import { Toaster } from "sonner";

/**
 * Branded Sonner toast container styled with MLCOE Sports Fest CSS tokens.
 * Mount once at the app root.
 */
export function AppToaster() {
  return (
    <Toaster
      position="bottom-right"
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
