import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";

export default function Login() {
  const navigate = useNavigate();
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    // Frontend-only prototype: no backend/auth wiring yet (Phase 2 = Supabase).
    navigate("/app");
  };

  return (
    <div className="login-page">
      <section className="login-sky">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <img src="/mes-logo.png" alt="Maharashtra Education Society emblem" style={{ height: 54, width: "auto", display: "block", flex: "none" }} />
          <span style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 19 }}>MLCOE Sports Fest</span>
        </div>
        <div>
          <h1>MLCOE SPORTS</h1>
          <p className="script">Your team is waiting →</p>
          <p>Teams are formed branch-wise. Log in, find your people, tap “I want to join” — the captain takes it from there.</p>
        </div>
        <div className="sports-line">CRICKET · FOOTBALL · KABADDI · BADMINTON</div>
      </section>

      <section className="login-form-col">
        <span className="login-eyebrow">STUDENT LOGIN</span>
        <h2>Welcome back, champion</h2>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 16, lineHeight: 1.5, maxWidth: "30rem" }}>
          Pre-registered students only — there is no sign-up. Use your college email and the temp password from your invite slip.
        </p>
        <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <label className="field">
            <span className="lbl">COLLEGE EMAIL</span>
            <input className="input" type="email" required placeholder="you@college.edu" autoComplete="username" />
          </label>
          <label className="field">
            <span className="lbl">PASSWORD</span>
            <span style={{ position: "relative", display: "block" }}>
              <input
                className="input"
                type={showPwd ? "text" : "password"}
                required
                placeholder="••••••••••"
                autoComplete="current-password"
                style={{ paddingRight: 76 }}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? "Hide password" : "Show password"}
                style={{
                  position: "absolute",
                  right: 6,
                  top: "50%",
                  transform: "translateY(-50%)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  background: "none",
                  border: 0,
                  color: "#b3540a",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                  fontFamily: "var(--font-body)",
                }}
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />} {showPwd ? "Hide" : "Show"}
              </button>
            </span>
          </label>
          <div className="formrow-between">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
              />
              <span className="cb">{remember ? "✓" : ""}</span>
              Keep me signed in
            </label>
            <span style={{ fontSize: 15, color: "var(--muted)" }}>
              Forgot? <span className="link-accent">Ask the organisers desk</span>
            </span>
          </div>
          <button className="btn-p" type="submit" style={{ width: "100%", justifyContent: "center", height: 52, fontSize: 17 }}>
            Log in →
          </button>
        </form>
        <div className="card" style={{ padding: 16, borderStyle: "dashed", borderColor: "#c7cad5", boxShadow: "none" }}>
          <div style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 16, marginBottom: 4 }}>First time?</div>
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.5 }}>
            Your temp password is on your invite slip. Right after login you'll set your own password and add your phone number so captains can reach you.
          </p>
        </div>
        <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: "var(--muted)" }}>
          No account? Accounts are created only by fest organisers.
        </p>
      </section>
    </div>
  );
}
