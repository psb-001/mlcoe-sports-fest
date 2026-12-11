import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import gsap from "gsap";
import ShaderSkyCanvas from "../sky/ShaderSkyCanvas";
import "./Login.css";

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(".login-sky-top", { y: -18, opacity: 0, duration: .55 })
          .from(".login-sky-mid > *", { y: 30, opacity: 0, stagger: .1, duration: .65 }, "-=.25")
          .from(".login-team-art", { y: 46, scale: .85, opacity: 0, duration: .75, ease: "back.out(1.6)" }, "-=.45")
          .from(".login-sports-line", { opacity: 0, duration: .5 }, "-=.4")
          .from(".login-back", { opacity: 0, x: 14, duration: .45 }, "-=.55")
          .from(".login-card", { y: 28, opacity: 0, rotation: 1.5, duration: .7, ease: "back.out(1.4)" }, "-=.45")
          .from(".login-note", { opacity: 0, duration: .5 }, "-=.35");
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    // Frontend-only prototype: no backend/auth wiring yet (Phase 2 = Supabase).
    // Honour a landing deep-link intent (?next=/app?sport=Cricket) so a sport
    // card click lands on that sport's filtered feed; internal /app paths only.
    const next = searchParams.get("next");
    navigate(next && /^\/app([/?]|$)/.test(next) ? next : "/app");
  };

  return (
    <div ref={root} className="login-page">
      <section className="login-sky" aria-label="MLCOE Sports Fest">
        <ShaderSkyCanvas />
        <div className="login-sky-top">
          <img className="login-sky-logo" src="/mes-logo.png" alt="Maharashtra Education Society emblem" />
          <span className="login-sky-brand">MLCOE <em>Sports Fest</em></span>
        </div>
        <div className="login-sky-mid">
          <p className="login-sky-pill"><span aria-hidden="true">&#10022;</span> MLCOE Sports Fest</p>
          <h1>Your team<br /><em>is waiting.</em></h1>
          <p className="login-sky-copy">Teams are formed branch-wise. Log in, find your people, tap &ldquo;I want to join&rdquo; &mdash; the captain takes it from there.</p>
        </div>
        <figure className="login-team-art" aria-hidden="true">
          <img src="/sports/team-lineup.png" alt="" />
        </figure>
        <p className="login-sports-line">Cricket &#9733; Football &#9733; Kabaddi &#9733; Badminton</p>
      </section>

      <section className="login-form-col">
        <div className="login-stack">
        <Link className="login-back" to="/">Back to fest <span aria-hidden="true">&uarr;</span></Link>
        <div className="login-card">
          <p className="login-eyebrow"><span aria-hidden="true">&#10022;</span> Student login</p>
          <h2>Welcome back, <em>champion.</em></h2>
          <p className="login-sub">Pre-registered students only &mdash; there is no sign-up. Use your college email and the temp password from your invite slip.</p>
          <form className="login-form" onSubmit={onSubmit}>
            <label className="field">
              <span className="lbl">College email</span>
              <input className="input" type="email" required placeholder="you@college.edu" autoComplete="username" />
            </label>
            <label className="field">
              <span className="lbl">Password</span>
              <span className="login-pwd-wrap">
                <input className="input login-pwd-input" type={showPwd ? "text" : "password"} required placeholder="••••••••••" autoComplete="current-password" />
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
                Forgot? <span className="link-accent">Ask the organisers desk</span>
              </span>
            </div>
            <button className="btn-p login-submit" type="submit">
              Log in <span aria-hidden="true">&rarr;</span>
            </button>
          </form>
          <div className="login-firsttime">
            <strong>First time?</strong>
            <p>Your temp password is on your invite slip. Right after login you&rsquo;ll set your own password and add your phone number so captains can reach you.</p>
          </div>
        </div>
        <p className="login-note">No account? Accounts are created only by fest organisers.</p>
        </div>
      </section>
    </div>
  );
}
