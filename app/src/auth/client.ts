import { createAuthClient } from "better-auth/react";
import { jwtClient, usernameClient } from "better-auth/client/plugins";

/**
 * Better Auth React client pointing at the same-origin `/api/auth/*` mount
 * (proxied to the local Wrangler Worker in dev, served directly in prod).
 *
 * `refetchOnWindowFocus: false` and `refetchInterval: 0` prevent hundreds of
 * students switching back from WhatsApp/UPI apps from hammering `/api/auth/get-session`.
 */
export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : "",
  plugins: [usernameClient(), jwtClient()],
  sessionOptions: {
    refetchOnWindowFocus: false,
    refetchInterval: 0,
  },
  fetchOptions: {
    credentials: "include",
    timeout: 15_000,
  },
});
