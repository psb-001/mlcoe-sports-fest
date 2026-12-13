import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { components } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import {
  deriveInitials,
  getOptionalUser,
  normalizeEmail,
  publicSummary,
  requireAdmin,
  requirePasswordChanged,
  requireUser,
} from "./lib/helpers";

/**
 * Called by Convex Auth the first time an account is created (sign-up).
 * The username is not stored yet at this point, so we only mint a
 * placeholder row; `claimMyProfile` fills it from the seeded registration.
 */
export const createUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {
      name: "",
      email: "",
      initials: "",
      branch: "",
      year: "",
      roll: "",
      role: "student",
      mustChangePassword: false,
      isRegistered: false,
    });
  },
});

/**
 * First-login claim: resolve the login email (username), look up the
 * organisers' seeded registration, and copy its profile onto the
 * placeholder user. Idempotent. Throws for emails that were never
 * pre-registered, so self-created accounts stay locked out of the app.
 */
export const claimMyProfile = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Not signed in");
    const user = await ctx.db.get("users", userId);
    if (user === null) throw new ConvexError("User record missing");
    if (user.isRegistered) return user;

    const username = await ctx.runQuery(
      components.authUsername.public.getUsername,
      { userId },
    );
    if (username === null) throw new ConvexError("Login identity missing");
    const email = normalizeEmail(username);

    const registration = await ctx.db
      .query("registrations")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (registration === null) {
      throw new ConvexError(
        "This email is not registered for the fest. Contact the organisers desk.",
      );
    }

    await ctx.db.patch("users", userId, {
      name: registration.name,
      email,
      initials: deriveInitials(registration.name),
      branch: registration.branch,
      year: registration.year,
      roll: registration.roll,
      ...(registration.prn ? { prn: registration.prn } : {}),
      ...(registration.phone ? { phone: registration.phone } : {}),
      role: registration.role,
      mustChangePassword: true,
      isRegistered: true,
    });
    await ctx.db.patch("registrations", registration._id, {
      claimedBy: userId,
      claimedAt: Date.now(),
    });
    return await ctx.db.get("users", userId);
  },
});

/** Own full profile (incl. email/phone). Null when signed out. */
export const getMe = query({
  args: {},
  handler: async (ctx) => {
    return await getOptionalUser(ctx);
  },
});

/** Login username (email) for password-manager friendly forms. */
export const myUsername = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    return await ctx.runQuery(components.authUsername.public.getUsername, {
      userId,
    });
  },
});

/** Students edit name + phone only; email/branch/role are organiser-set. */
export const updateMyProfile = mutation({
  args: {
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const patch: { name?: string; initials?: string; phone?: string } = {};
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (name.length < 2 || name.length > 80) {
        throw new ConvexError("Name must be 2–80 characters");
      }
      patch.name = name;
      patch.initials = deriveInitials(name);
    }
    if (args.phone !== undefined) {
      const phone = args.phone.trim();
      if (!/^\+?[0-9][0-9\s-]{7,19}$/.test(phone)) {
        throw new ConvexError("Enter a valid phone number");
      }
      patch.phone = phone;
    }
    if (Object.keys(patch).length === 0) return user;
    await ctx.db.patch("users", user._id, patch);
    return await ctx.db.get("users", user._id);
  },
});

/**
 * Call AFTER `auth.changePassword` succeeds (the client flow does both) to
 * clear the first-login gate. Direct calls only affect the caller's own
 * flag; the password itself is changed by Convex Auth's mutation.
 */
export const completePasswordChange = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    await ctx.db.patch("users", user._id, { mustChangePassword: false });
    return null;
  },
});

/**
 * Players list. Students only ever get their own branch (the `branch`
 * arg is ignored for them); admins get all players, or one branch when
 * `branch` is provided. Privacy-safe summaries only (no phone/email).
 */
export const listBranchPlayers = query({
  args: { branch: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    requirePasswordChanged(viewer);
    const branch =
      viewer.role === "admin" ? args.branch : viewer.branch;

    let rows;
    if (branch === undefined) {
      rows = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "student"))
        .collect();
    } else {
      rows = await ctx.db
        .query("users")
        .withIndex("by_branch", (q) => q.eq("branch", branch))
        .collect();
    }
    return rows
      .filter((u) => u.isRegistered && u.role === "student")
      .sort(
        (a, b) =>
          a.branch.localeCompare(b.branch) ||
          Number(a.roll || 0) - Number(b.roll || 0) ||
          a.name.localeCompare(b.name),
      )
      .map(publicSummary);
  },
});

/** Admin-only full student list (search by name/email, filter by branch). */
export const listStudentsAdmin = query({
  args: {
    branch: v.optional(v.string()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    let rows;
    if (args.branch) {
      rows = await ctx.db
        .query("users")
        .withIndex("by_branch", (q) => q.eq("branch", args.branch!))
        .collect();
    } else {
      rows = await ctx.db.query("users").collect();
    }
    const needle = args.search?.trim().toLowerCase();
    return rows
      .filter((u) => u.isRegistered)
      .filter(
        (u) =>
          !needle ||
          u.name.toLowerCase().includes(needle) ||
          u.email.toLowerCase().includes(needle),
      )
      .sort(
        (a, b) =>
          a.branch.localeCompare(b.branch) ||
          Number(a.roll || 0) - Number(b.roll || 0) ||
          a.name.localeCompare(b.name),
      );
  },
});
