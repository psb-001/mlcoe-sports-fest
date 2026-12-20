import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && NON_RETRYABLE_STATUSES.has(error.status)) {
          return false;
        }
        return failureCount < 1;
      },
      retryDelay: (attempt) =>
        Math.min(1000 * 2 ** attempt, 8000) + Math.floor(Math.random() * 500),
    },
  },
});

export const queryKeys = {
  me: ["me"] as const,
  formats: ["sports", "formats"] as const,
  teams: {
    all: ["teams"] as const,
    mine: ["teams", "mine"] as const,
    feedRoot: ["teams", "feed"] as const,
    feed: (sport?: string, search?: string) =>
      ["teams", "feed", sport || "", (search ?? "").trim()] as const,
    detail: (id: string) => ["teams", "detail", id] as const,
    joinRequests: (id: string) => ["teams", "joinRequests", id] as const,
    admin: (sport?: string, status?: string, search?: string) =>
      [
        "teams",
        "admin",
        {
          sport: sport || "",
          status: status || "all",
          search: (search ?? "").trim(),
        },
      ] as const,
    adminDetail: (id: string) => ["teams", "adminDetail", id] as const,
  },
  admin: {
    stats: ["admin", "stats"] as const,
  },
  sanity: {
    gallery: ["sanity", "gallery"] as const,
    volunteers: ["sanity", "volunteers"] as const,
  },
} as const;
