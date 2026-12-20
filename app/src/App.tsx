import {
  Component,
  Suspense,
  lazy,
  useEffect,
  useRef,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Route, Routes, useLocation } from "react-router-dom";

/* Lazy editorial shell + routes: keeps `LandingPage`, `gsap`, `lenis`, and
   `VolunteerTransitionOverlay` completely out of the initial entry bundle so
   students opening `/login` or `/app` from WhatsApp never download motion or
   landing chunks. */
const loadLandingPage = () => import("./landing/LandingPage");
const loadSportPage = () => import("./pages/SportPage");
const loadGallery = () => import("./pages/Gallery");
const loadVolunteers = () => import("./pages/Volunteers");

const LandingPage = lazy(loadLandingPage);
const SmoothScrollProvider = lazy(() =>
  import("./lib/SmoothScrollProvider").then((m) => ({
    default: m.SmoothScrollProvider,
  })),
);
const VolunteerTransitionOverlay = lazy(() =>
  import("./components/VolunteerTransition").then((m) => ({
    default: m.VolunteerTransitionOverlay,
  })),
);

/* Lazy guards & split Convex providers:
   - `PublicFixturesProvider` is unauthenticated (zero auth calls) for `/sport/:slug`.
   - `FixturesProvider` is authenticated strictly for `/admin` & `/admin/team/:id`. */
const PublicFixturesProvider = lazy(() =>
  import("./auth/convexAuth").then((m) => ({
    default: m.PublicFixturesProvider,
  })),
);
const FixturesProvider = lazy(() =>
  import("./auth/convexAuth").then((m) => ({ default: m.FixturesProvider })),
);
const StudentGuard = lazy(() =>
  import("./auth/session").then((m) => ({ default: m.StudentGuard })),
);
const AdminGuard = lazy(() =>
  import("./auth/session").then((m) => ({ default: m.AdminGuard })),
);

const SportPage = lazy(loadSportPage);
const Gallery = lazy(loadGallery);
const Volunteers = lazy(loadVolunteers);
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

function isEditorialPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname.startsWith("/sport/") ||
    pathname === "/gallery" ||
    pathname === "/volunteers"
  );
}

function isChunkLoadError(error: Error): boolean {
  const combined = `${error.name} ${error.message}`.toLowerCase();
  return (
    error.name === "ChunkLoadError" ||
    combined.includes("chunkloaderror") ||
    combined.includes("failed to fetch dynamically imported module") ||
    combined.includes("importing a module script failed") ||
    combined.includes("error loading dynamically imported module") ||
    combined.includes("loading chunk")
  );
}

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
 * Zero-dependency root error boundary.
 * Never lazy-loads another chunk inside its fallback so offline/chunk-load
 * failures can never cascade into a blank white screen.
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

  render() {
    if (this.state.error) {
      const chunkError = isChunkLoadError(this.state.error);
      return (
        <main
          role="alert"
          style={{
            minHeight: "100svh",
            display: "grid",
            placeItems: "center",
            padding: "24px 16px",
            background: "var(--bone, #f7f4ec)",
            color: "var(--ink, #141311)",
            fontFamily: "var(--font-body, system-ui, sans-serif)",
          }}
        >
          <div
            style={{
              maxWidth: 480,
              width: "100%",
              padding: 28,
              background: "var(--paper, #ffffff)",
              border: "2px solid var(--ink, #141311)",
              borderRadius: 18,
              boxShadow: "6px 6px 0 var(--ink, #141311)",
            }}
          >
            <p
              style={{
                margin: "0 0 6px",
                fontFamily: "var(--font-display, system-ui, sans-serif)",
                fontWeight: 800,
                fontSize: 13,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "var(--flame, #ff5526)",
              }}
            >
              ✦ MLCOE Sports Fest
            </p>
            <h1
              style={{
                fontFamily: "var(--font-display, system-ui, sans-serif)",
                fontWeight: 800,
                margin: "0 0 10px",
                fontSize: 28,
                lineHeight: 1.15,
              }}
            >
              {chunkError
                ? "Couldn't load this page"
                : "Something broke on our side"}
            </h1>
            <p
              style={{
                margin: "0 0 20px",
                color: "var(--muted, #5c574f)",
                lineHeight: 1.55,
              }}
            >
              {chunkError
                ? "Your connection blipped or the site was just updated while loading this page. Reload to fetch the latest version — your data is safe."
                : "The page crashed while loading. Reloading usually fixes it — your data is safe on the server."}
            </p>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                alignItems: "center",
              }}
            >
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  height: 44,
                  padding: "0 20px",
                  borderRadius: 999,
                  border: "2px solid var(--ink, #141311)",
                  background: "var(--ink, #141311)",
                  color: "#ffffff",
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: "pointer",
                }}
              >
                Reload page
              </button>
              <a
                href="/"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  height: 44,
                  padding: "0 20px",
                  borderRadius: 999,
                  border: "2px solid var(--ink, #141311)",
                  background: "transparent",
                  color: "var(--ink, #141311)",
                  fontWeight: 700,
                  fontSize: 15,
                  textDecoration: "none",
                }}
              >
                Go home
              </a>
            </div>
          </div>
        </main>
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

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/sport/:slug"
        element={
          <PublicFixturesProvider>
            <SportPage />
          </PublicFixturesProvider>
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
  );
}

function AppShellRouter() {
  const location = useLocation();
  const editorial = isEditorialPath(location.pathname);
  const prevPortalPathRef = useRef<string>(location.pathname);

  /* Kick off matching editorial route chunk in parallel with SmoothScrollProvider
     so public landing/sport/gallery/volunteer pages never hit a 2-step waterfall. */
  useEffect(() => {
    if (!editorial) return;
    if (location.pathname === "/") {
      void loadLandingPage().catch(() => {});
    } else if (location.pathname.startsWith("/sport/")) {
      void loadSportPage().catch(() => {});
    } else if (location.pathname === "/gallery") {
      void loadGallery().catch(() => {});
    } else if (location.pathname === "/volunteers") {
      void loadVolunteers().catch(() => {});
    }
  }, [editorial, location.pathname]);

  /* Reset window scroll on portal route navigation where Lenis is not mounted. */
  useEffect(() => {
    const prev = prevPortalPathRef.current;
    prevPortalPathRef.current = location.pathname;
    if (!editorial && prev !== location.pathname) {
      try {
        window.scrollTo({ top: 0, behavior: "instant" });
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }, [editorial, location.pathname]);

  if (!editorial) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <AppRoutes />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteFallback />}>
      <SmoothScrollProvider>
        <Suspense fallback={null}>
          <VolunteerTransitionOverlay />
        </Suspense>
        <Suspense fallback={<RouteFallback />}>
          <AppRoutes />
        </Suspense>
      </SmoothScrollProvider>
    </Suspense>
  );
}

export default function App() {
  return (
    <RouteErrorBoundary>
      <AppShellRouter />
    </RouteErrorBoundary>
  );
}
