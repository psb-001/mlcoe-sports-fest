import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { GraduationCap, ShieldCheck } from "lucide-react";
import { authClient } from "../auth/client";
import { signOutGlobal, useMe } from "../auth/session";
import { ApiError, apiErrorMessage, apiGet } from "../api/client";
import { queryClient, queryKeys } from "../api/queryClient";
import type { MeProfile } from "../api/types";
import { loginSchema, type LoginFormValues } from "../lib/schemas";
import { gsap } from "../lib/motion";
import { PasswordField } from "../components/PasswordField";
import ShaderSkyCanvas from "../sky/ShaderSkyCanvas";
import "../styles/app.css";
import "./Login.css";

type LoginRole = "student" | "admin";

const REMEMBER_PRN_KEY = "mlcoe-remembered-prn";
const REMEMBER_ADMIN_KEY = "mlcoe-remembered-admin";

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string, persist: boolean): void {
  try {
    if (persist && value) {
      localStorage.setItem(key, value);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    /* storage blocked — remembering is a nicety, never block login */
  }
}

/** Guard against open redirects on `?next=`; only allow `/app` subpaths. */
function safeNextPath(next: string | null): string {
  if (next && /^\/app([/?#]|$)/.test(next) && !next.startsWith("//")) {
    return next;
  }
  return "/app";
}

interface BetterAuthErrorShape {
  code?: string;
  message?: string;
  status?: number;
}

function formatSignInError(err: BetterAuthErrorShape, role: LoginRole): string {
  const code = err.code?.toUpperCase() ?? "";
  const status = err.status;

  if (status === 429 || code.includes("TOO_MANY") || code.includes("RATE")) {
    return "Too many attempts. Wait a minute and try again.";
  }

  if (
    status === 401 ||
    code === "INVALID_USERNAME_OR_PASSWORD" ||
    code === "INVALID_EMAIL_OR_PASSWORD" ||
    code === "USER_NOT_FOUND" ||
    code === "CREDENTIAL_ACCOUNT_NOT_FOUND"
  ) {
    return role === "admin"
      ? "Wrong admin username or password."
      : "Wrong PRN or password. Check with the organisers desk if this is your first login.";
  }

  if (code === "PASSWORD_TOO_SHORT") {
    return "That password is too short.";
  }

  return apiErrorMessage(err);
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const identifierId = useId();
  const hintId = `${identifierId}-hint`;
  const identifierErrorId = `${identifierId}-error`;

  /* One login page, two doors: students (participate) and admins (organisers).
     Role lives in the URL (?role=admin) so deep links from the landing
     footer / student sidebar land on the right door — and survive refresh.
     The door is enforced after sign-in against the profile's real role. */
  const role: LoginRole = searchParams.get("role") === "admin" ? "admin" : "student";

  const [drafts, setDrafts] = useState<Record<LoginRole, string>>(() => ({
    student: readStorage(REMEMBER_PRN_KEY),
    admin: readStorage(REMEMBER_ADMIN_KEY),
  }));

  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [disableSkyWebGL, setDisableSkyWebGL] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 800px), (pointer: coarse)").matches
      : true,
  );
  const staleCleanupRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 800px), (pointer: coarse)");
    const onChange = () => setDisableSkyWebGL(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const {
    data: session,
    isPending: sessionPending,
  } = authClient.useSession();
  const me = useMe(!isAuthenticating && !authError);

  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: drafts[role],
      password: "",
      remember: true,
    },
  });

  const remember = useWatch({ control, name: "remember" });

  // Keep identifier synced when URL `?role=` changes (tab click or browser history).
  const prevRoleRef = useRef<LoginRole>(role);
  useEffect(() => {
    if (prevRoleRef.current !== role) {
      const prevRole = prevRoleRef.current;
      const currentVal = getValues("identifier");
      prevRoleRef.current = role;
      setDrafts((prev) => ({ ...prev, [prevRole]: currentVal }));
      setValue("identifier", drafts[role], { shouldValidate: false });
      clearErrors();
      setAuthError(null);
    }
  }, [role, drafts, getValues, setValue, clearErrors]);

  const pickRole = (next: LoginRole) => {
    if (isAuthenticating || next === role) return;
    const params = new URLSearchParams(searchParams);
    if (next === "admin") params.set("role", "admin");
    else params.delete("role");
    setSearchParams(params, { replace: true });
    setAuthError(null);
  };

  // Already signed in on mount: silently redirect to the user's real portal.
  useEffect(() => {
    if (isAuthenticating || authError) return;
    if (sessionPending || !session?.user) return;
    if (me === undefined) return;

    if (me === null) {
      // Stale Better Auth session with no registered student row — clear it cleanly.
      if (!staleCleanupRef.current) {
        staleCleanupRef.current = true;
        setAuthError(
          role === "admin"
            ? "This admin username is not registered for the fest. Please contact the organisers desk."
            : "This PRN is not registered for the fest. Please contact the organisers desk.",
        );
        void signOutGlobal().finally(() => {
          staleCleanupRef.current = false;
        });
      }
      return;
    }

    if (me.role === "admin") {
      navigate("/admin", { replace: true });
      return;
    }
    navigate(safeNextPath(searchParams.get("next")), { replace: true });
  }, [isAuthenticating, authError, session, sessionPending, me, role, searchParams, navigate]);

  // Sticker-poster entrance animation (honours prefers-reduced-motion).
  // Keep .login-card immediately visible (opacity: 1) so the form is usable at t = 0.
  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(".login-sky-mid > *", { y: 30, opacity: 0, stagger: 0.1, duration: 0.65 })
          .from(
            ".login-team-art",
            { y: 46, scale: 0.85, opacity: 0, duration: 0.75, ease: "back.out(1.6)" },
            "-=.45",
          )
          .from(".login-back", { opacity: 0, x: 14, duration: 0.45 }, "-=.55");
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    setIsAuthenticating(true);

    const raw = values.identifier.trim();
    const isEmail = raw.includes("@");
    const rememberKey = role === "admin" ? REMEMBER_ADMIN_KEY : REMEMBER_PRN_KEY;
    const rememberedValue =
      role === "admin" || isEmail ? raw.toLowerCase() : raw.replace(/[\s-]/g, "").toUpperCase();
    writeStorage(rememberKey, rememberedValue, values.remember);
    setDrafts((prev) => ({ ...prev, [role]: values.remember ? rememberedValue : "" }));

    try {
      const signInRes = isEmail
        ? await authClient.signIn.email({
            email: raw.toLowerCase(),
            password: values.password,
            rememberMe: values.remember,
          })
        : await authClient.signIn.username({
            username:
              role === "admin"
                ? raw.toLowerCase()
                : raw.replace(/[\s-]/g, "").toLowerCase(),
            password: values.password,
            rememberMe: values.remember,
          });

      if (signInRes.error) {
        setAuthError(formatSignInError(signInRes.error, role));
        return;
      }

      // Fetch authoritative fest profile from the Worker API right away.
      let profile: MeProfile;
      try {
        profile = await apiGet<MeProfile>("/api/me");
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          await signOutGlobal();
          setAuthError(
            role === "admin"
              ? "This admin username is not registered for the fest. Please contact the organisers desk."
              : "This PRN is not registered for the fest. Please contact the organisers desk.",
          );
          return;
        }
        // Do NOT sign out on transient network/timeout/5xx errors; keep the session
        // intact so retrying succeeds once campus Wi-Fi recovers.
        setAuthError(apiErrorMessage(err));
        return;
      }

      // Enforce the two-door role check before entering the app.
      if (role === "admin" && profile.role !== "admin") {
        await signOutGlobal();
        setAuthError("This is not an organiser admin account. Use the Student tab to continue.");
        return;
      }
      if (role === "student" && profile.role === "admin") {
        await signOutGlobal();
        setAuthError("This is an organiser admin account. Use the Admin tab to continue.");
        return;
      }

      // Seed TanStack Query cache; Better Auth's signIn already updates its session atom.
      // If profile.mustChangePassword is true, StudentGuard / AdminGuard intercepts with <ForcePasswordChange />.
      queryClient.setQueryData<MeProfile>(queryKeys.me, profile);

      if (profile.role === "admin") {
        navigate("/admin", { replace: true });
      } else {
        navigate(safeNextPath(searchParams.get("next")), { replace: true });
      }
    } catch (err) {
      setAuthError(apiErrorMessage(err));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const identifierDescribedBy =
    [role === "student" ? hintId : null, errors.identifier ? identifierErrorId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div ref={root} className="login-page">
      <section className="login-sky" aria-label="MLCOE Sports Fest">
        <ShaderSkyCanvas disabled={disableSkyWebGL} />
        <div className="login-sky-mid">
          <h1 className="visually-hidden">Your team is waiting</h1>
          <Link
            className="login-sky-crest-link"
            to="/"
            aria-label="MLCOE Sports Fest - back to hero"
          >
            <img
              className="login-sky-crest"
              src="/mes-logo.webp"
              srcSet="/mes-logo-small.webp 256w, /mes-logo-medium.webp 384w, /mes-logo.webp 512w"
              sizes="(max-width: 900px) 100px, 150px"
              alt="Maharashtra Education Society emblem"
              width={512}
              height={527}
              decoding="async"
            />
          </Link>
          <img
            className="login-sky-sticker"
            src="/your-team-sticker.webp"
            srcSet="/your-team-sticker-small.webp 560w, /your-team-sticker.webp 1100w"
            sizes="(max-width: 900px) 90vw, 470px"
            alt="Your team is waiting"
            width={1100}
            height={550}
            decoding="async"
          />
        </div>
        <figure className="login-team-art" aria-hidden="true">
          <img
            src="/sports/team-lineup.webp"
            srcSet="/sports/team-lineup-small.webp 560w, /sports/team-lineup.webp 1200w"
            sizes="(max-width: 900px) 90vw, 470px"
            alt=""
            width={1200}
            height={800}
            loading="lazy"
            decoding="async"
          />
        </figure>
      </section>

      <section className="login-form-col">
        <div className="login-stack">
          <Link className="login-back" to="/">
            Back to fest <span aria-hidden="true">&uarr;</span>
          </Link>
          <div className="login-card">
            <div className="login-role-toggle" role="group" aria-label="Login type">
              <button
                type="button"
                aria-pressed={role === "student"}
                className="login-role-btn"
                disabled={isAuthenticating}
                onClick={() => pickRole("student")}
              >
                <GraduationCap size={16} aria-hidden="true" /> Student
              </button>
              <button
                type="button"
                aria-pressed={role === "admin"}
                className="login-role-btn"
                disabled={isAuthenticating}
                onClick={() => pickRole("admin")}
              >
                <ShieldCheck size={16} aria-hidden="true" /> Admin
              </button>
            </div>
            <p className="login-eyebrow">
              <span aria-hidden="true">&#10022;</span>{" "}
              {role === "admin" ? "Admin login" : "Student login"}
            </p>
            <h2>
              {role === "admin" ? (
                <>
                  Organisers&rsquo; <em>desk.</em>
                </>
              ) : (
                <>
                  Welcome back, <em>champion.</em>
                </>
              )}
            </h2>
            <form className="login-form" onSubmit={handleSubmit(onSubmit)} noValidate>
              <label className="field" htmlFor={identifierId}>
                <span className="lbl">{role === "admin" ? "Admin username" : "PRN Number"}</span>
                <input
                  id={identifierId}
                  className="input"
                  type="text"
                  placeholder={role === "admin" ? "fest.admin" : "Enter your PRN number"}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={errors.identifier ? true : undefined}
                  aria-describedby={identifierDescribedBy}
                  {...register("identifier")}
                />
                {role === "student" ? (
                  <span id={hintId} className="hint">
                    First time? Log in with your PRN and the common temporary password from the
                    organisers desk — you&rsquo;ll set your own right after.
                  </span>
                ) : null}
                {errors.identifier?.message ? (
                  <span id={identifierErrorId} role="alert" className="login-error">
                    {errors.identifier.message}
                  </span>
                ) : null}
              </label>

              <PasswordField
                variant="login"
                label="Password"
                placeholder="••••••••••"
                autoComplete="current-password"
                error={errors.password?.message}
                {...register("password")}
              />

              <div className="formrow-between">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    {...register("remember")}
                    style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
                  />
                  <span className="cb" aria-hidden="true">
                    {remember ? "✓" : ""}
                  </span>
                  Keep me signed in
                </label>
                <span className="login-forgot">
                  Forgot?{" "}
                  <span className="link-accent">
                    {role === "admin" ? "Ask a core organiser" : "Ask the organisers desk"}
                  </span>
                </span>
              </div>

              {authError ? (
                <p role="alert" className="login-error">
                  {authError}
                </p>
              ) : null}

              <button className="btn-p login-submit" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Logging in…" : "Log in"} <span aria-hidden="true">&rarr;</span>
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
