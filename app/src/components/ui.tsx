import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Check, Clock, Home, Lock, LogOut, Plus, ShieldCheck, Trophy, User, Users, X } from "lucide-react";
import { useClerk } from "@clerk/react";
import { tintOf } from "../data/mock";

export function Avatar({ ini, bg, s = 38 }: { ini: string; bg?: string; s?: number }) {
  return (
    <span
      className="avatar"
      style={{ width: s, height: s, background: bg ?? "var(--canary)", fontSize: s >= 36 ? 13 : 11 }}
      aria-hidden="true"
    >
      {ini}
    </span>
  );
}

export function BtnP({
  children,
  to,
  onClick,
  type = "button",
  disabled,
}: {
  children: ReactNode;
  to?: string;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  if (to)
    return (
      <Link className="btn-p" to={to}>
        {children}
      </Link>
    );
  return (
    <button className="btn-p" type={type} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function BtnO({
  children,
  to,
  onClick,
  dangerText,
}: {
  children: ReactNode;
  to?: string;
  onClick?: () => void;
  dangerText?: boolean;
}) {
  const cls = dangerText ? "btn-o danger-text" : "btn-o";
  if (to)
    return (
      <Link className={cls} to={to}>
        {children}
      </Link>
    );
  return (
    <button className={cls} type="button" onClick={onClick}>
      {children}
    </button>
  );
}

export type TeamVisualState = "forming" | "slots" | "full" | "sent";

export function StatusPill({ state, slotsLeft }: { state: TeamVisualState; slotsLeft?: number }) {
  if (state === "full")
    return (
      <span className="pill pill-full">
        <Check size={13} strokeWidth={3} /> FULL
      </span>
    );
  if (state === "sent")
    return (
      <span className="pill pill-sent">
        <Clock size={13} strokeWidth={2.5} /> REQUEST SENT
      </span>
    );
  if (state === "slots")
    return (
      <span className="pill pill-slots">
        {slotsLeft} SLOT{slotsLeft === 1 ? "" : "S"} LEFT
      </span>
    );
  return <span className="pill pill-forming">FORMING</span>;
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = Math.min(100, Math.round((value / Math.max(1, max)) * 100));
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <div style={{ width: pct + "%" }} />
    </div>
  );
}

/** Live team shape returned by the Convex teams queries (enriched). */
export interface TeamCardData {
  _id: string;
  name: string;
  branch: string;
  formatCode: string;
  sport: string;
  formatLabel: string;
  squadSize: number;
  kind: string;
  status: string;
  captain: { _id: string; name: string; initials: string } | null;
  memberCount: number;
  slotsLeft: number;
  isFull: boolean;
  preview: { _id: string; initials: string }[];
  myRelation: "captain" | "member" | "pending" | "declined" | "none";
}

export function TeamCard({
  team,
  onJoin,
  joiningId,
  disableLink = false,
}: {
  team: TeamCardData;
  onJoin?: (teamId: string) => void;
  joiningId?: string | null;
  disableLink?: boolean;
}) {
  const joined = team.memberCount;
  const slotsLeft = team.slotsLeft;
  const state: TeamVisualState = team.isFull
    ? "full"
    : team.myRelation === "pending"
      ? "sent"
      : slotsLeft === 1
        ? "slots"
        : "forming";
  const joining = joiningId === team._id;

  return (
    <article className="team-card">
      <div className="toprow">
        <span className="pill pill-sport" style={{ background: `var(${tintOf(team.formatCode)})` }}>
          {team.sport.toUpperCase()}
          {team.kind === "duo" ? " · DOUBLES" : ""}
        </span>
        <StatusPill state={state} slotsLeft={slotsLeft} />
      </div>
      <h3>
        {disableLink ? (
          team.name
        ) : (
          <Link to={`/app/team/${team._id}`} style={{ color: "inherit", textDecoration: "none" }}>
            {team.name}
          </Link>
        )}
      </h3>
      <div className="caprow">
        <Avatar ini={team.captain?.initials ?? "?"} bg={`var(${tintOf(team.formatCode)})`} s={36} />
        <div>
          <div className="caplbl">CAPTAIN</div>
          <div className="capname">{team.captain?.name ?? "—"}</div>
        </div>
      </div>
      <div className="membersrow">
        {team.preview.map((m) => (
          <Avatar key={m._id} ini={m.initials} bg="var(--tint-sky)" s={28} />
        ))}
        <span>{joined} joined</span>
      </div>
      <div>
        <div className="proglabels">
          <span>Squad</span>
          <b>
            {joined} / {team.squadSize}
          </b>
        </div>
        <ProgressBar value={joined} max={team.squadSize} />
      </div>
      <div className="cardfoot">
        <span className="hint">{state === "full" ? "Squad complete" : "Tap join - captain sees your phone"}</span>
        {team.myRelation === "captain" ? (
          <span className="sent-btn">★ Captain</span>
        ) : team.myRelation === "member" ? (
          <span className="sent-btn">
            <Check size={14} strokeWidth={3} /> On the squad
          </span>
        ) : state === "full" ? (
          <span className="full-btn">
            <Check size={14} strokeWidth={3} /> Team full
          </span>
        ) : state === "sent" ? (
          <span className="sent-btn">
            <Clock size={14} /> Request sent
          </span>
        ) : (
          <button
            type="button"
            className="join-btn"
            disabled={joining || !onJoin}
            onClick={() => onJoin?.(team._id)}
          >
            {joining ? "Sending…" : "I want to join"}
          </button>
        )}
      </div>
    </article>
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="lbl">{children}</span>;
}

export function LockedField({ label, value }: { label: string; value: string }) {
  return (
    <div className="field">
      <span className="lbl">{label}</span>
      <div className="locked-box">
        <span title={value} style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</span>
        <span title="Set by the organisers" style={{ display: "inline-flex", alignItems: "center", flex: "none", color: "var(--muted)" }}>
          <Lock size={13} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

export interface NavUser {
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
  phone?: string | null;
}

export function SideNav({
  active,
  user,
  myTeamId,
  pendingCount = 0,
}: {
  active: string;
  user: NavUser;
  myTeamId?: string | null;
  pendingCount?: number;
}) {
  const navigate = useNavigate();
  const { signOut } = useClerk();
  const item = (key: string, label: string, icon: ReactNode, badge?: string) => (
    <NavLink
      key={key}
      to={key === "feed" ? "/app" : key === "my" ? (myTeamId ? `/app/team/${myTeamId}` : "/app") : key === "create" ? "/app/create" : "/app/profile"}
      end={key === "feed"}
      className={() => (active === key ? "navitem active" : "navitem")}
    >
      <span className="nav-ic" aria-hidden="true">{icon}</span>
      <span style={{ flex: 1 }}>{label}</span>
      {badge ? <span className="nav-badge">{badge}</span> : null}
    </NavLink>
  );
  return (
    <aside className="sidenav">
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div className="brand-row">
          <Link to="/" aria-label="Go to home"><img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" style={{ height: 54, width: "auto", display: "block", flex: "none" }} /></Link>
          <span className="brand-name">MLCOE <em>Sports</em></span>
        </div>
        <nav className="navlist" aria-label="Student">
          {item("feed", "Teams in my branch", <Users size={17} />)}
          {item("my", "My Teams", <Trophy size={17} />, pendingCount > 0 ? String(pendingCount) : undefined)}
          {item("create", "Create a Team", <Plus size={17} />)}
          {item("profile", "Profile", <User size={17} />)}
          <Link className="navitem nav-admin-locked" to="/admin">
            <span className="nav-ic" aria-hidden="true"><ShieldCheck size={17} /></span>
            <span style={{ flex: 1 }}>Admin Portal</span>
            <small>organisers only</small>
          </Link>
        </nav>
      </div>
      <div className="usercard">
        <div className="urow">
          <Avatar ini={user.initials} s={38} />
          <div>
            <div className="uname">{user.name}</div>
            <div className="usub">
              {user.branch} · {user.year} · Roll {user.roll}
            </div>
          </div>
        </div>
        <div className="uphone">Phone {user.phone ?? "not added yet"}</div>
        <button
          type="button"
          className="logout"
          onClick={async () => {
            await signOut();
            navigate("/login");
          }}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <LogOut size={13} /> Log out →
        </button>
      </div>
    </aside>
  );
}

export function AppBarM({ title, backTo, ini = "?" }: { title: string; backTo?: string; ini?: string }) {
  return (
    <header className="appbar-m" style={{ background: "var(--blk)", height: 60, padding: "0 16px", alignItems: "center", justifyContent: "space-between" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {backTo ? (
          <Link to={backTo} aria-label="Go back" style={{ color: "var(--canary)", display: "inline-flex" }}>
            <X size={0} className="lucide" style={{ display: "none" }} />
            <span style={{ fontSize: 20, fontWeight: 800 }}>←</span>
          </Link>
        ) : (
          <Link to="/" aria-label="Go to home"><img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" style={{ height: 54, width: "auto", display: "block", flex: "none" }} /></Link>
        )}
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 17, color: "#fff" }}>{title}</span>
      </div>
      <Avatar ini={ini} s={34} />
    </header>
  );
}

export function MobileTabBar({
  active,
  myTeamId,
  pendingCount = 0,
}: {
  active: string;
  myTeamId?: string | null;
  pendingCount?: number;
}) {
  const tabs = [
    { key: "feed", label: "Feed", to: "/app", icon: <Home size={18} /> },
    { key: "my", label: "My Teams", to: myTeamId ? `/app/team/${myTeamId}` : "/app", icon: <User size={18} />, badge: pendingCount > 0 ? String(pendingCount) : undefined },
    { key: "create", label: "Create", to: "/app/create", icon: <Plus size={18} /> },
    { key: "profile", label: "Profile", to: "/app/profile", icon: <User size={18} /> },
  ];
  return (
    <nav className="tabbar" aria-label="Student mobile">
      {tabs.map((t) => (
        <NavLink key={t.key} to={t.to} end={t.key === "feed"} className={() => (active === t.key ? "active" : undefined)}>
          {t.icon}
          <span>{t.label}</span>
          {t.badge ? <span className="tab-badge">{t.badge}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

export function InfoStrip({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="infostrip">
      {icon}
      <div>{children}</div>
    </div>
  );
}
