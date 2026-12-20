// HTTP client for the Cloudflare Worker API (Hono + Drizzle + D1).
// Authentication rides on Better Auth's httpOnly session cookie via
// `credentials: "include"`. Cache invalidation is handled by TanStack Query.

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch (err) {
    if (isAbortError(err) || init?.signal?.aborted) {
      throw err;
    }
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  const data = (await res.json().catch(() => null)) as
    | { error?: string; message?: string }
    | null;

  if (!res.ok) {
    const msg =
      (typeof data?.error === "string" && data.error) ||
      (typeof data?.message === "string" && data.message) ||
      "Something went wrong. Please try again.";
    throw new ApiError(res.status, msg);
  }

  return data as T;
}

export async function apiGet<T>(
  path: string,
  init?: { signal?: AbortSignal },
): Promise<T> {
  return apiFetch<T>(path, { method: "GET", signal: init?.signal });
}

export async function apiMutate<T>(
  path: string,
  body?: unknown,
  method: "POST" | "PATCH" | "PUT" | "DELETE" = "POST",
  init?: { signal?: AbortSignal },
): Promise<T> {
  return apiFetch<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: init?.signal,
  });
}

/** Extracts a clean user-facing error message from Worker, Convex, or Better Auth errors. */
export function apiErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (
    typeof e === "object" &&
    e !== null &&
    "data" in e &&
    typeof (e as { data: unknown }).data === "string" &&
    (e as { data: string }).data.trim()
  ) {
    return (e as { data: string }).data;
  }
  if (e instanceof Error && e.message) {
    const line = e.message.split("\n").filter(Boolean).pop() ?? e.message;
    return line.replace(/^\[.*?\]\s*/, "").replace(/^Error:\s*/, "");
  }
  if (
    typeof e === "object" &&
    e !== null &&
    "message" in e &&
    typeof (e as { message: unknown }).message === "string" &&
    (e as { message: string }).message.trim()
  ) {
    return (e as { message: string }).message;
  }
  return "Something went wrong. Please try again.";
}
