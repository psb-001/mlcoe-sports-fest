import {
  Component,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../../convex/_generated/api';
import { useConvexConfigured } from '../auth/convexAuth';
import { gsap, ScrollTrigger, prefersReducedMotion, bindCachedPointerTilt } from '../lib/motion';
import { useLenis } from '../lib/SmoothScrollProvider';
import { SPORT_FORMATS, SPORT_META, formatFixtureDate, type SportMeta } from '../data/sports';
import SiteFooter from '../components/SiteFooter';
import '../landing/landing.css';
import './SportPage.css';

type PublicFixture = FunctionReturnType<typeof api.fixtures.listPublicBySport>[number];

function shouldSkipIntro(): boolean {
  if (prefersReducedMotion()) return true;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(max-width: 800px), (pointer: coarse)').matches;
}

interface FixturesBoundaryProps {
  resetKey: string;
  sportName: string;
  children: ReactNode;
}

interface FixturesBoundaryState {
  hasError: boolean;
}

class FixturesErrorBoundary extends Component<FixturesBoundaryProps, FixturesBoundaryState> {
  state: FixturesBoundaryState = { hasError: false };

  static getDerivedStateFromError(): FixturesBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Live fixtures panel error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: FixturesBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      // oxlint-disable-next-line react/no-did-update-set-state -- Standard ErrorBoundary reset on route slug change
      this.setState({ hasError: false });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          id="live"
          className="sportpage-section sportpage-section--tint"
          aria-labelledby="sportpage-live-title"
        >
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Live score / 02</p>
                <h2 id="sportpage-live-title">
                  Happening <em>now.</em>
                </h2>
              </div>
              <p>Live scoreboard connection interrupted.</p>
            </div>
            <div className="sportpage-empty-state" role="alert">
              <p className="sportpage-empty-title">Live scores are temporarily unavailable</p>
              <p>
                We couldn&rsquo;t connect to the {this.props.sportName} live scoreboard right now.
                Match rules and sport details below remain available.
              </p>
              <div style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="sportpage-btn sportpage-btn--primary"
                  onClick={this.handleRetry}
                >
                  Retry live scores
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

function SportFixturesConnected({ meta }: { meta: SportMeta }) {
  const fixturesData = useQuery(api.fixtures.listPublicBySport, { sport: meta.name });
  return <SportFixturesSections meta={meta} fixturesData={fixturesData} />;
}

function SportFixturesSections({
  meta,
  fixturesData,
}: {
  meta: SportMeta;
  fixturesData: PublicFixture[] | undefined;
}) {
  const lenis = useLenis();
  const isConnecting = fixturesData === undefined;
  const [slowSlug, setSlowSlug] = useState<string | null>(null);
  const slowConnect = isConnecting && slowSlug === meta.slug;

  useEffect(() => {
    if (!isConnecting) return;
    const timer = window.setTimeout(() => setSlowSlug(meta.slug), 8000);
    return () => window.clearTimeout(timer);
  }, [isConnecting, meta.slug]);

  const sportFixtures = fixturesData ?? [];
  const liveFixtures = sportFixtures.filter((f) => f.status === 'live');
  const recentFixtures = sportFixtures.filter((f) => f.status === 'completed');
  const upcomingFixtures = sportFixtures.filter((f) => f.status === 'scheduled');
  const nextUp = upcomingFixtures[0];

  /* Refresh ScrollTrigger whenever Convex fixtures load or change counts so
     below-fold sections (Recent / Upcoming / Rules) never stay stuck invisible. */
  const fixtureLayoutKey = fixturesData
    ? `${liveFixtures.length}-${recentFixtures.length}-${upcomingFixtures.length}`
    : 'loading';

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.refresh();
      lenis?.resize();
    });
    return () => cancelAnimationFrame(raf);
  }, [fixtureLayoutKey, lenis]);

  return (
    <>
      {/* ================= LIVE SCORE ================= */}
      <section id="live" className="sportpage-section sportpage-section--tint" aria-labelledby="sportpage-live-title">
        <div className="section-wrap">
          <div className="section-heading">
            <div>
              <p className="section-kicker">Live score / 02</p>
              <h2 id="sportpage-live-title">Happening <em>now.</em></h2>
            </div>
            <p>Scores update live automatically as matches are played.</p>
          </div>
          {isConnecting ? (
            <div className="sportpage-empty-state" role="status" aria-live="polite">
              <p className="sportpage-empty-title">Connecting to live scoreboard…</p>
              <p>
                {slowConnect
                  ? 'Taking a little longer on this network — live scores will appear automatically as soon as the connection settles.'
                  : `Fetching live ${meta.name} scores and fixtures.`}
              </p>
            </div>
          ) : liveFixtures.length > 0 ? (
            <div className="sportpage-live-list">
              {liveFixtures.map((fx) => (
                <article className="sportpage-live-card" key={fx._id}>
                  <div className="sportpage-live-top">
                    <span className="sportpage-live-pill">
                      <span className="sportpage-live-dot" aria-hidden="true" /> LIVE &middot; {fx.stage}
                    </span>
                    <span className="sportpage-live-venue">
                      {formatFixtureDate(fx.date)} &middot; {fx.venue || 'Venue TBC'}
                    </span>
                  </div>
                  <div className="sportpage-live-score">
                    <span className="sportpage-live-team">{fx.teamAName}</span>
                    <span className="sportpage-live-nums">
                      {fx.scoreA || '—'}
                      <em>–</em>
                      {fx.scoreB || '—'}
                    </span>
                    <span className="sportpage-live-team sportpage-live-team--right">{fx.teamBName}</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="sportpage-empty-state">
              <p className="sportpage-empty-title">No live {meta.name} match right now</p>
              <p>
                {nextUp ? (
                  <>
                    Next up: <b>{nextUp.teamAName} vs {nextUp.teamBName}</b> &middot;{' '}
                    {formatFixtureDate(nextUp.date)} &middot; {nextUp.venue || 'Venue TBC'}.
                  </>
                ) : (
                  'Fixtures are drawn once teams register — check Upcoming matches below.'
                )}
              </p>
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
          {isConnecting ? (
            <div className="sportpage-empty-state" role="status">
              <p className="sportpage-empty-title">Connecting to live scoreboard…</p>
              <p>Loading recent {meta.name} results.</p>
            </div>
          ) : recentFixtures.length > 0 ? (
            <div className="sportpage-result-list">
              {recentFixtures.map((fx) => {
                const a = Number(fx.scoreA);
                const b = Number(fx.scoreB);
                const drawn = !fx.scoreA || !fx.scoreB || Number.isNaN(a) || Number.isNaN(b) || a === b;
                const winner = drawn ? null : a > b ? fx.teamAName : fx.teamBName;
                const loser = drawn ? null : a > b ? fx.teamBName : fx.teamAName;
                return (
                  <article className="sportpage-result-row" key={fx._id}>
                    <span className="sportpage-result-date">{formatFixtureDate(fx.date)}</span>
                    <p className="sportpage-result-teams">
                      {drawn ? (
                        <>{fx.teamAName} <em>drew</em> {fx.teamBName}</>
                      ) : (
                        <><b>{winner}</b> <em>def.</em> {loser}</>
                      )}
                      <span className="sportpage-result-score">
                        {fx.scoreA || '—'}–{fx.scoreB || '—'}
                      </span>
                    </p>
                    <span className="sportpage-result-venue">{fx.venue || 'Venue TBC'}</span>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="sportpage-empty-state">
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
          {isConnecting ? (
            <div className="sportpage-empty-state" role="status">
              <p className="sportpage-empty-title">Connecting to live scoreboard…</p>
              <p>Loading upcoming {meta.name} fixtures.</p>
            </div>
          ) : upcomingFixtures.length > 0 ? (
            <div className="sportpage-upcoming-list">
              {upcomingFixtures.map((fx) => {
                const fmt = SPORT_FORMATS.find((f) => f.code === fx.formatCode);
                return (
                  <article className="sportpage-upcoming-row" key={fx._id}>
                    <span
                      className="pill pill-sport"
                      style={{ background: fmt ? `var(${fmt.tintVar})` : 'var(--bone)' }}
                    >
                      {fx.stage.toUpperCase()}
                    </span>
                    <p className="sportpage-upcoming-teams">
                      {fx.teamAName} <em>vs</em> {fx.teamBName}
                    </p>
                    <span className="sportpage-upcoming-meta">
                      {formatFixtureDate(fx.date)} &middot; {fx.venue || 'Venue TBC'}
                    </span>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="sportpage-empty-state">
              <p className="sportpage-empty-title">Nothing scheduled yet</p>
              <p>Upcoming {meta.name} fixtures will appear here once organisers draw the match-ups.</p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

export default function SportPage() {
  const { slug = '' } = useParams();
  const meta = SPORT_META[slug];
  const hasConvexProvider = useConvexConfigured();

  if (!meta) return <Navigate to="/" replace />;
  return <SportPageView meta={meta} slug={slug} hasConvexProvider={hasConvexProvider} />;
}

function SportPageView({
  meta,
  slug,
  hasConvexProvider,
}: {
  meta: SportMeta;
  slug: string;
  hasConvexProvider: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  /* Full-screen intro animation plays per sport on desktop, skipped on mobile/coarse
     and reduced-motion so students opening /sport/:slug see live scores immediately. */
  const [skipIntro] = useState(shouldSkipIntro);
  const [introGone, setIntroGone] = useState(skipIntro);
  const [prevSlug, setPrevSlug] = useState(slug);
  if (slug !== prevSlug) {
    setPrevSlug(slug);
    if (!skipIntro) setIntroGone(false);
  }
  const introTlRef = useRef<gsap.core.Timeline | null>(null);
  const heroTlRef = useRef<gsap.core.Timeline | null>(null);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${meta.name} - MLCOE Sports Fest`;
    return () => {
      document.title = previousTitle;
    };
  }, [meta.name]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        if (!skipIntro) {
          const intro = gsap.timeline({
            defaults: { ease: 'power3.out' },
            onComplete: () => setIntroGone(true),
          });
          introTlRef.current = intro;
          intro
            .from('.sportpage-intro-img', { x: -120, rotation: -14, opacity: 0, scale: 0.7, duration: 0.55, ease: 'back.out(1.6)' })
            .from('.sportpage-intro-name span', { y: 90, opacity: 0, rotation: 8, stagger: 0.045, duration: 0.5, ease: 'back.out(2)' }, '-=.25')
            .from('.sportpage-intro-tag', { y: 16, opacity: 0, duration: 0.35 }, '-=.3')
            .to('.sportpage-intro-inner', { y: -30, opacity: 0, duration: 0.3, ease: 'power2.in' }, '+=.35')
            .to('.sportpage-intro', { yPercent: -100, duration: 0.65, ease: 'power4.inOut' }, '-=.1');
        } else {
          introTlRef.current = null;
        }

        const hero = gsap.timeline({
          defaults: { ease: 'power3.out' },
          delay: skipIntro ? 0 : 1.15,
        });
        heroTlRef.current = hero;
        hero
          .from('.sportpage-topbar > *', { y: -16, opacity: 0, stagger: 0.08, duration: 0.5 })
          .from('.sportpage-stagger', { y: 34, opacity: 0, stagger: 0.09, duration: 0.7 }, '-=.2')
          .from('.sportpage-artwrap', { scale: 0.8, rotation: 6, opacity: 0, duration: 0.9, ease: 'back.out(1.5)' }, '-=.8');

        gsap.utils.toArray<HTMLElement>('.sportpage-section').forEach((section) => {
          const heading = section.querySelector('.section-heading');
          const items = section.querySelectorAll('.reveal-item');
          const reveal = gsap.timeline({
            scrollTrigger: { trigger: section, start: 'top 82%', once: true },
          });
          if (heading) reveal.from(heading, { y: 32, opacity: 0, duration: 0.7 });
          if (items.length) reveal.from(items, { y: 30, opacity: 0, stagger: 0.08, duration: 0.6 }, '-=.35');
        });

        const heroEl = root.current?.querySelector<HTMLElement>('.sportpage-hero');
        const img = root.current?.querySelector<HTMLElement>('.sportpage-img');
        if (heroEl && img) {
          const xTo = gsap.quickTo(img, 'x', { duration: 0.7, ease: 'power3.out' });
          const yTo = gsap.quickTo(img, 'y', { duration: 0.7, ease: 'power3.out' });
          return bindCachedPointerTilt(
            heroEl,
            (nx, ny) => {
              xTo(nx * 26);
              yTo(ny * 18);
            },
            () => {
              xTo(0);
              yTo(0);
            },
            { addTiltingClass: false },
          );
        }
      });
      return () => {
        introTlRef.current = null;
        heroTlRef.current = null;
        media.revert();
      };
    }, root);

    ScrollTrigger.refresh();
    let active = true;
    document.fonts?.ready.then(() => {
      if (active) ScrollTrigger.refresh();
    });
    const fallback = skipIntro ? undefined : window.setTimeout(() => setIntroGone(true), 3000);
    return () => {
      active = false;
      if (fallback !== undefined) window.clearTimeout(fallback);
      ctx.revert();
    };
  }, [meta, skipIntro]);

  /* Pause all continuous hero animations when scrolled down to #live / #rules. */
  useEffect(() => {
    const heroEl = root.current?.querySelector<HTMLElement>('.sportpage-hero');
    if (!heroEl || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      heroEl.classList.toggle('is-offscreen', !entry?.isIntersecting);
    });
    io.observe(heroEl);
    return () => {
      io.disconnect();
      heroEl.classList.remove('is-offscreen');
    };
  }, [meta.slug]);

  const formats = SPORT_FORMATS.filter((f) => f.sport === meta.name);
  const categories =
    formats.length > 1
      ? formats.map((f) => f.label.replace(`${meta.name} · `, '')).join(' · ')
      : formats[0]?.kind === 'single'
        ? 'Individual entry'
        : 'Team event';
  const ticker = `${meta.name} ★ ${meta.tagline} ★ `.repeat(4);
  const smallSportImg = meta.img.replace('.webp', '-small.webp');
  const sportSrcSet = `${smallSportImg} 400w, ${meta.img} 800w`;

  const handleSkipIntro = () => {
    introTlRef.current?.progress(1);
    heroTlRef.current?.progress(1);
    setIntroGone(true);
  };

  return (
    <div ref={root} id="top" className="sportpage">
      {/* Intro sequence: sport burst + athlete swing-in + name slam, then
          the curtain lifts to reveal the page. Click anywhere to skip. */}
      {!introGone && (
        <div
          className="sportpage-intro"
          style={{ '--sp-tint': meta.color } as CSSProperties}
          aria-hidden="true"
          onClick={handleSkipIntro}
        >
          <div className="sportpage-intro-burst" />
          <div className="sportpage-intro-inner">
            <img
              className="sportpage-intro-img"
              src={meta.img}
              srcSet={sportSrcSet}
              sizes="(max-width: 600px) 44vw, 270px"
              width={800}
              height={800}
              decoding="async"
              alt=""
            />
            <p className="sportpage-intro-name">
              {meta.name.split('').map((ch, i) => (
                <span key={i}>{ch === ' ' ? '\u00A0' : ch}</span>
              ))}
            </p>
            <p className="sportpage-intro-tag">{meta.tagline}</p>
          </div>
          <p className="sportpage-intro-skip">Click to skip</p>
        </div>
      )}

      {/* ================= HERO ================= */}
      <section className="sportpage-hero" style={{ '--sp-tint': meta.color } as CSSProperties}>
        <div className="sportpage-burst" aria-hidden="true" />
        <div className="sportpage-topbar">
          <Link to="/" aria-label="Go to home">
            <img
              className="sportpage-college-logo"
              src="/mes-logo-small.webp"
              srcSet="/mes-logo-small.webp 256w, /mes-logo-medium.webp 384w, /mes-logo.webp 512w"
              sizes="(max-width: 600px) 96px, 132px"
              width={256}
              height={264}
              decoding="async"
              alt="Maharashtra Education Society emblem"
            />
          </Link>
          <Link className="sportpage-login" to={`/login?next=${encodeURIComponent(`/app?sport=${meta.name}`)}`}>
            Log in <span aria-hidden="true">&#8599;</span>
          </Link>
        </div>
        <div className="sportpage-hero-grid">
          <div className="sportpage-copy">
            <p className="sportpage-kicker sportpage-stagger"><span aria-hidden="true">&#10022;</span> MLCOE Sports Fest</p>
            <h1 className="sportpage-title sportpage-stagger">{meta.name}</h1>
            <p className="sportpage-tagline sportpage-stagger">{meta.tagline}</p>
            <ul className="sportpage-chips sportpage-stagger" aria-label={`${meta.name} format and squad`}>
              <li className="chip chip--format">{meta.detail}</li>
              <li className="chip">{meta.squad}</li>
              {formats
                .filter((f) => f.label.replace(`${meta.name} · `, '').toLowerCase() !== meta.detail.toLowerCase())
                .map((f) => (
                  <li key={f.code} className="chip">
                    {f.label.replace(`${meta.name} · `, '')}
                  </li>
                ))}
            </ul>
            <div className="sportpage-hero-cta sportpage-stagger">
              <Link className="sportpage-btn sportpage-btn--primary" to="/#sports">
                <span aria-hidden="true">&larr;</span> All sports
              </Link>
              <a className="sportpage-btn sportpage-btn--ghost" href="#live">
                See live score <span aria-hidden="true">&darr;</span>
              </a>
            </div>
          </div>
          <div className="sportpage-artwrap" aria-hidden="true">
            <svg className="sportpage-orbit-text" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
              <defs>
                <path id="sport-orbit-circle" d="M100,100 m-84,0 a84,84 0 1,1 168,0 a84,84 0 1,1 -168,0" />
              </defs>
              <text textLength={524} lengthAdjust="spacingAndGlyphs">
                <textPath href="#sport-orbit-circle">
                  LEAVE IT ALL ON THE FIELD ★ EVERY MATCH MATTERS ★ LEAVE IT ALL ON THE FIELD ★ EVERY MATCH MATTERS ★{' '}
                </textPath>
              </text>
            </svg>
            <span className="sportpage-ring sportpage-ring--inner">
              <span className="sportpage-disc-num" aria-hidden="true">
                {meta.number}
              </span>
            </span>
            <img
              className="sportpage-img"
              src={meta.img}
              srcSet={sportSrcSet}
              sizes="(max-width: 860px) min(72vw, 340px), min(44vw, 480px)"
              width={800}
              height={800}
              decoding="async"
              fetchPriority="high"
              alt=""
              style={{ rotate: `${meta.rot}deg` }}
            />
            <span className="sportpage-star-badge">&#10022;</span>
          </div>
        </div>
        <div className="sportpage-marquee" aria-hidden="true">
          <div className="sportpage-marquee-track">
            <span>{ticker}</span>
            <span>{ticker}</span>
          </div>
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
                <p className="sportpage-about-copy">
                  Squads are formed branch-wise at MLCOE Sports Fest — captains pick their players, teams register
                  through login, and the organisers draw the fixtures once entries close.
                </p>
              </div>
              <div className="sportpage-fact-grid">
                <div className="sportpage-fact">
                  <span className="sportpage-fact-label">Format</span>
                  <strong>{meta.detail}</strong>
                </div>
                <div className="sportpage-fact">
                  <span className="sportpage-fact-label">Squad</span>
                  <strong>{meta.squad}</strong>
                </div>
                <div className="sportpage-fact">
                  <span className="sportpage-fact-label">Categories</span>
                  <strong>{categories}</strong>
                </div>
                <div className="sportpage-fact">
                  <span className="sportpage-fact-label">Entry</span>
                  <strong>Branch teams via login</strong>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= LIVE / RECENT / UPCOMING FIXTURES ================= */}
        <FixturesErrorBoundary resetKey={slug} sportName={meta.name}>
          {hasConvexProvider ? (
            <SportFixturesConnected meta={meta} />
          ) : (
            <SportFixturesSections meta={meta} fixturesData={[]} />
          )}
        </FixturesErrorBoundary>

        {/* ================= RULES ================= */}
        <section className="sportpage-section" aria-labelledby="sportpage-rules-title">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <p className="section-kicker">Rules of the game / 05</p>
                <h2 id="sportpage-rules-title">Know the <em>rules.</em></h2>
              </div>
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
      </main>

      <p className="sportpage-tbc">{meta.name} &middot; Fixtures, dates &amp; venue TBC</p>
      <SiteFooter />
    </div>
  );
}
