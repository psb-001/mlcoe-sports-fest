import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { Check, Clock, Download, Upload, X } from "lucide-react";
import { BRANCHES, JOIN_REQUESTS, STUDENTS, TEAMS, byId, fmtOf } from "../data/mock";
import { Avatar } from "../components/ui";

const ADMIN = STUDENTS.find((s) => s.role === "admin") ?? STUDENTS[0];

function isTempPwd(s: (typeof STUDENTS)[number]) {
  return Boolean(s.mustChangePassword) || s.id === "u-rk" || s.id === "u-mj";
}

export default function AdminPage() {
  const [query, setQuery] = useState("");
  const [branch, setBranch] = useState("All");
  const [role, setRole] = useState("All");
  const [importMsg, setImportMsg] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STUDENTS.filter((s) => {
      if (branch !== "All" && s.branch !== branch) return false;
      if (role !== "All" && s.role !== role.toLowerCase()) return false;
      if (q && !`${s.name} ${s.email} ${s.roll}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [query, branch, role]);

  const exportCsv = () => {
    const head = "name,email,branch,year,roll,phone,role,status";
    const rows = filtered.map((s) =>
      [s.name, s.email, s.branch, s.year, s.roll, s.phone, s.role, isTempPwd(s) ? "TEMP PWD" : "ACTIVE"].join(",")
    );
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mlci-students.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const onSeedFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const rows = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    setImportMsg(`${file.name}: ${Math.max(0, rows.length - 1)} student rows detected (mock — seeding wires up with Supabase in Phase 2).`);
    e.target.value = "";
  };

  const stats = [
    { v: "1,248", l: "STUDENTS", d: "+212 this week" },
    { v: String(TEAMS.length * 14 + 2), l: "TEAMS FORMING", d: "18 full squads" },
    { v: String(JOIN_REQUESTS.filter((r) => r.status === "pending").length + 33), l: "JOIN REQUESTS", d: "awaiting captains" },
    { v: "214", l: "CRICKET PLAYERS", d: "largest sport" },
  ];

  return (
    <div className="shell">
      <aside className="sidenav">
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div className="brand-row">
            <img src="/mes-logo.png" alt="Maharashtra Education Society emblem" style={{ height: 54, width: "auto", display: "block", flex: "none" }} />
            <div>
              <div className="brand-name">MLCOE Sports</div>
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
            <a className="navitem" href="#admin-overview">
              Overview
            </a>
            <a className="navitem active" href="#admin-students" aria-current="page">
              Students
            </a>
            <a className="navitem" href="#admin-teams">
              <span>Teams &amp; Requests</span>
              <span className="nav-badge">37</span>
            </a>
            <a className="navitem" href="#admin-import">
              Import Students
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
          <Link to="/app" style={{ fontSize: 13, fontWeight: 700, color: "var(--canary)", textDecoration: "none" }}>
            Back to student view →
          </Link>
        </div>
      </aside>

      <main className="maincol" id="admin-overview">
        <div className="pagehead">
          <div>
            <div className="eyebrow-txt">Admin Portal</div>
            <h1>Students</h1>
            <p className="sub">1,248 pre-registered · seeded by organisers · students cannot self-register</p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <button type="button" className="btn-o" onClick={exportCsv}>
              <Download size={16} /> Export CSV
            </button>
            <a className="btn-p" href="#admin-import">
              ＋ Seed students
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

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="search-pill"
            style={{ flex: "1 1 260px", background: "var(--soft)" }}
            placeholder="Search name, email, roll no…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search students"
          />
          <select className="search-pill" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Filter by branch" style={{ minWidth: 170 }}>
            <option value="All">Branch: All</option>
            {BRANCHES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select className="search-pill" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role" style={{ minWidth: 160 }}>
            <option value="All">Role: All</option>
            <option value="Student">Student</option>
            <option value="Admin">Admin</option>
          </select>
        </div>

        <section className="card table-card" id="admin-students" aria-label="Students table">
          <div className="table-scroll">
            <table className="students">
              <thead>
                <tr>
                  <th>STUDENT</th>
                  <th>EMAIL</th>
                  <th>BRANCH</th>
                  <th>PHONE</th>
                  <th>ROLE</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const temp = isTempPwd(s);
                  return (
                    <tr key={s.id}>
                      <td>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                          <Avatar ini={s.initials} bg="var(--tint-sky)" s={34} />
                          <b>{s.name}</b>
                        </span>
                      </td>
                      <td className="mut">{s.email}</td>
                      <td>
                        <b>{s.branch}</b>
                      </td>
                      <td>{s.phone}</td>
                      <td>
                        <span className="pill" style={{ background: s.role === "admin" ? "var(--canary)" : "var(--soft)" }}>
                          {s.role.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        {temp ? (
                          <span className="pill pill-temp">
                            <Clock size={12} /> TEMP PWD
                          </span>
                        ) : (
                          <span className="pill pill-active">
                            <Check size={12} strokeWidth={3} /> ACTIVE
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            <span>Showing {filtered.length} students</span>
            <span style={{ fontWeight: 800, color: "#b3540a" }}>Next page →</span>
          </div>
        </section>

        <section className="card" id="admin-teams" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19, margin: 0 }}>Teams &amp; join requests</h2>
          {JOIN_REQUESTS.map((r) => {
            const team = TEAMS.find((t) => t.id === r.teamId);
            const student = byId(r.studentId);
            if (!team) return null;
            return (
              <div
                key={r.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "12px 14px",
                  background: "var(--bone)",
                  border: "1.5px solid var(--hair)",
                  borderRadius: 14,
                }}
              >
                <Avatar ini={student.initials} bg="var(--tint-clay)" s={38} />
                <div style={{ flex: 1, minWidth: 160 }}>
                  <b>{student.name}</b> <span style={{ color: "var(--muted)" }}>→ {team.name}</span>
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>
                    {fmtOf(team).label} · {student.branch} · {student.phone}
                  </div>
                </div>
                {r.status === "pending" ? (
                  <span className="pill pill-temp">
                    <Clock size={12} /> PENDING
                  </span>
                ) : r.status === "approved" ? (
                  <span className="pill pill-active">
                    <Check size={12} strokeWidth={3} /> APPROVED
                  </span>
                ) : (
                  <span className="pill" style={{ background: "var(--danger)", color: "#fff" }}>
                    <X size={12} strokeWidth={3} /> DECLINED
                  </span>
                )}
              </div>
            );
          })}
          <small className="note">Phones here are admin-only data (RLS). Captains only see requests for their own teams.</small>
        </section>

        <div className="infostrip" id="admin-import">
          <Upload size={18} color="var(--ink)" style={{ flex: "none" }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <b>Bulk-seed students from CSV</b>
            <div style={{ fontSize: 13 }}>
              Columns: name, email, branch, phone · resumable — skips existing emails, reports failures · service key never leaves the seed script
            </div>
            {importMsg ? (
              <div role="status" style={{ marginTop: 6, fontWeight: 700, color: "var(--succ)" }}>
                <Check size={14} style={{ verticalAlign: "-2px" }} /> {importMsg}
              </div>
            ) : null}
          </div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={onSeedFile} aria-label="Upload student CSV" />
          <button type="button" className="btn-o" onClick={() => fileRef.current?.click()}>
            Upload CSV
          </button>
        </div>
      </main>
    </div>
  );
}
