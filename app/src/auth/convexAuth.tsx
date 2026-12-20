import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { authClient } from "./client";

const CONVEX_URL = ((import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "").trim();

export const isConvexConfigured = Boolean(CONVEX_URL);

const ConvexConfiguredContext = createContext(false);

export function useConvexConfigured(): boolean {
  return useContext(ConvexConfiguredContext);
}

let singletonClient: ConvexReactClient | null = null;

function getConvexClient(): ConvexReactClient | null {
  if (!CONVEX_URL) return null;
  if (!singletonClient) {
    singletonClient = new ConvexReactClient(CONVEX_URL);
  }
  return singletonClient;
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

  useEffect(() => {
    if (!userId) {
      cacheRef.current = null;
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
 * Scoped Convex provider mounted ONLY around fixture-reading/writing pages
 * (SportPage, AdminPage, AdminTeamPage). Lazily instantiates the singleton
 * `ConvexReactClient` only when mounted and when `VITE_CONVEX_URL` is set.
 */
export function FixturesProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => getConvexClient(), []);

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
