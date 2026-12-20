// API shapes returned by the Cloudflare Worker API (Hono + Drizzle + D1).

export interface MeProfile {
  _id: string;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
  phone: string | null;
  prn: string | null;
  email: string | null;
  role: "student" | "admin" | "scorer";
  mustChangePassword: boolean;
  isRegistered: boolean;
}

export interface PublicSummary {
  _id: string;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
}

export interface SportFormat {
  code: string;
  label: string;
  sport: string;
  squadSize: number;
  kind: "team" | "duo" | "single";
}

export type TeamRelation = "captain" | "member" | "pending" | "declined" | "none";

export interface EnrichedTeam {
  _id: string;
  name: string;
  branch: string;
  formatCode: string;
  sport: string;
  formatLabel: string;
  squadSize: number;
  kind: string;
  status: string;
  note: string | null;
  captain: PublicSummary | null;
  captainPhone: string | null;
  memberCount: number;
  slotsLeft: number;
  isFull: boolean;
  preview: { _id: string; initials: string }[];
  pendingCount: number;
  myRelation: TeamRelation;
}

export type MyTeamRow = EnrichedTeam & {
  myRole: "captain" | "member";
};

export interface TeamFeedResponse {
  teams: EnrichedTeam[];
  totalBranchTeams: number;
}

export interface AdminTeamsResponse {
  teams: EnrichedTeam[];
  totalTeams: number;
}

export interface RosterRow {
  _id: string;
  initials: string;
  name: string;
  isCaptain: boolean;
  branch: string;
  year: string;
  roll: string;
  phone: string | null;
}

export interface JoinRequestRow {
  _id: string;
  teamId?: string;
  status: "pending" | "approved" | "declined";
  student: PublicSummary | null;
  phone: string | null;
}

export interface TeamDetail {
  team: EnrichedTeam;
  roster: RosterRow[];
}

export interface AdminTeamDetail extends TeamDetail {
  pendingRequests: JoinRequestRow[];
  decidedCount: number;
}

export interface AdminStats {
  fullTeamCount: number;
  totalTeamCount: number;
  totalPlayerSlots: number;
  fixtureCount?: number;
}

export interface CreateTeamPayload {
  name: string;
  formatCode: string;
  note?: string;
}

export interface CreateTeamResponse {
  teamId: string;
}

export interface SendJoinRequestResponse {
  requestId: string;
}

export interface DecideJoinRequestPayload {
  requestId: string;
  decision: "approved" | "declined";
}

export interface UpdateProfilePayload {
  phone?: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}
