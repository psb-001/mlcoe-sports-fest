// HTTP client for the Cloudflare Worker API (D1-backed students/teams).
// Sends the Clerk session JWT; Convex is only used for live-score fixtures.

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Returned by useMe-style queries when the Worker says "not registered". */
export const API_CHANGED_EVENT = "mlcoe-api-changed";

export function bumpApiVersion() {
  window.dispatchEvent(new Event(API_CHANGED_EVENT));
}

async function clerkToken(): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clerk = (window as any).Clerk as
      | { session?: { getToken: () => Promise<string | null> } }
      | undefined;
    return (await clerk?.session?.getToken()) ?? null;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await clerkToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init?.body && typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error || "Something went wrong. Please try again.");
  }
  return data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: "GET" });
}

export async function apiMutate<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const result = await apiFetch<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  bumpApiVersion();
  return result;
}

/** Error message for UI rendering (Worker errors carry a plain `error` string). */
export function apiErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) {
    const m = e.message.split("\n").filter(Boolean).pop() ?? e.message;
    return m.replace(/^\[.*?\]\s*/, "").replace(/^Error:\s*/, "");
  }
  return "Something went wrong. Please try again.";
}
