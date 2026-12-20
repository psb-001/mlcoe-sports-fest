// HTTP client for the Cloudflare Worker API (Hono + Drizzle + D1).
// Authentication rides on Better Auth's httpOnly session cookie via
// `credentials: "include"`. Cache invalidation is handled by TanStack Query.

const API_FETCH_TIMEOUT_MS = 15_000;
const CAPTIVE_PORTAL_MESSAGE =
  "Unexpected server response — check your Wi-Fi connection and try again.";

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
  const callerSignal = init?.signal;
  if (callerSignal?.aborted) {
    throw callerSignal.reason instanceof Error
      ? callerSignal.reason
      : new DOMException("The operation was aborted.", "AbortError");
  }

  const headers = new Headers(init?.headers);
  if (init?.body && typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, API_FETCH_TIMEOUT_MS);

  try {
    let res: Response;
    try {
      res = await fetch(path, {
        ...init,
        headers,
        credentials: "include",
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new ApiError(408, "Request timed out. Check your connection and try again.");
      }
      if (isAbortError(err) || callerSignal?.aborted) {
        throw err;
      }
      throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
    }

    const contentType = res.headers.get("content-type") ?? "";
    const isJson = contentType.toLowerCase().includes("application/json");

    if (!res.ok) {
      let errData: { error?: unknown; message?: unknown } | null = null;
      if (isJson) {
        errData = (await res.json().catch(() => null)) as {
          error?: unknown;
          message?: unknown;
        } | null;
      }
      const msg =
        (typeof errData?.error === "string" && errData.error) ||
        (typeof errData?.message === "string" && errData.message) ||
        (res.status === 429
          ? "Too many requests. Please wait a moment and try again."
          : "Something went wrong. Please try again.");
      throw new ApiError(res.status, msg);
    }

    if (res.status === 204) {
      return null as T;
    }

    if (!isJson) {
      throw new ApiError(502, CAPTIVE_PORTAL_MESSAGE);
    }

    let data: unknown;
    try {
      data = await res.json();
    } catch (err) {
      if (timedOut) {
        throw new ApiError(408, "Request timed out. Check your connection and try again.");
      }
      if (isAbortError(err) || callerSignal?.aborted) {
        throw err;
      }
      throw new ApiError(502, CAPTIVE_PORTAL_MESSAGE);
    }

    if (data === null || data === undefined) {
      throw new ApiError(502, CAPTIVE_PORTAL_MESSAGE);
    }

    return data as T;
  } finally {
    globalThis.clearTimeout(timeoutId);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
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
