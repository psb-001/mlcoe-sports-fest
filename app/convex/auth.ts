import { components, internal } from "./_generated/api";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";

// Login identity is the student's email used as the username (the username
// component lowercases and allows "@"/"."). No email delivery is involved:
// organisers pre-register emails (`registrations` table, see convex/seed.ts)
// and hand out temporary passwords in person. `users.claimMyProfile` copies
// the seeded profile (branch, year, roll, role) onto the placeholder user
// created here at sign-up; unregistered accounts get no app access.
const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession, isAuthenticated } = auth;

export const {
  signUpWithUsernamePassword,
  signInWithUsernamePassword,
  changePassword,
} = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({ createUser: internal.users.createUser });
