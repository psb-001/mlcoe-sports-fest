import { useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronRight, Clock, Eye, EyeOff, Info, Lock, LogOut, Phone, Trash2, UserMinus, Users, X } from "lucide-react";
import { useClerk, useUser } from "@clerk/react";
import { apiMutate } from "../api/client";
import { useApiQuery } from "../api/hooks";
import type { EnrichedTeam, JoinRequestRow, SportFormat, TeamDetail } from "../api/types";
import { SPORT_FORMATS, tintOf } from "../data/mock";
import { changePasswordErrorMessage, convexErrorMessage, useMe } from "../auth/session";
import {
  Avatar,
  BtnO,
  BtnP,
  LockedField,
  MobileTabBar,
  ProgressBar,
  SideNav,
  TeamCard,
  type TeamCardData,
} from "../components/ui";
import "./Dashboard.css";

/* ---------------- shell ---------------- */

function activeKey(pathname: string): string {
  if (pathname.startsWith("/app/create")) return "create";
  if (pathname.startsWith("/app/team")) return "my";
  if (pathname.startsWith("/app/profile")) return "profile";
  return "feed";
}

const TEAM_ID_RE = /^[A-Za-z0-9]{20,}$/;

/** FY = first-year batch, SY = second-year batch (stored codes → display label). */
function yearLabel(year: string): string {
  if (year === "FY") return "First Year";
  if (year === "SY") return "Second Year";
  return year;
}

export function AppShell() {
  const location = useLocation();
  const key = activeKey(location.pathname);
  const me = useMe();
  const myTeams = useApiQuery<(EnrichedTeam & { myRole: "captain" | "member" })[]>(
    me ? "/api/teams/mine" : null,
  );
  const pendingCount = (myTeams ?? []).reduce((sum, t) => sum + t.pendingCount, 0);
  const myTeamId =
    myTeams?.find((t) => t.myRole === "captain")?._id ?? myTeams?.[0]?._id ?? null;

  const routeTeamId = location.pathname.match(/\/app\/team\/(.+)/)?.[1];
  const validRouteTeam = routeTeamId && TEAM_ID_RE.test(routeTeamId) ? routeTeamId : null;
  const teamDetail = useApiQuery<TeamDetail>(
    validRouteTeam ? `/api/teams/${validRouteTeam}` : null,
  );
  const teamTitle = useMemo(
    () => (validRouteTeam ? (teamDetail?.team.name ?? "Team") : null),
    [validRouteTeam, teamDetail],
  );
  const title =
    key === "feed" ? "MLCOE Sports" : key === "create" ? "Create team" : key === "profile" ? "Profile" : (teamTitle ?? "My Teams");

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
              <Link to="/" aria-label="Go to home"><img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" style={{ height: 44, width: "auto", display: "block", flex: "none", background: "var(--paper)", borderRadius: 8, padding: "3px 6px" }} /></Link>
            )}
            <span className="appbar-title">{title}</span>
          </div>
          <Avatar ini={user.initials} s={34} />
        </header>
        <Outlet />
        <MobileTabBar active={key} myTeamId={myTeamId} pendingCount={pendingCount} />
      </div>
    </div>
  );
}

/* ---------------- feed ---------------- */

const SPORT_FILTERS = ["All sports", "Cricket", "Football", "Volleyball", "Kabaddi", "Kho-Kho", "Badminton", "Table Tennis", "Chess"];

export function FeedPage() {
  const me = useMe();
  const [query, setQuery] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [sport, setSport] = useState(() => {
    const s = searchParams.get("sport");
    return s && SPORT_FILTERS.includes(s) ? s : "All sports";
  });
  const feedParams = new URLSearchParams();
  if (sport !== "All sports") feedParams.set("sport", sport);
  if (query.trim()) feedParams.set("search", query.trim());
  const data = useApiQuery<{ teams: EnrichedTeam[]; totalBranchTeams: number }>(
    `/api/teams/feed?${feedParams.toString()}`,
  );
  const sendJoin = async (teamId: string) => {
    await apiMutate(`/api/teams/${teamId}/join-requests`, {});
  };
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const handleJoin = async (teamId: string) => {
    setJoinError(null);
    setJoiningId(teamId);
    try {
      await sendJoin(teamId);
    } catch (e) {
      setJoinError(convexErrorMessage(e));
    } finally {
      setJoiningId(null);
    }
  };

  const teams = data?.teams ?? [];

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">Student Dashboard</div>
          <h1>Teams forming in <em>{me?.branch ?? "your branch"}</em></h1>
          <p className="sub">{data ? data.totalBranchTeams : "…"} teams · your branch · tap “I want to join” and the captain sees your phone</p>
        </div>
        <div className="pagehead-actions" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="search-pill"
            placeholder="Search teams…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search teams"
          />
          <BtnP to="/app/create">＋ Create team</BtnP>
        </div>
      </div>

      <div className="filters-row">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {SPORT_FILTERS.map((s) => (
            <button key={s} type="button" className={sport === s ? "chip active" : "chip"} aria-pressed={sport === s} onClick={() => { setSport(s); setSearchParams(s === "All sports" ? {} : { sport: s }, { replace: true }); }}>
              {s}
            </button>
          ))}
        </div>
        <span className="chip active" aria-label="Showing only your branch">
          ● {me?.branch ?? "…"} only
        </span>
      </div>

      {joinError ? (
        <p role="alert" style={{ margin: "0 0 14px", color: "var(--danger)", fontWeight: 700 }}>{joinError}</p>
      ) : null}

      {data === undefined ? (
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>Loading teams…</p>
      ) : (
        <div className="team-grid">
          {teams.map((t) => (
            <TeamCard key={t._id} team={t} onJoin={handleJoin} joiningId={joiningId} />
          ))}
        </div>
      )}
      {data && teams.length === 0 ? (
        <p className="infoStrip" style={{ color: "var(--muted)" }}>
          No teams match - try another sport, or start one yourself.
        </p>
      ) : null}

      <div className="infostrip">
        <Info size={18} color="var(--ink)" style={{ flex: "none" }} />
        <div>
          Joining sends your <b>profile phone number</b> to that team's captain only. One pending request per team - captains approve from <b>My Teams</b>.
        </div>
      </div>
    </main>
  );
}

/* ---------------- create team ---------------- */

export function CreateTeamPage() {
  const me = useMe();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const formatsQuery = useApiQuery<SportFormat[]>("/api/sports/formats");
  const formats = (formatsQuery ?? SPORT_FORMATS).map((f) => ({
    code: f.code,
    label: f.label,
    sport: f.sport,
    squadSize: f.squadSize,
    kind: f.kind as string,
  }));
  const [name, setName] = useState("");
  const [formatCode, setFormatCode] = useState(() => {
    const s = searchParams.get("sport");
    return SPORT_FORMATS.find((f) => f.sport === s)?.code ?? "badminton-doubles";
  });
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const createTeam = async (args: { name: string; formatCode: string; note?: string }) => {
    const res = await apiMutate<{ teamId: string }>("/api/teams", args);
    return res.teamId;
  };
  const fmt = formats.find((f) => f.code === formatCode) ?? formats[0] ?? SPORT_FORMATS[0];

  const preview: TeamCardData = {
    _id: "preview",
    name: name.trim() || "Your Team Name",
    branch: me?.branch ?? "",
    formatCode: fmt.code,
    sport: fmt.sport,
    formatLabel: fmt.label,
    squadSize: fmt.squadSize,
    kind: fmt.kind,
    status: fmt.squadSize === 1 ? "full" : "forming",
    captain: me ? { _id: me._id, name: me.name, initials: me.initials } : null,
    memberCount: 1,
    slotsLeft: Math.max(0, fmt.squadSize - 1),
    isFull: fmt.squadSize === 1,
    preview: me ? [{ _id: me._id, initials: me.initials }] : [],
    myRelation: "captain",
  };

  const submit = async () => {
    if (!name.trim()) {
      setError("Give your team a name first.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const teamId = await createTeam({
        name: name.trim(),
        formatCode: fmt.code,
        note: note.trim() ? note.trim() : undefined,
      });
      navigate(`/app/team/${teamId}`);
    } catch (e) {
      setError(convexErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="maincol">
      <div className="pagehead" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="eyebrow-txt">Create Team</div>
          <h1>Start a <em>new team</em></h1>
          <p className="sub">You'll be captain. Players join by request - you approve from your inbox.</p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <form
          className="card form-card"
          style={{ flex: "1 1 420px", minWidth: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="field">
            <span className="lbl">TEAM NAME</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Smash Cards" />
          </label>
          <label className="field">
            <span className="lbl">SPORT + FORMAT</span>
            <select className="select" value={formatCode} onChange={(e) => setFormatCode(e.target.value)}>
              {formats.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <LockedField label="BRANCH (FROM PROFILE)" value={me?.branch ?? "…"} />
          <div className="squad-info">
            <Users size={18} style={{ flex: "none" }} />
            <span>
              Squad size <b>{fmt.squadSize}</b> - you're member <b>1 of {fmt.squadSize}</b>
              {fmt.squadSize > 1 ? `, ${fmt.squadSize - 1} slot${fmt.squadSize - 1 === 1 ? "" : "s"} open.` : ". Solo entry - you're done once created."}
            </span>
          </div>
          <label className="field">
            <span className="lbl">NOTE FOR PLAYERS (OPTIONAL)</span>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Practice Tue/Thu evenings…" />
          </label>
          {error ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
              {error}
            </p>
          ) : null}
          <div className="btnrow-end">
            <BtnO to="/app">Cancel</BtnO>
            <button className="btn-p" type="submit" disabled={submitting}>
              {submitting ? "Creating…" : "Create team →"}
            </button>
          </div>
        </form>

        <div className="create-preview-col" style={{ width: 360, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="eyebrow-txt">Feed preview - how it appears</div>
          <TeamCard team={preview} disableLink />
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
            Shown to {me?.branch ?? "your branch"} students in the branch feed instantly. When full, the Join button disables itself.
          </p>
        </div>
      </div>
    </main>
  );
}

/* ---------------- team detail ---------------- */

export function TeamDetailPage() {
  const { id } = useParams();
  const validId = id && TEAM_ID_RE.test(id) ? id : null;
  const data = useApiQuery<TeamDetail>(validId ? `/api/teams/${validId}` : null);
  const team = data?.team;
  const isCaptain = team?.myRelation === "captain";
  const requests = useApiQuery<JoinRequestRow[]>(
    validId && isCaptain ? `/api/teams/${validId}/join-requests` : null,
  );
  const sendJoin = async (teamId: string) => {
    await apiMutate(`/api/teams/${teamId}/join-requests`, {});
  };
  const decide = async (args: { requestId: string; decision: "approved" | "declined" }) => {
    await apiMutate(`/api/join-requests/${args.requestId}/decide`, { decision: args.decision });
  };
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const navigate = useNavigate();
  const [kickError, setKickError] = useState<string | null>(null);
  const [kickingId, setKickingId] = useState<string | null>(null);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (!validId) {
    return (
      <main className="maincol">
        <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>Team not found.</p>
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)" }}>← Back to feed</Link>
      </main>
    );
  }
  if (data === undefined) {
    return (
      <main className="maincol">
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>Loading team…</p>
      </main>
    );
  }
  if (data === null || !team) {
    return (
      <main className="maincol">
        <p role="alert" style={{ color: "var(--danger)", fontWeight: 700 }}>
          This team doesn&rsquo;t exist or isn&rsquo;t in your branch.
        </p>
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)" }}>← Back to feed</Link>
      </main>
    );
  }

  const filled = team.memberCount;
  const slotsLeft = team.slotsLeft;
  const full = team.isFull;
  const tint = tintOf(team.formatCode);
  const captainRow = data.roster.find((m) => m.isCaptain);
  const pendingCount = (requests ?? []).filter((r) => r.status === "pending").length;

  const handleJoin = async () => {
    setJoinError(null);
    setJoining(true);
    try {
      await sendJoin(team._id);
    } catch (e) {
      setJoinError(convexErrorMessage(e));
    } finally {
      setJoining(false);
    }
  };

  const handleDecide = async (requestId: string, decision: "approved" | "declined") => {
    setDecideError(null);
    setDecidingId(requestId);
    try {
      await decide({ requestId, decision });
    } catch (e) {
      setDecideError(convexErrorMessage(e));
    } finally {
      setDecidingId(null);
    }
  };

  const handleKick = async (userId: string) => {
    setKickError(null);
    setKickingId(userId);
    try {
      await apiMutate(`/api/teams/${team._id}/members/${userId}/kick`, {});
      setConfirmKickId(null);
    } catch (e) {
      setKickError(convexErrorMessage(e));
      setConfirmKickId(null);
    } finally {
      setKickingId(null);
    }
  };

  const handleDeleteTeam = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await apiMutate(`/api/teams/${team._id}`, {}, "DELETE");
      navigate("/app");
    } catch (e) {
      setDeleteError(convexErrorMessage(e));
      setDeleting(false);
    }
  };

  return (
    <main className="maincol">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)", textDecoration: "none" }}>
          ← My Teams
        </Link>
        {full ? (
          <span className="pill pill-full">
            <Check size={13} strokeWidth={3} /> FULL · {filled} / {team.squadSize}
          </span>
        ) : (
          <span className="pill pill-forming">
            FORMING · {slotsLeft} SLOT{slotsLeft === 1 ? "" : "S"} LEFT
          </span>
        )}
      </div>

      <section className="card" style={{ padding: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="pill pill-sport" style={{ background: `var(${tint})` }}>
            {team.sport.toUpperCase()}
          </span>
          <span style={{ color: "var(--muted)", fontSize: 15 }}>
            {team.formatLabel.replace(`${team.sport} · `, "")} · {team.branch} branch
          </span>
        </div>
        <h1 className="team-detail-title">
          {team.name}
        </h1>
        {team.note ? (
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>{team.note}</p>
        ) : null}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Avatar ini={team.captain?.initials ?? "?"} bg={`var(${tint})`} s={38} />
          <span style={{ fontSize: 16 }}>
            <b>{team.captain?.name ?? "—"}</b> · Captain{isCaptain && captainRow?.phone ? ` · ${captainRow.phone}` : ""}
          </span>
        </div>
        <div>
          <div className="proglabels" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--muted)", marginBottom: 5 }}>
            <span>Squad filled</span>
            <b style={{ color: "var(--ink)" }}>
              {filled} / {team.squadSize}
            </b>
          </div>
          <ProgressBar value={filled} max={team.squadSize} />
        </div>
        {!isCaptain ? (
          <div>
            {team.myRelation === "member" ? (
              <span className="sent-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Check size={14} /> You&rsquo;re on this team
              </span>
            ) : team.myRelation === "pending" ? (
              <span className="sent-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Clock size={14} /> Request sent - captain has your number
              </span>
            ) : full ? (
              <span className="full-btn">
                <Check size={14} strokeWidth={3} /> Team full
              </span>
            ) : (
              <button type="button" className="join-btn" disabled={joining} onClick={() => void handleJoin()}>
                {joining ? "Sending…" : "I want to join"}
              </button>
            )}
            {joinError ? (
              <p role="alert" style={{ margin: "8px 0 0", color: "var(--danger)", fontWeight: 700 }}>{joinError}</p>
            ) : null}
          </div>
        ) : null}
      </section>

      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <section className="card" style={{ flex: "1 1 380px", minWidth: 0, padding: 20 }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: "0 0 8px" }}>
            Members ({data.roster.length})
          </h2>
          {kickError ? (
            <p role="alert" style={{ margin: "0 0 8px", color: "var(--danger)", fontWeight: 700 }}>{kickError}</p>
          ) : null}
          {data.roster.map((m) => (
            <div className="member-row" key={m._id}>
              <Avatar ini={m.initials} bg="var(--tint-sky)" s={38} />
              <div className="who">
                <span className="nm">
                  {m.name} {m.isCaptain ? <span style={{ color: "#b3540a", fontWeight: 800 }}>★ Captain</span> : null}
                </span>
                <span className="br">
                  {m.branch} · {yearLabel(m.year)} · Roll {m.roll}
                </span>
              </div>
              <span className="ph">{m.phone ?? "••• •••"}</span>
              {isCaptain && !m.isCaptain ? (
                confirmKickId === m._id ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 700 }}>Remove {m.name.split(" ")[0]}?</span>
                    <button
                      type="button"
                      className="reject-btn"
                      style={{ padding: "6px 12px", fontSize: 13 }}
                      disabled={kickingId === m._id}
                      onClick={() => void handleKick(m._id)}
                    >
                      {kickingId === m._id ? "Removing…" : "Yes, remove"}
                    </button>
                    <button
                      type="button"
                      className="btn-o"
                      style={{ padding: "6px 12px", fontSize: 13 }}
                      disabled={kickingId === m._id}
                      onClick={() => setConfirmKickId(null)}
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="reject-btn"
                    style={{ padding: "6px 12px", fontSize: 13 }}
                    onClick={() => {
                      setKickError(null);
                      setConfirmKickId(m._id);
                    }}
                    aria-label={`Kick ${m.name} from the team`}
                  >
                    <UserMinus size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Kick
                  </button>
                )
              ) : null}
            </div>
          ))}
          <p style={{ margin: "8px 0 0", fontFamily: "var(--font-accent)", fontStyle: "italic", color: "var(--muted)", fontSize: 14 }}>
            {isCaptain ? "Phones are visible to you as captain." : "Phone numbers show to the captain only."}
          </p>
        </section>

        {isCaptain ? (
          <section className="card" style={{ flex: "1 1 380px", minWidth: 0, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: 0 }}>Join requests</h2>
              <span className="nav-badge">{pendingCount}</span>
            </div>
            {decideError ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>{decideError}</p>
            ) : null}
            {requests == null ? (
              <p role="status" style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>Loading requests…</p>
            ) : requests.length === 0 ? (
              <p style={{ margin: 0, color: "var(--muted)" }}>No join requests yet.</p>
            ) : (
              requests.map((r) => {
                const s = r.student;
                const decision = r.status;
                return (
                  <div className="req-card" key={r._id}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <Avatar ini={s?.initials ?? "?"} bg="var(--tint-clay)" s={40} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800 }}>{s?.name ?? "Unknown player"}</div>
                        <div style={{ fontSize: 13, color: "var(--muted)" }}>
                          {s ? `${s.branch} · ${yearLabel(s.year)} · Roll ${s.roll}` : ""}
                        </div>
                      </div>
                      <span style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap" }}>
                        <Phone size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                        {r.phone ?? "No phone added"}
                      </span>
                    </div>
                    {decision === "pending" ? (
                      <div className="req-btns">
                        <button
                          type="button"
                          className="approve-btn"
                          disabled={slotsLeft <= 0 || decidingId === r._id}
                          onClick={() => void handleDecide(r._id, "approved")}
                        >
                          <Check size={15} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Approve
                        </button>
                        <button
                          type="button"
                          className="reject-btn"
                          disabled={decidingId === r._id}
                          onClick={() => void handleDecide(r._id, "declined")}
                        >
                          <X size={15} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Reject
                        </button>
                      </div>
                    ) : (
                      <span
                        className="pill"
                        style={{
                          alignSelf: "flex-start",
                          background: decision === "approved" ? "var(--tint-pitch)" : "var(--danger)",
                          color: decision === "approved" ? "var(--ink)" : "#fff",
                        }}
                      >
                        {decision === "approved" ? (
                          <>
                            <Check size={13} strokeWidth={3} /> Approved - on the squad
                          </>
                        ) : (
                          <>
                            <X size={13} strokeWidth={3} /> Declined
                          </>
                        )}
                      </span>
                    )}
                  </div>
                );
              })
            )}
            <small className="note">
              Phone shows <b style={{ color: "var(--ink)" }}>only to this team's captain + admins</b>. Call them, confirm, approve - slot fills
              instantly everywhere.
            </small>
          </section>
        ) : null}
      </div>

      {isCaptain ? (
        <section className="card" style={{ padding: 20, border: "2px solid var(--danger)" }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: "0 0 6px" }}>
            Danger zone
          </h2>
          <p style={{ margin: "0 0 12px", color: "var(--muted)", lineHeight: 1.55 }}>
            Deleting <b style={{ color: "var(--ink)" }}>{team.name}</b> removes the team, every member
            and all join requests — permanently. This can&rsquo;t be undone.
          </p>
          {deleteError ? (
            <p role="alert" style={{ margin: "0 0 10px", color: "var(--danger)", fontWeight: 700 }}>{deleteError}</p>
          ) : null}
          {!deleteConfirm ? (
            <button
              type="button"
              className="reject-btn"
              style={{ padding: "10px 18px" }}
              onClick={() => {
                setDeleteError(null);
                setDeleteConfirm(true);
              }}
            >
              <Trash2 size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} /> Delete team
            </button>
          ) : (
            <div role="alert" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <b>Delete this team for good?</b>
              <button type="button" className="btn-o" style={{ padding: "10px 18px" }} disabled={deleting} onClick={() => setDeleteConfirm(false)}>
                Keep team
              </button>
              <button type="button" className="reject-btn" style={{ padding: "10px 18px" }} disabled={deleting} onClick={() => void handleDeleteTeam()}>
                {deleting ? "Deleting…" : "Yes, delete team"}
              </button>
            </div>
          )}
        </section>
      ) : null}

      <div className="infostrip">
        <Lock size={17} color="var(--ink)" style={{ flex: "none" }} />
        <div>
          Approvals run as one transaction - capacity re-checked, member + status updated together. A squad can never overfill, even if
          clicks race.
        </div>
      </div>
    </main>
  );
}

/* ---------------- profile ---------------- */

function PwdField({ label, ph, value, onChange, name, autoComplete = "new-password" }: { label: string; ph: string; value: string; onChange: (v: string) => void; name?: string; autoComplete?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      <span style={{ position: "relative", display: "block" }}>
        <input className="input pwd-mini-input" type={show ? "text" : "password"} name={name} placeholder={ph} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} spellCheck={false} minLength={10} required />
        <button
          type="button"
          className="pwd-toggle-mini"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />} {show ? "Hide" : "Show"}
        </button>
      </span>
    </label>
  );
}

export function ProfilePage() {
  const me = useMe();
  const navigate = useNavigate();
  const { signOut } = useClerk();
  const { user } = useUser();
  const [phone, setPhone] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pwdDone, setPwdDone] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdPending, setPwdPending] = useState(false);

  const updateProfile = async (args: { phone?: string }) => {
    await apiMutate("/api/me/profile", args, "PATCH");
  };
  const myTeams = useApiQuery<(EnrichedTeam & { myRole: "captain" | "member" })[]>(
    me ? "/api/teams/mine" : null,
  );

  useEffect(() => {
    if (me) {
      setPhone(me.phone ?? "");
    }
  }, [me?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (me === undefined) {
    return (
      <main className="maincol">
        <p role="status" style={{ color: "var(--muted)", fontWeight: 700 }}>Loading profile…</p>
      </main>
    );
  }
  if (!me) return null;

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    setSaveError(null);
    setSaving(true);
    try {
      await updateProfile({
        phone: phone.trim() ? phone.trim() : undefined,
      });
      setSaved(true);
    } catch (err) {
      setSaveError(convexErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdDone(false);
    if (newPassword.length < 10) {
      setPwdError("Password must be at least 10 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError("Passwords do not match.");
      return;
    }
    setPwdError(null);
    setPwdPending(true);
    try {
      if (!user) {
        setPwdError("Your session has ended. Please log in again.");
        return;
      }
      await user.updatePassword({
        currentPassword,
        newPassword,
        signOutOfOtherSessions: true,
      });
      try {
        await apiMutate("/api/me/complete-password-change", {});
      } catch {
        // Already-changed password: flag was cleared (or never set) — the
        // Clerk password itself is updated either way.
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwdDone(true);
    } catch (err) {
      setPwdError(changePasswordErrorMessage(err));
    } finally {
      setPwdPending(false);
    }
  };

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">My Account</div>
          <h1><em>Profile</em></h1>
        </div>
        <button
          type="button"
          className="btn-o"
          onClick={async () => {
            await signOut();
            navigate("/login");
          }}
        >
          <LogOut size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} /> Log out
        </button>
      </div>

      <section className="card profile-hero" aria-label="Profile summary">
        <Avatar ini={me.initials} s={64} />
        <div className="profile-hero-main">
          <h2 className="profile-name">{me.name || "Student"}</h2>
          <div className="profile-chips">
            <span className="profile-chip">{me.branch} branch</span>
            <span className="profile-chip">{yearLabel(me.year)}</span>
            <span className="profile-chip profile-chip--num">Roll {me.roll}</span>
            {me.prn ? (
              <span className="profile-chip profile-chip--num" translate="no">
                PRN {me.prn}
              </span>
            ) : null}
          </div>
        </div>
      </section>

      <div className="profile-grid">
        <form
          className="card form-card"
          style={{ minWidth: 0 }}
          onSubmit={saveProfile}
        >
          <h2>Your details</h2>
          <p style={{ margin: "0 0 18px", color: "var(--muted)", lineHeight: 1.55 }}>
            Add or update your phone number — captains use it when you request to join a team.
          </p>
          <label className="field">
            <span className="lbl">PHONE NUMBER</span>
            <input
              className="input"
              type="tel"
              inputMode="tel"
              name="phone"
              autoComplete="tel"
              value={phone}
              onChange={(e) => { setPhone(e.target.value); setSaved(false); }}
              placeholder="+91 98765 43210…"
            />
            <span className="hint">Captains see this number when you request to join their team. Double-check it!</span>
          </label>

          <div className="profile-locked-grid" style={{ marginTop: 22 }}>
            <LockedField label="FULL NAME" value={me.name} />
            <LockedField label="PRN NO (LOGIN ID)" value={me.prn ?? "—"} />
            <LockedField label="BRANCH" value={me.branch} />
            <LockedField label="COLLEGE EMAIL" value={me.email ?? "—"} />
            <LockedField label="YEAR" value={yearLabel(me.year)} />
            <LockedField label="ROLL NO" value={me.roll} />
          </div>
          {saveError ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>{saveError}</p>
          ) : null}
          {saved ? (
            <p role="status" style={{ margin: 0, color: "var(--succ)", fontWeight: 700 }}>
              <Check size={15} style={{ verticalAlign: "-2px" }} /> Saved.
            </p>
          ) : null}
          <div className="btnrow-end">
            <button className="btn-p" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>

        <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
          <form className="card form-card" onSubmit={savePassword}>
            <h2>Set your own password</h2>
            <p style={{ margin: "0 0 18px", color: "var(--muted)", lineHeight: 1.55 }}>
              10+ characters. Changing it signs out your other sessions.
            </p>
            <PwdField label="CURRENT PASSWORD" ph="Your current password…" name="currentPassword" autoComplete="current-password" value={currentPassword} onChange={(v) => { setCurrentPassword(v); setPwdDone(false); setPwdError(null); }} />
            <PwdField label="NEW PASSWORD" ph="Min. 10 characters…" name="newPassword" autoComplete="new-password" value={newPassword} onChange={(v) => { setNewPassword(v); setPwdDone(false); setPwdError(null); }} />
            <PwdField label="CONFIRM PASSWORD" ph="Repeat it…" name="confirmPassword" autoComplete="new-password" value={confirmPassword} onChange={(v) => { setConfirmPassword(v); setPwdDone(false); setPwdError(null); }} />
            {pwdError ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
                {pwdError}
              </p>
            ) : null}
            {pwdDone ? (
              <p role="status" style={{ margin: 0, color: "var(--succ)", fontWeight: 700 }}>
                <Check size={15} style={{ verticalAlign: "-2px" }} /> Password updated.
              </p>
            ) : null}
            <div className="btnrow-end">
              <button className="btn-p" type="submit" disabled={pwdPending}>
                {pwdPending ? "Updating…" : "Update password"}
              </button>
            </div>
          </form>

          <section className="card form-card" style={{ padding: 22 }} aria-label="My teams">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <h2 style={{ margin: 0 }}>My teams</h2>
              {myTeams && myTeams.length > 0 ? <span className="nav-badge" aria-label={`${myTeams.length} teams`}>{myTeams.length}</span> : null}
            </div>
            {myTeams == null ? (
              <p role="status" style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>Loading your teams…</p>
            ) : myTeams.length === 0 ? (
              <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>
                No teams yet — join one from the feed or create your own.
              </p>
            ) : (
              myTeams.map((t) => (
                <Link key={t._id} to={`/app/team/${t._id}`} className="myteam-row">
                  <span style={{ width: 44, height: 44, borderRadius: 12, background: `var(${tintOf(t.formatCode)})`, border: "1.5px solid var(--hair-strong)", flex: "none" }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="myteam-name">{t.name}</span>
                    <span className="myteam-meta">
                      {t.sport} · {t.myRole === "captain" ? "★ Captain" : "Member"} · {t.memberCount} / {t.squadSize}
                    </span>
                  </span>
                  <span className="myteam-go">{t.myRole === "captain" ? `Manage · ${t.pendingCount} req →` : "View →"}</span>
                  <ChevronRight size={16} color="var(--muted)" />
                </Link>
              ))
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
