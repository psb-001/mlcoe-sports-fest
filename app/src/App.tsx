import {
  Component,
  Suspense,
  lazy,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import LandingPage from "./landing/LandingPage";
import { SmoothScrollProvider } from "./lib/SmoothScrollProvider";
import { VolunteerTransitionOverlay } from "./components/VolunteerTransition";

/* Lazy guards & Convex provider: keeps `better-auth`, `convex`, `app.css`,
   and `Dashboard.css` completely out of the public `/` landing bundle. */
const FixturesProvider = lazy(() =>
  import("./auth/convexAuth").then((m) => ({ default: m.FixturesProvider })),
);
const StudentGuard = lazy(() =>
  import("./auth/session").then((m) => ({ default: m.StudentGuard })),
);
const AdminGuard = lazy(() =>
  import("./auth/session").then((m) => ({ default: m.AdminGuard })),
);

/* Granular route-level code splitting: only LandingPage stays eager for
   instant FCP/LCP on `/`; every secondary page loads on demand. */
const SportPage = lazy(() => import("./pages/SportPage"));
const Gallery = lazy(() => import("./pages/Gallery"));
const Volunteers = lazy(() => import("./pages/Volunteers"));
const StudioPage = lazy(() => import("./pages/Studio"));
const Login = lazy(() => import("./pages/Login"));

const AppShell = lazy(() => import("./pages/student/AppShell"));
const FeedPage = lazy(() => import("./pages/student/FeedPage"));
const CreateTeamPage = lazy(() => import("./pages/student/CreateTeamPage"));
const TeamDetailPage = lazy(() => import("./pages/student/TeamDetailPage"));
const ProfilePage = lazy(() => import("./pages/student/ProfilePage"));

const AdminPage = lazy(() => import("./pages/admin/AdminPage"));
const AdminTeamPage = lazy(() => import("./pages/admin/AdminTeamPage"));

const BadRequestPage = lazy(() =>
  import("./pages/ErrorPages").then((m) => ({ default: m.BadRequestPage })),
);
const UnauthorizedPage = lazy(() =>
  import("./pages/ErrorPages").then((m) => ({ default: m.UnauthorizedPage })),
);
const ForbiddenPage = lazy(() =>
  import("./pages/ErrorPages").then((m) => ({ default: m.ForbiddenPage })),
);
const ServerErrorPage = lazy(() =>
  import("./pages/ErrorPages").then((m) => ({ default: m.ServerErrorPage })),
);
const NotFoundPage = lazy(() =>
  import("./pages/ErrorPages").then((m) => ({ default: m.NotFoundPage })),
);

function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: "100svh",
        display: "grid",
        placeItems: "center",
        padding: "24px 16px",
        background: "var(--bone)",
        color: "var(--ink)",
        fontFamily: "var(--font-display)",
        fontWeight: 800,
        fontSize: "18px",
        letterSpacing: "-0.01em",
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "10px",
          padding: "10px 20px",
          background: "var(--paper)",
          border: "2px solid var(--ink)",
          borderRadius: "999px",
          boxShadow: "4px 4px 0 var(--ink)",
        }}
      >
        <span style={{ color: "var(--flame)" }} aria-hidden="true">
          ✦
        </span>
        Loading…
      </span>
    </div>
  );
}

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Lightweight root error boundary that keeps `ErrorPages.tsx` (and its
 * dashboard CSS / auth dependencies) lazy until an error actually occurs,
 * resetting cleanly whenever the route pathname changes.
 */
class LazyRouteErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("App rendered with an error:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      // oxlint-disable-next-line react/no-did-update-set-state -- Standard ErrorBoundary reset on route change
      this.setState({ error: null });
    }
  }

  private resetError = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <Suspense
          fallback={
            <main
              role="alert"
              style={{
                minHeight: "100svh",
                display: "grid",
                placeItems: "center",
                padding: "24px 16px",
                background: "var(--bone)",
                color: "var(--ink)",
                fontFamily: "var(--font-body)",
              }}
            >
              <div
                style={{
                  maxWidth: 460,
                  width: "100%",
                  padding: 28,
                  background: "var(--paper)",
                  border: "2px solid var(--ink)",
                  borderRadius: 18,
                  boxShadow: "6px 6px 0 var(--ink)",
                }}
              >
                <h1
                  style={{
                    fontFamily: "var(--font-display)",
                    margin: "0 0 8px",
                    fontSize: 28,
                  }}
                >
                  Something broke on our side
                </h1>
                <p style={{ margin: "0 0 18px", color: "var(--muted)" }}>
                  The page crashed while loading. Reloading usually fixes it —
                  your data is safe on the server.
                </p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  style={{
                    height: 44,
                    padding: "0 20px",
                    borderRadius: 999,
                    border: 0,
                    background: "var(--ink)",
                    color: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Reload page
                </button>
              </div>
            </main>
          }
        >
          <ServerErrorPage
            message="The page crashed while loading. Reloading usually fixes it — your data is safe on the server."
            onNavigateHome={this.resetError}
          />
        </Suspense>
      );
    }
    return this.props.children;
  }
}

function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <LazyRouteErrorBoundary resetKey={location.pathname}>
      {children}
    </LazyRouteErrorBoundary>
  );
}

export default function App() {
  return (
    <RouteErrorBoundary>
      <SmoothScrollProvider>
        <VolunteerTransitionOverlay />
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route
              path="/sport/:slug"
              element={
                <FixturesProvider>
                  <SportPage />
                </FixturesProvider>
              }
            />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/volunteers" element={<Volunteers />} />
            <Route path="/studio/*" element={<StudioPage />} />
            <Route path="/login" element={<Login />} />
            <Route
              path="/app"
              element={
                <StudentGuard>
                  <AppShell />
                </StudentGuard>
              }
            >
              <Route index element={<FeedPage />} />
              <Route path="create" element={<CreateTeamPage />} />
              <Route path="team/:id" element={<TeamDetailPage />} />
              <Route path="profile" element={<ProfilePage />} />
            </Route>
            <Route
              path="/admin/team/:id"
              element={
                <AdminGuard>
                  <FixturesProvider>
                    <AdminTeamPage />
                  </FixturesProvider>
                </AdminGuard>
              }
            />
            <Route
              path="/admin"
              element={
                <AdminGuard>
                  <FixturesProvider>
                    <AdminPage />
                  </FixturesProvider>
                </AdminGuard>
              }
            />
            <Route path="/400" element={<BadRequestPage />} />
            <Route path="/401" element={<UnauthorizedPage />} />
            <Route path="/403" element={<ForbiddenPage />} />
            <Route path="/500" element={<ServerErrorPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </SmoothScrollProvider>
    </RouteErrorBoundary>
  );
}
