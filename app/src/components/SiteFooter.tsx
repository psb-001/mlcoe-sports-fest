import { Link } from "react-router-dom";
import { Globe } from "lucide-react";
import { VolunteerLink } from "./VolunteerTransition";
import "./SiteFooter.css";

/* Shared sign-off footer for the public pages (landing + sport pages).
   Structure (top to bottom): brand row, Explore/Access link groups,
   one wrapping Sports row, italic sign-off + micro-bar, then the giant
   bottom-cropped MLCOE SPORTS wordmark (Baseten-style poster close).
   The wordmark is an aria-hidden decorative duplicate. */
const SPORT_LINKS: Array<[string, string]> = [
  ["Football", "/sport/football"],
  ["Cricket", "/sport/cricket"],
  ["Volleyball", "/sport/volleyball"],
  ["Kabaddi", "/sport/kabaddi"],
  ["Kho-Kho", "/sport/kho-kho"],
  ["Badminton", "/sport/badminton"],
  ["Table Tennis", "/sport/table-tennis"],
  ["Chess", "/sport/chess"],
];

export default function SiteFooter() {
  return (
    <footer id="site-footer" className="site-footer">
      <Link className="sf-crest-corner" to="/#top" aria-label="Go to home"><img src="/mes-logo-medium.webp" srcSet="/mes-logo-small.webp 256w, /mes-logo-medium.webp 384w, /mes-logo.webp 512w" sizes="101px" width={512} height={527} loading="lazy" decoding="async" alt="Maharashtra Education Society emblem" /></Link>
      <div className="site-footer-inner">
        <div className="sf-links-layout">
          <nav className="sf-sports" aria-label="Sports">
            <h3>Sports</h3>
            <div className="sf-sports-links">
              {SPORT_LINKS.map(([name, to]) => <Link key={to} to={to}>{name}</Link>)}
            </div>
          </nav>
          <nav className="site-footer-nav" aria-label="Footer">
            <div className="sf-group">
              <h3>Explore</h3>
              <Link to="/#sports">Sports</Link>
              <Link to="/gallery">Gallery</Link>
              <VolunteerLink>Volunteers</VolunteerLink>
              <Link to="/#top">Back to top</Link>
            </div>
            <div className="sf-group">
              <h3>Access</h3>
              <Link to="/login">Student login</Link>
              <Link to="/login?role=admin">Organiser login</Link>
            </div>
          </nav>
          <div className="sf-social-block">
            <h3>Connect</h3>
            <div className="sf-socials">
              <span className="sf-social-badge" role="img" aria-label="Instagram (coming soon)" aria-disabled="true" title="Instagram — coming soon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>
              </span>
              <span className="sf-social-badge" role="img" aria-label="Facebook (coming soon)" aria-disabled="true" title="Facebook — coming soon">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-8h2.8l.4-3h-3.2V8.1c0-.9.3-1.6 1.6-1.6H17V3.8c-.4-.1-1.3-.2-2.4-.2-2.4 0-4.1 1.5-4.1 4.2V10H8v3h2.5v8h3Z" /></svg>
              </span>
              <span className="sf-social-badge" role="img" aria-label="YouTube (coming soon)" aria-disabled="true" title="YouTube — coming soon">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.3 7.1a2.7 2.7 0 0 0-1.9-1.9C17.7 4.8 12 4.8 12 4.8s-5.7 0-7.4.4a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2.3 12c0 1.6.1 3.3.4 4.9a2.7 2.7 0 0 0 1.9 1.9c1.7.4 7.4.4 7.4.4s5.7 0 7.4-.4a2.7 2.7 0 0 0 1.9-1.9c.3-1.6.4-3.3.4-4.9s-.1-3.3-.4-4.9ZM10 15.3V8.7l5.7 3.3-5.7 3.3Z" /></svg>
              </span>
              <a href="https://mlcoe.mespune.in" target="_blank" rel="noreferrer" aria-label="College website"><Globe aria-hidden="true" /></a>
            </div>
          </div>
        </div>
        <div className="sf-middle" aria-hidden="true">
          <img
            className="sf-emblem"
            src="/champions-emblem.webp"
            srcSet="/champions-emblem-small.webp 560w, /champions-emblem.webp 1100w"
            sizes="(max-width: 720px) 90vw, 480px"
            width={1100}
            height={770}
            alt=""
            loading="lazy"
            decoding="async"
          />
          <p className="sf-middle-line">See you on the <em>ground.</em></p>
        </div>
      </div>
      <div className="sf-wordmark-wrap" aria-hidden="true">
        <div className="sf-wordmark">MLCOE SPORTS</div>
      </div>
    </footer>
  );
}
