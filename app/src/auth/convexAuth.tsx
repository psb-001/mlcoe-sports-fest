import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ConvexProvider,
  ConvexProviderWithAuth,
  ConvexReactClient,
} from "convex/react";
import { authClient } from "./client";

const CONVEX_URL = ((import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "").trim();

export const isConvexConfigured = Boolean(CONVEX_URL);

const ConvexConfiguredContext = createContext(false);

export function useConvexConfigured(): boolean {
  return useContext(ConvexConfiguredContext);
}

/* ---------- Public (unauthenticated) Convex client with idle close ---------- */

const PUBLIC_IDLE_CLOSE_MS = 10_000;

let publicClient: ConvexReactClient | null = null;
let publicMountCount = 0;
let publicIdleTimer: ReturnType<typeof setTimeout> | null = null;

function clearPublicIdleTimer(): void {
  if (publicIdleTimer !== null) {
    globalThis.clearTimeout(publicIdleTimer);
    publicIdleTimer = null;
  }
}

function schedulePublicIdleClose(): void {
  clearPublicIdleTimer();
  publicIdleTimer = globalThis.setTimeout(() => {
    publicIdleTimer = null;
    if (publicMountCount === 0 && publicClient) {
      const closing = publicClient;
      publicClient = null;
      void closing.close().catch(() => {});
    }
  }, PUBLIC_IDLE_CLOSE_MS);
}

function acquirePublicClientForRender(): ConvexReactClient | null {
  if (!CONVEX_URL) return null;
  clearPublicIdleTimer();
  if (!publicClient) {
    publicClient = new ConvexReactClient(CONVEX_URL);
  }
  // Safety net if a concurrent/StrictMode render is discarded before commit.
  if (publicMountCount === 0) {
    schedulePublicIdleClose();
  }
  return publicClient;
}

/**
 * Unauthenticated Convex provider strictly for public live-score pages
 * (`/sport/:slug`). Zero Better Auth session or JWT token calls, and closes
 * its WebSocket 10 seconds after unmount so students navigating away free up
 * Convex's concurrent-session capacity.
 */
export function PublicFixturesProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => acquirePublicClientForRender());

  useEffect(() => {
    if (!client) return;
    publicMountCount += 1;
    clearPublicIdleTimer();

    return () => {
      publicMountCount = Math.max(0, publicMountCount - 1);
      if (publicMountCount === 0) {
        schedulePublicIdleClose();
      }
    };
  }, [client]);

  if (!client) {
    return (
      <ConvexConfiguredContext.Provider value={false}>
        {children}
      </ConvexConfiguredContext.Provider>
    );
  }

  return (
    <ConvexConfiguredContext.Provider value={true}>
      <ConvexProvider client={client}>{children}</ConvexProvider>
    </ConvexConfiguredContext.Provider>
  );
}

/* ---------- Admin (authenticated) Convex client ---------- */

let adminClient: ConvexReactClient | null = null;

function getAdminConvexClient(): ConvexReactClient | null {
  if (!CONVEX_URL) return null;
  if (!adminClient) {
    adminClient = new ConvexReactClient(CONVEX_URL);
  }
  return adminClient;
}

interface CachedJwt {
  token: string;
  expMs: number;
  userId: string;
}

/** Decode the `exp` claim from an RS256 JWT without trusting it for auth (UI cache TTL only). */
function decodeJwtExpMs(token: string): number {
  try {
    const part = token.split(".")[1];
    if (!part) return Date.now() + 60_000;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    /* malformed JWT payload — fall back to short TTL */
  }
  return Date.now() + 60_000;
}

const REFRESH_BUFFER_MS = 30_000;

/**
 * Convex custom-auth adapter backed by Better Auth's `/api/auth/token` JWT
 * endpoint. Defined at module scope so `ConvexProviderWithAuth` receives a
 * stable `useAuth` reference across re-renders.
 */
function useBetterAuthForConvex() {
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user?.id ?? null;
  const isSignedIn = Boolean(userId);
  const cacheRef = useRef<CachedJwt | null>(null);
  const inFlightRef = useRef<{ userId: string; promise: Promise<string | null> } | null>(null);

  useEffect(() => {
    if (!userId) {
      cacheRef.current = null;
      inFlightRef.current = null;
    } else if (cacheRef.current && cacheRef.current.userId !== userId) {
      cacheRef.current = null;
      inFlightRef.current = null;
    }
  }, [userId]);

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }): Promise<string | null> => {
      if (!userId) {
        cacheRef.current = null;
        return null;
      }

      const cached = cacheRef.current;
      if (
        !forceRefreshToken &&
        cached &&
        cached.userId === userId &&
        Date.now() < cached.expMs - REFRESH_BUFFER_MS
      ) {
        return cached.token;
      }

      if (
        !forceRefreshToken &&
        inFlightRef.current &&
        inFlightRef.current.userId === userId
      ) {
        return inFlightRef.current.promise;
      }

      const entry: { userId: string; promise: Promise<string | null> } = {
        userId,
        promise: Promise.resolve(null),
      };

      const promise = (async (): Promise<string | null> => {
        try {
          const res = await authClient.token();
          const token = res.data?.token ?? null;
          if (token) {
            cacheRef.current = {
              token,
              expMs: decodeJwtExpMs(token),
              userId,
            };
          } else {
            cacheRef.current = null;
          }
          return token;
        } catch {
          cacheRef.current = null;
          return null;
        }
      })().finally(() => {
        if (inFlightRef.current === entry) {
          inFlightRef.current = null;
        }
      });

      entry.promise = promise;
      inFlightRef.current = entry;
      return promise;
    },
    [userId],
  );

  return useMemo(
    () => ({
      isLoading: isPending,
      isAuthenticated: isSignedIn,
      fetchAccessToken,
    }),
    [isPending, isSignedIn, fetchAccessToken],
  );
}

/**
 * Authenticated Convex provider mounted ONLY around organiser fixture-control
 * pages (`/admin` and `/admin/team/:id`). Public pages must use
 * `PublicFixturesProvider` instead.
 */
export function FixturesProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => getAdminConvexClient(), []);

  if (!client) {
    return (
      <ConvexConfiguredContext.Provider value={false}>
        {children}
      </ConvexConfiguredContext.Provider>
    );
  }

  return (
    <ConvexConfiguredContext.Provider value={true}>
      <ConvexProviderWithAuth client={client} useAuth={useBetterAuthForConvex}>
        {children}
      </ConvexProviderWithAuth>
    </ConvexConfiguredContext.Provider>
  );
}
