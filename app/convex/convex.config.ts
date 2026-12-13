import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";

const app = defineApp({
  env: {
    // One-off seed token (see convex/seed.ts). Set on the deployment only
    // while seeding, then removed: `npx convex env remove SEED_TOKEN`.
    SEED_TOKEN: v.optional(v.string()),
  },
});

app.use(auth);
app.use(authPassword);
app.use(authUsername);

export default app;
