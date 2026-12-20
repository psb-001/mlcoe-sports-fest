import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signOutGlobal } from "../auth/session";
import "../styles/app.css";
import "./Dashboard.css";

/**
 * Branded error pages: 400 / 401 / 403 / 404 / 500.
 * Safe to mount anywhere — sign-out delegates to `signOutGlobal()` inside
 * a try/catch so an unreachable auth service never crashes an error page.
 */

async function signOutEverywhere(): Promise<void> {
  try {
    await signOutGlobal();
  } catch {
    /* already signed out or auth endpoint unreachable — navigation proceeds anyway */
  }
}

function ErrorShell({
  code,
  title,
  message,
  children,
}: {
  code: string;
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <main
      className="maincol"
      style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: "24px 16px" }}
    >
      <div className="card form-card" role="alert" style={{ maxWidth: 520, width: "100%", textAlign: "left" }}>
        <p
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 800,
            fontSize: 56,
            lineHeight: 1,
            margin: "0 0 6px",
            color: "var(--ink)",
          }}
        >
          {code}
        </p>
        <h2 style={{ margin: "0 0 8px" }}>{title}</h2>
        <p style={{ margin: "0 0 18px", color: "var(--muted)", lineHeight: 1.55 }}>{message}</p>
        <div className="btnrow-end" style={{ justifyContent: "flex-start", gap: 10, flexWrap: "wrap" }}>
          {children}
        </div>
      </div>
    </main>
  );
}

export function BadRequestPage() {
  return (
    <ErrorShell
      code="400"
      title="That request didn't make sense"
      message="Something in what you sent couldn't be understood. Go back and try again — if it keeps happening, tell the organisers desk what you clicked."
    >
      <Link className="btn-p" to="/">Back to the fest site</Link>
      <Link className="btn-o" to="/login">Go to login</Link>
    </ErrorShell>
  );
}

export function UnauthorizedPage({ onSignOut }: { onSignOut?: () => Promise<void> } = {}) {
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const backToLogin = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (onSignOut) await onSignOut();
      else await signOutEverywhere();
    } catch {
      /* proceed to login even if sign-out fails */
    } finally {
      setSigningOut(false);
    }
    navigate("/login", { replace: true });
  };

  return (
    <ErrorShell
      code="401"
      title="You're not signed in"
      message="Your session has ended or was never started, so we can't show that page. Sign in again with your PRN and password to continue."
    >
      <button
        type="button"
        className="btn-p"
        disabled={signingOut}
        onClick={() => void backToLogin()}
      >
        {signingOut ? "Signing out…" : "Sign in again"}
      </button>
      <Link className="btn-o" to="/">Back to the fest site</Link>
    </ErrorShell>
  );
}

export function ForbiddenPage({
  message,
  onSignOut,
}: {
  message?: string;
  onSignOut?: () => Promise<void>;
} = {}) {
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const backToLogin = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (onSignOut) await onSignOut();
      else await signOutEverywhere();
    } catch {
      /* proceed to login even if sign-out fails */
    } finally {
      setSigningOut(false);
    }
    navigate("/login", { replace: true });
  };

  return (
    <ErrorShell
      code="403"
      title="Account not registered"
      message={
        message ??
        "This account isn't registered for the fest, or doesn't have access to this page. Accounts are created by the fest organisers before the fest — there is no public sign-up."
      }
    >
      <button
        type="button"
        className="btn-p"
        disabled={signingOut}
        onClick={() => void backToLogin()}
      >
        {signingOut ? "Signing out…" : "Back to login"}
      </button>
      <Link className="btn-o" to="/">Back to the fest site</Link>
    </ErrorShell>
  );
}

export function NotFoundPage() {
  return (
    <ErrorShell
      code="404"
      title="This page ran off the field"
      message="The page you're looking for doesn't exist or was moved. Check the link, or head back to the fest site and pick up from there."
    >
      <Link className="btn-p" to="/">Back to the fest site</Link>
      <Link className="btn-o" to="/login">Go to login</Link>
    </ErrorShell>
  );
}

export function ServerErrorPage({
  message,
  onRetry,
  onNavigateHome,
}: {
  message?: string;
  onRetry?: () => void;
  onNavigateHome?: () => void;
} = {}) {
  return (
    <ErrorShell
      code="500"
      title="Something broke on our side"
      message={
        message ??
        "The server hit a problem loading this page. Please try again in a moment — if it keeps happening, contact the organisers desk."
      }
    >
      <button
        type="button"
        className="btn-p"
        onClick={() => (onRetry ? onRetry() : window.location.reload())}
      >
        Try again
      </button>
      <Link className="btn-o" to="/" onClick={onNavigateHome}>
        Back to the fest site
      </Link>
    </ErrorShell>
  );
}
