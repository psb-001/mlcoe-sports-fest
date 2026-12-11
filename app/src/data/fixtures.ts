// Fixture store - shared by the admin fixtures manager (write) and the
// public sport pages (read). Prototype persistence: localStorage; swap for
// Supabase `fixtures` table queries in Phase 2 (same shape).

import { SPORT_FORMATS, TEAMS, fmtOf, type Team } from "./mock";

export type FixtureStatus = "scheduled" | "live" | "completed";

export interface Fixture {
  id: string;
  sport: string; // e.g. "Cricket"
  formatCode: string;
  teamAId: string;
  teamBId: string;
  stage: string; // League | Qualifier | Semi-final | Final | custom
  date: string; // ISO yyyy-mm-dd or "" = TBC
  venue: string;
  status: FixtureStatus;
  scoreA: string;
  scoreB: string;
}

const KEY = "mlcoe-fixtures-v1";

export const SPORT_ORDER = ["Cricket", "Football", "Volleyball", "Kabaddi", "Kho-Kho", "Badminton", "Table Tennis", "Chess"];
export const FIXTURE_STAGES = ["League", "Qualifier", "Semi-final", "Final"];

export function teamsForSport(sport: string): Team[] {
  return TEAMS.filter((t) => fmtOf(t).sport === sport);
}

export function formatsForSport(sport: string) {
  return SPORT_FORMATS.filter((f) => f.sport === sport);
}

/** Seed: pair up consecutively registered teams per sport (mock phase). */
function seedFixtures(): Fixture[] {
  const out: Fixture[] = [];
  for (const sport of SPORT_ORDER) {
    const teams = teamsForSport(sport);
    for (let i = 0; i + 1 < teams.length; i += 2) {
      out.push({
        id: `fx-${teams[i].id}-${teams[i + 1].id}`,
        sport,
        formatCode: teams[i].formatCode,
        teamAId: teams[i].id,
        teamBId: teams[i + 1].id,
        stage: "League",
        date: "",
        venue: "",
        status: "scheduled",
        scoreA: "",
        scoreB: "",
      });
    }
  }
  // Demo match-day state so live/recent sections are visible before the
  // backend lands (admins overwrite these from the fixtures manager).
  out.push(
    {
      id: "fx-demo-football-completed", sport: "Football", formatCode: "football",
      teamAId: "t2", teamBId: "t6", stage: "League", date: "2026-12-11",
      venue: "Main Football Ground", status: "completed", scoreA: "2", scoreB: "1",
    },
    {
      id: "fx-demo-badminton-live", sport: "Badminton", formatCode: "badminton-doubles",
      teamAId: "t4", teamBId: "t5", stage: "League", date: "2026-12-11",
      venue: "Indoor Court 1", status: "live", scoreA: "18", scoreB: "16",
    },
  );
  return out;
}

export function loadFixtures(): Fixture[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Dedupe defensively: by id, and by identical pairing+stage+date+venue
        // (guards against any double-seed producing duplicate fixtures).
        const seen = new Set<string>();
        return (parsed as Fixture[]).filter((f) => {
          const key = `${f.sport}|${f.teamAId}|${f.teamBId}|${f.stage}|${f.date}|${f.venue}`;
          if (seen.has(f.id) || seen.has(key)) return false;
          seen.add(f.id);
          seen.add(key);
          return true;
        });
      }
    }
  } catch {
    /* corrupted storage - fall through to seed */
  }
  const seeded = seedFixtures();
  saveFixtures(seeded);
  return seeded;
}

export function saveFixtures(list: Fixture[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable (private mode) - fixtures simply won't persist */
  }
}

export function fixturesForSport(list: Fixture[], sport: string): Fixture[] {
  return list.filter((f) => f.sport === sport);
}

export function teamName(id: string): string {
  return TEAMS.find((t) => t.id === id)?.name ?? "TBD";
}

export function fixtureStatusLabel(status: FixtureStatus): string {
  return status === "live" ? "Live" : status === "completed" ? "Completed" : "Scheduled";
}

export function formatFixtureDate(iso: string): string {
  if (!iso) return "Date TBC";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "Date TBC";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
