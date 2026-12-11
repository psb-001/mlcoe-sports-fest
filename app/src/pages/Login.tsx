import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, ShieldCheck } from "lucide-react";
import gsap from "gsap";
import ShaderSkyCanvas from "../sky/ShaderSkyCanvas";
import "./Login.css";

export default function Login() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [email, setEmail] = useState(() => {
    try { return localStorage.getItem("mlcoe-remembered-email") ?? ""; } catch { return ""; }
  });

  /* One login page, two doors: students (participate) and admins (organisers).
     Role lives in the URL (?role=admin) so deep links from the landing
     footer / student sidebar land on the right door - and survive refresh. */
  const role: "student" | "admin" = searchParams.get("role") === "admin" ? "admin" : "student";
  const pickRole = (next: "student" | "admin") => {
    const params = new URLSearchParams(searchParams);
    if (next === "admin") params.set("role", "admin");
    else params.delete("role");
    setSearchParams(params, { replace: true });
  };

  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(".login-sky-mid > *", { y: 30, opacity: 0, stagger: .1, duration: .65 })
          .from(".login-team-art", { y: 46, scale: .85, opacity: 0, duration: .75, ease: "back.out(1.6)" }, "-=.45")
          
          .from(".login-back", { opacity: 0, x: 14, duration: .45 }, "-=.55")
          .from(".login-card", { y: 28, opacity: 0, rotation: 1.5, duration: .7, ease: "back.out(1.4)" });
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    // TEMPORARY (prototype): any email/password opens the selected portal.
    // TODO(Phase 2 / Supabase): verify credentials server-side and enforce
    // roles from the profile claim - students via the Student tab, admins
    // (role = "admin") via the Admin tab only.
    try {
      if (remember && email.trim()) localStorage.setItem("mlcoe-remembered-email", email.trim());
      else localStorage.removeItem("mlcoe-remembered-email");
    } catch { /* storage blocked - remembering is a nicety, never block login */ }
    if (role === "admin") {
      try { sessionStorage.setItem("mlcoe-admin-auth", "1"); } catch { /* storage blocked - router state below still carries auth */ }
      navigate("/admin", { state: { admin: true } });
      return;
    }
    // Honour a landing deep-link intent (?next=/app?sport=Cricket) so a sport
    // card click lands on that sport's filtered feed; internal /app paths only.
    const next = searchParams.get("next");
    navigate(next && /^\/app([/?]|$)/.test(next) ? next : "/app");
  };

  return (
    <div ref={root} className="login-page">
      <section className="login-sky" aria-label="MLCOE Sports Fest">
        <ShaderSkyCanvas />
        <div className="login-sky-mid">
          <h1 className="visually-hidden">Your team is waiting</h1>
          <Link className="login-sky-crest-link" to="/" aria-label="MLCOE Sports Fest - back to hero"><img className="login-sky-crest" src="/mes-logo.webp" alt="Maharashtra Education Society emblem" /></Link>
          <img className="login-sky-sticker" src="/your-team-sticker.webp" alt="Your team is waiting" />
        </div>
        <figure className="login-team-art" aria-hidden="true">
          <img src="/sports/team-lineup.webp" alt="" />
        </figure>
      </section>

      <section className="login-form-col">
        <div className="login-stack">
        <Link className="login-back" to="/">Back to fest <span aria-hidden="true">&uarr;</span></Link>
        <div className="login-card">
          <div className="login-role-toggle" role="group" aria-label="Login type">
            <button type="button" aria-pressed={role === "student"} className="login-role-btn" onClick={() => pickRole("student")}>
              <GraduationCap size={16} aria-hidden="true" /> Student
            </button>
            <button type="button" aria-pressed={role === "admin"} className="login-role-btn" onClick={() => pickRole("admin")}>
              <ShieldCheck size={16} aria-hidden="true" /> Admin
            </button>
          </div>
          <p className="login-eyebrow"><span aria-hidden="true">&#10022;</span> {role === "admin" ? "Admin login" : "Student login"}</p>
          <h2>{role === "admin" ? <>Organisers&rsquo; <em>desk.</em></> : <>Welcome back, <em>champion.</em></>}</h2>
          <form className="login-form" onSubmit={onSubmit}>
            <label className="field">
              <span className="lbl">{role === "admin" ? "Admin email" : "College email"}</span>
              <input className="input" type="email" name="email" required placeholder={role === "admin" ? "organiser@college.edu" : "you@college.edu"} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Password</span>
              <span className="login-pwd-wrap">
                <input className="input login-pwd-input" type={showPwd ? "text" : "password"} name="password" required placeholder="••••••••••" autoComplete="current-password" />
                <button
                  type="button"
                  className="login-pwd-toggle"
                  onClick={() => setShowPwd(!showPwd)}
                  aria-label={showPwd ? "Hide password" : "Show password"}
                  aria-pressed={showPwd}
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
              <span className="login-forgot">
                Forgot? <span className="link-accent">{role === "admin" ? "Ask a core organiser" : "Ask the organisers desk"}</span>
              </span>
            </div>
            <button className="btn-p login-submit" type="submit">
              Log in <span aria-hidden="true">&rarr;</span>
            </button>
          </form>
        </div>
        </div>
      </section>
    </div>
  );
}
