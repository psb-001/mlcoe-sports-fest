import { and, asc, count, desc, eq, inArray, or } from "drizzle-orm";
import {
  type AppDb,
  type FormatRow,
  type StudentRow,
  type TeamRow,
  joinRequests,
  sportFormats,
  students,
  teamMembers,
  teams,
} from "../db";
import { type PublicSummary, publicSummary } from "../lib";

export type TeamRelation = "captain" | "member" | "pending" | "declined" | "none";

export interface EnrichedTeam {
  _id: string;
  name: string;
  branch: string;
  formatCode: string;
  sport: string;
  formatLabel: string;
  squadSize: number;
  kind: "team" | "duo" | "single";
  status: "forming" | "full" | "closed";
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

/**
 * Chunk `IN (...)` queries to stay safely below Cloudflare D1's 100-bind-parameter
 * limit per SQL statement while executing in a single query for typical sizes.
 */
export async function queryInChunks<T, R>(
  items: readonly T[],
  runChunk: (chunk: T[]) => Promise<R[]>,
  chunkSize = 80,
): Promise<R[]> {
  if (items.length === 0) return [];
  if (items.length <= chunkSize) return runChunk([...items]);
  const out: R[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const rows = await runChunk(items.slice(i, i + chunkSize));
    out.push(...rows);
  }
  return out;
}

export async function getFormat(db: AppDb, code: string): Promise<FormatRow | null> {
  return db
    .select()
    .from(sportFormats)
    .where(eq(sportFormats.code, code))
    .limit(1)
    .then((rows) => rows[0] ?? null);
}

export async function getTeamById(db: AppDb, teamId: string): Promise<TeamRow | null> {
  return db
    .select()
    .from(teams)
    .where(eq(teams.id, teamId))
    .limit(1)
    .then((rows) => rows[0] ?? null);
}

export async function isTeamMember(db: AppDb, teamId: string, userId: string): Promise<boolean> {
  const row = await db
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1)
    .then((rows) => rows[0] ?? null);
  return row !== null;
}

export async function getMemberCount(db: AppDb, teamId: string): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(teamMembers)
    .where(eq(teamMembers.teamId, teamId))
    .then((rows) => rows[0]);
  return row?.n ?? 0;
}

/** Capacity rule shared by send-request and approve-request. */
export async function teamIsFull(db: AppDb, team: TeamRow): Promise<boolean> {
  if (team.status === "closed" || team.status === "full") return true;
  const format = await getFormat(db, team.formatCode);
  if (!format) return false;
  return (await getMemberCount(db, team.id)) >= format.squadSize;
}

/**
 * Batch-enrich a list of teams with ZERO N+1 queries (4 total queries for up to
 * 80 teams: sport_formats, team_members, students, join_requests).
 */
export async function enrichTeamsBatch(
  db: AppDb,
  teamList: readonly TeamRow[],
  viewer: StudentRow,
  opts?: { includeCaptainPhone?: boolean },
): Promise<EnrichedTeam[]> {
  if (teamList.length === 0) return [];

  const teamIds = Array.from(new Set(teamList.map((t) => t.id)));
  const formatCodes = Array.from(new Set(teamList.map((t) => t.formatCode)));

  // 1. Load sport formats + team members + relevant join requests in parallel
  const [formatRows, memberRows, requestRows] = await Promise.all([
    queryInChunks(formatCodes, (chunk) =>
      db.select().from(sportFormats).where(inArray(sportFormats.code, chunk)),
    ),
    queryInChunks(teamIds, (chunk) =>
      db
        .select()
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, chunk))
        .orderBy(asc(teamMembers.createdAt)),
    ),
    queryInChunks(teamIds, (chunk) =>
      db
        .select()
        .from(joinRequests)
        .where(
          and(
            inArray(joinRequests.teamId, chunk),
            or(eq(joinRequests.studentId, viewer.id), eq(joinRequests.status, "pending")),
          ),
        )
        .orderBy(desc(joinRequests.createdAt)),
    ),
  ]);

  const formatByCode = new Map<string, FormatRow>();
  for (const f of formatRows) formatByCode.set(f.code, f);

  const memberCountByTeam = new Map<string, number>();
  const previewIdsByTeam = new Map<string, string[]>();
  const viewerMemberTeamIds = new Set<string>();

  for (const m of memberRows) {
    memberCountByTeam.set(m.teamId, (memberCountByTeam.get(m.teamId) ?? 0) + 1);
    if (m.userId === viewer.id) viewerMemberTeamIds.add(m.teamId);
    const list = previewIdsByTeam.get(m.teamId);
    if (!list) {
      previewIdsByTeam.set(m.teamId, [m.userId]);
    } else if (list.length < 3) {
      list.push(m.userId);
    }
  }

  // 2. Load all needed students (captains + preview members) in one batch query
  const studentIdSet = new Set<string>();
  for (const t of teamList) studentIdSet.add(t.captainId);
  for (const ids of previewIdsByTeam.values()) {
    for (const id of ids) studentIdSet.add(id);
  }
  const studentRows = await queryInChunks(Array.from(studentIdSet), (chunk) =>
    db.select().from(students).where(inArray(students.id, chunk)),
  );
  const studentById = new Map<string, StudentRow>();
  for (const s of studentRows) studentById.set(s.id, s);

  // 3. Index viewer's latest join request status and pending count per team
  const viewerLatestStatusByTeam = new Map<string, string>();
  const pendingCountByTeam = new Map<string, number>();
  for (const r of requestRows) {
    if (r.status === "pending") {
      pendingCountByTeam.set(r.teamId, (pendingCountByTeam.get(r.teamId) ?? 0) + 1);
    }
    if (r.studentId === viewer.id && !viewerLatestStatusByTeam.has(r.teamId)) {
      viewerLatestStatusByTeam.set(r.teamId, r.status);
    }
  }

  const includeCaptainPhone = opts?.includeCaptainPhone === true;

  return teamList.map((team) => {
    const format = formatByCode.get(team.formatCode);
    const captain = studentById.get(team.captainId) ?? null;
    const memberCount = memberCountByTeam.get(team.id) ?? 0;
    const squadSize = format?.squadSize ?? 0;

    const preview: { _id: string; initials: string }[] = [];
    for (const uid of previewIdsByTeam.get(team.id) ?? []) {
      const s = studentById.get(uid);
      if (s) preview.push({ _id: s.id, initials: s.initials });
    }

    let myRelation: TeamRelation = "none";
    if (team.captainId === viewer.id) {
      myRelation = "captain";
    } else if (viewerMemberTeamIds.has(team.id)) {
      myRelation = "member";
    } else {
      const latestStatus = viewerLatestStatusByTeam.get(team.id);
      if (latestStatus === "pending") myRelation = "pending";
      else if (latestStatus === "declined") myRelation = "declined";
    }

    const canSeePending = viewer.role === "admin" || myRelation === "captain";
    const pendingCount = canSeePending ? (pendingCountByTeam.get(team.id) ?? 0) : 0;
    const isFull = team.status === "full" || (squadSize > 0 && memberCount >= squadSize);

    return {
      _id: team.id,
      name: team.name,
      branch: team.branch,
      formatCode: team.formatCode,
      sport: team.sport,
      formatLabel: format?.label ?? team.formatCode,
      squadSize,
      kind: format?.kind ?? "team",
      status: team.status,
      note: team.note,
      captain: captain ? publicSummary(captain) : null,
      captainPhone: includeCaptainPhone ? (captain?.phone ?? null) : null,
      memberCount,
      slotsLeft: Math.max(0, squadSize - memberCount),
      isFull,
      preview,
      pendingCount,
      myRelation,
    };
  });
}

export async function enrichTeam(
  db: AppDb,
  team: TeamRow,
  viewer: StudentRow,
  opts?: { includeCaptainPhone?: boolean },
): Promise<EnrichedTeam> {
  const [enriched] = await enrichTeamsBatch(db, [team], viewer, opts);
  return enriched;
}

/** Single-query JOIN roster for a team with phone privacy enforcement. */
export async function getEnrichedRoster(
  db: AppDb,
  team: TeamRow,
  canSeePhone: boolean,
): Promise<RosterRow[]> {
  const rows = await db
    .select({
      isCaptain: teamMembers.isCaptain,
      student: students,
    })
    .from(teamMembers)
    .innerJoin(students, eq(students.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, team.id))
    .orderBy(asc(teamMembers.createdAt));

  return rows.map(({ isCaptain, student }) => ({
    _id: student.id,
    initials: student.initials,
    name: student.name,
    isCaptain: isCaptain === 1 || team.captainId === student.id,
    branch: student.branch,
    year: student.year,
    roll: student.roll,
    phone: canSeePhone ? student.phone : null,
  }));
}

/** Single-query LEFT JOIN join-requests list for a team. */
export async function getJoinRequestsForTeam(
  db: AppDb,
  teamId: string,
  opts?: { includeTeamId?: boolean },
): Promise<JoinRequestRow[]> {
  const rows = await db
    .select({
      id: joinRequests.id,
      status: joinRequests.status,
      student: students,
    })
    .from(joinRequests)
    .leftJoin(students, eq(students.id, joinRequests.studentId))
    .where(eq(joinRequests.teamId, teamId))
    .orderBy(desc(joinRequests.createdAt));

  return rows.map((r) => ({
    _id: r.id,
    ...(opts?.includeTeamId ? { teamId } : {}),
    status: r.status,
    student: r.student ? publicSummary(r.student) : null,
    phone: r.student?.phone ?? null,
  }));
}
