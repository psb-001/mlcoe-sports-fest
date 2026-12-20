import {
  Component,
  useState,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { Check } from "lucide-react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { apiErrorMessage } from "../../api/client";
import { useAdminTeamDetailQuery } from "../../api/queries";
import { useConvexConfigured } from "../../auth/convexAuth";
import { useSignOut } from "../../auth/session";
import { Avatar } from "../../components/ui";
import {
  TEAM_ID_RE,
  formatFixtureDate,
  tintOf,
  yearLabel,
} from "../../data/sports";
import "../../styles/app.css";
import "../Dashboard.css";
import "../Admin.css";

class TeamFixturesErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Admin team fixtures card error:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      // oxlint-disable-next-line react/no-did-update-set-state -- Standard ErrorBoundary reset on team change
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <section
          className="card admin-team-side-card"
          aria-labelledby="admin-team-fixtures-title"
        >
          <h2 id="admin-team-fixtures-title">Fixtures</h2>
          <p className="note" role="alert" style={{ margin: 0, color: "var(--danger)" }}>
            Live fixtures are temporarily unavailable.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            <button
              type="button"
              className="btn-o"
              onClick={() => this.setState({ hasError: false })}
            >
              Retry
            </button>
            <Link className="btn-o" to="/admin#admin-fixtures">
              Manage fixtures &rarr;
            </Link>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

function TeamFixturesCardConnected({ teamId }: { teamId: string }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const fixtures = useQuery(
    api.fixtures.listByTeam,
    isAuthenticated ? { teamId } : "skip",
  );

  return (
    <section
      className="card admin-team-side-card"
      aria-labelledby="admin-team-fixtures-title"
    >
      <h2 id="admin-team-fixtures-title">Fixtures</h2>
      {!isLoading && !isAuthenticated ? (
        <p className="note" style={{ margin: 0 }}>
          Live fixtures could not verify your Convex admin token — sign out and
          back in to load fixtures.
        </p>
      ) : isLoading || fixtures === undefined ? (
        <p className="note" role="status" style={{ margin: 0 }}>
          Loading fixtures…
        </p>
      ) : fixtures.length > 0 ? (
        fixtures.map((fx) => (
          <div className="admin-team-fx" key={fx._id}>
            <div className="admin-fx-top">
              <span
                className="pill pill-sport"
                style={{ background: `var(${tintOf(fx.formatCode)})` }}
              >
                {fx.stage.toUpperCase()}
              </span>
              <span className={`pill admin-fx-status--${fx.status}`}>
                {fx.status.toUpperCase()}
              </span>
            </div>
            <p className="admin-team-fx-match">
              {fx.teamAName} <em>vs</em> {fx.teamBName}
            </p>
            <p className="admin-fx-meta">
              {formatFixtureDate(fx.date)} &middot; {fx.venue || "Venue TBC"}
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
          </div>
        ))
      ) : (
        <p className="note" style={{ margin: 0 }}>
          No fixtures yet for this team.
        </p>
      )}
      <Link className="btn-o admin-team-manage" to="/admin#admin-fixtures">
        Manage fixtures &rarr;
      </Link>
    </section>
  );
}

/**
 * Full roster view for one registered team: captain contact (admin-only),
 * every squad member with phones, pending join requests, and fixtures
 * involving this team. Reached by clicking a team name in the admin table.
 */
export function AdminTeamPage() {
  const { id } = useParams();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState(false);
  const convexConfigured = useConvexConfigured();
  const validId = id && TEAM_ID_RE.test(id) ? id : null;
  const { data, isPending, isError, error, refetch } = useAdminTeamDetailQuery(
    validId ?? undefined,
  );

  if (!validId) return <Navigate to="/admin" replace />;

  if (isPending) {
    return (
      <div className="shell admin-page admin-team-shell">
        <main className="maincol admin-team-main">
          <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>
            Loading team…
          </p>
        </main>
      </div>
    );
  }

  if (isError) {
    if (error.status === 404) return <Navigate to="/admin" replace />;
    return (
      <div className="shell admin-page admin-team-shell">
        <main className="maincol admin-team-main">
          <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
            {apiErrorMessage(error)}
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-p"
              onClick={() => void refetch()}
            >
              Try again
            </button>
            <Link className="btn-o" to="/admin#admin-teams">
              &larr; All registered teams
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!data) return <Navigate to="/admin" replace />;

  const { team, roster, pendingRequests, decidedCount } = data;
  const captain = team.captain;
  const joined = team.memberCount;
  const pct = Math.min(
    100,
    Math.round((joined / Math.max(1, team.squadSize)) * 100),
  );

  return (
    <div className="shell admin-page admin-team-shell">
      <header className="admin-team-topbar">
        <Link className="admin-team-back" to="/admin#admin-teams">
          &larr; All registered teams
        </Link>
        <span className="admin-team-topbar-brand">
          <Link to="/" aria-label="Go to home">
            <img
              src="/mes-logo-small.webp"
              alt="Maharashtra Education Society emblem"
              width={44}
              height={44}
              decoding="async"
            />
          </Link>
          <span>
            MLCOE <em>Sports</em>
          </span>
          <span className="admin-team-badge">ADMIN</span>
        </span>
        <button
          type="button"
          className="btn-o admin-team-logout"
          disabled={signingOut}
          onClick={() => {
            if (signingOut) return;
            setSigningOut(true);
            void signOut("/login?role=admin").finally(() => setSigningOut(false));
          }}
        >
          {signingOut ? "Logging out…" : "Log out"}
        </button>
      </header>

      <main className="maincol admin-team-main">
        <section
          className="admin-team-hero"
          style={{ "--tint": `var(${tintOf(team.formatCode)})` } as CSSProperties}
          aria-labelledby="admin-team-title"
        >
          <div className="admin-team-disc" aria-hidden="true">
            {captain?.initials ?? "?"}
          </div>
          <div className="admin-team-hero-main">
            <div className="admin-team-hero-pills">
              <span
                className="pill pill-sport"
                style={{ background: `var(${tintOf(team.formatCode)})` }}
              >
                {team.sport.toUpperCase()}
              </span>
              <span className="pill">
                {team.formatLabel.replace(`${team.sport} · `, "")}
              </span>
              {team.isFull ? (
                <span className="pill pill-active">
                  <Check size={12} strokeWidth={3} /> SQUAD FULL
                </span>
              ) : (
                <span className="pill pill-forming">
                  {team.slotsLeft} SLOT{team.slotsLeft === 1 ? "" : "S"} LEFT
                </span>
              )}
            </div>
            <h1 id="admin-team-title">{team.name}</h1>
            <p className="admin-team-sub">
              {team.branch} branch &middot; registered via the student portal
            </p>
            <div className="admin-team-progress-row">
              <div
                className="progress admin-team-progress"
                role="img"
                aria-label={`${joined} of ${team.squadSize} squad places filled`}
              >
                <div style={{ width: `${pct}%` }} />
              </div>
              <b>
                {joined} / {team.squadSize} players
              </b>
            </div>
          </div>
          <div className="admin-team-captain">
            <Avatar
              ini={captain?.initials ?? "?"}
              bg={`var(${tintOf(team.formatCode)})`}
              s={56}
            />
            <div>
              <div className="caplbl">CAPTAIN &middot; ADMIN CONTACT</div>
              <div className="capname" style={{ fontSize: 17 }}>
                {captain?.name ?? "—"}
              </div>
              <div className="admin-team-phone">
                {team.captainPhone ?? "No phone added"}
              </div>
            </div>
          </div>
        </section>

        <div className="admin-team-grid">
          <section
            className="card admin-team-roster"
            aria-labelledby="admin-roster-title"
          >
            <h2 id="admin-roster-title">Squad roster ({joined})</h2>
            {roster.map((m) => (
              <div className="member-row" key={m._id}>
                <Avatar
                  ini={m.initials}
                  bg={`var(${tintOf(team.formatCode)})`}
                  s={40}
                />
                <div className="who">
                  <span className="nm">
                    {m.name}{" "}
                    {m.isCaptain ? (
                      <span style={{ color: "#b3540a", fontWeight: 800 }}>
                        ★ Captain
                      </span>
                    ) : null}
                  </span>
                  <span className="br">
                    {m.branch} · {yearLabel(m.year)} · Roll {m.roll}
                  </span>
                </div>
                <span className="ph">{m.phone ?? "—"}</span>
              </div>
            ))}
            <p className="note">
              Phones are visible to admins and this team&rsquo;s captain only.
            </p>
          </section>

          <div className="admin-team-side">
            <section
              className="card admin-team-side-card"
              aria-labelledby="admin-team-requests-title"
            >
              <h2 id="admin-team-requests-title">
                Join requests{" "}
                <span className="nav-badge">{pendingRequests.length}</span>
              </h2>
              {pendingRequests.length > 0 ? (
                pendingRequests.map((r) => (
                  <div className="member-row" key={r._id}>
                    <Avatar
                      ini={r.student?.initials ?? "?"}
                      bg="var(--tint-clay)"
                      s={38}
                    />
                    <div className="who">
                      <span className="nm">
                        {r.student?.name ?? "Unknown player"}
                      </span>
                      <span className="br">
                        {r.student
                          ? `${r.student.branch} · ${yearLabel(r.student.year)}`
                          : ""}
                      </span>
                    </div>
                    <span className="ph">{r.phone ?? "—"}</span>
                  </div>
                ))
              ) : (
                <p className="note" style={{ margin: 0 }}>
                  No pending requests for this team.
                </p>
              )}
              {decidedCount > 0 ? (
                <p className="note" style={{ margin: "10px 0 0" }}>
                  {decidedCount} decided request{decidedCount === 1 ? "" : "s"}{" "}
                  on record.
                </p>
              ) : null}
            </section>

            {convexConfigured ? (
              <TeamFixturesErrorBoundary resetKey={validId}>
                <TeamFixturesCardConnected teamId={validId} />
              </TeamFixturesErrorBoundary>
            ) : (
              <section
                className="card admin-team-side-card"
                aria-labelledby="admin-team-fixtures-title"
              >
                <h2 id="admin-team-fixtures-title">Fixtures</h2>
                <p className="note" style={{ margin: 0 }}>
                  Live fixtures sync via Convex — set{" "}
                  <code>VITE_CONVEX_URL</code> to view team fixtures here.
                </p>
                <Link
                  className="btn-o admin-team-manage"
                  to="/admin#admin-fixtures"
                >
                  Manage fixtures &rarr;
                </Link>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default AdminTeamPage;
