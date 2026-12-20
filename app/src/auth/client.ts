import { createAuthClient } from "better-auth/react";
import { jwtClient, usernameClient } from "better-auth/client/plugins";

/**
 * Better Auth React client pointing at the same-origin `/api/auth/*` mount
 * (proxied to the local Wrangler Worker in dev, served directly in prod).
 */
export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : "",
  plugins: [usernameClient(), jwtClient()],
  fetchOptions: {
    credentials: "include",
  },
});
