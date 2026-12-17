import { useCallback, useEffect, useRef, useState } from "react";
import { API_CHANGED_EVENT, ApiError, apiGet } from "./client";

/**
 * Current Clerk user id WITHOUT hooks, via the same untyped `window.Clerk`
 * access `clerkToken()` already uses in client.ts. Null when Clerk is absent
 * (public no-Clerk branch) or not yet populated. Used only as a one-sided
 * guard (discard when BOTH start- and settle-time ids are known and differ),
 * so a null→id flap during a first load can never discard a valid result
 * with no re-trigger to follow. The generation counter in each hook is the
 * primary cross-account protection; this covers identity switching without
 * an intervening load (e.g. Clerk `setActive` to another session).
 */
function clerkUserId(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clerk = (window as any).Clerk as
      | { user?: { id?: string } | null; session?: { user?: { id?: string } | null } | null }
      | undefined;
    return clerk?.user?.id ?? clerk?.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch a Worker API path with Convex-like semantics:
 *  - `undefined` while loading (or when `path` is null = skipped)
 *  - `null` when the API says 404 (not found / not registered)
 *  - refetches whenever any mutation bumps the API version
 */
export function useApiQuery<T>(path: string | null): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(undefined);
  const pathRef = useRef(path);
  pathRef.current = path;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const genRef = useRef(0);
  const load = useCallback(async () => {
    // Every load bumps the generation — including null-path resets on
    // sign-out — so an earlier in-flight result can never overwrite a newer
    // one after an account switch on a shared device (path strings alone
    // can't distinguish user A's "/api/me" from user B's).
    const gen = ++genRef.current;
    const p = pathRef.current;
    if (!p) {
      if (mountedRef.current) setData(undefined);
      return;
    }
    const who = clerkUserId();
    const current = () => {
      if (!mountedRef.current || gen !== genRef.current || pathRef.current !== p) return false;
      const now = clerkUserId();
      return !(who && now && who !== now);
    };
    try {
      const result = await apiGet<T>(p);
      if (current()) setData(result);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        if (current()) setData(null);
      } else if (current()) {
        // Surface non-404 failures as null too — components already treat
        // null as "not found"; mutation paths report their own errors.
        setData(null);
      }
    }
  }, []);

  useEffect(() => {
    setData(undefined);
    void load();
  }, [path, load]);

  useEffect(() => {
    const onChange = () => void load();
    window.addEventListener(API_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(API_CHANGED_EVENT, onChange);
  }, [load]);

  return data;
}

/** Like useApiQuery but also exposes the error (for screens that must
 *  distinguish "not registered" from "server failed"). */
export function useApiQueryState<T>(path: string | null): {
  data: T | undefined;
  error: ApiError | null;
  notFound: boolean;
} {
  const [state, setState] = useState<{ data: T | undefined; error: ApiError | null; notFound: boolean }>({
    data: undefined,
    error: null,
    notFound: false,
  });
  const pathRef = useRef(path);
  pathRef.current = path;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const genRef = useRef(0);
  const load = useCallback(async () => {
    // See useApiQuery: generation bump per load (incl. sign-out null resets)
    // + one-sided Clerk-user guard, so a previous account's in-flight
    // result can never land in this hook after a shared-device switch.
    const gen = ++genRef.current;
    const p = pathRef.current;
    if (!p) {
      if (mountedRef.current) setState({ data: undefined, error: null, notFound: false });
      return;
    }
    const who = clerkUserId();
    const current = () => {
      if (!mountedRef.current || gen !== genRef.current || pathRef.current !== p) return false;
      const now = clerkUserId();
      return !(who && now && who !== now);
    };
    try {
      const result = await apiGet<T>(p);
      if (current()) setState({ data: result, error: null, notFound: false });
    } catch (e) {
      if (!current()) return;
      // 409 = account already linked to another Clerk identity (Worker
      // resolveStudent): a blocked state like 404, not a transient failure —
      // retrying can never fix it, so surface it as notFound (BlockedScreen /
      // Login kick-out) instead of an endless error/loading loop.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        setState({ data: undefined, error: null, notFound: true });
      } else {
        setState({ data: undefined, error: e instanceof ApiError ? e : null, notFound: false });
      }
    }
  }, []);

  useEffect(() => {
    setState({ data: undefined, error: null, notFound: false });
    void load();
  }, [path, load]);

  useEffect(() => {
    const onChange = () => void load();
    window.addEventListener(API_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(API_CHANGED_EVENT, onChange);
  }, [load]);

  return state;
}
