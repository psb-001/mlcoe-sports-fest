import { Suspense, useMemo } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useMyTeamsQuery, useTeamDetailQuery } from "../../api/queries";
import { useMe } from "../../auth/session";
import { Avatar, MobileTabBar, SideNav } from "../../components/ui";
import { TEAM_ID_RE, yearLabel } from "../../data/sports";
import "../../styles/app.css";
import "../Dashboard.css";

function activeKey(pathname: string): string {
  if (pathname.startsWith("/app/create")) return "create";
  if (pathname.startsWith("/app/team")) return "my";
  if (pathname.startsWith("/app/profile")) return "profile";
  return "feed";
}

export function AppShell() {
  const location = useLocation();
  const key = activeKey(location.pathname);
  const me = useMe();
  const { data: myTeams, isError: myTeamsError } = useMyTeamsQuery(Boolean(me));

  const safeMyTeams = !myTeamsError && Array.isArray(myTeams) ? myTeams : [];
  const pendingCount = safeMyTeams.reduce((sum, t) => sum + (t.pendingCount ?? 0), 0);
  const myTeamId =
    safeMyTeams.find((t) => t.myRole === "captain")?._id ?? safeMyTeams[0]?._id ?? null;

  const routeTeamId = location.pathname.match(/^\/app\/team\/([^/]+)/)?.[1];
  const validRouteTeam = routeTeamId && TEAM_ID_RE.test(routeTeamId) ? routeTeamId : undefined;
  const { data: teamDetail, isError: teamDetailError } = useTeamDetailQuery(validRouteTeam);

  const teamTitle = useMemo(
    () => (validRouteTeam ? (!teamDetailError && teamDetail?.team.name ? teamDetail.team.name : "Team") : null),
    [validRouteTeam, teamDetail, teamDetailError],
  );

  const title =
    key === "feed"
      ? "MLCOE Sports"
      : key === "create"
        ? "Create team"
        : key === "profile"
          ? "Profile"
          : (teamTitle ?? "My Teams");

  const user = me
    ? {
        name: me.name,
        initials: me.initials,
        branch: me.branch,
        year: yearLabel(me.year),
        roll: me.roll,
        phone: me.phone ?? null,
      }
    : { name: "Loading…", initials: "…", branch: "", year: "", roll: "", phone: null };

  return (
    <div className="shell">
      <SideNav active={key} user={user} myTeamId={myTeamId} pendingCount={pendingCount} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <header className="appbar-m">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {key !== "feed" ? (
              <Link to="/app" aria-label="Back to feed" className="appbar-back">
                ←
              </Link>
            ) : (
              <Link to="/" aria-label="Go to home">
                <img
                  src="/mes-logo-small.webp"
                  alt="Maharashtra Education Society emblem"
                  width={44}
                  height={44}
                  decoding="async"
                  style={{
                    height: 44,
                    width: "auto",
                    display: "block",
                    flex: "none",
                    background: "var(--paper)",
                    borderRadius: 8,
                    padding: "3px 6px",
                  }}
                />
              </Link>
            )}
            <span className="appbar-title">{title}</span>
          </div>
          <Avatar ini={user.initials} s={34} />
        </header>
        <Suspense
          fallback={
            <div className="maincol" role="status" style={{ padding: 24, color: "var(--muted)" }}>
              Loading…
            </div>
          }
        >
          <Outlet />
        </Suspense>
        <MobileTabBar active={key} myTeamId={myTeamId} pendingCount={pendingCount} />
      </div>
    </div>
  );
}

export default AppShell;
