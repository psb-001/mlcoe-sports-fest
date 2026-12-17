import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, ShieldCheck } from "lucide-react";
import gsap from "gsap";
import { useAuth, useClerk, useSignIn } from "@clerk/react";
import { useMe } from "../auth/session";
import { useClerkConfigured } from "../auth/clerkConfig";
import ShaderSkyCanvas from "../sky/ShaderSkyCanvas";
import "./Login.css";

// Clerk v6 future API: methods resolve { error } where error is a ClerkError
// (@clerk/shared clerkError.d.mts: .code/.longMessage). FAPI failures arrive
// as ClerkAPIResponseError (clerkApiResponseError.js): its own .code is the
// generic "api_response_error" and the real code lives in .errors[0].code
// (ClerkAPIError). Runtime errors (offline, reverification, ...) carry their
// real code on .code directly. Read both — .errors first, then .code.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clerkErrorCode(e: unknown): string | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyErr = e as any;
  const fromList = anyErr?.errors?.[0]?.code as string | undefined;
  if (fromList) return fromList;
  const direct = anyErr?.code as string | undefined;
  return direct && direct !== "api_response_error" ? direct : undefined;
}

/** User-facing Clerk message (longMessage is designed for display; .message
 *  on ClerkError embeds code/docs suffixes and must not be shown raw). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clerkErrorMessage(e: unknown): string | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyErr = e as any;
  return (anyErr?.errors?.[0]?.longMessage ?? anyErr?.longMessage) as string | undefined;
}

/**
 * Poll the sign-in `status` getter until it reaches `want` (bounded).
 * The installed @clerk/react StateProxy exposes `status` as a live getter
 * delegating to the current future resource, and gateMethod binds methods
 * to the live target — so a closure read after `await` normally works. But
 * once clerk-js is loaded the signal snapshot may be replaced wholesale and
 * React may not have re-rendered yet when the await continuation runs; the
 * latest-ref the caller passes in plus this brief poll covers both cases.
 */
async function waitForStatus<T extends string>(read: () => T, want: T): Promise<T> {
  let status = read();
  for (let i = 0; i < 12 && status !== want; i++) {
    await new Promise((r) => setTimeout(r, 50));
    status = read();
  }
  return status;
}

function LoginWithClerk() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // Students log in with their PRN as the Clerk username; admins with the
  // organiser username provisioned in Clerk/D1.
  const [prn, setPrn] = useState(() => {
    try { return localStorage.getItem("mlcoe-remembered-prn") ?? ""; } catch { return ""; }
  });
  const [adminUsername, setAdminUsername] = useState(() => {
    try { return localStorage.getItem("mlcoe-remembered-admin") ?? ""; } catch { return ""; }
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

  const { signIn } = useSignIn();
  const { signOut } = useClerk();
  const { isSignedIn, isLoaded: clerkLoaded } = useAuth();
  const me = useMe();
  // Latest signal snapshots, refreshed every render, so post-await status
  // reads don't depend on the render-time closure object identity.
  const signInRef = useRef(signIn);
  signInRef.current = signIn;
  const freshSignInRef = useRef(false);
  const handledRef = useRef(false);

  useEffect(() => {
    if (!isSignedIn || me === undefined || handledRef.current) return;

    const kickOut = async (message: string) => {
      handledRef.current = true;
      setAuthError(message);
      freshSignInRef.current = false;
      try { await signOut(); } catch { /* already signed out */ }
      handledRef.current = false;
    };

    if (me === null) {
      // Signed in to Clerk but no seeded D1 student row for this username
      // (/api/me 404 — see useMe). Kick out even for a stale session: leaving
      // the form up would dead-end on a "session_exists" error when the user
      // submits again. handledRef keeps this to once per mount.
      void kickOut(
        role === "admin"
          ? "This admin username is not registered for the fest. Please contact the organisers desk."
          : "This PRN is not registered for the fest. Please contact the organisers desk.",
      );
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
  }, [isSignedIn, me, role, searchParams, navigate, signOut]);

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
    if (!clerkLoaded) return;
    // Student username = PRN (spaces/hyphens stripped).
    const rawIdentifier = role === "admin" ? adminUsername : prn;
    const identifier =
      role === "admin" || rawIdentifier.includes("@")
        ? rawIdentifier.trim().toLowerCase()
        : rawIdentifier.trim().replace(/[\s-]/g, "").toUpperCase();
    try {
      const rememberKey = role === "admin" ? "mlcoe-remembered-admin" : "mlcoe-remembered-prn";
      if (remember && identifier) localStorage.setItem(rememberKey, identifier);
      else localStorage.removeItem(rememberKey);
    } catch { /* storage blocked - remembering is a nicety, never block login */ }

    setPending(true);
    try {
      // @clerk/react v6 future API: methods resolve with { error } instead of
      // throwing; finalize() activates the new session once status=complete.
      const { error } = await signIn.password({ identifier, password });
      if (!error) {
        const status = await waitForStatus(() => signInRef.current.status, "complete");
        if (status === "complete") {
          const fin = await signInRef.current.finalize();
          if (!fin.error) {
            freshSignInRef.current = true;
            return; // the effect above checks the role door and navigates
          }
          setAuthError(clerkErrorMessage(fin.error) ?? "Login finished but the session couldn't be started. Please try again.");
          return;
        }
        if (signInRef.current.existingSession) {
          setAuthError("You are already signed in on this device. Refresh the page to continue.");
          return;
        }
        // Password accepted but the flow is not done (SignInStatus in
        // signInCommon.d.mts). Retrying the same form can never satisfy
        // these — say so instead of asking the user to loop.
        setAuthError(
          status === "needs_second_factor" || status === "needs_client_trust"
            ? "This account needs an extra verification step that this page can't do. Please ask the organisers desk."
            : status === "needs_new_password"
              ? "Sign-in is asking you to reset your password first. Please ask the organisers desk."
              : status === "needs_protect_check"
                ? "A security check couldn't be completed. Please try again."
                : "Login needs another step. Please try again, or ask the organisers desk.",
        );
        return;
      }
      const code = clerkErrorCode(error);
      if (code === "form_identifier_not_found") {
        // SECURITY (reviewer F): there is deliberately NO sign-up fallback
        // here. Accounts are pre-provisioned server-side with the temporary
        // password (Backend API, scripts/provision-clerk.mjs) before launch;
        // public sign-up must stay disabled in the Clerk Dashboard. Creating
        // the account here with a caller-chosen password would let anyone
        // claim any seeded PRN — or the organiser username, whose value is
        // literally the input placeholder below — and the Worker would link
        // it on /api/me (worker resolveStudent matches by username alone).
        setAuthError(
          role === "admin"
            ? "No account for that admin username yet — accounts are activated by the organisers; if you have a temporary password from the desk, ask them to activate your account."
            : "No account for that PRN yet — accounts are activated by the organisers; if you have a temporary password from the desk, ask them to activate your account.",
        );
        return;
      }
      if (code === "form_password_incorrect") {
        setAuthError(role === "admin" ? "Incorrect admin username or password." : "Incorrect PRN or password.");
      } else if (code === "form_password_length_too_short") {
        setAuthError("That password is too short.");
      } else if (code?.includes("too_many") || code?.includes("rate")) {
        setAuthError("Too many attempts. Wait a minute and try again.");
      } else if (code === "session_exists") {
        setAuthError("You are already signed in on this device. Refresh the page to continue.");
      } else {
        setAuthError(clerkErrorMessage(error) ?? "Login failed. Please try again.");
      }
    } catch {
      setAuthError("Login failed. Please try again.");
    } finally {
      setPending(false);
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
              <span className="lbl">{role === "admin" ? "Admin username" : "PRN Number"}</span>
              <input
                className="input"
                type="text"
                name="username"
                required
                placeholder={role === "admin" ? "fest.admin" : "Enter your PRN number"}
                autoComplete="username"
                inputMode={role === "admin" ? undefined : "numeric"}
                value={role === "admin" ? adminUsername : prn}
                onChange={(e) => (role === "admin" ? setAdminUsername(e.target.value) : setPrn(e.target.value))}
              />
              {role === "student" ? (
                <span className="hint">First time? Log in with your PRN and the common temporary password from the organisers desk — you&rsquo;ll set your own right after.</span>
              ) : null}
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
            <button className="btn-p login-submit" type="submit" disabled={pending || !clerkLoaded}>
              {pending ? "Logging in…" : "Log in"} <span aria-hidden="true">&rarr;</span>
            </button>
          </form>
        </div>
        </div>
      </section>
    </div>
  );
}

/** Login needs Clerk; until keys are pulled, show a notice — the rest of
 *  the public site (landing, live scores, gallery, volunteers) works. */
export default function Login() {
  const configured = useClerkConfigured();
  if (!configured) {
    return (
      <div className="login-page" style={{ alignItems: "center", justifyContent: "center" }}>
        <section className="login-form-col">
          <div className="login-stack">
            <Link className="login-back" to="/">Back to fest <span aria-hidden="true">&uarr;</span></Link>
            <div className="login-card" role="status">
              <p className="login-eyebrow"><span aria-hidden="true">&#10022;</span> Student login</p>
              <h2>Login is not configured <em>yet.</em></h2>
              <p style={{ color: "var(--muted)", lineHeight: 1.55, margin: "0 0 18px" }}>
                Sign-in needs Clerk keys. An organiser needs to run{" "}
                <code>npx -y clerk@latest auth login</code> then{" "}
                <code>npx -y clerk@latest env pull</code> once, and restart the
                dev server. Live scores and the rest of the site work in the meantime.
              </p>
              <Link className="btn-p login-submit" to="/">See live scores →</Link>
            </div>
          </div>
        </section>
      </div>
    );
  }
  return <LoginWithClerk />;
}
