import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import "lenis/dist/lenis.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { ClerkConfiguredProvider } from "./auth/clerkConfig";
import App from "./App";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL!);
const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ClerkConfiguredProvider value={!!PUBLISHABLE_KEY}>
      {PUBLISHABLE_KEY ? (
        // Full setup: Clerk identity + Convex authenticated with Clerk
        // (live-score writes require the scorer/admin `role` claim).
        <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/">
          <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </ConvexProviderWithClerk>
        </ClerkProvider>
      ) : (
        // No Clerk key yet: the public website still runs — landing, live
        // scores (public Convex reads), gallery and volunteers all work.
        // Only /login and the guarded areas show a "not configured" notice.
        // Add VITE_CLERK_PUBLISHABLE_KEY to app/.env.local (via
        // `npx -y clerk@latest env pull` after `auth login`) for login.
        <ConvexProvider client={convex}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ConvexProvider>
      )}
    </ClerkConfiguredProvider>
  </StrictMode>,
);

// Touch to force a full client reload on the dev server (clears stale HMR
// module state, e.g. the /volunteers/students route added in App.tsx).
void 0;
