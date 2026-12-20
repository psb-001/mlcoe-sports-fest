/// <reference types="node" />
import type { AuthConfig } from "convex/server";

// Better Auth (served from the Cloudflare Worker at /api/auth/*) is the
// identity provider for the whole app. The frontend exchanges the Better Auth
// session cookie for a short-lived RS256 JWT via `authClient.token()` and
// supplies it to Convex through `ConvexProviderWithAuth`.
//
// Set BETTER_AUTH_URL on the Convex deployment, e.g.:
//   npx convex env set BETTER_AUTH_URL https://sports.mlcoe.edu
//
// Better Auth's JWT plugin signs RS256 tokens with:
//   iss  = BETTER_AUTH_URL
//   aud  = "convex"
//   role = user's role ("admin" | "scorer" | "student")
//
// fixtures.ts trusts ONLY the top-level `role` claim: "admin" = full fixture
// CRUD, "scorer" = score updates only, anything else (incl. missing/null) is
// denied.
const authBaseUrl = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");

export default {
  providers: authBaseUrl
    ? [
        {
          type: "customJwt",
          applicationID: "convex",
          issuer: authBaseUrl,
          jwks: `${authBaseUrl}/api/auth/jwks`,
          algorithm: "RS256",
        },
      ]
    : [],
} satisfies AuthConfig;
