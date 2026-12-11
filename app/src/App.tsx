import { useEffect } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import LandingPage from "./landing/LandingPage";
import Login from "./pages/Login";
import { AppShell, FeedPage, CreateTeamPage, TeamDetailPage, ProfilePage } from "./pages/StudentPages";
import AdminPage from "./pages/Admin";
import SportPage from "./pages/SportPage";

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
    return () => {
      window.clearTimeout(t);
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
    };
  }, [location.pathname]);
}

/** SPA navigation keeps the old scroll position (e.g. landing sports grid
 *  -> sport page would land mid-page). Reset to top on pathname change;
 *  same-page hash links (#sports / #how) are unaffected. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }); }, [pathname]);
  return null;
}

export default function App() {
  useSmoothScroll();
  return (<>
    <ScrollToTop />
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/sport/:slug" element={<SportPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/app" element={<AppShell />}>
        <Route index element={<FeedPage />} />
        <Route path="create" element={<CreateTeamPage />} />
        <Route path="team/:id" element={<TeamDetailPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </>);
}
