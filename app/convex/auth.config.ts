import type { AuthConfig } from "convex/server";

// Clerk is the identity provider for the whole app. The frontend sends the
// Clerk "convex" JWT template token via ConvexProviderWithClerk.
// Set CLERK_JWT_ISSUER_DOMAIN on the Convex deployment, e.g.
//   npx convex env set CLERK_JWT_ISSUER_DOMAIN <your-clerk-frontend-api-url>
//
// Clerk JWT template spec — Dashboard -> JWT templates -> "convex" (created by
// activating Clerk's Convex integration; ConvexProviderWithClerk fetches
// getToken({ template: "convex" })). Paste exactly these custom claims
// (Clerk auto-adds azp/exp/iat/iss/jti/nbf/sub — do not include or override):
// {
//   "aud": "convex",
//   "role": "{{user.public_metadata.role}}"
// }
// - "aud" is pre-mapped by the Convex integration; verify it stays "convex"
//   (it must match applicationID below).
// - "role" MUST come from public_metadata (set only via the Clerk Backend
//   API), NEVER unsafe_metadata (user-editable). fixtures.ts trusts ONLY
//   this top-level `role` claim: "admin" = full fixture CRUD, "scorer" =
//   score updates only, anything else (incl. missing/null) is denied.
//   Provisioning sets public_metadata.role; users need a token refresh
//   after it changes.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
