// API shapes returned by the Cloudflare Worker (D1). Field-for-field the
// same shapes the old Convex functions returned, so pages barely changed.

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
  fixtureCount: number;
}
