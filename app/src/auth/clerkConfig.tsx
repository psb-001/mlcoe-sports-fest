import { createContext, useContext } from "react";

/**
 * Whether a Clerk publishable key was present at startup.
 * The public website (landing, live scores, gallery, volunteers) must work
 * without Clerk configured — only login and the guarded areas need it.
 * Components that call Clerk hooks must only mount when this is true.
 */
const ClerkConfiguredContext = createContext(false);

export const ClerkConfiguredProvider = ClerkConfiguredContext.Provider;

export function useClerkConfigured(): boolean {
  return useContext(ClerkConfiguredContext);
}
