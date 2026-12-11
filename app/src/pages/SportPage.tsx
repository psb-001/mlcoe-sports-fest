import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SPORT_FORMATS, TEAMS, byId, fmtOf } from '../data/mock';
import { fixtureStatusLabel, fixturesForSport, formatFixtureDate, loadFixtures, teamName } from '../data/fixtures';
import '../landing/landing.css';
import './SportPage.css';

gsap.registerPlugin(ScrollTrigger);

/* Public sport page data — mirrors the landing lineup in LandingPage.tsx.
   Keep name/tagline/detail/squad/color in sync with the landing cards. */
interface SportMeta {
  name: string; tagline: string; detail: string; squad: string;
  img: string; color: string; rot: number; rules: string[];
}
const SPORT_META: Record<string, SportMeta> = {
  football: { name: 'Football', tagline: 'The beautiful game', detail: '11-a-side', squad: 'Squad of 15', img: '/sports/football.png', color: '#bfe0ff', rot: -3, rules: [
    '11 players per side on the field; squads carry 15 for the fest.',
    'Score by getting the ball into the opposition goal — most goals at full time wins.',
    'No deliberate handball. Fouls give free-kicks; serious fouls can mean a red card.',
    'Standard laws apply, including offside in the attacking half.',
    'Match duration, substitutions and tie-breakers are confirmed by the organisers before kickoff.',
  ] },
  cricket: { name: 'Cricket', tagline: 'Bat. Ball. Glory.', detail: '11-a-side', squad: 'Squad of 15', img: '/sports/cricket.png', color: '#ffe49a', rot: 2, rules: [
    '11 players per side; squads carry 15 for the fest.',
    'Batting team scores runs, bowling team defends its wickets — most runs wins.',
    'Limited-overs format. Overs per match are confirmed by the organisers.',
    'Standard laws apply, including no-balls, wides and LBW decisions by the umpire.',
    'Teams must report in full kit at the toss time shared in the fixtures.',
  ] },
  volleyball: { name: 'Volleyball', tagline: 'Six up. All heart.', detail: '6-a-side', squad: 'Squad of 12', img: '/sports/volleyball.png', color: '#ffb59d', rot: -2, rules: [
    '6 players on court per team; squads carry 12 for the fest.',
    'Rally scoring — every rally earns a point. Sets are to 25 points (decider to 15).',
    'A team gets a maximum of three touches to send the ball over the net.',
    'Rotation is compulsory every time your team wins back the serve.',
    'Serve faults, net touches and centre-line faults follow standard volleyball rules.',
  ] },
  kabaddi: { name: 'Kabaddi', tagline: 'One breath. One raid.', detail: '7 on court', squad: 'Squad of 12', img: '/sports/kabaddi.png', color: '#ffc9d9', rot: 3, rules: [
    '7 players on court per team; squads carry 12 for the fest.',
    'The raider must chant "kabaddi kabaddi" in a single breath while crossing into the opposition half.',
    'Touch a defender and return to your half safely to score. Get caught and the defence scores.',
    'Defenders must form a chain by holding hands while tackling the raider.',
    'One empty raid in a row earns nothing — play passive and the umpire calls it.',
  ] },
  'kho-kho': { name: 'Kho-Kho', tagline: 'Chase. Dodge. Repeat.', detail: '9 on court', squad: 'Squad of 12', img: '/sports/kho-kho.png', color: '#b9efd2', rot: -3, rules: [
    '9 chasers on court per turn; squads carry 12 for the fest.',
    'Chasers sit in alternate directions and relay the next chaser with a "kho" and a tap.',
    'Defenders enter in batches of three and dodge to survive the turn.',
    'An active chaser may not cross the central lane except through a kho.',
    'Tagging all defenders ends the turn early — turns alternate between chasing and defending.',
  ] },
  badminton: { name: 'Badminton', tagline: 'Fast hands win it.', detail: 'Single · Double · Mixed', squad: 'Pairs for doubles', img: '/sports/badminton.png', color: '#d9ccff', rot: 2, rules: [
    'Formats: singles, doubles and mixed doubles — bring your partner for the doubles events.',
    'Rally scoring to 21 points; matches are best of 3 games.',
    'Serve diagonally into the correct service box, shuttle below waist height at contact.',
    'A fault if the shuttle lands out, hits the net and drops, or is struck twice.',
    'Players change ends between games; the decider switches at 11 points.',
  ] },
  'table-tennis': { name: 'Table Tennis', tagline: 'Blink and miss it.', detail: 'Single · Double · Mixed', squad: 'Pairs for doubles', img: '/sports/table-tennis.png', color: '#a8e6f5', rot: -2, rules: [
    'Formats: singles, doubles and mixed doubles — bring your partner for the doubles events.',
    'Games are to 11 points; matches are best of 5 games unless announced otherwise.',
    'Serve alternates every 2 points. In doubles, serve diagonally across the table.',
    'Let the ball bounce once on your side before hitting it — no volleying.',
    'White edges and corners are in. A ball touching the net cord on serve is a let and is re-served.',
  ] },
  chess: { name: 'Chess', tagline: 'Every move matters.', detail: 'Single entry', squad: 'One board, one brain', img: '/sports/chess.png', color: '#d8dbe8', rot: 3, rules: [
    'Single entry — one player, one board, one brain.',
    'Standard FIDE laws of chess apply, including touch-move.',
    'Clock format (rapid or classical) is confirmed by the organisers before round one.',
    'Win by checkmate or on time; draws follow standard stalemate and repetition rules.',
    'Arrive before your round starts — a late arrival can forfeit the game by organiser ruling.',
  ] },
};

const STAGES = [
  { stage: 'Qualifiers', when: 'Day 01–02 · Date & venue TBC' },
  { stage: 'Semi-finals', when: 'Day 03 · Date & venue TBC' },
  { stage: 'The Final', when: 'Day 04 · Date & venue TBC' },
];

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
    document.title = `${meta.name} — MLCOE Sports Fest`;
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

  const teams = TEAMS.filter(t => fmtOf(t).sport === meta.name);
  const sportFixtures = fixturesForSport(allFixtures, meta.name);
  const formats = SPORT_FORMATS.filter(f => f.sport === meta.name);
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
              <a className="sportpage-btn sportpage-btn--ghost" href="#teams">See registered teams <span aria-hidden="true">&darr;</span></a>
            </div>
            <p className="sportpage-hero-note sportpage-stagger">Login is only for students who want to participate, form a team, or create one &mdash; everything here is open to browse.</p>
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
        {/* ================= REGISTERED TEAMS ================= */}
        <section id="teams" className="sportpage-section" aria-labelledby="sportpage-teams-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Registered teams / 01</p>
                <h2 id="sportpage-teams-title">On the <em>teamsheet.</em></h2>
              </div>
              <p className="sportpage-count"><strong>{teams.length}</strong> {teams.length === 1 ? 'team' : 'teams'} registered</p>
            </div>
            {teams.length > 0 ? (
              <div className="sportpage-team-grid">
                {teams.map((team, i) => {
                  const fmt = fmtOf(team);
                  const pct = Math.min(100, Math.round((team.memberIds.length / fmt.squadSize) * 100));
                  return (
                    <article className="sportpage-team-card reveal-item" key={team.id} style={{ '--tilt': `${i % 2 ? 1.2 : -1.2}deg` } as React.CSSProperties}>
                      <div className="sportpage-team-top">
                        <span className="sportpage-branch">{team.branch}</span>
                        <span className={`sportpage-status ${team.status === 'full' ? 'is-full' : ''}`}>{team.status === 'full' ? 'Squad full' : 'Forming'}</span>
                      </div>
                      <h3>{team.name}</h3>
                      <p className="sportpage-team-meta">{fmt.label.replace(`${meta.name} · `, '')} &middot; Captain: {byId(team.captainId).name}</p>
                      <div className="sportpage-progress" role="img" aria-label={`${team.memberIds.length} of ${fmt.squadSize} squad places filled`}>
                        <span style={{ width: `${pct}%` }} />
                      </div>
                      <p className="sportpage-team-count">{team.memberIds.length} / {fmt.squadSize} players {team.status === 'full' ? '· locked in' : '· spots open'}</p>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="sportpage-empty reveal-item">
                <p className="sportpage-empty-title">No {meta.name} teams registered yet</p>
                <p>Be the first captain to form one &mdash; log in, tap Create team, and your squad goes straight onto this teamsheet.</p>
                <Link className="sportpage-btn sportpage-btn--primary" to={`/login?next=${encodeURIComponent(`/app/create?sport=${meta.name}`)}`}>Log in to create a team <span aria-hidden="true">&rarr;</span></Link>
              </div>
            )}
          </div>
        </section>

        {/* ================= FIXTURES ================= */}
        <section className="sportpage-section sportpage-section--tint" aria-labelledby="sportpage-fixtures-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Fixtures / 02</p>
                <h2 id="sportpage-fixtures-title">Road to the <em>final.</em></h2>
              </div>
              <p>{sportFixtures.length > 0
                ? 'Fixtures are drawn by the organisers — dates, venues and scores update here as matches are played.'
                : 'Dates & venue drop here once announced — the match-ups line up as soon as teams register.'}</p>
            </div>
            {sportFixtures.length > 0 && (
              <div className="sportpage-match-grid">
                {sportFixtures.map((fx, i) => (
                  <article className="sportpage-match reveal-item" key={fx.id}>
                    <p className="sportpage-match-tag">{fx.stage} &middot; Match 0{i + 1} &middot; {fixtureStatusLabel(fx.status)}</p>
                    <p className="sportpage-match-teams">{teamName(fx.teamAId)} <em>vs</em> {teamName(fx.teamBId)}</p>
                    <p className="sportpage-match-meta">
                      {formatFixtureDate(fx.date)} &middot; {fx.venue || 'Venue TBC'}
                      {fx.scoreA || fx.scoreB ? <> &middot; <b>{fx.scoreA || '—'} – {fx.scoreB || '—'}</b></> : null}
                    </p>
                  </article>
                ))}
              </div>
            )}
            <ol className="sportpage-stages">
              {STAGES.map(({ stage, when }, i) => (
                <li className="sportpage-stage reveal-item" key={stage}>
                  <span className="sportpage-stage-num">0{i + 1}</span>
                  <strong>{stage}</strong>
                  <span className="sportpage-stage-when">{when}</span>
                </li>
              ))}
            </ol>
            {sportFixtures.length === 0 && (
              <p className="sportpage-fixture-note reveal-item">No fixtures yet &mdash; match-ups are drawn once teams register for {meta.name}.</p>
            )}
          </div>
        </section>

        {/* ================= RULES ================= */}
        <section className="sportpage-section" aria-labelledby="sportpage-rules-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Rules of the game / 03</p>
                <h2 id="sportpage-rules-title">Know the <em>rules.</em></h2>
              </div>
              <p>The essentials for {meta.name} at MLCOE Sports Fest &mdash; full rulebook shared with captains at the managers&rsquo; meet.</p>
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
