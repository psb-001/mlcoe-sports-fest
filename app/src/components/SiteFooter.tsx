import { Link } from "react-router-dom";
import "./SiteFooter.css";

/* Shared sign-off footer for the public pages (landing + sport pages).
   Structure (top to bottom): brand row, Explore/Access link groups,
   one wrapping Sports row, italic sign-off + micro-bar, then the giant
   bottom-cropped MLCOE SPORTS wordmark (Baseten-style poster close).
   The wordmark is an aria-hidden duplicate — the accessible brand name
   is the text beside the crest above it. */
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

const ATHLETES = [
  "/sports/football.webp",
  "/sports/cricket.webp",
  "/sports/volleyball.webp",
  "/sports/kabaddi.webp",
  "/sports/kho-kho.webp",
  "/sports/badminton.webp",
  "/sports/table-tennis.webp",
  "/sports/chess.webp",
];

export default function SiteFooter() {
  return (
    <footer id="site-footer" className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-top">
          <div className="site-footer-brand">
            <img src="/mes-logo.webp" alt="Maharashtra Education Society emblem" />
            <span>MLCOE <em>Sports Fest</em></span>
          </div>
          <nav className="site-footer-nav" aria-label="Footer">
            <div className="sf-group">
              <h3>Explore</h3>
              <Link to="/#sports">Sports</Link>
              <Link to="/#how">How it works</Link>
            </div>
            <div className="sf-group">
              <h3>Access</h3>
              <Link to="/login">Student login</Link>
              <Link to="/login?role=admin">Organiser login</Link>
            </div>
          </nav>
        </div>
        <nav className="sf-sports" aria-label="Sports">
          {SPORT_LINKS.map(([name, to]) => (
            <Link key={to} to={to}>{name}</Link>
          ))}
        </nav>
        <div className="sf-middle" aria-hidden="true">
          <div className="sf-athletes">
            {ATHLETES.map((src) => (
              <img key={src} src={src} alt="" loading="lazy" />
            ))}
          </div>
          <p className="sf-middle-line">See you on the <em>ground.</em></p>
        </div>
        <div className="sf-signoff">
          <a className="sf-top" href="#top">Back to top ↑</a>
        </div>
      </div>
      <div className="sf-wordmark-wrap" aria-hidden="true">
        <div className="sf-wordmark">MLCOE SPORTS</div>
      </div>
    </footer>
  );
}
