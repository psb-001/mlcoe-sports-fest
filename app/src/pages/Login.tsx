import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, ShieldCheck } from "lucide-react";
import gsap from "gsap";
import { useMutation, useQuery, useConvexAuth } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api";
import { convexErrorMessage } from "../auth/session";
import ShaderSkyCanvas from "../sky/ShaderSkyCanvas";
import "./Login.css";

export default function Login() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [email, setEmail] = useState(() => {
    try { return localStorage.getItem("mlcoe-remembered-email") ?? ""; } catch { return ""; }
  });

  /* One login page, two doors: students (participate) and admins (organisers).
     Role lives in the URL (?role=admin) so deep links from the landing
     footer / student sidebar land on the right door - and survive refresh.
     The door is enforced after sign-in against the profile's real role. */
  const role: "student" | "admin" = searchParams.get("role") === "admin" ? "admin" : "student";
  const pickRole = (next: "student" | "admin") => {
    const params = new URLSearchParams(searchParams);
    if (next === "admin") params.set("role", "admin");
    else params.delete("role");
    setSearchParams(params, { replace: true });
    setAuthError(null);
  };

  const { signIn, pending: signInPending } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: signUpPending } = useSignUpWithUsernamePassword(api.auth);
  const pending = signInPending || signUpPending;
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
  const claim = useMutation(api.users.claimMyProfile);
  const { signOut } = useAuthActions();
  const freshSignInRef = useRef(false);
  const handledRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || me === undefined || handledRef.current) return;

    const kickOut = async (message: string) => {
      handledRef.current = true;
      setAuthError(message);
      freshSignInRef.current = false;
      try { await signOut(); } catch { /* already signed out */ }
      handledRef.current = false;
    };

    if (me === null) return;

    if (!me.isRegistered) {
      // First sign-up for a pre-registered email: attach the seeded profile.
      claim({})
        .then(() => {
          // getMe reactively updates; the effect re-runs and navigates.
        })
        .catch((e: unknown) => {
          void kickOut(
            convexErrorMessage(e) ||
              "This email is not registered for the fest. Please contact the organisers desk.",
          );
        });
      return;
    }

    if (freshSignInRef.current) {
      if (role === "admin" && me.role !== "admin") {
        void kickOut("This is not an organiser admin account. Use the Student tab to continue.");
        return;
      }
      if (role === "student" && me.role === "admin") {
        void kickOut("This is an organiser admin account. Use the Admin tab to continue.");
        return;
      }
    }

    handledRef.current = true;
    if (me.role === "admin") {
      navigate("/admin", { replace: true });
      return;
    }
    const next = searchParams.get("next");
    navigate(next && /^\/app([/?]|$)/.test(next) ? next : "/app", { replace: true });
  }, [isAuthenticated, me, role, searchParams, navigate, claim, signOut]);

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

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanEmail = email.trim().toLowerCase();
    try {
      if (remember && cleanEmail) localStorage.setItem("mlcoe-remembered-email", cleanEmail);
      else localStorage.removeItem("mlcoe-remembered-email");
    } catch { /* storage blocked - remembering is a nicety, never block login */ }

    let result = await signIn({ username: cleanEmail, password });
    if (
      result.status === "error" &&
      result.userError.error === "USER_NOT_FOUND"
    ) {
      // First login with the organiser-issued temporary password: create the
      // account now. The effect then claims the seeded profile — emails that
      // were never pre-registered are signed straight back out there.
      const signUpResult = await signUp({ username: cleanEmail, password });
      if (signUpResult.status === "complete") {
        freshSignInRef.current = true;
        return;
      }
      if (signUpResult.userError.error === "USERNAME_TAKEN") {
        result = await signIn({ username: cleanEmail, password });
      } else {
        switch (signUpResult.userError.error) {
          case "PASSWORD_TOO_SHORT":
            setAuthError("That temporary password is too short (needs 10+ characters). Ask the organisers desk for a new one.");
            break;
          case "PASSWORD_TOO_COMMON":
            setAuthError("That password is too common. Ask the organisers desk for a different temporary password.");
            break;
          default:
            setAuthError("Could not create your first login. Please check the temporary password from the organisers.");
        }
        return;
      }
    }
    if (result.status === "complete") {
      freshSignInRef.current = true;
      return; // the effect above claims (first login), checks the role door, and navigates
    }
    switch (result.userError.error) {
      case "USER_NOT_FOUND":
        setAuthError("No account for that email yet. Accounts are pre-registered by the organisers — use the temporary password they gave you.");
        break;
      case "INVALID_CREDENTIALS":
        setAuthError("Incorrect email or password.");
        break;
      case "RATE_LIMITED":
        setAuthError(`Too many attempts. Try again in ${Math.ceil(result.userError.retryAfterMs / 1000)} seconds.`);
        break;
      case "PASSWORD_TOO_SHORT":
        setAuthError("That password is too short.");
        break;
      default:
        setAuthError("Login failed. Please try again.");
    }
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
                <input className="input login-pwd-input" type={showPwd ? "text" : "password"} name="password" required placeholder="••••••••••" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button
                  type="button"
                  className="login-pwd-toggle"
                  onClick={() => setShowPwd(!showPwd)}
                  aria-label={showPwd ? "Hide password" : "Show password"}
                  aria-pressed={showPwd}
                >
                  {showPwd ? <Eye size={16} /> : <EyeOff size={16} />} {showPwd ? "Hide" : "Show"}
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
            {authError ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>{authError}</p>
            ) : null}
            <button className="btn-p login-submit" type="submit" disabled={pending}>
              {pending ? "Logging in…" : "Log in"} <span aria-hidden="true">&rarr;</span>
            </button>
          </form>
        </div>
        </div>
      </section>
    </div>
  );
}
