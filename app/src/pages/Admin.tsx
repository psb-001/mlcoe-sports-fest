import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { Check, Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { useClerk } from "@clerk/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { useApiQuery } from "../api/hooks";
import type { AdminStats, AdminTeamDetail, EnrichedTeam } from "../api/types";
import { tintOf } from "../data/mock";
import { convexErrorMessage, useMe } from "../auth/session";
import {
  FIXTURE_STAGES,
  SPORT_ORDER,
  formatFixtureDate,
  formatsForSport,
} from "../data/fixtures";
import { Avatar } from "../components/ui";
import "./Dashboard.css"; /* .shell chrome (light sidebar/cards) - admin root is also .shell */
import "./Admin.css";

type FixtureRow = FunctionReturnType<typeof api.fixtures.listAdmin>[number];
type FixtureStatus = FixtureRow["status"];
const TEAM_ID_RE = /^[A-Za-z0-9]{20,}$/;

/** FY = first-year batch, SY = second-year batch (stored codes → display label). */
function yearLabel(year: string): string {
  if (year === "FY") return "First Year";
  if (year === "SY") return "Second Year";
  return year;
}

export default function AdminPage() {
  const navigate = useNavigate();
  const me = useMe();
  const { signOut } = useClerk();
  const logout = async () => {
    await signOut();
    navigate("/login?role=admin");
  };
  const [adminNav, setAdminNav] = useState("overview");
  const fxFormRef = useRef<HTMLFormElement | null>(null);

  /* Scroll-spy: keep the sidebar highlight on the section actually in view
     (clicking a nav link sets it too, but manual scrolling used to leave it stale). */
  useEffect(() => {
    const sections = [
      ["overview", "admin-overview"],
      ["teams", "admin-teams"],
      ["fixtures", "admin-fixtures"],
    ] as const;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        let current = "overview";
        for (const [key, id] of sections) {
          const el = document.getElementById(id);
          if (el && el.getBoundingClientRect().top + window.scrollY <= window.scrollY + 160) current = key;
        }
        setAdminNav(current);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  /* ---- registered teams filters (server-side, all branches) ---- */
  const [teamQuery, setTeamQuery] = useState("");
  const [teamSport, setTeamSport] = useState("All");
  const [teamStatus, setTeamStatus] = useState("All");
  const teamsParams = new URLSearchParams();
  if (teamSport !== "All") teamsParams.set("sport", teamSport);
  teamsParams.set("status", teamStatus === "Full" ? "full" : teamStatus === "Forming" ? "forming" : "all");
  if (teamQuery.trim()) teamsParams.set("search", teamQuery.trim());
  const teamsData = useApiQuery<{ teams: EnrichedTeam[]; totalTeams: number }>(
    `/api/teams/admin?${teamsParams.toString()}`,
  );
  const filteredTeams = teamsData?.teams ?? [];
  const totalTeams = teamsData?.totalTeams ?? 0;

  /* ---- stats (fixture count comes from Convex below) ---- */
  const statsData = useApiQuery<Omit<AdminStats, "fixtureCount">>("/api/admin/stats");

  /* ---- fixtures manager ---- */
  const allFixtures = useQuery(api.fixtures.listAdmin, {});
  const createFixture = useMutation(api.fixtures.createFixture);
  const updateFixture = useMutation(api.fixtures.updateFixture);
  const deleteFixtureMutation = useMutation(api.fixtures.deleteFixture);
  const [fxFilterSport, setFxFilterSport] = useState("All");
  const fixtures: FixtureRow[] = allFixtures ?? [];
  const visibleFixtures = fxFilterSport === "All" ? fixtures : fixtures.filter((f) => f.sport === fxFilterSport);
  const [fxSport, setFxSport] = useState("Cricket");
  const [fxFormat, setFxFormat] = useState("cricket");
  const [fxTeamA, setFxTeamA] = useState("");
  const [fxTeamB, setFxTeamB] = useState("");
  const [fxStage, setFxStage] = useState<string>("League");
  const [fxDate, setFxDate] = useState("");
  const [fxVenue, setFxVenue] = useState("");
  const [fxStatus, setFxStatus] = useState<FixtureStatus>("scheduled");
  const [fxScoreA, setFxScoreA] = useState("");
  const [fxScoreB, setFxScoreB] = useState("");
  const [fxError, setFxError] = useState("");
  const [fxSubmitting, setFxSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const fxPickerTeams = useApiQuery<{ teams: EnrichedTeam[]; totalTeams: number }>(
    `/api/teams/admin?sport=${encodeURIComponent(fxSport)}`,
  );
  const fxTeams = fxPickerTeams?.teams ?? [];
  const fxFormats = formatsForSport(fxSport);

  const pickFxSport = (sport: string) => {
    setFxSport(sport);
    setFxFormat(formatsForSport(sport)[0]?.code ?? "");
    setFxTeamA("");
    setFxTeamB("");
    setFxError("");
  };
  const resetFxForm = () => {
    setEditingId(null);
    setFxTeamA("");
    setFxTeamB("");
    setFxStage("League");
    setFxDate("");
    setFxVenue("");
    setFxStatus("scheduled");
    setFxScoreA("");
    setFxScoreB("");
    setFxError("");
  };
  const startEditFx = (fx: FixtureRow) => {
    setEditingId(fx._id);
    setFxSport(fx.sport);
    setFxFormat(fx.formatCode);
    setFxTeamA(fx.teamAId);
    setFxTeamB(fx.teamBId);
    setFxStage(fx.stage);
    setFxDate(fx.date);
    setFxVenue(fx.venue);
    setFxStatus(fx.status);
    setFxScoreA(fx.scoreA);
    setFxScoreB(fx.scoreB);
    setFxError("");
    /* The form sits above the list - bring it into view so the edit is obvious. */
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    fxFormRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };
  const submitFx = async (e: FormEvent) => {
    e.preventDefault();
    if (!fxTeamA || !fxTeamB) { setFxError("Pick both teams for this fixture."); return; }
    if (fxTeamA === fxTeamB) { setFxError("A team can't play itself - pick two different teams."); return; }
    if (!(FIXTURE_STAGES as readonly string[]).includes(fxStage)) {
      setFxError("Pick a valid stage.");
      return;
    }
    const teamAName = fxTeams.find((t) => t._id === fxTeamA)?.name ?? "";
    const teamBName = fxTeams.find((t) => t._id === fxTeamB)?.name ?? "";
    if (!teamAName || !teamBName) { setFxError("Pick both teams for this fixture."); return; }
    const args = {
      sport: fxSport,
      formatCode: fxFormat,
      teamAId: fxTeamA,
      teamBId: fxTeamB,
      teamAName,
      teamBName,
      stage: fxStage as FixtureRow["stage"],
      date: fxDate,
      venue: fxVenue,
      status: fxStatus,
      scoreA: fxScoreA,
      scoreB: fxScoreB,
    };
    setFxError("");
    setFxSubmitting(true);
    try {
      if (editingId) {
        await updateFixture({ fixtureId: editingId as Id<"fixtures">, ...args });
      } else {
        await createFixture(args);
      }
      resetFxForm();
    } catch (err) {
      setFxError(convexErrorMessage(err));
    } finally {
      setFxSubmitting(false);
    }
  };
  const deleteFx = async (fx: FixtureRow) => {
    if (!window.confirm(`Delete fixture "${fx.teamAName} vs ${fx.teamBName}"?`)) return;
    setFxError("");
    try {
      await deleteFixtureMutation({ fixtureId: fx._id as Id<"fixtures"> });
      if (editingId === fx._id) resetFxForm();
    } catch (err) {
      setFxError(convexErrorMessage(err));
    }
  };

  const stats = [
    { v: statsData ? String(statsData.fullTeamCount) : "…", l: "FULL SQUADS", d: "locked for fixtures" },
    { v: statsData ? String(statsData.totalTeamCount) : "…", l: "REGISTERED TEAMS", d: statsData ? `${statsData.fullTeamCount} squad${statsData.fullTeamCount === 1 ? "" : "s"} full` : "" },
    { v: allFixtures ? String(allFixtures.length) : "…", l: "FIXTURES", d: "managed below" },
    { v: statsData ? String(statsData.totalPlayerSlots) : "…", l: "PLAYERS REGISTERED", d: "across all squads" },
  ];

  return (
    <div className="shell admin-page">
      <aside className="sidenav">
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div className="brand-row">
            <Link to="/" aria-label="Go to home"><img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" style={{ width: "auto", display: "block", flex: "none" }} /></Link>
            <div>
              <div className="brand-name">MLCOE <em>Sports</em></div>
              <span
                style={{
                  display: "inline-block",
                  marginTop: 2,
                  background: "var(--danger)",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: 1,
                  padding: "2px 10px",
                  borderRadius: 999,
                }}
              >
                ADMIN
              </span>
            </div>
          </div>
          <nav className="navlist" aria-label="Admin">
            <a className={adminNav === "overview" ? "navitem active" : "navitem"} href="#admin-overview" onClick={() => setAdminNav("overview")}>
              Overview
            </a>
            <a className={adminNav === "teams" ? "navitem active" : "navitem"} href="#admin-teams" onClick={() => setAdminNav("teams")}>
              <span style={{ flex: 1 }}>Teams</span>
            </a>
            <a className={adminNav === "fixtures" ? "navitem active" : "navitem"} href="#admin-fixtures" onClick={() => setAdminNav("fixtures")}>
              <span style={{ flex: 1 }}>Fixtures</span>
              <span className="nav-badge">{fixtures.length}</span>
            </a>
            <span className="navitem nav-admin-locked" aria-disabled="true">
              <span>Announcements</span>
              <small>soon</small>
            </span>
          </nav>
        </div>
        <div className="usercard">
          <div className="urow">
            <Avatar ini={me?.initials ?? "?"} bg="var(--danger)" s={38} />
            <div>
              <div className="uname">{me?.name ?? "Organiser"}</div>
              <div className="usub">Organiser · Admin</div>
            </div>
          </div>
          <button type="button" className="logout" onClick={() => void logout()}>
            Log out →
          </button>
        </div>
      </aside>

      {/* Mobile chrome - the sidebar is hidden ≤980px, so nav + logout live here */}
      <header className="appbar-m admin-appbar-m">
        <span className="appbar-title">Admin <em>Portal</em></span>
        <button type="button" className="btn-o admin-mobile-logout" onClick={() => void logout()}>
          Log out
        </button>
      </header>
      <nav className="admin-mobile-nav" aria-label="Admin sections">
        <a className={adminNav === "overview" ? "chip active" : "chip"} href="#admin-overview" onClick={() => setAdminNav("overview")}>Overview</a>
        <a className={adminNav === "teams" ? "chip active" : "chip"} href="#admin-teams" onClick={() => setAdminNav("teams")}>Teams</a>
        <a className={adminNav === "fixtures" ? "chip active" : "chip"} href="#admin-fixtures" onClick={() => setAdminNav("fixtures")}>Fixtures</a>
      </nav>

      <main className="maincol" id="admin-overview">
        <div className="pagehead">
          <div>
            <div className="eyebrow-txt">Admin Portal</div>
            <h1>Fest <em>control</em></h1>
            <p className="sub">Registered teams and fixtures - everything organisers need in one place.</p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link className="btn-o" to="/">View public site</Link>
            <a className="btn-p" href="#admin-fixtures" onClick={() => setAdminNav("fixtures")}>
              <Plus size={16} /> New fixture
            </a>
          </div>
        </div>

        <div className="stats-row">
          {stats.map((s) => (
            <div className="card stat-card" key={s.l}>
              <span className="v">{s.v}</span>
              <span className="l">{s.l}</span>
              <span className="d">{s.d}</span>
            </div>
          ))}
        </div>

        <section className="card table-card" id="admin-teams" aria-label="All registered teams">
          <div className="admin-section-head">
            <div className="eyebrow-txt">Registered teams</div>
            <h2>Every team on the board</h2>
            <p className="admin-section-sub">{filteredTeams.length} of {totalTeams} teams · squad fill, captains &amp; pending requests at a glance · phones are admin-only</p>
          </div>
          <div className="admin-filters">
            <input
              className="search-pill"
              placeholder="Search team or captain…"
              value={teamQuery}
              onChange={(e) => setTeamQuery(e.target.value)}
              aria-label="Search registered teams"
            />
            <select className="search-pill" value={teamSport} onChange={(e) => setTeamSport(e.target.value)} aria-label="Filter teams by sport">
              <option value="All">Sport: All</option>
              {SPORT_ORDER.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="search-pill" value={teamStatus} onChange={(e) => setTeamStatus(e.target.value)} aria-label="Filter teams by squad status">
              <option value="All">Status: All</option>
              <option value="Forming">Forming</option>
              <option value="Full">Full squads only</option>
            </select>
          </div>
          <div className="table-scroll">
            <table className="students teams-table">
              <thead>
                <tr>
                  <th>TEAM</th>
                  <th>SPORT + FORMAT</th>
                  <th>CAPTAIN</th>
                  <th>PHONE</th>
                  <th>SQUAD</th>
                  <th>STATUS</th>
                  <th>REQUESTS</th>
                </tr>
              </thead>
              <tbody>
                {teamsData === undefined ? (
                  <tr><td colSpan={7} className="mut">Loading teams…</td></tr>
                ) : filteredTeams.map((t) => {
                  const pct = Math.min(100, Math.round((t.memberCount / Math.max(1, t.squadSize)) * 100));
                  return (
                    <tr key={t._id}>
                      <td>
                        <Link className="admin-team-link" to={`/admin/team/${t._id}`}>{t.name}</Link>
                        <div className="mut" style={{ fontSize: 13 }}>{t.branch} branch</div>
                      </td>
                      <td data-label="Sport + Format">
                        <span className="pill pill-sport" style={{ background: `var(${tintOf(t.formatCode)})` }}>{t.formatLabel}</span>
                      </td>
                      <td data-label="Captain" className="admin-nowwrap">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                          <Avatar ini={t.captain?.initials ?? "?"} bg={`var(${tintOf(t.formatCode)})`} s={34} />
                          <b>{t.captain?.name ?? "—"}</b>
                        </span>
                      </td>
                      <td data-label="Phone" className="admin-nowwrap">{t.captainPhone ?? "—"}</td>
                      <td data-label="Squad">
                        <div className="progress admin-squad-bar" role="img" aria-label={`${t.memberCount} of ${t.squadSize} players registered`}>
                          <div style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mut" style={{ fontSize: 13, marginTop: 4 }}>{t.memberCount} / {t.squadSize}</div>
                      </td>
                      <td data-label="Status">
                        {t.isFull ? (
                          <span className="pill pill-active"><Check size={12} strokeWidth={3} /> FULL</span>
                        ) : (
                          <span className="pill pill-forming">FORMING</span>
                        )}
                      </td>
                      <td data-label="Requests">
                        {t.pendingCount > 0 ? (
                          <span className="pill pill-temp"><Clock size={12} /> {t.pendingCount} pending</span>
                        ) : (
                          <span className="mut">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {teamsData && filteredTeams.length === 0 ? (
                  <tr><td colSpan={7} className="mut">No teams match - try another sport or status.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            <span>Showing {filteredTeams.length} teams</span>
            <span style={{ fontWeight: 800, color: "#b3540a" }}>Full squads are fixture-ready</span>
          </div>
        </section>

        <section id="admin-fixtures" aria-label="Fixtures manager">
          <div className="admin-section-head">
            <div className="eyebrow-txt">Match control</div>
            <h2>Fixtures</h2>
            <p className="admin-section-sub">Create, schedule and publish fixtures - they appear on each sport&rsquo;s public page instantly.</p>
          </div>

          <div className="admin-chip-row" role="group" aria-label="Filter fixtures by sport">
            {["All", ...SPORT_ORDER].map((s) => (
              <button
                key={s}
                type="button"
                className={fxFilterSport === s ? "chip active" : "chip"}
                aria-pressed={fxFilterSport === s}
                onClick={() => setFxFilterSport(s)}
              >
                {s}
              </button>
            ))}
          </div>

          <form ref={fxFormRef} className="card form-card admin-fx-form-card" onSubmit={submitFx}>
            <h3>{editingId ? "Edit fixture" : "Create fixture"}</h3>
            <div className="admin-fx-grid">
              <label className="field">
                <span className="lbl">SPORT</span>
                <select className="select" value={fxSport} onChange={(e) => pickFxSport(e.target.value)} aria-label="Fixture sport">
                  {SPORT_ORDER.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">FORMAT</span>
                <select className="select" value={fxFormat} onChange={(e) => setFxFormat(e.target.value)} aria-label="Fixture format">
                  {fxFormats.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">TEAM A</span>
                <select className="select" value={fxTeamA} onChange={(e) => setFxTeamA(e.target.value)} disabled={fxTeams.length < 2} aria-label="First team">
                  <option value="">Select team…</option>
                  {fxTeams.map((t) => <option key={t._id} value={t._id}>{t.name} ({t.branch})</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">TEAM B</span>
                <select className="select" value={fxTeamB} onChange={(e) => setFxTeamB(e.target.value)} disabled={fxTeams.length < 2} aria-label="Second team">
                  <option value="">Select team…</option>
                  {fxTeams.map((t) => <option key={t._id} value={t._id}>{t.name} ({t.branch})</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">STAGE</span>
                <select className="select" value={fxStage} onChange={(e) => setFxStage(e.target.value)} aria-label="Fixture stage">
                  {FIXTURE_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">STATUS</span>
                <select className="select" value={fxStatus} onChange={(e) => setFxStatus(e.target.value as FixtureStatus)} aria-label="Fixture status">
                  <option value="scheduled">Scheduled</option>
                  <option value="live">Live</option>
                  <option value="completed">Completed</option>
                </select>
              </label>
              <label className="field">
                <span className="lbl">DATE</span>
                <input className="input" type="date" value={fxDate} onChange={(e) => setFxDate(e.target.value)} aria-label="Fixture date" />
              </label>
              <label className="field">
                <span className="lbl">VENUE</span>
                <input className="input" value={fxVenue} onChange={(e) => setFxVenue(e.target.value)} placeholder="e.g. Main Football Ground" aria-label="Fixture venue" />
              </label>
              <label className="field">
                <span className="lbl">SCORE - TEAM A</span>
                <input className="input" value={fxScoreA} onChange={(e) => setFxScoreA(e.target.value)} placeholder="-" inputMode="numeric" disabled={fxStatus === "scheduled"} aria-label="Score for team A" />
              </label>
              <label className="field">
                <span className="lbl">SCORE - TEAM B</span>
                <input className="input" value={fxScoreB} onChange={(e) => setFxScoreB(e.target.value)} placeholder="-" inputMode="numeric" disabled={fxStatus === "scheduled"} aria-label="Score for team B" />
              </label>
              {fxTeams.length < 2 ? (
                <p className="note" role="status" style={{ gridColumn: "1 / -1" }}>
                  Needs 2 registered {fxSport} teams before a fixture can be created - currently {fxTeams.length} registered.
                </p>
              ) : null}
              {fxError ? (
                <p role="alert" style={{ gridColumn: "1 / -1", margin: 0, color: "var(--danger)", fontWeight: 700 }}>{fxError}</p>
              ) : null}
              <div className="admin-fx-actions">
                {editingId ? (
                  <button type="button" className="btn-o" onClick={resetFxForm}>Cancel edit</button>
                ) : null}
                <button type="submit" className="btn-p" disabled={fxSubmitting}>
                  {fxSubmitting ? "Saving…" : editingId ? "Save changes" : "Create fixture →"}
                </button>
              </div>
            </div>
          </form>

          <div className="admin-fx-list">
            {allFixtures === undefined ? (
              <p className="admin-fx-empty" role="status">Loading fixtures…</p>
            ) : visibleFixtures.map((fx) => (
              <article className="card admin-fx-card" key={fx._id}>
                <div className="admin-fx-top">
                  <span className="pill pill-sport" style={{ background: `var(${tintOf(fx.formatCode)})` }}>
                    {fx.sport.toUpperCase()} · {fx.stage.toUpperCase()}
                  </span>
                  <span className={`pill admin-fx-status--${fx.status}`}>{fx.status.toUpperCase()}</span>
                </div>
                <p className="admin-fx-teams">{fx.teamAName} <em>vs</em> {fx.teamBName}</p>
                <p className="admin-fx-meta">
                  {formatFixtureDate(fx.date)} · {fx.venue || "Venue TBC"}
                  {fx.scoreA || fx.scoreB ? <> &middot; <b style={{ color: "var(--ink)" }}>{fx.scoreA || "-"} – {fx.scoreB || "-"}</b></> : null}
                </p>
                <div className="admin-fx-btns">
                  <button type="button" className="btn-o" onClick={() => startEditFx(fx)}>
                    <Pencil size={15} /> Edit
                  </button>
                  <button type="button" className="btn-o danger-text" onClick={() => void deleteFx(fx)}>
                    <Trash2 size={15} /> Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
          {allFixtures && visibleFixtures.length === 0 ? (
            <p className="admin-fx-empty" role="status">No fixtures here yet — create the first one above once two teams are registered.</p>
          ) : null}
        </section>
      </main>
    </div>
  );
}

/* ---------------- admin team detail ----------------
   Full roster view for one registered team: captain contact (admin-only),
   every squad member with phones, pending join requests, and fixtures
   involving this team. Reached by clicking a team name in the table. */
export function AdminTeamPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { signOut } = useClerk();
  const validId = id && TEAM_ID_RE.test(id) ? id : null;
  const data = useApiQuery<AdminTeamDetail>(validId ? `/api/teams/${validId}/admin-team` : null);
  const fixtures = useQuery(api.fixtures.listByTeam, validId ? { teamId: validId } : "skip") ?? [];

  if (data === undefined) {
    return (
      <div className="shell admin-page admin-team-shell">
        <main className="maincol admin-team-main">
          <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>Loading team…</p>
        </main>
      </div>
    );
  }
  if (!validId || data === null) return <Navigate to="/admin" replace />;

  const { team, roster, pendingRequests, decidedCount } = data;
  const captain = team.captain;
  const joined = team.memberCount;
  const pct = Math.min(100, Math.round((joined / Math.max(1, team.squadSize)) * 100));

  return (
    <div className="shell admin-page admin-team-shell">
      <header className="admin-team-topbar">
        <Link className="admin-team-back" to="/admin#admin-teams">&larr; All registered teams</Link>
        <span className="admin-team-topbar-brand">
          <Link to="/" aria-label="Go to home"><img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" /></Link>
          <span>MLCOE <em>Sports</em></span>
          <span className="admin-team-badge">ADMIN</span>
        </span>
        <button
          type="button"
          className="btn-o admin-team-logout"
          onClick={async () => {
            await signOut();
            navigate("/login?role=admin");
          }}
        >
          Log out
        </button>
      </header>

      <main className="maincol admin-team-main">
        <section className="admin-team-hero" style={{ "--tint": `var(${tintOf(team.formatCode)})` } as CSSProperties} aria-labelledby="admin-team-title">
          <div className="admin-team-disc" aria-hidden="true">{captain?.initials ?? "?"}</div>
          <div className="admin-team-hero-main">
            <div className="admin-team-hero-pills">
              <span className="pill pill-sport" style={{ background: `var(${tintOf(team.formatCode)})` }}>{team.sport.toUpperCase()}</span>
              <span className="pill">{team.formatLabel.replace(`${team.sport} · `, "")}</span>
              {team.isFull ? (
                <span className="pill pill-active"><Check size={12} strokeWidth={3} /> SQUAD FULL</span>
              ) : (
                <span className="pill pill-forming">{team.slotsLeft} SLOT{team.slotsLeft === 1 ? "" : "S"} LEFT</span>
              )}
            </div>
            <h1 id="admin-team-title">{team.name}</h1>
            <p className="admin-team-sub">{team.branch} branch &middot; registered via the student portal</p>
            <div className="admin-team-progress-row">
              <div className="progress admin-team-progress" role="img" aria-label={`${joined} of ${team.squadSize} squad places filled`}>
                <div style={{ width: `${pct}%` }} />
              </div>
              <b>{joined} / {team.squadSize} players</b>
            </div>
          </div>
          <div className="admin-team-captain">
            <Avatar ini={captain?.initials ?? "?"} bg={`var(${tintOf(team.formatCode)})`} s={56} />
            <div>
              <div className="caplbl">CAPTAIN &middot; ADMIN CONTACT</div>
              <div className="capname" style={{ fontSize: 17 }}>{captain?.name ?? "—"}</div>
              <div className="admin-team-phone">{team.captainPhone ?? "No phone added"}</div>
            </div>
          </div>
        </section>

        <div className="admin-team-grid">
          <section className="card admin-team-roster" aria-labelledby="admin-roster-title">
            <h2 id="admin-roster-title">Squad roster ({joined})</h2>
            {roster.map((m) => (
              <div className="member-row" key={m._id}>
                <Avatar ini={m.initials} bg={`var(${tintOf(team.formatCode)})`} s={40} />
                <div className="who">
                  <span className="nm">
                    {m.name} {m.isCaptain ? <span style={{ color: "#b3540a", fontWeight: 800 }}>★ Captain</span> : null}
                  </span>
                  <span className="br">{m.branch} · {yearLabel(m.year)} · Roll {m.roll}</span>
                </div>
                <span className="ph">{m.phone ?? "—"}</span>
              </div>
            ))}
            <p className="note">Phones are visible to admins and this team&rsquo;s captain only.</p>
          </section>

          <div className="admin-team-side">
            <section className="card admin-team-side-card" aria-labelledby="admin-team-requests-title">
              <h2 id="admin-team-requests-title">Join requests <span className="nav-badge">{pendingRequests.length}</span></h2>
              {pendingRequests.length > 0 ? pendingRequests.map((r) => (
                <div className="member-row" key={r._id}>
                  <Avatar ini={r.student?.initials ?? "?"} bg="var(--tint-clay)" s={38} />
                  <div className="who">
                    <span className="nm">{r.student?.name ?? "Unknown player"}</span>
                    <span className="br">{r.student ? `${r.student.branch} · ${yearLabel(r.student.year)}` : ""}</span>
                  </div>
                  <span className="ph">{r.phone ?? "—"}</span>
                </div>
              )) : (
                <p className="note" style={{ margin: 0 }}>No pending requests for this team.</p>
              )}
              {decidedCount > 0 ? (
                <p className="note" style={{ margin: "10px 0 0" }}>{decidedCount} decided request{decidedCount === 1 ? "" : "s"} on record.</p>
              ) : null}
            </section>

            <section className="card admin-team-side-card" aria-labelledby="admin-team-fixtures-title">
              <h2 id="admin-team-fixtures-title">Fixtures</h2>
              {fixtures.length > 0 ? fixtures.map((fx) => (
                <div className="admin-team-fx" key={fx._id}>
                  <div className="admin-fx-top">
                    <span className="pill pill-sport" style={{ background: `var(${tintOf(fx.formatCode)})` }}>{fx.stage.toUpperCase()}</span>
                    <span className={`pill admin-fx-status--${fx.status}`}>{fx.status.toUpperCase()}</span>
                  </div>
                  <p className="admin-team-fx-match">{fx.teamAName} <em>vs</em> {fx.teamBName}</p>
                  <p className="admin-fx-meta">
                    {formatFixtureDate(fx.date)} &middot; {fx.venue || "Venue TBC"}
                    {fx.scoreA || fx.scoreB ? <> &middot; <b style={{ color: "var(--ink)" }}>{fx.scoreA || "-"} – {fx.scoreB || "-"}</b></> : null}
                  </p>
                </div>
              )) : (
                <p className="note" style={{ margin: 0 }}>No fixtures yet for this team.</p>
              )}
              <Link className="btn-o admin-team-manage" to="/admin#admin-fixtures">Manage fixtures &rarr;</Link>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
