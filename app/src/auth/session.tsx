import { useCallback, useRef, useState, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authClient } from "./client";
import { ApiError, apiErrorMessage } from "../api/client";
import { queryClient } from "../api/queryClient";
import { useChangePasswordMutation, useMeQuery } from "../api/queries";
import type { MeProfile } from "../api/types";
import { changePasswordSchema, type ChangePasswordFormValues } from "../lib/schemas";
import { PasswordField } from "../components/PasswordField";
import { ForbiddenPage, ServerErrorPage, UnauthorizedPage } from "../pages/ErrorPages";
import "../styles/app.css";
import "../pages/Dashboard.css";

export { useMeQuery } from "../api/queries";

let signOutInFlight: Promise<void> | null = null;

/**
 * Signs out of Better Auth and wipes the entire TanStack Query cache so no
 * user data can bleed across sessions on a shared college device.
 * Coalesces concurrent calls so rapid double-taps never fire duplicate requests.
 */
export async function signOutGlobal(): Promise<void> {
  if (signOutInFlight) {
    return signOutInFlight;
  }

  signOutInFlight = (async () => {
    try {
      await authClient.signOut();
    } catch {
      /* already signed out or offline — clear local cache anyway */
    }
    queryClient.clear();
  })().finally(() => {
    signOutInFlight = null;
  });

  return signOutInFlight;
}

/**
 * Hook returning an async sign-out helper that clears auth + cache and
 * navigates to `redirectTo` (defaults to `/login`). Guarded internally
 * against rapid double-taps.
 */
export function useSignOut(): (redirectTo?: string) => Promise<void> {
  const navigate = useNavigate();
  const inFlightRef = useRef(false);

  return useCallback(
    async (redirectTo?: string) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        await signOutGlobal();
        navigate(redirectTo ?? "/login", { replace: true });
      } finally {
        inFlightRef.current = false;
      }
    },
    [navigate],
  );
}

export interface MeState {
  data: MeProfile | null | undefined;
  isPending: boolean;
  isError: boolean;
  error: ApiError | Error | null;
  refetch: () => Promise<unknown>;
}

/**
 * Full session + `/api/me` state helper so pages can cleanly distinguish
 * loading, signed-out, unregistered, and transient network/5xx errors
 * (`{ data, isPending, isError, error, refetch }`).
 */
export function useMeState(enabled = true): MeState {
  const {
    data: session,
    isPending: sessionPending,
    error: sessionError,
    refetch: refetchSession,
  } = authClient.useSession();
  const isSignedIn = Boolean(session?.user);
  const meQuery = useMeQuery(enabled && isSignedIn);
  const meRefetch = meQuery.refetch;

  const refetch = useCallback(async () => {
    if (sessionError || !isSignedIn) {
      return refetchSession();
    }
    return meRefetch();
  }, [sessionError, isSignedIn, refetchSession, meRefetch]);

  if (!enabled) {
    return {
      data: undefined,
      isPending: false,
      isError: false,
      error: null,
      refetch,
    };
  }

  if (sessionPending) {
    return {
      data: undefined,
      isPending: true,
      isError: false,
      error: null,
      refetch,
    };
  }

  if (sessionError && !isSignedIn) {
    return {
      data: undefined,
      isPending: false,
      isError: true,
      error:
        sessionError instanceof Error
          ? sessionError
          : new Error(apiErrorMessage(sessionError)),
      refetch,
    };
  }

  if (!isSignedIn) {
    return {
      data: null,
      isPending: false,
      isError: false,
      error: null,
      refetch,
    };
  }

  if (meQuery.error && (meQuery.error.status === 404 || meQuery.error.status === 409)) {
    return {
      data: null,
      isPending: false,
      isError: false,
      error: meQuery.error,
      refetch,
    };
  }

  if (meQuery.error && !meQuery.data) {
    return {
      data: undefined,
      isPending: false,
      isError: true,
      error: meQuery.error,
      refetch,
    };
  }

  return {
    data: meQuery.data ?? undefined,
    isPending: meQuery.isPending && !meQuery.data,
    isError: false,
    error: null,
    refetch,
  };
}

/**
 * Current signed-in profile from the Cloudflare Worker API (`/api/me`).
 *  - `undefined`: auth session or profile query still loading (or transient error)
 *  - `null`: signed out, or no registered student row (404/409)
 *  - `MeProfile`: authenticated and loaded
 */
export function useMe(enabled = true): MeProfile | null | undefined {
  return useMeState(enabled).data;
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
  const [signingOut, setSigningOut] = useState(false);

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

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut("/login");
    } finally {
      setSigningOut(false);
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
            disabled={signingOut || changePassword.isPending}
            onClick={() => void handleSignOut()}
          >
            {signingOut ? "Logging out…" : "Log out"}
          </button>
          <button
            className="btn-p"
            type="submit"
            disabled={signingOut || changePassword.isPending}
          >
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
  const {
    data: session,
    isPending: sessionPending,
    error: sessionError,
    refetch: refetchSession,
  } = authClient.useSession();
  const isSignedIn = Boolean(session?.user);
  const meQuery = useMeQuery(isSignedIn);

  if (sessionPending || (isSignedIn && meQuery.isPending && !meQuery.data)) {
    return <LoadingScreen />;
  }
  if (sessionError && !isSignedIn) {
    return (
      <ServerErrorPage
        message="Couldn't verify your session. Check your connection and try again."
        onRetry={() => void refetchSession()}
      />
    );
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
    if (!meQuery.data) {
      return (
        <ServerErrorPage
          message={`${meQuery.error.message} Please check your connection and try again — if this keeps happening, contact the organisers desk.`}
          onRetry={() => void meQuery.refetch()}
        />
      );
    }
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
