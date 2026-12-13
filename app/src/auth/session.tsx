import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Check, Eye, EyeOff } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import "../pages/Dashboard.css";

/** Current signed-in profile (placeholder until claimed). Inside a guard this is ready. */
export function useMe(): Doc<"users"> | null | undefined {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
}

export function convexErrorMessage(e: unknown): string {
  const data = (e as { data?: { message?: unknown } } | null)?.data?.message;
  if (typeof data === "string" && data) return data;
  if (e instanceof Error && e.message) {
    // Convex wraps server errors; keep the readable tail.
    const m = e.message.split("\n").filter(Boolean).pop() ?? e.message;
    return m.replace(/^\[.*?\]\s*/, "").replace(/^Error:\s*/, "");
  }
  return "Something went wrong. Please try again.";
}

export function changePasswordErrorMessage(err: {
  error: string;
  minimumLength?: number;
  retryAfterMs?: number;
}): string {
  switch (err.error) {
    case "INVALID_CREDENTIALS":
      return "Current password is incorrect.";
    case "PASSWORD_TOO_SHORT":
      return `Password must be at least ${err.minimumLength ?? 10} characters.`;
    case "PASSWORD_TOO_LONG":
      return "Password is too long.";
    case "PASSWORD_TOO_COMMON":
      return "That password is too common — pick a less obvious one.";
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Password can't start or end with whitespace.";
    case "RATE_LIMITED":
      return `Too many attempts. Try again in ${Math.ceil((err.retryAfterMs ?? 60000) / 1000)} seconds.`;
    case "NOT_LOGGED_IN":
      return "Your session has ended. Please log in again.";
    default:
      return "Password change failed. Please try again.";
  }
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
  const username = useQuery(api.users.myUsername);
  const changePassword = useMutation(api.auth.changePassword);
  const complete = useMutation(api.users.completePasswordChange);
  const { signOut } = useAuthActions();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        signOutOtherSessions: false,
      });
      if (!result.success) {
        setError(changePasswordErrorMessage(result.userError));
        return;
      }
      await complete({});
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(convexErrorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="maincol" style={{ maxWidth: 520, margin: "0 auto" }}>
      <form className="card form-card" onSubmit={submit}>
        <div className="banner-volt" role="status">
          <span aria-hidden="true">⚠</span>
          <span>First login — change your temporary password to continue.</span>
        </div>
        <h2>Set your own password</h2>
        <p style={{ margin: "0 0 6px", color: "var(--muted)", lineHeight: 1.55 }}>
          The organisers gave you a temporary password. Enter it once, choose your own
          (10+ characters), and you&rsquo;re in.
        </p>
        <input type="hidden" name="username" value={username ?? ""} autoComplete="username" readOnly />
        <PwdInput label="CURRENT (TEMPORARY) PASSWORD" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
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
              await signOut();
              navigate("/login", { replace: true });
            }}
          >
            Log out
          </button>
          <button className="btn-p" type="submit" disabled={pending}>
            {pending ? "Changing…" : "Change password →"}
          </button>
        </div>
      </form>
    </main>
  );
}

function BlockedScreen({ message }: { message: string }) {
  const { signOut } = useAuthActions();
  const navigate = useNavigate();
  return (
    <main className="maincol" style={{ maxWidth: 520, margin: "0 auto" }}>
      <div className="card form-card" role="alert">
        <h2>Account not registered</h2>
        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55 }}>
          {message} Accounts are created by the fest organisers before the fest —
          there is no public sign-up.
        </p>
        <div className="btnrow-end">
          <button
            className="btn-p"
            type="button"
            onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}
          >
            <Check size={15} style={{ verticalAlign: "-2px" }} /> Back to login
          </button>
        </div>
      </div>
    </main>
  );
}

function SessionGate({
  area,
  children,
}: {
  area: "student" | "admin";
  children: ReactNode;
}) {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
  const claim = useMutation(api.users.claimMyProfile);
  const [claimError, setClaimError] = useState<string | null>(null);
  const claimAttempted = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      claimAttempted.current = false;
      setClaimError(null);
      return;
    }
    if (!me || me.isRegistered || claimAttempted.current) return;
    claimAttempted.current = true;
    claim({}).catch((e: unknown) => {
      setClaimError(
        convexErrorMessage(e) ||
          "This email is not registered for the fest. Contact the organisers desk.",
      );
    });
  }, [isAuthenticated, me, claim]);

  if (authLoading) return <LoadingScreen />;
  if (!isAuthenticated) {
    return <Navigate to={area === "admin" ? "/login?role=admin" : "/login"} replace />;
  }
  if (me === undefined) return <LoadingScreen />;
  if (me === null) return <Navigate to="/login" replace />;
  if (claimError) return <BlockedScreen message={claimError} />;
  if (!me.isRegistered) return <LoadingScreen />;
  if (me.mustChangePassword) return <ForcePasswordChange />;
  if (area === "student" && me.role === "admin") return <Navigate to="/admin" replace />;
  if (area === "admin" && me.role !== "admin") return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export function StudentGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="student">{children}</SessionGate>;
}

export function AdminGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="admin">{children}</SessionGate>;
}
