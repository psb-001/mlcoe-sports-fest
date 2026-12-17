import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth, useClerk, useUser } from "@clerk/react";
import { Check, Eye, EyeOff } from "lucide-react";
import { useClerkConfigured } from "./clerkConfig";
import { ForbiddenPage, ServerErrorPage, UnauthorizedPage } from "../pages/ErrorPages";
import { ApiError, apiErrorMessage, apiMutate, bumpApiVersion } from "../api/client";
import { useApiQueryState } from "../api/hooks";
import type { MeProfile } from "../api/types";
import "../pages/Dashboard.css";

/**
 * Current signed-in profile from the Cloudflare Worker API (D1 student row
 * linked to the Clerk identity). `undefined` = loading, `null` = signed out
 * or not registered. Inside a guard this is ready.
 * Only call this from components that mount inside the Clerk-configured
 * branch (guards guarantee that — when unconfigured they render
 * ClerkUnavailable instead of their children).
 */
export function useMe(): MeProfile | null | undefined {
  const { isLoaded, isSignedIn } = useAuth();
  const { data, notFound } = useApiQueryState<MeProfile>(isLoaded && isSignedIn ? "/api/me" : null);
  if (!isLoaded) return undefined;
  if (!isSignedIn) return null;
  if (notFound) return null;
  return data;
}

/** Worker/Clerk errors carry plain messages already; kept name for old call sites. */
export function convexErrorMessage(e: unknown): string {
  return apiErrorMessage(e);
}

/** Map a Clerk password-change error (or Worker ApiError) to a friendly line.
 *  `user.updatePassword()` THROWS (user.d.mts: Promise<UserResource>, no
 *  {error} wrapper): FAPI failures throw ClerkAPIResponseError — own .code
 *  is generic "api_response_error", real codes in .errors[].code — while
 *  runtime errors carry their code on .code directly. Worker failures are
 *  ApiError with the plain Worker message in .message. Check in that order;
 *  never surface ClerkError.message raw (it embeds `(code="…")` + docs URL). */
export function changePasswordErrorMessage(err: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyErr = err as any;
  const listed = anyErr?.errors?.[0]?.code as string | undefined;
  const direct = anyErr?.code as string | undefined;
  const code: string | undefined =
    listed ?? (direct && direct !== "api_response_error" ? direct : undefined) ?? anyErr?.error;
  switch (code) {
    case "form_password_incorrect":
    case "INVALID_CREDENTIALS":
      return "Current password is incorrect.";
    case "form_password_length_too_short":
    case "PASSWORD_TOO_SHORT":
      return "Password must be at least 10 characters.";
    case "form_password_length_too_long":
    case "PASSWORD_TOO_LONG":
      return "Password is too long.";
    case "form_password_pwned":
    case "form_password_too_common":
    case "PASSWORD_TOO_COMMON":
      return "That password is too common — pick a less obvious one.";
    case "form_password_no_uppercase":
    case "form_password_no_lowercase":
    case "form_password_no_number":
    case "form_password_no_special_char":
    case "form_password_not_strong_enough":
      return "That password doesn't meet the password rules — try a longer mix of letters, numbers and a symbol.";
    case "form_password_has_surrounding_whitespace":
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Password can't start or end with whitespace.";
    case "reverification_needed":
      return "A verification step is needed before the password can change. Please try again and complete it.";
    case "reverification_cancelled":
      return "Verification was cancelled. Please try again.";
    case "NOT_LOGGED_IN":
      return "Your session has ended. Please log in again.";
    default:
      break;
  }
  if (err instanceof ApiError) return err.message;
  const clerkMsg: string | undefined = anyErr?.errors?.[0]?.longMessage ?? anyErr?.longMessage;
  if (clerkMsg) return clerkMsg;
  if (anyErr instanceof Error && anyErr.message) return apiErrorMessage(anyErr);
  if (typeof anyErr?.error === "string" && anyErr.error) return anyErr.error;
  return "Password change failed. Please try again.";
}

function LoadingScreen() {
  return (
    <div
      style={{ minHeight: "100svh", display: "grid", placeItems: "center", fontFamily: "var(--font-display)", fontWeight: 800 }}
      role="status"
    >
      Loading…
    </div>
  );
}

function PwdInput({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      <span style={{ position: "relative", display: "block" }}>
        <input
          className="input pwd-mini-input"
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          minLength={10}
          required
        />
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

/** Shown in place of the app until a temporary password is replaced. */
function ForcePasswordChange() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  // The user JUST signed in with the temporary password, so the session
  // itself proves knowledge of it — normally we don't ask again. Only if
  // Clerk demands re-verification do we reveal the current-password field.
  const [needsCurrent, setNeedsCurrent] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // True once Clerk accepted the new password. If the Worker sync below then
  // fails, a naive retry would re-submit the (now stale) temporary password
  // as "current" and dead-end on "current password is incorrect" while D1
  // still demands a change. Remember Clerk is done and retry only the sync.
  const [clerkDone, setClerkDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!clerkDone) {
      if (newPassword.length < 10) {
        setError("New password must be at least 10 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
      if (needsCurrent && !currentPassword) {
        setError("Enter your temporary password to confirm.");
        return;
      }
      if (!user) {
        setError("Your session has ended. Please log in again.");
        return;
      }
    }
    setPending(true);
    let done = clerkDone;
    try {
      if (!done) {
        // Fresh login with the temporary password already proves knowledge
        // of it, so Clerk normally accepts the new password on its own.
        // signOutOfOtherSessions: true — this is a FORCED change off a shared
        // temporary password; any other session still authenticated with that
        // temp password must be ejected (the current session is retained).
        await user!.updatePassword({
          ...(needsCurrent ? { currentPassword } : {}),
          newPassword,
          signOutOfOtherSessions: true,
        });
        done = true;
        setClerkDone(true);
        setCurrentPassword("");
      }
      // Worker clears must_change_password in D1 (and verifies Clerk saw the
      // change). Its cache bump re-runs /api/me, unmounting this screen —
      // the setState calls in `finally` then land on an unmounted component,
      // which React 18+ tolerates silently.
      await apiMutate("/api/me/complete-password-change", {});
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      // Clerk rarely demands re-verification (e.g. stale session): reveal
      // the current-password field then, and only then.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const code: string | undefined = (err as any)?.errors?.[0]?.code ?? (err as any)?.code;
      if (!done && !needsCurrent && typeof code === "string" && (code.includes("reverif") || code === "form_password_incorrect")) {
        setNeedsCurrent(true);
        setError("One quick confirm — type your temporary password below, then press Change password again.");
        return;
      }
      setError(
        done
          ? `Your sign-in password was changed, but finishing setup failed (${changePasswordErrorMessage(err)}). Press the button again to finish — no need to re-enter any password.`
          : changePasswordErrorMessage(err),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="authgate">
      <form className="card form-card" onSubmit={submit}>
        <p className="authgate-kicker">✦ MLCOE Sports Fest</p>
        <div className="banner-volt" role="status">
          <span aria-hidden="true">⚠</span>
          <span>First login — change your temporary password to continue.</span>
        </div>
        <h2>Set your own password</h2>
        <p style={{ margin: "0 0 6px", color: "var(--muted)", lineHeight: 1.55 }}>
          You just signed in with the temporary password — now choose your own
          (10+ characters) and you&rsquo;re in.
        </p>
        <input type="hidden" name="username" value={user?.username ?? ""} autoComplete="username" readOnly />
        {needsCurrent ? (
          <PwdInput label="CURRENT (TEMPORARY) PASSWORD" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
        ) : null}
        <PwdInput label="NEW PASSWORD" value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
        <PwdInput label="CONFIRM NEW PASSWORD" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" />
        {error ? (
          <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
            {error}
          </p>
        ) : null}
        <div className="btnrow-end" style={{ justifyContent: "space-between" }}>
          <button
            type="button"
            className="btn-o"
            onClick={async () => {
              try { await signOut(); } catch { /* navigate anyway */ }
              navigate("/login", { replace: true });
            }}
          >
            Log out
          </button>
          <button className="btn-p" type="submit" disabled={pending}>
            {pending ? "Changing…" : clerkDone ? "Finish setup →" : "Change password →"}
          </button>
        </div>
      </form>
    </main>
  );
}

/** 403 — signed in, but no seeded D1 row for this Clerk identity. */
function BlockedScreen({ message }: { message: string }) {
  const { signOut } = useClerk();
  return (
    <ForbiddenPage
      message={`${message} Accounts are created by the fest organisers before the fest — there is no public sign-up.`}
      onSignOut={async () => {
        try { await signOut(); } catch { /* navigate anyway */ }
      }}
    />
  );
}

/** Shown instead of login/protected areas until Clerk keys are configured.
 *  The public website (landing, live scores) never shows this. */
function ClerkUnavailable() {
  return (
    <main className="authgate">
      <div className="card form-card" role="status">
        <h2>Login is not configured yet</h2>
        <p style={{ margin: "0 0 14px", color: "var(--muted)", lineHeight: 1.55 }}>
          Sign-in needs Clerk keys. An organiser needs to run{" "}
          <code>npx -y clerk@latest auth login</code> then{" "}
          <code>npx -y clerk@latest env pull</code> once — the public website
          and live scores work in the meantime.
        </p>
        <div className="btnrow-end">
          <Link className="btn-p" to="/">
            <Check size={15} style={{ verticalAlign: "-2px" }} /> Back to the fest site
          </Link>
        </div>
      </div>
    </main>
  );
}

/** /api/me failed for a non-404 reason. 401 → UnauthorizedPage (session
 *  expired; log in again). Anything else (network, 5xx) → ServerErrorPage
 *  with retry. Previously this rendered LoadingScreen forever; retry
 *  re-runs the query via the API-changed event every mounted
 *  useApiQueryState listens to. */
function GateError({ error }: { error: ApiError }) {
  const { signOut } = useClerk();
  if (error.status === 401) {
    return (
      <UnauthorizedPage
        onSignOut={async () => {
          try { await signOut(); } catch { /* navigate anyway */ }
        }}
      />
    );
  }
  return (
    <ServerErrorPage
      message={`${error.message} Please check your connection and try again — if this keeps happening, contact the organisers desk.`}
      onRetry={() => bumpApiVersion()}
    />
  );
}

function SessionGateWithClerk({
  area,
  children,
}: {
  area: "student" | "admin";
  children: ReactNode;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  const { data: me, notFound, error } = useApiQueryState<MeProfile>(
    isLoaded && isSignedIn ? "/api/me" : null,
  );

  if (!isLoaded || (isSignedIn && me === undefined && !notFound && !error)) {
    return <LoadingScreen />;
  }
  if (!isSignedIn) {
    return <Navigate to={area === "admin" ? "/login?role=admin" : "/login"} replace />;
  }
  if (notFound) {
    return (
      <BlockedScreen message="This account is not registered for the fest. Contact the organisers desk." />
    );
  }
  if (error) return <GateError error={error} />;
  if (!me) return <LoadingScreen />;
  if (me.mustChangePassword) return <ForcePasswordChange />;
  if (area === "student" && me.role === "admin") return <Navigate to="/admin" replace />;
  if (area === "admin" && me.role !== "admin") return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function SessionGate({
  area,
  children,
}: {
  area: "student" | "admin";
  children: ReactNode;
}) {
  const configured = useClerkConfigured();
  if (!configured) return <ClerkUnavailable />;
  return <SessionGateWithClerk area={area}>{children}</SessionGateWithClerk>;
}

export function StudentGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="student">{children}</SessionGate>;
}

export function AdminGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="admin">{children}</SessionGate>;
}
