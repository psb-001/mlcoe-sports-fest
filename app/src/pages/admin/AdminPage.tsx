import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { apiErrorMessage } from "../../api/client";
import { useAdminStatsQuery, useAdminTeamsQuery } from "../../api/queries";
import { useConvexConfigured } from "../../auth/convexAuth";
import { useMe, useSignOut } from "../../auth/session";
import { Avatar } from "../../components/ui";
import { SPORT_ORDER, formatFixtureDate, tintOf } from "../../data/sports";
import { prefersReducedMotion } from "../../lib/motion";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import { FixtureForm, type FixtureRow } from "./FixtureForm";
import "../../styles/app.css";
import "../Dashboard.css"; /* .shell chrome (light sidebar/cards) - admin root is also .shell */
import "../Admin.css";

type AdminSection = "overview" | "teams" | "fixtures";

const SECTION_ORDER: readonly AdminSection[] = ["overview", "teams", "fixtures"];
const ADMIN_PAGE_SIZE = 25;

interface AdminFixturesSectionProps {
  allFixtures: FixtureRow[] | undefined;
  authWaiting: boolean;
  authUnavailable: boolean;
}

/**
 * Connected Convex fixtures CRUD manager. Rendered ONLY when `useConvexConfigured()`
 * is true so `useMutation(api.fixtures.*)` never runs outside `<FixturesProvider>`.
 */
function AdminFixturesConnected({
  allFixtures,
  authWaiting,
  authUnavailable,
}: AdminFixturesSectionProps) {
  const deleteFixtureMutation = useMutation(api.fixtures.deleteFixture);
  const fxFormRef = useRef<HTMLFormElement | null>(null);
  const [fxFilterSport, setFxFilterSport] = useState("All");
  const [fxVisibleCount, setFxVisibleCount] = useState(ADMIN_PAGE_SIZE);
  const [editingFixture, setEditingFixture] = useState<FixtureRow | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const deletingRef = useRef<Set<string>>(new Set());
  const [deletingIds, setDeletingIds] = useState<Set<string>>(() => new Set());

  const filteredFixtures = useMemo(() => {
    const list = allFixtures ?? [];
    return fxFilterSport === "All"
      ? list
      : list.filter((f) => f.sport === fxFilterSport);
  }, [allFixtures, fxFilterSport]);

  const visibleFixtures = useMemo(
    () => filteredFixtures.slice(0, fxVisibleCount),
    [filteredFixtures, fxVisibleCount],
  );
  const remainingFixtures = Math.max(0, filteredFixtures.length - visibleFixtures.length);

  const startEditFx = (fx: FixtureRow) => {
    setConfirmDeleteId(null);
    setEditingFixture(fx);
    const reduce = prefersReducedMotion();
    fxFormRef.current?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  };

  const confirmDeleteFx = async (fx: FixtureRow) => {
    if (deletingRef.current.has(fx._id)) return;
    deletingRef.current.add(fx._id);
    setDeletingIds(new Set(deletingRef.current));
    try {
      await deleteFixtureMutation({ fixtureId: fx._id as Id<"fixtures"> });
      if (editingFixture?._id === fx._id) setEditingFixture(null);
      setConfirmDeleteId((curr) => (curr === fx._id ? null : curr));
      toast.success("Fixture deleted");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      deletingRef.current.delete(fx._id);
      setDeletingIds(new Set(deletingRef.current));
    }
  };

  if (authUnavailable) {
    return (
      <div className="card admin-fx-unconfigured" role="status">
        <p style={{ margin: 0 }}>
          Live fixtures could not verify your Convex admin token — sign out and back in,
          or check your Convex JWKS auth configuration.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="admin-chip-row" role="group" aria-label="Filter fixtures by sport">
        {["All", ...SPORT_ORDER].map((s) => (
          <button
            key={s}
            type="button"
            className={fxFilterSport === s ? "chip active" : "chip"}
            aria-pressed={fxFilterSport === s}
            onClick={() => {
              setFxFilterSport(s);
              setFxVisibleCount(ADMIN_PAGE_SIZE);
            }}
          >
            {s}
          </button>
        ))}
      </div>

      <FixtureForm
        formRef={fxFormRef}
        editingFixture={editingFixture}
        onCancelEdit={() => setEditingFixture(null)}
        onSaved={() => setEditingFixture(null)}
      />

      <div className="admin-fx-list">
        {authWaiting || allFixtures === undefined ? (
          <p className="admin-fx-empty" role="status">
            Loading fixtures…
          </p>
        ) : (
          visibleFixtures.map((fx) => {
            const confirming = confirmDeleteId === fx._id;
            const deleting = deletingIds.has(fx._id);
            return (
              <article className="card admin-fx-card" key={fx._id}>
                <div className="admin-fx-top">
                  <span
                    className="pill pill-sport"
                    style={{ background: `var(${tintOf(fx.formatCode)})` }}
                  >
                    {fx.sport.toUpperCase()} · {fx.stage.toUpperCase()}
                  </span>
                  <span className={`pill admin-fx-status--${fx.status}`}>
                    {fx.status.toUpperCase()}
                  </span>
                </div>
                <p className="admin-fx-teams">
                  {fx.teamAName} <em>vs</em> {fx.teamBName}
                </p>
                <p className="admin-fx-meta">
                  {formatFixtureDate(fx.date)} · {fx.venue || "Venue TBC"}
                  {fx.scoreA || fx.scoreB ? (
                    <>
                      {" "}
                      &middot;{" "}
                      <b style={{ color: "var(--ink)" }}>
                        {fx.scoreA || "-"} – {fx.scoreB || "-"}
                      </b>
                    </>
                  ) : null}
                </p>
                <div className="admin-fx-btns">
                  {confirming ? (
                    <div className="admin-fx-confirm" role="alert">
                      <span className="admin-fx-confirm-label">Delete fixture?</span>
                      <button
                        type="button"
                        className="btn-o danger-text"
                        disabled={deleting}
                        onClick={() => void confirmDeleteFx(fx)}
                      >
                        {deleting ? "Deleting…" : "Confirm"}
                      </button>
                      <button
                        type="button"
                        className="btn-o"
                        disabled={deleting}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn-o"
                        disabled={deleting}
                        onClick={() => startEditFx(fx)}
                      >
                        <Pencil size={15} /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn-o danger-text"
                        disabled={deleting}
                        onClick={() => setConfirmDeleteId(fx._id)}
                      >
                        <Trash2 size={15} /> {deleting ? "Deleting…" : "Delete"}
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {remainingFixtures > 0 ? (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
          <button
            type="button"
            className="btn-o"
            onClick={() => setFxVisibleCount((c) => c + ADMIN_PAGE_SIZE)}
          >
            Show {Math.min(ADMIN_PAGE_SIZE, remainingFixtures)} more ({remainingFixtures} remaining)
          </button>
        </div>
      ) : null}

      {!authWaiting && allFixtures && filteredFixtures.length === 0 ? (
        <p className="admin-fx-empty" role="status">
          No fixtures here yet — create the first one above once two teams are registered.
        </p>
      ) : null}
    </>
  );
}

interface AdminPageViewProps {
  convexConfigured: boolean;
  allFixtures: FixtureRow[] | undefined;
  convexAuthWaiting?: boolean;
  convexAuthUnavailable?: boolean;
}

function AdminPageView({
  convexConfigured,
  allFixtures,
  convexAuthWaiting = false,
  convexAuthUnavailable = false,
}: AdminPageViewProps) {
  const me = useMe();
  const signOut = useSignOut();
  const [adminNav, setAdminNav] = useState<AdminSection>("overview");
  const [signingOut, setSigningOut] = useState(false);

  const overviewHeadRef = useRef<HTMLDivElement | null>(null);
  const overviewStatsRef = useRef<HTMLDivElement | null>(null);
  const teamsSectionRef = useRef<HTMLElement | null>(null);
  const fixturesSectionRef = useRef<HTMLElement | null>(null);

  /* IntersectionObserver scroll-spy: zero layout reads during scroll.
     Tracks which top-level admin band intersects the upper reading zone. */
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const elToSection = new Map<Element, AdminSection>();
    const targets: Array<[Element | null, AdminSection]> = [
      [overviewHeadRef.current, "overview"],
      [overviewStatsRef.current, "overview"],
      [teamsSectionRef.current, "teams"],
      [fixturesSectionRef.current, "fixtures"],
    ];

    for (const [el, section] of targets) {
      if (el) elToSection.set(el, section);
    }
    if (elToSection.size === 0) return;

    const intersecting = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            intersecting.add(entry.target);
          } else {
            intersecting.delete(entry.target);
          }
        }
        const activeSections = new Set<AdminSection>();
        for (const el of intersecting) {
          const sec = elToSection.get(el);
          if (sec) activeSections.add(sec);
        }
        for (const sec of SECTION_ORDER) {
          if (activeSections.has(sec)) {
            setAdminNav(sec);
            break;
          }
        }
      },
      { rootMargin: "-14% 0px -66% 0px", threshold: 0 },
    );

    for (const el of elToSection.keys()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  /* ---- registered teams filters (client-side over shared cached query) ---- */
  const [teamQuery, setTeamQuery] = useState("");
  const [teamSport, setTeamSport] = useState("All");
  const [teamStatus, setTeamStatus] = useState("All");
  const debouncedQuery = useDebouncedValue(teamQuery, 220);
  const teamFilterKey = `${teamSport}|${teamStatus}|${debouncedQuery}`;
  const [teamsPage, setTeamsPage] = useState<{ key: string; count: number }>(() => ({
    key: teamFilterKey,
    count: ADMIN_PAGE_SIZE,
  }));
  const teamsVisibleCount =
    teamsPage.key === teamFilterKey ? teamsPage.count : ADMIN_PAGE_SIZE;

  // Shared query key with FixtureForm: one D1 fetch powers both the table and fixture team pickers.
  const {
    data: teamsData,
    isPending: teamsPending,
    isFetching: teamsFetching,
    isError: teamsIsError,
    error: teamsError,
    refetch: refetchTeams,
  } = useAdminTeamsQuery({ status: "all" });

  const filteredTeams = useMemo(() => {
    const allTeams = teamsData?.teams ?? [];
    const needle = debouncedQuery.trim().toLowerCase();
    return allTeams.filter((t) => {
      if (teamSport !== "All" && t.sport !== teamSport) return false;
      if (teamStatus === "Full" && !t.isFull) return false;
      if (teamStatus === "Forming" && t.isFull) return false;
      if (!needle) return true;
      return (
        t.name.toLowerCase().includes(needle) ||
        t.branch.toLowerCase().includes(needle) ||
        t.sport.toLowerCase().includes(needle) ||
        t.formatLabel.toLowerCase().includes(needle) ||
        (t.captain?.name.toLowerCase().includes(needle) ?? false) ||
        (t.captainPhone?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [teamsData?.teams, teamSport, teamStatus, debouncedQuery]);

  const visibleTeams = useMemo(
    () => filteredTeams.slice(0, teamsVisibleCount),
    [filteredTeams, teamsVisibleCount],
  );
  const remainingTeams = Math.max(0, filteredTeams.length - visibleTeams.length);
  const totalTeams = teamsData?.totalTeams ?? 0;

  /* ---- stats (fixture count comes from Convex when configured) ---- */
  const {
    data: statsData,
    isError: statsIsError,
    error: statsError,
    isFetching: statsFetching,
    refetch: refetchStats,
  } = useAdminStatsQuery();

  const fixtureCount = allFixtures?.length ?? 0;
  const fixtureStatValue = !convexConfigured
    ? "—"
    : convexAuthUnavailable
      ? "—"
      : allFixtures
        ? String(allFixtures.length)
        : "…";
  const fixtureStatDesc = !convexConfigured
    ? "Convex not configured"
    : convexAuthUnavailable
      ? "sync unavailable"
      : "managed below";

  const stats = [
    {
      v: statsData ? String(statsData.fullTeamCount) : statsIsError ? "—" : "…",
      l: "FULL SQUADS",
      d: "locked for fixtures",
    },
    {
      v: statsData ? String(statsData.totalTeamCount) : statsIsError ? "—" : "…",
      l: "REGISTERED TEAMS",
      d: statsData
        ? `${statsData.fullTeamCount} squad${statsData.fullTeamCount === 1 ? "" : "s"} full`
        : "",
    },
    {
      v: fixtureStatValue,
      l: "FIXTURES",
      d: fixtureStatDesc,
    },
    {
      v: statsData ? String(statsData.totalPlayerSlots) : statsIsError ? "—" : "…",
      l: "PLAYERS REGISTERED",
      d: "across all squads",
    },
  ];

  const handleLogout = () => {
    if (signingOut) return;
    setSigningOut(true);
    void signOut("/login?role=admin").finally(() => setSigningOut(false));
  };

  return (
    <div className="shell admin-page">
      <aside className="sidenav">
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div className="brand-row">
            <Link to="/" aria-label="Go to home">
              <img
                src="/mes-logo-small.webp"
                alt="Maharashtra Education Society emblem"
                width={44}
                height={44}
                decoding="async"
                style={{ width: "auto", display: "block", flex: "none" }}
              />
            </Link>
            <div>
              <div className="brand-name">
                MLCOE <em>Sports</em>
              </div>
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
            <a
              className={adminNav === "overview" ? "navitem active" : "navitem"}
              href="#admin-overview"
              onClick={() => setAdminNav("overview")}
            >
              Overview
            </a>
            <a
              className={adminNav === "teams" ? "navitem active" : "navitem"}
              href="#admin-teams"
              onClick={() => setAdminNav("teams")}
            >
              <span style={{ flex: 1 }}>Teams</span>
            </a>
            <a
              className={adminNav === "fixtures" ? "navitem active" : "navitem"}
              href="#admin-fixtures"
              onClick={() => setAdminNav("fixtures")}
            >
              <span style={{ flex: 1 }}>Fixtures</span>
              {convexConfigured ? (
                <span className="nav-badge">{fixtureCount}</span>
              ) : null}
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
          <button
            type="button"
            className="logout"
            disabled={signingOut}
            onClick={handleLogout}
          >
            {signingOut ? "Logging out…" : "Log out →"}
          </button>
        </div>
      </aside>

      {/* Mobile chrome - the sidebar is hidden ≤980px, so nav + logout live here */}
      <header className="appbar-m admin-appbar-m">
        <span className="appbar-title">
          Admin <em>Portal</em>
        </span>
        <button
          type="button"
          className="btn-o admin-mobile-logout"
          disabled={signingOut}
          onClick={handleLogout}
        >
          {signingOut ? "Logging out…" : "Log out"}
        </button>
      </header>
      <nav className="admin-mobile-nav" aria-label="Admin sections">
        <a
          className={adminNav === "overview" ? "chip active" : "chip"}
          href="#admin-overview"
          onClick={() => setAdminNav("overview")}
        >
          Overview
        </a>
        <a
          className={adminNav === "teams" ? "chip active" : "chip"}
          href="#admin-teams"
          onClick={() => setAdminNav("teams")}
        >
          Teams
        </a>
        <a
          className={adminNav === "fixtures" ? "chip active" : "chip"}
          href="#admin-fixtures"
          onClick={() => setAdminNav("fixtures")}
        >
          Fixtures
        </a>
      </nav>

      <main className="maincol" id="admin-overview">
        <div className="pagehead" ref={overviewHeadRef}>
          <div>
            <div className="eyebrow-txt">Admin Portal</div>
            <h1>
              Fest <em>control</em>
            </h1>
            <p className="sub">
              Registered teams and fixtures - everything organisers need in one place.
            </p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link className="btn-o" to="/">
              View public site
            </Link>
            <a
              className="btn-p"
              href="#admin-fixtures"
              onClick={() => setAdminNav("fixtures")}
            >
              <Plus size={16} /> New fixture
            </a>
          </div>
        </div>

        <div className="stats-row" ref={overviewStatsRef}>
          {stats.map((s) => (
            <div className="card stat-card" key={s.l}>
              <span className="v">{s.v}</span>
              <span className="l">{s.l}</span>
              <span className="d">{s.d}</span>
            </div>
          ))}
        </div>

        {statsIsError ? (
          <div
            className="infostrip"
            role="alert"
            style={{
              borderColor: "var(--danger)",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <span style={{ color: "var(--danger)", fontWeight: 700 }}>
              Couldn&rsquo;t load fest stats ({apiErrorMessage(statsError)}).
            </span>
            <button
              type="button"
              className="btn-o"
              style={{ height: 36, padding: "0 14px", fontSize: 13 }}
              disabled={statsFetching}
              onClick={() => void refetchStats()}
            >
              {statsFetching ? "Retrying…" : "Retry"}
            </button>
          </div>
        ) : null}

        <section
          className="card table-card"
          id="admin-teams"
          ref={teamsSectionRef}
          aria-label="All registered teams"
        >
          <div className="admin-section-head">
            <div className="eyebrow-txt">Registered teams</div>
            <h2>Every team on the board</h2>
            <p className="admin-section-sub">
              {filteredTeams.length} of {totalTeams} teams · squad fill, captains &amp;
              pending requests at a glance · phones are admin-only
            </p>
          </div>
          <div className="admin-filters">
            <input
              className="search-pill"
              placeholder="Search team or captain…"
              value={teamQuery}
              onChange={(e) => setTeamQuery(e.target.value)}
              aria-label="Search registered teams"
            />
            <select
              className="search-pill"
              value={teamSport}
              onChange={(e) => setTeamSport(e.target.value)}
              aria-label="Filter teams by sport"
            >
              <option value="All">Sport: All</option>
              {SPORT_ORDER.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              className="search-pill"
              value={teamStatus}
              onChange={(e) => setTeamStatus(e.target.value)}
              aria-label="Filter teams by squad status"
            >
              <option value="All">Status: All</option>
              <option value="Forming">Forming</option>
              <option value="Full">Full squads only</option>
            </select>
          </div>
          {teamsIsError && teamsData ? (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
                margin: "0 20px 14px",
                padding: "10px 14px",
                border: "1.5px solid var(--danger)",
                borderRadius: 12,
                background: "#fdf0f0",
              }}
            >
              <span style={{ color: "var(--danger)", fontWeight: 700, fontSize: 14 }}>
                Couldn&rsquo;t refresh teams ({apiErrorMessage(teamsError)}). Showing cached list.
              </span>
              <button
                type="button"
                className="btn-o"
                style={{ height: 34, padding: "0 14px", fontSize: 13 }}
                disabled={teamsFetching}
                onClick={() => void refetchTeams()}
              >
                {teamsFetching ? "Retrying…" : "Retry"}
              </button>
            </div>
          ) : null}
          <div className="table-scroll" aria-busy={teamsFetching}>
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
                {teamsPending && !teamsData ? (
                  <tr>
                    <td colSpan={7} className="mut">
                      Loading teams…
                    </td>
                  </tr>
                ) : teamsIsError && !teamsData ? (
                  <tr>
                    <td colSpan={7} className="mut">
                      <span role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
                        {apiErrorMessage(teamsError)}
                      </span>{" "}
                      <button
                        type="button"
                        className="btn-o"
                        style={{ height: 34, padding: "0 14px", fontSize: 13, marginLeft: 8 }}
                        disabled={teamsFetching}
                        onClick={() => void refetchTeams()}
                      >
                        {teamsFetching ? "Retrying…" : "Retry"}
                      </button>
                    </td>
                  </tr>
                ) : (
                  visibleTeams.map((t) => {
                    const pct = Math.min(
                      100,
                      Math.round((t.memberCount / Math.max(1, t.squadSize)) * 100),
                    );
                    return (
                      <tr key={t._id}>
                        <td>
                          <Link
                            className="admin-team-link"
                            to={`/admin/team/${t._id}`}
                          >
                            {t.name}
                          </Link>
                          <div className="mut" style={{ fontSize: 13 }}>
                            {t.branch} branch
                          </div>
                        </td>
                        <td data-label="Sport + Format">
                          <span
                            className="pill pill-sport"
                            style={{ background: `var(${tintOf(t.formatCode)})` }}
                          >
                            {t.formatLabel}
                          </span>
                        </td>
                        <td data-label="Captain" className="admin-nowwrap">
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 10,
                            }}
                          >
                            <Avatar
                              ini={t.captain?.initials ?? "?"}
                              bg={`var(${tintOf(t.formatCode)})`}
                              s={34}
                            />
                            <b>{t.captain?.name ?? "—"}</b>
                          </span>
                        </td>
                        <td data-label="Phone" className="admin-nowwrap">
                          {t.captainPhone ?? "—"}
                        </td>
                        <td data-label="Squad">
                          <div
                            className="progress admin-squad-bar"
                            role="img"
                            aria-label={`${t.memberCount} of ${t.squadSize} players registered`}
                          >
                            <div style={{ width: `${pct}%` }} />
                          </div>
                          <div className="mut" style={{ fontSize: 13, marginTop: 4 }}>
                            {t.memberCount} / {t.squadSize}
                          </div>
                        </td>
                        <td data-label="Status">
                          {t.isFull ? (
                            <span className="pill pill-active">
                              <Check size={12} strokeWidth={3} /> FULL
                            </span>
                          ) : (
                            <span className="pill pill-forming">FORMING</span>
                          )}
                        </td>
                        <td data-label="Requests">
                          {t.pendingCount > 0 ? (
                            <span className="pill pill-temp">
                              <Clock size={12} /> {t.pendingCount} pending
                            </span>
                          ) : (
                            <span className="mut">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
                {!teamsPending && teamsData && filteredTeams.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="mut">
                      No teams match - try another sport or status.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="table-foot" style={{ flexWrap: "wrap", gap: 10 }}>
            <span>
              Showing {visibleTeams.length}
              {visibleTeams.length < filteredTeams.length
                ? ` of ${filteredTeams.length}`
                : ""}{" "}
              teams
            </span>
            {remainingTeams > 0 ? (
              <button
                type="button"
                className="btn-o"
                style={{ height: 36, padding: "0 16px", fontSize: 13 }}
                onClick={() =>
                  setTeamsPage({
                    key: teamFilterKey,
                    count: teamsVisibleCount + ADMIN_PAGE_SIZE,
                  })
                }
              >
                Show {Math.min(ADMIN_PAGE_SIZE, remainingTeams)} more ({remainingTeams} remaining)
              </button>
            ) : (
              <span style={{ fontWeight: 800, color: "#b3540a" }}>
                Full squads are fixture-ready
              </span>
            )}
          </div>
        </section>

        <section
          id="admin-fixtures"
          ref={fixturesSectionRef}
          aria-label="Fixtures manager"
        >
          <div className="admin-section-head">
            <div className="eyebrow-txt">Match control</div>
            <h2>Fixtures</h2>
            <p className="admin-section-sub">
              Create, schedule and publish fixtures - they appear on each sport&rsquo;s
              public page instantly.
            </p>
          </div>

          {convexConfigured ? (
            <AdminFixturesConnected
              allFixtures={allFixtures}
              authWaiting={convexAuthWaiting}
              authUnavailable={convexAuthUnavailable}
            />
          ) : (
            <div className="card admin-fx-unconfigured" role="status">
              <p style={{ margin: 0 }}>
                Live fixtures sync via Convex — set <code>VITE_CONVEX_URL</code> to
                manage fixtures here.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function AdminPageWithConvex() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const allFixtures = useQuery(
    api.fixtures.listAdmin,
    isAuthenticated ? {} : "skip",
  );

  return (
    <AdminPageView
      convexConfigured
      allFixtures={allFixtures}
      convexAuthWaiting={isLoading}
      convexAuthUnavailable={!isLoading && !isAuthenticated}
    />
  );
}

export function AdminPage() {
  const convexConfigured = useConvexConfigured();
  if (convexConfigured) {
    return <AdminPageWithConvex />;
  }
  return <AdminPageView convexConfigured={false} allFixtures={undefined} />;
}

export default AdminPage;
