import { useCallback, useState, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authClient } from "./client";
import { apiErrorMessage } from "../api/client";
import { queryClient } from "../api/queryClient";
import { useChangePasswordMutation, useMeQuery } from "../api/queries";
import type { MeProfile } from "../api/types";
import { changePasswordSchema, type ChangePasswordFormValues } from "../lib/schemas";
import { PasswordField } from "../components/PasswordField";
import { ForbiddenPage, ServerErrorPage, UnauthorizedPage } from "../pages/ErrorPages";
import "../styles/app.css";
import "../pages/Dashboard.css";

/**
 * Signs out of Better Auth and wipes the entire TanStack Query cache so no
 * user data can bleed across sessions on a shared college device.
 */
export async function signOutGlobal(): Promise<void> {
  try {
    await authClient.signOut();
  } catch {
    /* already signed out or offline — clear local cache anyway */
  }
  queryClient.clear();
}

/**
 * Hook returning an async sign-out helper that clears auth + cache and
 * navigates to `redirectTo` (defaults to `/login`).
 */
export function useSignOut(): (redirectTo?: string) => Promise<void> {
  const navigate = useNavigate();
  return useCallback(
    async (redirectTo?: string) => {
      await signOutGlobal();
      navigate(redirectTo ?? "/login", { replace: true });
    },
    [navigate],
  );
}

/**
 * Current signed-in profile from the Cloudflare Worker API (`/api/me`).
 *  - `undefined`: auth session or profile query still loading
 *  - `null`: signed out, or no registered student row (404/409)
 *  - `MeProfile`: authenticated and loaded
 */
export function useMe(enabled = true): MeProfile | null | undefined {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const isSignedIn = Boolean(session?.user);
  const { data, error, isPending } = useMeQuery(enabled && isSignedIn);

  if (!enabled || sessionPending) return undefined;
  if (!isSignedIn) return null;
  if (error && (error.status === 404 || error.status === 409)) return null;
  // Transient 401 or network error while session reconciles — never misclassify as unregistered.
  if (error) return undefined;
  if (isPending) return undefined;
  return data ?? undefined;
}

function LoadingScreen() {
  return (
    <div
      style={{
        minHeight: "100svh",
        display: "grid",
        placeItems: "center",
        fontFamily: "var(--font-display)",
        fontWeight: 800,
      }}
      role="status"
    >
      Loading…
    </div>
  );
}

/** Shown in place of the app until a temporary password is replaced. */
export function ForcePasswordChange({ username = "" }: { username?: string }) {
  const signOut = useSignOut();
  const changePassword = useChangePasswordMutation();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (values: ChangePasswordFormValues) => {
    setServerError(null);
    try {
      await changePassword.mutateAsync({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      reset();
    } catch (err) {
      setServerError(apiErrorMessage(err));
    }
  };

  return (
    <main className="authgate">
      <form className="card form-card" onSubmit={handleSubmit(onSubmit)} noValidate>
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
        <input
          type="hidden"
          name="username"
          value={username}
          autoComplete="username"
          readOnly
        />
        <PasswordField
          label="CURRENT (TEMPORARY) PASSWORD"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register("currentPassword")}
        />
        <PasswordField
          label="NEW PASSWORD"
          autoComplete="new-password"
          error={errors.newPassword?.message}
          {...register("newPassword")}
        />
        <PasswordField
          label="CONFIRM NEW PASSWORD"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register("confirmPassword")}
        />
        {serverError ? (
          <p role="alert" style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
            {serverError}
          </p>
        ) : null}
        <div className="btnrow-end" style={{ justifyContent: "space-between" }}>
          <button
            type="button"
            className="btn-o"
            onClick={() => void signOut("/login")}
          >
            Log out
          </button>
          <button className="btn-p" type="submit" disabled={changePassword.isPending}>
            {changePassword.isPending ? "Changing…" : "Change password →"}
          </button>
        </div>
      </form>
    </main>
  );
}

/** 403 — signed in, but no seeded D1 student row linked to this identity. */
function BlockedScreen({ message }: { message: string }) {
  return (
    <ForbiddenPage
      message={`${message} Accounts are created by the fest organisers before the fest — there is no public sign-up.`}
      onSignOut={signOutGlobal}
    />
  );
}

function SessionGate({
  area,
  children,
}: {
  area: "student" | "admin";
  children: ReactNode;
}) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const isSignedIn = Boolean(session?.user);
  const meQuery = useMeQuery(isSignedIn);

  if (sessionPending || (isSignedIn && meQuery.isPending)) {
    return <LoadingScreen />;
  }
  if (!isSignedIn) {
    return <Navigate to={area === "admin" ? "/login?role=admin" : "/login"} replace />;
  }
  if (meQuery.error) {
    if (meQuery.error.status === 404 || meQuery.error.status === 409) {
      return (
        <BlockedScreen message="This account is not registered for the fest. Contact the organisers desk." />
      );
    }
    if (meQuery.error.status === 401) {
      return <UnauthorizedPage onSignOut={signOutGlobal} />;
    }
    return (
      <ServerErrorPage
        message={`${meQuery.error.message} Please check your connection and try again — if this keeps happening, contact the organisers desk.`}
        onRetry={() => void meQuery.refetch()}
      />
    );
  }

  const me = meQuery.data;
  if (!me) return <LoadingScreen />;
  if (me.mustChangePassword) {
    return <ForcePasswordChange username={me.prn ?? me.email ?? ""} />;
  }
  if (area === "student" && me.role === "admin") {
    return <Navigate to="/admin" replace />;
  }
  if (area === "admin" && me.role !== "admin") {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
}

export function StudentGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="student">{children}</SessionGate>;
}

export function AdminGuard({ children }: { children: ReactNode }) {
  return <SessionGate area="admin">{children}</SessionGate>;
}
