import { Suspense, lazy, useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import LandingPage from "./landing/LandingPage";
import { VolunteerTransitionOverlay } from "./components/VolunteerTransition";
import Login from "./pages/Login";
import {
  AppErrorBoundary,
  BadRequestPage,
  ForbiddenPage,
  NotFoundPage,
  ServerErrorPage,
  UnauthorizedPage,
} from "./pages/ErrorPages";
import { AdminGuard, StudentGuard } from "./auth/session";
/* Route-level code splitting: landing + login stay in the first paint,
   the student app / admin portal / sport pages load on navigation. */
const AppShell = lazy(() => import("./pages/StudentPages").then((m) => ({ default: m.AppShell })));
const FeedPage = lazy(() => import("./pages/StudentPages").then((m) => ({ default: m.FeedPage })));
const CreateTeamPage = lazy(() => import("./pages/StudentPages").then((m) => ({ default: m.CreateTeamPage })));
const TeamDetailPage = lazy(() => import("./pages/StudentPages").then((m) => ({ default: m.TeamDetailPage })));
const ProfilePage = lazy(() => import("./pages/StudentPages").then((m) => ({ default: m.ProfilePage })));
const AdminPage = lazy(() => import("./pages/Admin"));
const AdminTeamPage = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminTeamPage })));
const SportPage = lazy(() => import("./pages/SportPage"));
const Gallery = lazy(() => import("./pages/Gallery"));
const Volunteers = lazy(() => import("./pages/Volunteers"));
/* Sanity dashboard (embedded Studio) — lazy so its weight only loads
   when an editor opens /studio; sign-in is handled by Sanity itself. */
const StudioPage = lazy(() => import("./pages/Studio"));

gsap.registerPlugin(ScrollTrigger);

/**
 * Lenis smooth scroll synced to GSAP's ticker (official pattern from the
 * Lenis README). Re-created per route so app pages stay calm/native while
 * the landing gets the buttery scroll + ScrollTrigger reveals.
 * Lenis honours prefers-reduced-motion by default.
 */
function useSmoothScroll() {
  const location = useLocation();
  useEffect(() => {
    const lenis = new Lenis({ anchors: true });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    const t = window.setTimeout(() => ScrollTrigger.refresh(), 350);
    /* Cross-route hash targets (e.g. /sport/x -> /#sports): Lenis anchors
       only handle same-page hashes, and the target mounts with the new
       route after this effect runs, so retry briefly until it exists. */
    let raf2 = 0;
    let retry: number | undefined;
    if (location.hash) {
      const targetId = decodeURIComponent(location.hash.slice(1));
      const go = (attempt: number) => {
        const el = document.getElementById(targetId);
        if (el) {
          lenis.scrollTo(el, { immediate: true });
          return;
        }
        if (attempt < 20) retry = window.setTimeout(() => go(attempt + 1), 50);
      };
      raf2 = requestAnimationFrame(() => go(0));
    }
    return () => {
      window.clearTimeout(t);
      if (retry) window.clearTimeout(retry);
      cancelAnimationFrame(raf2);
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
    };
  }, [location.pathname, location.hash]);
}

/** SPA navigation keeps the old scroll position (e.g. landing sports grid
 *  -> sport page would land mid-page). Reset to top on pathname change;
 *  same-page hash links (#sports) are unaffected. */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname, hash]);
  return null;
}

export default function App() {
  useSmoothScroll();
  return (<>
    <ScrollToTop />
    <VolunteerTransitionOverlay />
    <AppErrorBoundary>
    <Suspense fallback={<div style={{ minHeight: "100svh", display: "grid", placeItems: "center", fontFamily: "var(--font-display)", fontWeight: 800 }} role="status">Loading…</div>}>
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/sport/:slug" element={<SportPage />} />
      <Route path="/gallery" element={<Gallery />} />
      <Route path="/volunteers" element={<Volunteers />} />
      <Route path="/studio/*" element={<StudioPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/app" element={<StudentGuard><AppShell /></StudentGuard>}>
        <Route index element={<FeedPage />} />
        <Route path="create" element={<CreateTeamPage />} />
        <Route path="team/:id" element={<TeamDetailPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>
      <Route path="/admin/team/:id" element={<AdminGuard><AdminTeamPage /></AdminGuard>} />
      <Route path="/admin" element={<AdminGuard><AdminPage /></AdminGuard>} />
      <Route path="/400" element={<BadRequestPage />} />
      <Route path="/401" element={<UnauthorizedPage />} />
      <Route path="/403" element={<ForbiddenPage />} />
      <Route path="/500" element={<ServerErrorPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
    </AppErrorBoundary>
  </>);
}
