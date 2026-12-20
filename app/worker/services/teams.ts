import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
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

interface StudentLookupRow {
  id: string;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
  phone?: string | null;
}

/**
 * Chunk `IN (...)` queries to stay safely below Cloudflare D1's 100-bind-parameter
 * limit per SQL statement while executing chunks in parallel (bounded concurrency).
 */
export async function queryInChunks<T, R>(
  items: readonly T[],
  runChunk: (chunk: T[]) => Promise<R[]>,
  chunkSize = 80,
  concurrency = 4,
): Promise<R[]> {
  if (items.length === 0) return [];
  if (items.length <= chunkSize) return runChunk([...items]);

  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }

  const results: R[][] = new Array(chunks.length);
  let nextIdx = 0;
  const workerCount = Math.min(concurrency, chunks.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < chunks.length) {
        const current = nextIdx++;
        results[current] = await runChunk(chunks[current]);
      }
    }),
  );

  return results.flat();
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
 * Batch-enrich a list of teams with ZERO N+1 queries and minimal join_requests fan-out:
 * - Viewer's own join requests are queried strictly by `student_id = viewer.id`.
 * - Pending counts are aggregated via `GROUP BY team_id` ONLY for teams the viewer captains
 *   (or all teams for admin), hitting the partial index `idx_join_requests_pending_team`.
 * - Only public student columns are selected (plus `phone` solely when `includeCaptainPhone` is true).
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
  const captainTeamIds =
    viewer.role === "admin"
      ? teamIds
      : Array.from(new Set(teamList.filter((t) => t.captainId === viewer.id).map((t) => t.id)));

  // 1. Load sport formats, team members, viewer's own join requests, and captain-only pending counts in parallel.
  const [formatRows, memberRows, viewerRequestRows, pendingCountRows] = await Promise.all([
    queryInChunks(formatCodes, (chunk) =>
      db.select().from(sportFormats).where(inArray(sportFormats.code, chunk)),
    ),
    queryInChunks(teamIds, (chunk) =>
      db
        .select({
          teamId: teamMembers.teamId,
          userId: teamMembers.userId,
          isCaptain: teamMembers.isCaptain,
          createdAt: teamMembers.createdAt,
        })
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, chunk))
        .orderBy(asc(teamMembers.createdAt)),
    ),
    queryInChunks(teamIds, (chunk) =>
      db
        .select({
          teamId: joinRequests.teamId,
          status: joinRequests.status,
        })
        .from(joinRequests)
        .where(and(eq(joinRequests.studentId, viewer.id), inArray(joinRequests.teamId, chunk)))
        .orderBy(desc(joinRequests.createdAt)),
    ),
    captainTeamIds.length > 0
      ? queryInChunks(captainTeamIds, (chunk) =>
          db
            .select({
              teamId: joinRequests.teamId,
              cnt: count(),
            })
            .from(joinRequests)
            .where(and(eq(joinRequests.status, "pending"), inArray(joinRequests.teamId, chunk)))
            .groupBy(joinRequests.teamId),
        )
      : Promise.resolve([]),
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

  // 2. Load ONLY public student columns (+ phone strictly when includeCaptainPhone is requested).
  const includeCaptainPhone = opts?.includeCaptainPhone === true;
  const studentIdSet = new Set<string>();
  for (const t of teamList) studentIdSet.add(t.captainId);
  for (const ids of previewIdsByTeam.values()) {
    for (const id of ids) studentIdSet.add(id);
  }

  const studentRows: StudentLookupRow[] = includeCaptainPhone
    ? await queryInChunks(Array.from(studentIdSet), (chunk) =>
        db
          .select({
            id: students.id,
            name: students.name,
            initials: students.initials,
            branch: students.branch,
            year: students.year,
            roll: students.roll,
            phone: students.phone,
          })
          .from(students)
          .where(inArray(students.id, chunk)),
      )
    : await queryInChunks(Array.from(studentIdSet), (chunk) =>
        db
          .select({
            id: students.id,
            name: students.name,
            initials: students.initials,
            branch: students.branch,
            year: students.year,
            roll: students.roll,
          })
          .from(students)
          .where(inArray(students.id, chunk)),
      );

  const studentById = new Map<string, StudentLookupRow>();
  for (const s of studentRows) studentById.set(s.id, s);

  // 3. Index viewer's latest join request status and pending count per team.
  const viewerLatestStatusByTeam = new Map<string, string>();
  for (const r of viewerRequestRows) {
    if (!viewerLatestStatusByTeam.has(r.teamId)) {
      viewerLatestStatusByTeam.set(r.teamId, r.status);
    }
  }

  const pendingCountByTeam = new Map<string, number>();
  for (const r of pendingCountRows) {
    pendingCountByTeam.set(r.teamId, Number(r.cnt));
  }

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

/** Single-query JOIN roster for a team with projected columns and phone privacy enforcement. */
export async function getEnrichedRoster(
  db: AppDb,
  team: TeamRow,
  canSeePhone: boolean,
): Promise<RosterRow[]> {
  if (canSeePhone) {
    const rows = await db
      .select({
        isCaptain: teamMembers.isCaptain,
        id: students.id,
        initials: students.initials,
        name: students.name,
        branch: students.branch,
        year: students.year,
        roll: students.roll,
        phone: students.phone,
      })
      .from(teamMembers)
      .innerJoin(students, eq(students.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, team.id))
      .orderBy(asc(teamMembers.createdAt));

    return rows.map((r) => ({
      _id: r.id,
      initials: r.initials,
      name: r.name,
      isCaptain: r.isCaptain === 1 || team.captainId === r.id,
      branch: r.branch,
      year: r.year,
      roll: r.roll,
      phone: r.phone,
    }));
  }

  const rows = await db
    .select({
      isCaptain: teamMembers.isCaptain,
      id: students.id,
      initials: students.initials,
      name: students.name,
      branch: students.branch,
      year: students.year,
      roll: students.roll,
    })
    .from(teamMembers)
    .innerJoin(students, eq(students.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, team.id))
    .orderBy(asc(teamMembers.createdAt));

  return rows.map((r) => ({
    _id: r.id,
    initials: r.initials,
    name: r.name,
    isCaptain: r.isCaptain === 1 || team.captainId === r.id,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
    phone: null,
  }));
}

/** Single-query LEFT JOIN join-requests list for a team (captain/admin only). */
export async function getJoinRequestsForTeam(
  db: AppDb,
  teamId: string,
  opts?: { includeTeamId?: boolean },
): Promise<JoinRequestRow[]> {
  const rows = await db
    .select({
      id: joinRequests.id,
      status: joinRequests.status,
      studentId: students.id,
      studentName: students.name,
      studentInitials: students.initials,
      studentBranch: students.branch,
      studentYear: students.year,
      studentRoll: students.roll,
      studentPhone: students.phone,
    })
    .from(joinRequests)
    .leftJoin(students, eq(students.id, joinRequests.studentId))
    .where(eq(joinRequests.teamId, teamId))
    .orderBy(desc(joinRequests.createdAt));

  return rows.map((r) => ({
    _id: r.id,
    ...(opts?.includeTeamId ? { teamId } : {}),
    status: r.status,
    student: r.studentId
      ? publicSummary({
          id: r.studentId,
          name: r.studentName!,
          initials: r.studentInitials!,
          branch: r.studentBranch!,
          year: r.studentYear!,
          roll: r.studentRoll!,
        })
      : null,
    phone: r.studentPhone ?? null,
  }));
}
