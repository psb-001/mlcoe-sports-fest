import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SPORT_FORMATS } from '../data/mock';
import { fixturesForSport, formatFixtureDate, loadFixtures, teamName } from '../data/fixtures';
import '../landing/landing.css';
import './SportPage.css';

gsap.registerPlugin(ScrollTrigger);

/* Public sport page data - mirrors the landing lineup in LandingPage.tsx.
   Keep name/tagline/detail/squad/color in sync with the landing cards. */
interface SportMeta {
  name: string; tagline: string; detail: string; squad: string; about: string;
  img: string; color: string; rot: number; rules: string[];
}
const SPORT_META: Record<string, SportMeta> = {
  football: { name: 'Football', tagline: 'The beautiful game', detail: '11-a-side', squad: 'Squad of 15', about: 'Full-pitch 11-a-side football - ninety minutes of pressing, passing moves and finishes in front of goal. Branch squads of fifteen battle through league rounds and knockouts to reach the final.', img: '/sports/football.webp', color: '#bfe0ff', rot: -3, rules: [
    '11 players per side on the field; squads carry 15 for the fest.',
    'Score by getting the ball into the opposition goal - most goals at full time wins.',
    'No deliberate handball. Fouls give free-kicks; serious fouls can mean a red card.',
    'Standard laws apply, including offside in the attacking half.',
    'Match duration, substitutions and tie-breakers are confirmed by the organisers before kickoff.',
  ] },
  cricket: { name: 'Cricket', tagline: 'Bat. Ball. Glory.', detail: '11-a-side', squad: 'Squad of 15', about: 'Limited-overs cricket where one side piles up runs while the other hunts wickets. With batting and bowling squads of fifteen, every over swings the momentum in this game of patience and power.', img: '/sports/cricket.webp', color: '#ffe49a', rot: 2, rules: [
    '11 players per side; squads carry 15 for the fest.',
    'Batting team scores runs, bowling team defends its wickets - most runs wins.',
    'Limited-overs format. Overs per match are confirmed by the organisers.',
    'Standard laws apply, including no-balls, wides and LBW decisions by the umpire.',
    'Teams must report in full kit at the toss time shared in the fixtures.',
  ] },
  volleyball: { name: 'Volleyball', tagline: 'Six up. All heart.', detail: '6-a-side', squad: 'Squad of 12', about: 'Six-a-side volleyball built on serve, set and spike. Every rally scores a point, rotations keep everyone involved, and matches are decided over the best of three sets.', img: '/sports/volleyball.webp', color: '#ffb59d', rot: -2, rules: [
    '6 players on court per team; squads carry 12 for the fest.',
    'Rally scoring - every rally earns a point. Sets are to 25 points (decider to 15).',
    'A team gets a maximum of three touches to send the ball over the net.',
    'Rotation is compulsory every time your team wins back the serve.',
    'Serve faults, net touches and centre-line faults follow standard volleyball rules.',
  ] },
  kabaddi: { name: 'Kabaddi', tagline: 'One breath. One raid.', detail: '7 on court', squad: 'Squad of 12', about: "India's own contact sport - one raider crosses into enemy territory chanting kabaddi in a single breath while seven defenders chain together to stop him. One touch, one escape, one point at a time.", img: '/sports/kabaddi.webp', color: '#ffc9d9', rot: 3, rules: [
    '7 players on court per team; squads carry 12 for the fest.',
    'The raider must chant "kabaddi kabaddi" in a single breath while crossing into the opposition half.',
    'Touch a defender and return to your half safely to score. Get caught and the defence scores.',
    'Defenders must form a chain by holding hands while tackling the raider.',
    'One empty raid in a row earns nothing - play passive and the umpire calls it.',
  ] },
  'kho-kho': { name: 'Kho-Kho', tagline: 'Chase. Dodge. Repeat.', detail: '9 on court', squad: 'Squad of 12', about: "Traditional Indian tag sport where nine chasers sit in a line relaying the call of 'kho' to set each other loose. Defenders dart in batches of three, dodging every tag until the turn ends.", img: '/sports/kho-kho.webp', color: '#b9efd2', rot: -3, rules: [
    '9 chasers on court per turn; squads carry 12 for the fest.',
    'Chasers sit in alternate directions and relay the next chaser with a "kho" and a tap.',
    'Defenders enter in batches of three and dodge to survive the turn.',
    'An active chaser may not cross the central lane except through a kho.',
    'Tagging all defenders ends the turn early - turns alternate between chasing and defending.',
  ] },
  badminton: { name: 'Badminton', tagline: 'Fast hands win it.', detail: 'Single · Double · Mixed', squad: 'Pairs for doubles', about: 'The fastest racket sport on earth - explosive smashes, deceptive drops and lightning net play across singles, doubles and mixed doubles. Every rally scores, and every point is fought for.', img: '/sports/badminton.webp', color: '#d9ccff', rot: 2, rules: [
    'Formats: singles, doubles and mixed doubles - bring your partner for the doubles events.',
    'Rally scoring to 21 points; matches are best of 3 games.',
    'Serve diagonally into the correct service box, shuttle below waist height at contact.',
    'A fault if the shuttle lands out, hits the net and drops, or is struck twice.',
    'Players change ends between games; the decider switches at 11 points.',
  ] },
  'table-tennis': { name: 'Table Tennis', tagline: 'Blink and miss it.', detail: 'Single · Double · Mixed', squad: 'Pairs for doubles', about: 'Blink-and-miss-it table tennis where spin, speed and reflexes decide rallies in seconds. Singles and doubles are played over quick-fire games to eleven points.', img: '/sports/table-tennis.webp', color: '#a8e6f5', rot: -2, rules: [
    'Formats: singles, doubles and mixed doubles - bring your partner for the doubles events.',
    'Games are to 11 points; matches are best of 5 games unless announced otherwise.',
    'Serve alternates every 2 points. In doubles, serve diagonally across the table.',
    'Let the ball bounce once on your side before hitting it - no volleying.',
    'White edges and corners are in. A ball touching the net cord on serve is a let and is re-served.',
  ] },
  chess: { name: 'Chess', tagline: 'Every move matters.', detail: 'Single entry', squad: 'One board, one brain', about: 'One board, one brain, sixty-four squares of pure strategy. Every move matters in this battle of wits, played under standard FIDE laws with a clock once the round begins.', img: '/sports/chess.webp', color: '#d8dbe8', rot: 3, rules: [
    'Single entry - one player, one board, one brain.',
    'Standard FIDE laws of chess apply, including touch-move.',
    'Clock format (rapid or classical) is confirmed by the organisers before round one.',
    'Win by checkmate or on time; draws follow standard stalemate and repetition rules.',
    'Arrive before your round starts - a late arrival can forfeit the game by organiser ruling.',
  ] },
};

export default function SportPage() {
  const { slug = '' } = useParams();
  const meta = SPORT_META[slug];
  const root = useRef<HTMLDivElement>(null);
  /* Full-screen intro animation plays per sport, then curtains away. */
  const [reduceMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [introGone, setIntroGone] = useState(reduceMotion);
  const [prevSlug, setPrevSlug] = useState(slug);
  if (slug !== prevSlug) {
    setPrevSlug(slug);
    if (!reduceMotion) setIntroGone(false);
  }
  const introTlRef = useRef<gsap.core.Timeline | null>(null);
  const [allFixtures] = useState(loadFixtures);

  useEffect(() => {
    if (!meta) return;
    const previousTitle = document.title;
    document.title = `${meta.name} - MLCOE Sports Fest`;
    return () => { document.title = previousTitle; };
  }, [meta]);

  useEffect(() => {
    if (!meta) return;
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const intro = gsap.timeline({ defaults: { ease: 'power3.out' }, onComplete: () => setIntroGone(true) });
        introTlRef.current = intro;
        intro.from('.sportpage-intro-img', { x: -120, rotation: -14, opacity: 0, scale: .7, duration: .55, ease: 'back.out(1.6)' })
          .from('.sportpage-intro-name span', { y: 90, opacity: 0, rotation: 8, stagger: .045, duration: .5, ease: 'back.out(2)' }, '-=.25')
          .from('.sportpage-intro-tag', { y: 16, opacity: 0, duration: .35 }, '-=.3')
          .to('.sportpage-intro-inner', { y: -30, opacity: 0, duration: .3, ease: 'power2.in' }, '+=.35')
          .to('.sportpage-intro', { yPercent: -100, duration: .65, ease: 'power4.inOut' }, '-=.1');
        const hero = gsap.timeline({ defaults: { ease: 'power3.out' }, delay: 1.15 });
        hero.from('.sportpage-topbar > *', { y: -16, opacity: 0, stagger: .08, duration: .5 })
          .from('.sportpage-stagger', { y: 34, opacity: 0, stagger: .09, duration: .7 }, '-=.2')
          .from('.sportpage-artwrap', { scale: .8, rotation: 6, opacity: 0, duration: .9, ease: 'back.out(1.5)' }, '-=.8');
        gsap.utils.toArray<HTMLElement>('.sportpage-section').forEach(section => {
          const heading = section.querySelector('.section-heading');
          const items = section.querySelectorAll('.reveal-item');
          const reveal = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 82%', once: true } });
          if (heading) reveal.from(heading, { y: 32, opacity: 0, duration: .7 });
          if (items.length) reveal.from(items, { y: 30, opacity: 0, stagger: .08, duration: .6 }, '-=.35');
        });
        const heroEl = root.current?.querySelector<HTMLElement>('.sportpage-hero');
        const img = root.current?.querySelector<HTMLElement>('.sportpage-img');
        if (heroEl && img) {
          const xTo = gsap.quickTo(img, 'x', { duration: .7, ease: 'power3.out' });
          const yTo = gsap.quickTo(img, 'y', { duration: .7, ease: 'power3.out' });
          const move = (e: PointerEvent) => {
            if (!window.matchMedia('(pointer: fine)').matches) return;
            const r = heroEl.getBoundingClientRect();
            xTo((((e.clientX - r.left) / r.width) - .5) * 26);
            yTo((((e.clientY - r.top) / r.height) - .5) * 18);
          };
          const reset = () => { xTo(0); yTo(0); };
          heroEl.addEventListener('pointermove', move);
          heroEl.addEventListener('pointerleave', reset);
          return () => { heroEl.removeEventListener('pointermove', move); heroEl.removeEventListener('pointerleave', reset); };
        }
      });
      return () => media.revert();
    }, root);
    ScrollTrigger.refresh();
    const fallback = window.setTimeout(() => setIntroGone(true), 3000);
    return () => { window.clearTimeout(fallback); ctx.revert(); };
  }, [meta]);

  if (!meta) return <Navigate to="/" replace />;

  const formats = SPORT_FORMATS.filter(f => f.sport === meta.name);
  const sportFixtures = fixturesForSport(allFixtures, meta.name);
  const liveFixtures = sportFixtures.filter((f) => f.status === 'live');
  const recentFixtures = sportFixtures.filter((f) => f.status === 'completed');
  const upcomingFixtures = sportFixtures.filter((f) => f.status === 'scheduled');
  const nextUp = upcomingFixtures[0];
  const categories = formats.length > 1
    ? formats.map((f) => f.label.replace(`${meta.name} · `, '')).join(' · ')
    : formats[0]?.kind === 'single' ? 'Individual entry' : 'Team event';
  const ticker = `${meta.name} ★ ${meta.tagline} ★ `.repeat(4);

  return (
    <div ref={root} className="sportpage">
      {/* Intro sequence: sport burst + athlete swing-in + name slam, then
          the curtain lifts to reveal the page. Click anywhere to skip. */}
      {!introGone && (
        <div className="sportpage-intro" style={{ '--sp-tint': meta.color } as React.CSSProperties}
          aria-hidden="true" onClick={() => introTlRef.current?.progress(1)}>
          <div className="sportpage-intro-burst" />
          <div className="sportpage-intro-inner">
            <img className="sportpage-intro-img" src={meta.img} alt="" />
            <p className="sportpage-intro-name">{meta.name.split('').map((ch, i) => <span key={i}>{ch === ' ' ? '\u00A0' : ch}</span>)}</p>
            <p className="sportpage-intro-tag">{meta.tagline}</p>
          </div>
          <p className="sportpage-intro-skip">Click to skip</p>
        </div>
      )}
      {/* ================= HERO ================= */}
      <section className="sportpage-hero" style={{ '--sp-tint': meta.color } as React.CSSProperties}>
        <div className="sportpage-burst" aria-hidden="true" />
        <div className="sportpage-topbar">
          <Link className="sportpage-back" to="/#sports"><span aria-hidden="true">&larr;</span> All sports</Link>
          <Link className="sportpage-login" to={`/login?next=${encodeURIComponent(`/app?sport=${meta.name}`)}`}>Log in <span aria-hidden="true">&#8599;</span></Link>
        </div>
        <div className="sportpage-hero-grid">
          <div className="sportpage-copy">
            <p className="sportpage-kicker sportpage-stagger"><span aria-hidden="true">&#10022;</span> MLCOE Sports Fest</p>
            <h1 className="sportpage-title sportpage-stagger">{meta.name}</h1>
            <p className="sportpage-tagline sportpage-stagger">{meta.tagline}</p>
            <ul className="sportpage-chips sportpage-stagger" aria-label={`${meta.name} format and squad`}>
              <li className="chip chip--format">{meta.detail}</li>
              <li className="chip">{meta.squad}</li>
              {formats.filter(f => f.label.replace(`${meta.name} · `, '').toLowerCase() !== meta.detail.toLowerCase()).map(f => <li key={f.code} className="chip">{f.label.replace(`${meta.name} · `, '')}</li>)}
            </ul>
            <div className="sportpage-hero-cta sportpage-stagger">
              <Link className="sportpage-btn sportpage-btn--primary" to={`/login?next=${encodeURIComponent(`/app?sport=${meta.name}`)}`}>Log in <span aria-hidden="true">&rarr;</span></Link>
              <a className="sportpage-btn sportpage-btn--ghost" href="#live">See live score <span aria-hidden="true">&darr;</span></a>
            </div>
            <p className="sportpage-hero-note sportpage-stagger">Login is only for students who want to participate, form a team, or create one - everything here is open to browse.</p>
          </div>
          <div className="sportpage-artwrap" aria-hidden="true">
            <span className="sportpage-ring sportpage-ring--outer" />
            <span className="sportpage-ring sportpage-ring--inner" />
            <img className="sportpage-img" src={meta.img} alt="" style={{ rotate: `${meta.rot}deg` }} />
            <span className="sportpage-star-badge">&#10022;</span>
          </div>
        </div>
        <div className="sportpage-marquee" aria-hidden="true">
          <div className="sportpage-marquee-track"><span>{ticker}</span><span>{ticker}</span></div>
        </div>
      </section>

      <main>
        {/* ================= ABOUT THE SPORT ================= */}
        <section id="about" className="sportpage-section" aria-labelledby="sportpage-about-title">
          <div className="section-wrap">
            <div className="sportpage-about-grid reveal-item">
              <div>
                <p className="section-kicker">About the sport / 01</p>
                <h2 id="sportpage-about-title">All about <em>{meta.name}.</em></h2>
                <p className="sportpage-about-copy">{meta.about}</p>
                <p className="sportpage-about-copy">Squads are formed branch-wise at MLCOE Sports Fest — captains pick their players, teams register through login, and the organisers draw the fixtures once entries close.</p>
              </div>
              <div className="sportpage-fact-grid">
                <div className="sportpage-fact"><span className="sportpage-fact-label">Format</span><strong>{meta.detail}</strong></div>
                <div className="sportpage-fact"><span className="sportpage-fact-label">Squad</span><strong>{meta.squad}</strong></div>
                <div className="sportpage-fact"><span className="sportpage-fact-label">Categories</span><strong>{categories}</strong></div>
                <div className="sportpage-fact"><span className="sportpage-fact-label">Entry</span><strong>Branch teams via login</strong></div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= LIVE SCORE ================= */}
        <section id="live" className="sportpage-section sportpage-section--tint" aria-labelledby="sportpage-live-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Live score / 02</p>
                <h2 id="sportpage-live-title">Happening <em>now.</em></h2>
              </div>
              <p>Live matches score here the moment they&rsquo;re played — refresh the page for the latest.</p>
            </div>
            {liveFixtures.length > 0 ? (
              <div className="sportpage-live-list">
                {liveFixtures.map((fx) => (
                  <article className="sportpage-live-card reveal-item" key={fx.id}>
                    <div className="sportpage-live-top">
                      <span className="sportpage-live-pill"><span className="sportpage-live-dot" aria-hidden="true" /> LIVE &middot; {fx.stage}</span>
                      <span className="sportpage-live-venue">{formatFixtureDate(fx.date)} &middot; {fx.venue || 'Venue TBC'}</span>
                    </div>
                    <div className="sportpage-live-score">
                      <span className="sportpage-live-team">{teamName(fx.teamAId)}</span>
                      <span className="sportpage-live-nums">{fx.scoreA || '—'}<em>–</em>{fx.scoreB || '—'}</span>
                      <span className="sportpage-live-team sportpage-live-team--right">{teamName(fx.teamBId)}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="sportpage-empty-state reveal-item">
                <p className="sportpage-empty-title">No live {meta.name} match right now</p>
                <p>{nextUp
                  ? <>Next up: <b>{teamName(nextUp.teamAId)} vs {teamName(nextUp.teamBId)}</b> &middot; {formatFixtureDate(nextUp.date)} &middot; {nextUp.venue || 'Venue TBC'}.</>
                  : 'Fixtures are drawn once teams register — check Upcoming matches below.'}</p>
              </div>
            )}
          </div>
        </section>

        {/* ================= RECENT MATCHES ================= */}
        <section id="recent" className="sportpage-section" aria-labelledby="sportpage-recent-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Recent matches / 03</p>
                <h2 id="sportpage-recent-title">Latest <em>results.</em></h2>
              </div>
              <p>Completed matches with final scores, newest first.</p>
            </div>
            {recentFixtures.length > 0 ? (
              <div className="sportpage-result-list">
                {recentFixtures.map((fx) => {
                  const a = Number(fx.scoreA); const b = Number(fx.scoreB);
                  const drawn = !fx.scoreA || !fx.scoreB || Number.isNaN(a) || Number.isNaN(b) || a === b;
                  const winner = drawn ? null : teamName(a > b ? fx.teamAId : fx.teamBId);
                  const loser = drawn ? null : teamName(a > b ? fx.teamBId : fx.teamAId);
                  return (
                    <article className="sportpage-result-row reveal-item" key={fx.id}>
                      <span className="sportpage-result-date">{formatFixtureDate(fx.date)}</span>
                      <p className="sportpage-result-teams">
                        {drawn ? <>{teamName(fx.teamAId)} <em>drew</em> {teamName(fx.teamBId)}</> : <><b>{winner}</b> <em>def.</em> {loser}</>}
                        <span className="sportpage-result-score">{fx.scoreA || '—'}–{fx.scoreB || '—'}</span>
                      </p>
                      <span className="sportpage-result-venue">{fx.venue || 'Venue TBC'}</span>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="sportpage-empty-state reveal-item">
                <p className="sportpage-empty-title">No completed matches yet</p>
                <p>Results land here as soon as {meta.name} matches are played.</p>
              </div>
            )}
          </div>
        </section>

        {/* ================= UPCOMING MATCHES ================= */}
        <section id="upcoming" className="sportpage-section sportpage-section--tint" aria-labelledby="sportpage-upcoming-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Upcoming matches / 04</p>
                <h2 id="sportpage-upcoming-title">Coming <em>up.</em></h2>
              </div>
              <p>Scheduled fixtures - dates and venues are confirmed by the organisers in Match Control.</p>
            </div>
            {upcomingFixtures.length > 0 ? (
              <div className="sportpage-upcoming-list">
                {upcomingFixtures.map((fx) => {
                  const fmt = SPORT_FORMATS.find((f) => f.code === fx.formatCode);
                  return (
                    <article className="sportpage-upcoming-row reveal-item" key={fx.id}>
                      <span className="pill pill-sport" style={{ background: fmt ? `var(${fmt.tintVar})` : 'var(--bone)' }}>{fx.stage.toUpperCase()}</span>
                      <p className="sportpage-upcoming-teams">{teamName(fx.teamAId)} <em>vs</em> {teamName(fx.teamBId)}</p>
                      <span className="sportpage-upcoming-meta">{formatFixtureDate(fx.date)} &middot; {fx.venue || 'Venue TBC'}</span>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="sportpage-empty-state reveal-item">
                <p className="sportpage-empty-title">Nothing scheduled yet</p>
                <p>Upcoming {meta.name} fixtures will appear here once organisers draw the match-ups.</p>
              </div>
            )}
          </div>
        </section>

        {/* ================= RULES ================= */}
        <section className="sportpage-section" aria-labelledby="sportpage-rules-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Rules of the game / 05</p>
                <h2 id="sportpage-rules-title">Know the <em>rules.</em></h2>
              </div>
              <p>The essentials for {meta.name} at MLCOE Sports Fest - full rulebook shared with captains at the managers&rsquo; meet.</p>
            </div>
            <div className="sportpage-rules-grid">
              {meta.rules.map((rule, i) => (
                <article className="sportpage-rule reveal-item" key={i}>
                  <span className="sportpage-rule-num" aria-hidden="true">0{i + 1}</span>
                  <p>{rule}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ================= CTA ================= */}
        <section className="cta-band sportpage-cta-band" aria-labelledby="sportpage-cta-title">
          <div className="section-wrap cta-inner">
            <div className="section-heading">
              <p className="section-kicker">Ready when you are</p>
              <h2 id="sportpage-cta-title">Your branch. Your team.<br /><em>Your trophy.</em></h2>
            </div>
            <Link to={`/login?next=${encodeURIComponent(`/app?sport=${meta.name}`)}`} className="sportpage-btn sportpage-btn--ghost reveal-item">Log in <span aria-hidden="true">&rarr;</span></Link>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span>MLCOE Sports Fest</span>
        <span>{meta.name} &middot; Fixtures, dates &amp; venue TBC</span>
        <Link to="/#sports">All sports &uarr;</Link>
      </footer>
    </div>
  );
}
