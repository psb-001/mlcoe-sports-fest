import { useMemo, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronRight, Clock, Eye, EyeOff, Info, Lock, Phone, Users, X } from "lucide-react";
import {
  CURRENT_USER,
  JOIN_REQUESTS,
  SPORT_FORMATS,
  TEAMS,
  byId,
  fmtOf,
  type Team,
} from "../data/mock";
import { Avatar, BtnO, BtnP, LockedField, MobileTabBar, ProgressBar, SideNav, TeamCard } from "../components/ui";
import "./Dashboard.css";

/* ---------------- shell ---------------- */

function activeKey(pathname: string): string {
  if (pathname.startsWith("/app/create")) return "create";
  if (pathname.startsWith("/app/team")) return "my";
  if (pathname.startsWith("/app/profile")) return "profile";
  return "feed";
}

export function AppShell() {
  const location = useLocation();
  const key = activeKey(location.pathname);
  const teamTitle = useMemo(() => {
    const m = location.pathname.match(/\/app\/team\/(.+)/);
    if (!m) return null;
    return TEAMS.find((t) => t.id === m[1])?.name ?? "Team";
  }, [location.pathname]);
  const title =
    key === "feed" ? "MLCOE Sports" : key === "create" ? "Create team" : key === "profile" ? "Profile" : (teamTitle ?? "My Teams");

  return (
    <div className="shell">
      <SideNav active={key} />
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
          <Avatar ini={CURRENT_USER.initials} s={34} />
        </header>
        <Outlet />
        <MobileTabBar active={key} />
      </div>
    </div>
  );
}

/* ---------------- feed ---------------- */

const SPORT_FILTERS = ["All sports", "Cricket", "Football", "Volleyball", "Kabaddi", "Kho-Kho", "Badminton", "Table Tennis", "Chess"];

export function FeedPage() {
  const [query, setQuery] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [sport, setSport] = useState(() => {
    const s = searchParams.get("sport");
    return s && SPORT_FILTERS.includes(s) ? s : "All sports";
  });
  const [mineOnly, setMineOnly] = useState(true);
  const filtered = TEAMS.filter((t) => {
    const fmt = fmtOf(t);
    if (sport !== "All sports" && fmt.sport !== sport) return false;
    if (mineOnly && t.branch !== CURRENT_USER.branch) return false;
    const q = query.trim().toLowerCase();
    if (q && !t.name.toLowerCase().includes(q) && !byId(t.captainId).name.toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">Student Dashboard</div>
          <h1>Teams forming in <em>{CURRENT_USER.branch}</em></h1>
          <p className="sub">{TEAMS.length} teams · your branch · tap “I want to join” and the captain sees your phone</p>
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
        <button
          type="button"
          className="branch-toggle"
          aria-pressed={mineOnly}
          onClick={() => setMineOnly((v) => !v)}
          style={mineOnly ? undefined : { background: "var(--soft)", color: "var(--ink)" }}
        >
          ● My branch only
        </button>
      </div>

      <div className="team-grid">
        {filtered.map((t) => (
          <TeamCard key={t.id} team={t} />
        ))}
      </div>
      {filtered.length === 0 ? (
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
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState("");
  const [formatCode, setFormatCode] = useState(() => {
    const s = searchParams.get("sport");
    return SPORT_FORMATS.find((f) => f.sport === s)?.code ?? "badminton-doubles";
  });
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);
  const fmt = SPORT_FORMATS.find((f) => f.code === formatCode) ?? SPORT_FORMATS[0];

  const preview: Team = {
    id: "preview",
    name: name.trim() || "Your Team Name",
    formatCode: fmt.code,
    branch: CURRENT_USER.branch,
    captainId: CURRENT_USER.id,
    memberIds: [CURRENT_USER.id],
    status: fmt.squadSize === 1 ? "full" : "forming",
  };

  const submit = () => {
    if (!name.trim()) {
      setError("Give your team a name first.");
      return;
    }
    setCreated(true);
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

      {created ? (
        <div className="card form-card" role="status">
          <h2 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                background: "var(--succ)",
                color: "#fff",
                display: "inline-grid",
                placeItems: "center",
              }}
            >
              <Check size={20} strokeWidth={3} />
            </span>
            “{preview.name}” preview ready
          </h2>
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>
            Preview only: this team has not been saved and does not appear in the {CURRENT_USER.branch} branch
            feed yet. (Mock submit - no backend yet. When the backend lands, sharing the name here will put
            it in the feed and join requests will show up in My Teams.)
          </p>
          <div className="btnrow-end" style={{ justifyContent: "flex-start" }}>
            <BtnP to="/app">Back to branch feed</BtnP>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
          <form
            className="card form-card"
            style={{ flex: "1 1 420px", minWidth: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label className="field">
              <span className="lbl">TEAM NAME</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Smash Cards" />
            </label>
            <label className="field">
              <span className="lbl">SPORT + FORMAT</span>
              <select className="select" value={formatCode} onChange={(e) => setFormatCode(e.target.value)}>
                {SPORT_FORMATS.map((f) => (
                  <option key={f.code} value={f.code}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <LockedField label="BRANCH (FROM PROFILE)" value={CURRENT_USER.branch} />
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
              <button className="btn-p" type="submit">
                Create team →
              </button>
            </div>
          </form>

          <div className="create-preview-col" style={{ width: 360, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="eyebrow-txt">Feed preview - how it appears</div>
            <TeamCard team={preview} />
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
              Shown to {CURRENT_USER.branch} students in the branch feed instantly. When full, the Join button disables itself.
            </p>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>Mock submit - creating a team doesn't save anywhere yet (backend next).</p>
            <button
              type="button"
              onClick={() => navigate("/app")}
              style={{ display: "none" }}
              aria-hidden="true"
              tabIndex={-1}
            />
          </div>
        </div>
      )}
    </main>
  );
}

/* ---------------- team detail ---------------- */

export function TeamDetailPage() {
  const { id } = useParams();
  const team = TEAMS.find((t) => t.id === id) ?? TEAMS[0];
  const fmt = fmtOf(team);
  const captain = byId(team.captainId);
  const isCaptain = team.captainId === CURRENT_USER.id;
  const [sent, setSent] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, "approved" | "declined">>({});
  const requests = JOIN_REQUESTS.filter((r) => r.teamId === team.id);
  const approvedExtra = Object.values(decisions).filter((d) => d === "approved").length;
  const filled = team.memberIds.length + approvedExtra;
  const slotsLeft = fmt.squadSize - filled;
  const full = slotsLeft <= 0 || team.status === "full";

  return (
    <main className="maincol">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Link to="/app" style={{ fontWeight: 800, color: "var(--ink)", textDecoration: "none" }}>
          ← My Teams
        </Link>
        {full ? (
          <span className="pill pill-full">
            <Check size={13} strokeWidth={3} /> FULL · {filled} / {fmt.squadSize}
          </span>
        ) : (
          <span className="pill pill-forming">
            FORMING · {slotsLeft} SLOT{slotsLeft === 1 ? "" : "S"} LEFT
          </span>
        )}
      </div>

      <section className="card" style={{ padding: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="pill pill-sport" style={{ background: `var(${fmt.tintVar})` }}>
            {fmt.sport.toUpperCase()}
          </span>
          <span style={{ color: "var(--muted)", fontSize: 15 }}>
            {fmt.label.replace(`${fmt.sport} · `, "")} · {team.branch} branch
          </span>
        </div>
        <h1 className="team-detail-title">
          {team.name}
        </h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Avatar ini={captain.initials} bg={`var(${fmt.tintVar})`} s={38} />
          <span style={{ fontSize: 16 }}>
            <b>{captain.name}</b> · Captain{isCaptain ? ` · ${captain.phone}` : ""}
          </span>
        </div>
        <div>
          <div className="proglabels" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--muted)", marginBottom: 5 }}>
            <span>Squad filled</span>
            <b style={{ color: "var(--ink)" }}>
              {filled} / {fmt.squadSize}
            </b>
          </div>
          <ProgressBar value={filled} max={fmt.squadSize} />
        </div>
        {!isCaptain ? (
          <div>
            {sent ? (
              <span className="sent-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Clock size={14} /> Request sent - captain has your number
              </span>
            ) : full ? (
              <span className="full-btn">
                <Check size={14} strokeWidth={3} /> Team full
              </span>
            ) : (
              <button type="button" className="join-btn" onClick={() => setSent(true)}>
                I want to join
              </button>
            )}
          </div>
        ) : null}
      </section>

      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <section className="card" style={{ flex: "1 1 380px", minWidth: 0, padding: 20 }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: "0 0 8px" }}>
            Members ({team.memberIds.length + approvedExtra})
          </h2>
          {team.memberIds.map((mid) => {
            const m = byId(mid);
            return (
              <div className="member-row" key={mid}>
                <Avatar ini={m.initials} bg="var(--tint-sky)" s={38} />
                <div className="who">
                  <span className="nm">
                    {m.name} {mid === team.captainId ? <span style={{ color: "#b3540a", fontWeight: 800 }}>★ Captain</span> : null}
                  </span>
                  <span className="br">
                    {m.branch} · {m.year}
                  </span>
                </div>
                <span className="ph">{isCaptain ? m.phone : "••• •••"}</span>
              </div>
            );
          })}
          {Object.entries(decisions)
            .filter(([, d]) => d === "approved")
            .map(([rid]) => {
              const r = requests.find((x) => x.id === rid);
              if (!r) return null;
              const m = byId(r.studentId);
              return (
                <div className="member-row" key={rid}>
                  <Avatar ini={m.initials} bg="var(--tint-sky)" s={38} />
                  <div className="who">
                    <span className="nm">{m.name}</span>
                    <span className="br">
                      {m.branch} · {m.year} · just joined
                    </span>
                  </div>
                  <span className="ph">{m.phone}</span>
                </div>
              );
            })}
          <p style={{ margin: "8px 0 0", fontFamily: "var(--font-accent)", fontStyle: "italic", color: "var(--muted)", fontSize: 14 }}>
            {isCaptain ? "Phones are visible to you as captain." : "Phone numbers show to the captain only."}
          </p>
        </section>

        {isCaptain ? (
          <section className="card" style={{ flex: "1 1 380px", minWidth: 0, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: 0 }}>Join requests</h2>
              <span className="nav-badge">
                {requests.filter((r) => r.status === "pending" && !decisions[r.id]).length}
              </span>
            </div>
            {requests.map((r) => {
              const s = byId(r.studentId);
              const decision: "pending" | "approved" | "declined" = decisions[r.id] ?? r.status;
              return (
                <div className="req-card" key={r.id}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <Avatar ini={s.initials} bg="var(--tint-clay)" s={40} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800 }}>{s.name}</div>
                      <div style={{ fontSize: 13, color: "var(--muted)" }}>
                        {s.branch} · {s.year}
                      </div>
                    </div>
                    <span style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap" }}>
                      <Phone size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                      {s.phone}
                    </span>
                  </div>
                  {decision !== "approved" && decision !== "declined" ? (
                    <div className="req-btns">
                      <button
                        type="button"
                        className="approve-btn"
                        disabled={slotsLeft <= 0}
                        onClick={() => setDecisions((d) => ({ ...d, [r.id]: "approved" }))}
                      >
                        <Check size={15} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Approve
                      </button>
                      <button type="button" className="reject-btn" onClick={() => setDecisions((d) => ({ ...d, [r.id]: "declined" }))}>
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
            })}
            <small className="note">
              Phone shows <b style={{ color: "var(--ink)" }}>only to this team's captain + admins</b> (RLS). Call them, confirm, approve - slot fills
              instantly everywhere.
            </small>
          </section>
        ) : null}
      </div>

      <div className="infostrip">
        <Lock size={17} color="var(--ink)" style={{ flex: "none" }} />
        <div>
          Approvals run as one transaction - team locked, capacity re-checked, member + status updated together. A squad can never overfill, even if
          two captains/admins click at once.
        </div>
      </div>
    </main>
  );
}

/* ---------------- profile ---------------- */

function PwdField({ label, ph, value, onChange }: { label: string; ph: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      <span style={{ position: "relative", display: "block" }}>
        <input className="input pwd-mini-input" type={show ? "text" : "password"} placeholder={ph} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" minLength={8} required />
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
  const [name, setName] = useState(CURRENT_USER.name);
  const [phone, setPhone] = useState(CURRENT_USER.phone);
  const [saved, setSaved] = useState(false);
  const [pwdDone, setPwdDone] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdError, setPwdError] = useState<string | null>(null);
  const myTeams = TEAMS.filter((t) => t.captainId === CURRENT_USER.id || t.memberIds.includes(CURRENT_USER.id));

  return (
    <main className="maincol">
      <div className="pagehead">
        <div>
          <div className="eyebrow-txt">My Account</div>
          <h1><em>Profile</em></h1>
        </div>
        <BtnO to="/login">Log out</BtnO>
      </div>

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <form
          className="card form-card"
          style={{ flex: "1 1 420px", minWidth: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(true);
          }}
        >
          <h2>Your details</h2>
          <label className="field">
            <span className="lbl">FULL NAME</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 180px" }}>
              <LockedField label="COLLEGE EMAIL" value={CURRENT_USER.email} />
            </div>
            <div style={{ flex: "1 1 180px" }}>
              <LockedField label="BRANCH" value={CURRENT_USER.branch} />
            </div>
          </div>
          <label className="field">
            <span className="lbl">PHONE NUMBER</span>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <span className="hint">Captains see this number when you request to join their team. Double-check it!</span>
          </label>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label className="field" style={{ flex: "1 1 180px" }}>
              <span className="lbl">ROLL NO</span>
              <input className="input" defaultValue={CURRENT_USER.roll} />
            </label>
            <label className="field" style={{ flex: "1 1 180px" }}>
              <span className="lbl">YEAR</span>
              <input className="input" defaultValue={CURRENT_USER.year} />
            </label>
          </div>
          {saved ? (
            <p role="status" style={{ margin: 0, color: "var(--succ)", fontWeight: 700 }}>
              <Check size={15} style={{ verticalAlign: "-2px" }} /> Saved (mock - nothing sent anywhere yet).
            </p>
          ) : null}
          <div className="btnrow-end">
            <button className="btn-p" type="submit">
              Save changes
            </button>
          </div>
        </form>

        <div style={{ width: 420, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
          <form
            className="card form-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (newPassword.length < 8) {
                setPwdError("Password must be at least 8 characters.");
                setPwdDone(false);
                return;
              }
              if (newPassword !== confirmPassword) {
                setPwdError("Passwords do not match.");
                setPwdDone(false);
                return;
              }
              setPwdError(null);
              setPwdDone(true);
            }}
          >
            {!pwdDone && CURRENT_USER.mustChangePassword ? (
              <div className="banner-volt" role="status">
                <span aria-hidden="true">⚠</span>
                <span>First login - change your temp password to continue. (screen shown until done)</span>
              </div>
            ) : null}
            <h2>Set your own password</h2>
            <PwdField label="NEW PASSWORD" ph="Min. 8 characters" value={newPassword} onChange={(v) => { setNewPassword(v); setPwdDone(false); setPwdError(null); }} />
            <PwdField label="CONFIRM PASSWORD" ph="Repeat it" value={confirmPassword} onChange={(v) => { setConfirmPassword(v); setPwdDone(false); setPwdError(null); }} />
            {pwdError ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
                {pwdError}
              </p>
            ) : null}
            {pwdDone ? (
              <p role="status" style={{ margin: 0, color: "var(--succ)", fontWeight: 700 }}>
                <Check size={15} style={{ verticalAlign: "-2px" }} /> Password updated (mock).
              </p>
            ) : null}
            <div className="btnrow-end">
              <button className="btn-p" type="submit">
                Update password
              </button>
            </div>
          </form>

          <section className="card form-card" style={{ padding: 22 }}>
            <h2>My Teams at a glance</h2>
            {myTeams.map((t) => {
              const fmt = fmtOf(t);
              const mine = t.captainId === CURRENT_USER.id;
              const pendingCount = JOIN_REQUESTS.filter((r) => r.teamId === t.id && r.status === "pending").length;
              return (
                <Link
                  key={t.id}
                  to={`/app/team/${t.id}`}
                  className="myteam-row"
                >
                  <span style={{ width: 44, height: 44, borderRadius: 12, background: `var(${fmt.tintVar})`, border: "1.5px solid var(--hair-strong)", flex: "none" }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="myteam-name">{t.name}</span>
                    <span className="myteam-meta">
                      {fmt.sport} · {mine ? "★ Captain" : "Member"} · {t.memberIds.length} / {fmt.squadSize}
                    </span>
                  </span>
                  <span className="myteam-go">{mine ? `Manage · ${pendingCount} req →` : "View →"}</span>
                  <ChevronRight size={16} color="var(--muted)" />
                </Link>
              );
            })}
          </section>
        </div>
      </div>
    </main>
  );
}

