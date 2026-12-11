import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Check, Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { JOIN_REQUESTS, SPORT_FORMATS, STUDENTS, TEAMS, byId, fmtOf } from "../data/mock";
import {
  FIXTURE_STAGES, SPORT_ORDER, fixturesForSport, formatFixtureDate,
  formatsForSport, loadFixtures, saveFixtures, teamName, teamsForSport,
  type Fixture, type FixtureStatus,
} from "../data/fixtures";
import { Avatar } from "../components/ui";
import "./Dashboard.css"; /* .shell chrome (light sidebar/cards) - admin root is also .shell */
import "./Admin.css";

const ADMIN = STUDENTS.find((s) => s.role === "admin") ?? STUDENTS[0];

export default function AdminPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [authed] = useState(() => {
    try { if (sessionStorage.getItem("mlcoe-admin-auth") === "1") return true; } catch { /* fall through to router state */ }
    return (location.state as { admin?: boolean } | null)?.admin === true;
  });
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

  /* ---- registered teams filters ---- */
  const [teamQuery, setTeamQuery] = useState("");
  const [teamSport, setTeamSport] = useState("All");
  const [teamStatus, setTeamStatus] = useState("All");
  const filteredTeams = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    const pctOf = (t: (typeof TEAMS)[number]) => t.memberIds.length / Math.max(1, fmtOf(t).squadSize);
    return TEAMS.filter((t) => {
      const fmt = fmtOf(t);
      const full = t.memberIds.length >= fmt.squadSize || t.status === "full";
      if (teamSport !== "All" && fmt.sport !== teamSport) return false;
      if (teamStatus === "Full" && !full) return false;
      if (teamStatus === "Forming" && full) return false;
      if (q && !`${t.name} ${byId(t.captainId).name} ${t.branch}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => pctOf(b) - pctOf(a) || b.memberIds.length - a.memberIds.length || a.name.localeCompare(b.name));
  }, [teamQuery, teamSport, teamStatus]);

  /* ---- fixtures manager ---- */
  const [fixtures, setFixtures] = useState<Fixture[]>(loadFixtures);
  useEffect(() => { saveFixtures(fixtures); }, [fixtures]);
  const [fxFilterSport, setFxFilterSport] = useState("All");
  const visibleFixtures = fxFilterSport === "All" ? fixtures : fixturesForSport(fixtures, fxFilterSport);
  const [fxSport, setFxSport] = useState("Cricket");
  const [fxFormat, setFxFormat] = useState("cricket");
  const [fxTeamA, setFxTeamA] = useState("");
  const [fxTeamB, setFxTeamB] = useState("");
  const [fxStage, setFxStage] = useState("League");
  const [fxDate, setFxDate] = useState("");
  const [fxVenue, setFxVenue] = useState("");
  const [fxStatus, setFxStatus] = useState<FixtureStatus>("scheduled");
  const [fxScoreA, setFxScoreA] = useState("");
  const [fxScoreB, setFxScoreB] = useState("");
  const [fxError, setFxError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const fxTeams = teamsForSport(fxSport);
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
  const startEditFx = (fx: Fixture) => {
    setEditingId(fx.id);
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
  const submitFx = (e: FormEvent) => {
    e.preventDefault();
    if (!fxTeamA || !fxTeamB) { setFxError("Pick both teams for this fixture."); return; }
    if (fxTeamA === fxTeamB) { setFxError("A team can't play itself - pick two different teams."); return; }
    const duplicate = fixtures.some((f) =>
      f.id !== editingId && f.formatCode === fxFormat && f.stage === fxStage &&
      ((f.teamAId === fxTeamA && f.teamBId === fxTeamB) || (f.teamAId === fxTeamB && f.teamBId === fxTeamA)));
    if (duplicate) { setFxError("These two teams already have a fixture at this stage - pick a different pairing or stage."); return; }
    const base: Fixture = {
      id: editingId ?? `fx-${Date.now()}`,
      sport: fxSport, formatCode: fxFormat, teamAId: fxTeamA, teamBId: fxTeamB,
      stage: fxStage, date: fxDate, venue: fxVenue, status: fxStatus,
      scoreA: fxScoreA, scoreB: fxScoreB,
    };
    setFixtures((list) => editingId ? list.map((f) => (f.id === editingId ? base : f)) : [base, ...list]);
    resetFxForm();
  };
  const deleteFx = (fx: Fixture) => {
    if (!window.confirm(`Delete fixture "${teamName(fx.teamAId)} vs ${teamName(fx.teamBId)}"?`)) return;
    setFixtures((list) => list.filter((f) => f.id !== fx.id));
    if (editingId === fx.id) resetFxForm();
  };

  const fullTeams = TEAMS.filter((t) => t.memberIds.length >= fmtOf(t).squadSize || t.status === "full").length;
  const totalPlayers = TEAMS.reduce((sum, t) => sum + t.memberIds.length, 0);
  const stats = [
    { v: String(fullTeams), l: "FULL SQUADS", d: "locked for fixtures" },
    { v: String(TEAMS.length), l: "REGISTERED TEAMS", d: `${fullTeams} squad${fullTeams === 1 ? "" : "s"} full` },
    { v: String(fixtures.length), l: "FIXTURES", d: "managed below" },
    { v: String(totalPlayers), l: "PLAYERS REGISTERED", d: "across all squads" },
  ];

  if (!authed) return <Navigate to="/login?role=admin" replace />;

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
            <Avatar ini={ADMIN.initials} bg="var(--danger)" s={38} />
            <div>
              <div className="uname">{ADMIN.name}</div>
              <div className="usub">Organiser · Admin</div>
            </div>
          </div>
          <button
            type="button"
            className="logout"
            onClick={() => { sessionStorage.removeItem("mlcoe-admin-auth"); navigate("/login?role=admin"); }}
          >
            Log out →
          </button>
        </div>
      </aside>

      {/* Mobile chrome - the sidebar is hidden ≤980px, so nav + logout live here */}
      <header className="appbar-m admin-appbar-m">
        <span className="appbar-title">Admin <em>Portal</em></span>
        <button
          type="button"
          className="btn-o admin-mobile-logout"
          onClick={() => { sessionStorage.removeItem("mlcoe-admin-auth"); navigate("/login?role=admin"); }}
        >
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
            <p className="admin-section-sub">{filteredTeams.length} of {TEAMS.length} teams · squad fill, captains &amp; pending requests at a glance · phones are admin-only</p>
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
                {filteredTeams.map((t) => {
                  const fmt = fmtOf(t);
                  const captain = byId(t.captainId);
                  const full = t.memberIds.length >= fmt.squadSize || t.status === "full";
                  const pending = JOIN_REQUESTS.filter((r) => r.teamId === t.id && r.status === "pending").length;
                  const pct = Math.min(100, Math.round((t.memberIds.length / fmt.squadSize) * 100));
                  return (
                    <tr key={t.id}>
                      <td>
                        <Link className="admin-team-link" to={`/admin/team/${t.id}`}>{t.name}</Link>
                        <div className="mut" style={{ fontSize: 13 }}>{t.branch} branch</div>
                      </td>
                      <td data-label="Sport + Format">
                        <span className="pill pill-sport" style={{ background: `var(${fmt.tintVar})` }}>{fmt.label}</span>
                      </td>
                      <td data-label="Captain" className="admin-nowwrap">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                          <Avatar ini={captain.initials} bg={`var(${fmt.tintVar})`} s={34} />
                          <b>{captain.name}</b>
                        </span>
                      </td>
                      <td data-label="Phone" className="admin-nowwrap">{captain.phone}</td>
                      <td data-label="Squad">
                        <div className="progress admin-squad-bar" role="img" aria-label={`${t.memberIds.length} of ${fmt.squadSize} players registered`}>
                          <div style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mut" style={{ fontSize: 13, marginTop: 4 }}>{t.memberIds.length} / {fmt.squadSize}</div>
                      </td>
                      <td data-label="Status">
                        {full ? (
                          <span className="pill pill-active"><Check size={12} strokeWidth={3} /> FULL</span>
                        ) : (
                          <span className="pill pill-forming">FORMING</span>
                        )}
                      </td>
                      <td data-label="Requests">
                        {pending > 0 ? (
                          <span className="pill pill-temp"><Clock size={12} /> {pending} pending</span>
                        ) : (
                          <span className="mut">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredTeams.length === 0 ? (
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
                  {fxTeams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.branch})</option>)}
                </select>
              </label>
              <label className="field">
                <span className="lbl">TEAM B</span>
                <select className="select" value={fxTeamB} onChange={(e) => setFxTeamB(e.target.value)} disabled={fxTeams.length < 2} aria-label="Second team">
                  <option value="">Select team…</option>
                  {fxTeams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.branch})</option>)}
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
                <button type="submit" className="btn-p">{editingId ? "Save changes" : "Create fixture →"}</button>
              </div>
            </div>
          </form>

          <div className="admin-fx-list">
            {visibleFixtures.map((fx) => {
              const fmt = SPORT_FORMATS.find((f) => f.code === fx.formatCode);
              return (
                <article className="card admin-fx-card" key={fx.id}>
                  <div className="admin-fx-top">
                    <span className="pill pill-sport" style={{ background: fmt ? `var(${fmt.tintVar})` : "var(--bone)" }}>
                      {fx.sport.toUpperCase()} · {fx.stage.toUpperCase()}
                    </span>
                    <span className={`pill admin-fx-status--${fx.status}`}>{fx.status.toUpperCase()}</span>
                  </div>
                  <p className="admin-fx-teams">{teamName(fx.teamAId)} <em>vs</em> {teamName(fx.teamBId)}</p>
                  <p className="admin-fx-meta">
                    {formatFixtureDate(fx.date)} · {fx.venue || "Venue TBC"}
                    {fx.scoreA || fx.scoreB ? <> &middot; <b style={{ color: "var(--ink)" }}>{fx.scoreA || "-"} – {fx.scoreB || "-"}</b></> : null}
                  </p>
                  <div className="admin-fx-btns">
                    <button type="button" className="btn-o" onClick={() => startEditFx(fx)}>
                      <Pencil size={15} /> Edit
                    </button>
                    <button type="button" className="btn-o danger-text" onClick={() => deleteFx(fx)}>
                      <Trash2 size={15} /> Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {visibleFixtures.length === 0 ? (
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
  const [authed] = useState(() => {
    try { return sessionStorage.getItem("mlcoe-admin-auth") === "1"; } catch { return false; }
  });
  const team = TEAMS.find((t) => t.id === id);
  const [allFixtures] = useState(loadFixtures);

  if (!authed) return <Navigate to="/login?role=admin" replace />;
  if (!team) return <Navigate to="/admin" replace />;

  const fmt = fmtOf(team);
  const captain = byId(team.captainId);
  const joined = team.memberIds.length;
  const full = joined >= fmt.squadSize || team.status === "full";
  const pct = Math.min(100, Math.round((joined / Math.max(1, fmt.squadSize)) * 100));
  const pending = JOIN_REQUESTS.filter((r) => r.teamId === team.id && r.status === "pending");
  const decided = JOIN_REQUESTS.filter((r) => r.teamId === team.id && r.status !== "pending");
  const teamFixtures = allFixtures.filter((f) => f.teamAId === team.id || f.teamBId === team.id);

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
          onClick={() => { sessionStorage.removeItem("mlcoe-admin-auth"); navigate("/login?role=admin"); }}
        >
          Log out
        </button>
      </header>

      <main className="maincol admin-team-main">
        <section className="admin-team-hero" style={{ "--tint": `var(${fmt.tintVar})` } as CSSProperties} aria-labelledby="admin-team-title">
          <div className="admin-team-disc" aria-hidden="true">{captain.initials}</div>
          <div className="admin-team-hero-main">
            <div className="admin-team-hero-pills">
              <span className="pill pill-sport" style={{ background: `var(${fmt.tintVar})` }}>{fmt.sport.toUpperCase()}</span>
              <span className="pill">{fmt.label.replace(`${fmt.sport} · `, "")}</span>
              {full ? (
                <span className="pill pill-active"><Check size={12} strokeWidth={3} /> SQUAD FULL</span>
              ) : (
                <span className="pill pill-forming">{fmt.squadSize - joined} SLOT{fmt.squadSize - joined === 1 ? "" : "S"} LEFT</span>
              )}
            </div>
            <h1 id="admin-team-title">{team.name}</h1>
            <p className="admin-team-sub">{team.branch} branch &middot; registered via the student portal</p>
            <div className="admin-team-progress-row">
              <div className="progress admin-team-progress" role="img" aria-label={`${joined} of ${fmt.squadSize} squad places filled`}>
                <div style={{ width: `${pct}%` }} />
              </div>
              <b>{joined} / {fmt.squadSize} players</b>
            </div>
          </div>
          <div className="admin-team-captain">
            <Avatar ini={captain.initials} bg={`var(${fmt.tintVar})`} s={56} />
            <div>
              <div className="caplbl">CAPTAIN &middot; ADMIN CONTACT</div>
              <div className="capname" style={{ fontSize: 17 }}>{captain.name}</div>
              <div className="admin-team-phone">{captain.phone}</div>
            </div>
          </div>
        </section>

        <div className="admin-team-grid">
          <section className="card admin-team-roster" aria-labelledby="admin-roster-title">
            <h2 id="admin-roster-title">Squad roster ({joined})</h2>
            {team.memberIds.map((mid) => {
              const m = byId(mid);
              return (
                <div className="member-row" key={mid}>
                  <Avatar ini={m.initials} bg={`var(${fmt.tintVar})`} s={40} />
                  <div className="who">
                    <span className="nm">
                      {m.name} {mid === team.captainId ? <span style={{ color: "#b3540a", fontWeight: 800 }}>★ Captain</span> : null}
                    </span>
                    <span className="br">{m.branch} · {m.year} · Roll {m.roll}</span>
                  </div>
                  <span className="ph">{m.phone}</span>
                </div>
              );
            })}
            <p className="note">Phones are visible to admins and this team&rsquo;s captain only.</p>
          </section>

          <div className="admin-team-side">
            <section className="card admin-team-side-card" aria-labelledby="admin-team-requests-title">
              <h2 id="admin-team-requests-title">Join requests <span className="nav-badge">{pending.length}</span></h2>
              {pending.length > 0 ? pending.map((r) => {
                const s = byId(r.studentId);
                return (
                  <div className="member-row" key={r.id}>
                    <Avatar ini={s.initials} bg="var(--tint-clay)" s={38} />
                    <div className="who">
                      <span className="nm">{s.name}</span>
                      <span className="br">{s.branch} · {s.year}</span>
                    </div>
                    <span className="ph">{s.phone}</span>
                  </div>
                );
              }) : (
                <p className="note" style={{ margin: 0 }}>No pending requests for this team.</p>
              )}
              {decided.length > 0 ? (
                <p className="note" style={{ margin: "10px 0 0" }}>{decided.length} decided request{decided.length === 1 ? "" : "s"} on record.</p>
              ) : null}
            </section>

            <section className="card admin-team-side-card" aria-labelledby="admin-team-fixtures-title">
              <h2 id="admin-team-fixtures-title">Fixtures</h2>
              {teamFixtures.length > 0 ? teamFixtures.map((fx) => (
                <div className="admin-team-fx" key={fx.id}>
                  <div className="admin-fx-top">
                    <span className="pill pill-sport" style={{ background: `var(${fmt.tintVar})` }}>{fx.stage.toUpperCase()}</span>
                    <span className={`pill admin-fx-status--${fx.status}`}>{fx.status.toUpperCase()}</span>
                  </div>
                  <p className="admin-team-fx-match">{teamName(fx.teamAId)} <em>vs</em> {teamName(fx.teamBId)}</p>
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
