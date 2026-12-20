import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { TEAM_ID_RE } from "../data/sports";
import { ApiError, apiErrorMessage, apiGet, apiMutate } from "./client";
import { queryKeys } from "./queryClient";
import type {
  AdminStats,
  AdminTeamDetail,
  AdminTeamsResponse,
  ChangePasswordPayload,
  CreateTeamPayload,
  CreateTeamResponse,
  DecideJoinRequestPayload,
  JoinRequestRow,
  MeProfile,
  MyTeamRow,
  SendJoinRequestResponse,
  SportFormat,
  TeamDetail,
  TeamFeedResponse,
  UpdateProfilePayload,
} from "./types";

/* ============================ Queries ============================ */

export function useMeQuery(enabled = true) {
  return useQuery<MeProfile, ApiError>({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => apiGet<MeProfile>("/api/me", { signal }),
    staleTime: 5 * 60_000,
    enabled,
  });
}

export function useSportFormatsQuery() {
  return useQuery<SportFormat[], ApiError>({
    queryKey: queryKeys.formats,
    queryFn: ({ signal }) => apiGet<SportFormat[]>("/api/sports/formats", { signal }),
    staleTime: Infinity,
  });
}

export function useMyTeamsQuery(enabled = true) {
  return useQuery<MyTeamRow[], ApiError>({
    queryKey: queryKeys.teams.mine,
    queryFn: ({ signal }) => apiGet<MyTeamRow[]>("/api/teams/mine", { signal }),
    enabled,
  });
}

export function useTeamFeedQuery(params?: { sport?: string; search?: string }) {
  const sport = params?.sport && params.sport !== "All sports" ? params.sport : undefined;
  const search = params?.search?.trim() || undefined;

  return useQuery<TeamFeedResponse, ApiError>({
    queryKey: queryKeys.teams.feed(sport, search),
    queryFn: ({ signal }) => {
      const sp = new URLSearchParams();
      if (sport) sp.set("sport", sport);
      if (search) sp.set("search", search);
      const qs = sp.toString();
      return apiGet<TeamFeedResponse>(qs ? `/api/teams/feed?${qs}` : "/api/teams/feed", { signal });
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useTeamDetailQuery(teamId: string | undefined) {
  const validId = teamId && TEAM_ID_RE.test(teamId) ? teamId : undefined;

  return useQuery<TeamDetail, ApiError>({
    queryKey: queryKeys.teams.detail(validId ?? ""),
    queryFn: ({ signal }) => apiGet<TeamDetail>(`/api/teams/${validId}`, { signal }),
    enabled: Boolean(validId),
  });
}

export function useJoinRequestsQuery(teamId: string | undefined, enabled: boolean) {
  const validId = teamId && TEAM_ID_RE.test(teamId) ? teamId : undefined;

  return useQuery<JoinRequestRow[], ApiError>({
    queryKey: queryKeys.teams.joinRequests(validId ?? ""),
    queryFn: ({ signal }) =>
      apiGet<JoinRequestRow[]>(`/api/teams/${validId}/join-requests`, { signal }),
    enabled: Boolean(validId) && enabled,
  });
}

export function useAdminTeamsQuery(
  params: { sport?: string; status?: string; search?: string } = {},
  enabled = true,
) {
  const sport = params.sport && params.sport !== "All" ? params.sport : undefined;
  const rawStatus = (params.status ?? "all").toLowerCase();
  const status = rawStatus === "full" || rawStatus === "forming" ? rawStatus : "all";
  const search = params.search?.trim() || undefined;

  return useQuery<AdminTeamsResponse, ApiError>({
    queryKey: queryKeys.teams.admin(sport, status, search),
    queryFn: ({ signal }) => {
      const sp = new URLSearchParams();
      if (sport) sp.set("sport", sport);
      sp.set("status", status);
      if (search) sp.set("search", search);
      return apiGet<AdminTeamsResponse>(`/api/teams/admin?${sp.toString()}`, { signal });
    },
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAdminTeamDetailQuery(teamId: string | undefined) {
  const validId = teamId && TEAM_ID_RE.test(teamId) ? teamId : undefined;

  return useQuery<AdminTeamDetail, ApiError>({
    queryKey: queryKeys.teams.adminDetail(validId ?? ""),
    queryFn: ({ signal }) =>
      apiGet<AdminTeamDetail>(`/api/teams/${validId}/admin-team`, { signal }),
    enabled: Boolean(validId),
  });
}

export function useAdminStatsQuery(enabled = true) {
  return useQuery<AdminStats, ApiError>({
    queryKey: queryKeys.admin.stats,
    queryFn: ({ signal }) => apiGet<AdminStats>("/api/admin/stats", { signal }),
    enabled,
  });
}

/* =========================== Mutations =========================== */

export function useCreateTeamMutation() {
  const qc = useQueryClient();

  return useMutation<CreateTeamResponse, ApiError, CreateTeamPayload>({
    mutationFn: (payload) => apiMutate<CreateTeamResponse>("/api/teams", payload, "POST"),
    onSuccess: async () => {
      toast.success("Team created!");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.feedRoot }),
        qc.invalidateQueries({ queryKey: queryKeys.admin.stats }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useSendJoinRequestMutation() {
  const qc = useQueryClient();

  return useMutation<SendJoinRequestResponse, ApiError, string>({
    mutationFn: (teamId) =>
      apiMutate<SendJoinRequestResponse>(`/api/teams/${teamId}/join-requests`, {}, "POST"),
    onSuccess: async (_data, teamId) => {
      toast.success("Join request sent!");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.teams.detail(teamId) }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.feedRoot }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useDecideJoinRequestMutation(teamId: string) {
  const qc = useQueryClient();

  return useMutation<null, ApiError, DecideJoinRequestPayload>({
    mutationFn: ({ requestId, decision }) =>
      apiMutate<null>(`/api/join-requests/${requestId}/decide`, { decision }, "POST"),
    onSuccess: async (_data, variables) => {
      toast.success(
        variables.decision === "approved" ? "Member approved!" : "Request declined",
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.teams.detail(teamId) }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.joinRequests(teamId) }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.feedRoot }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useKickMemberMutation(teamId: string) {
  const qc = useQueryClient();

  return useMutation<null, ApiError, string>({
    mutationFn: (userId) =>
      apiMutate<null>(`/api/teams/${teamId}/members/${userId}/kick`, {}, "POST"),
    onSuccess: async () => {
      toast.success("Member removed from roster");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.teams.detail(teamId) }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.feedRoot }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useDeleteTeamMutation() {
  const qc = useQueryClient();

  return useMutation<null, ApiError, string>({
    mutationFn: (teamId) => apiMutate<null>(`/api/teams/${teamId}`, {}, "DELETE"),
    onSuccess: (_data, teamId) => {
      toast.success("Team deleted");
      qc.removeQueries({ queryKey: queryKeys.teams.detail(teamId) });
      qc.removeQueries({ queryKey: queryKeys.teams.joinRequests(teamId) });
      void Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.feedRoot }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useUpdateProfileMutation() {
  const qc = useQueryClient();

  return useMutation<MeProfile, ApiError, UpdateProfilePayload>({
    mutationFn: (payload) => apiMutate<MeProfile>("/api/me/profile", payload, "PATCH"),
    onSuccess: async (updated) => {
      qc.setQueryData<MeProfile>(queryKeys.me, updated);
      toast.success("Phone number saved");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.me }),
        qc.invalidateQueries({ queryKey: queryKeys.teams.mine }),
      ]);
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}

export function useChangePasswordMutation() {
  const qc = useQueryClient();

  return useMutation<unknown, ApiError, ChangePasswordPayload>({
    mutationFn: (payload) => apiMutate<unknown>("/api/me/change-password", payload, "POST"),
    onSuccess: async () => {
      qc.setQueryData<MeProfile>(queryKeys.me, (prev) =>
        prev ? { ...prev, mustChangePassword: false } : prev,
      );
      toast.success("Password updated!");
      await qc.invalidateQueries({ queryKey: queryKeys.me });
    },
    onError: (err) => {
      toast.error(apiErrorMessage(err));
    },
  });
}
