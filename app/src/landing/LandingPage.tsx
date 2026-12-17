import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import ShaderSkyCanvas from '../sky/ShaderSkyCanvas';
import SiteFooter from '../components/SiteFooter';
import { VolunteerLink } from '../components/VolunteerTransition';
import './landing.css';

gsap.registerPlugin(ScrollTrigger);
const sports = [
  ['Football', '7-a-side', 'Squad of 12', 'sky', '/sports/football.webp', 'The beautiful game'],
  ['Cricket', '11-a-side', 'Squad of 15', 'sand', '/sports/cricket.webp', 'Bat. Ball. Glory.'],
  ['Volleyball', '6-a-side', 'Squad of 12', 'clay', '/sports/volleyball.webp', 'Six up. All heart.'],
  ['Kabaddi', '7 on court', 'Squad of 12', 'clay', '/sports/kabaddi.webp', 'One breath. One raid.'],
  ['Kho-Kho', '9 on court', 'Squad of 12', 'pitch', '/sports/kho-kho.webp', 'Chase. Dodge. Repeat.'],
  ['Badminton', 'Single · Double · Mixed', 'Pairs for doubles', 'pitch', '/sports/badminton.webp', 'Fast hands win it.'],
  ['Table Tennis', 'Single · Double · Mixed', 'Pairs for doubles', 'sky', '/sports/table-tennis.webp', 'Blink and miss it.'],
  ['Chess', 'Single entry', 'One board, one brain', 'sand', '/sports/chess.webp', 'Every move matters.'],
];
/* Poster pastel per sport - keep in sync with the nth-child tints in landing.css */
const SPORT_ART_COLORS: Record<string, string> = {
  Football: '#bfe0ff', Cricket: '#ffe49a', Volleyball: '#ffb59d', Kabaddi: '#ffc9d9',
  'Kho-Kho': '#b9efd2', Badminton: '#d9ccff', 'Table Tennis': '#a8e6f5', Chess: '#d8dbe8',
};
const days = [['Day 01', 'Opening + Cricket & Football qualifiers'], ['Day 02', 'Kabaddi + Badminton'], ['Day 03', 'Semi-finals'], ['Day 04', 'The finals']];


export default function LandingPage() {
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const entrance = useRef<gsap.core.Timeline | null>(null);
  const timelinesRef = useRef<gsap.core.Timeline[]>([]);
  const heroMoversRef = useRef<Array<{ x: ReturnType<typeof gsap.quickTo>; y: ReturnType<typeof gsap.quickTo> }>>([]);
  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const timeline = gsap.timeline({ defaults: { ease: 'power3.out' } });
        entrance.current = timeline;
        timelinesRef.current.push(timeline);
        timeline.from('.hero-college-logo', { y: -16, opacity: 0, duration: .6 }).from('.hero-logo-img', { y: 35, opacity: 0, scale: .96, duration: .9, ease: 'back.out(1.4)' }, '-=.35').from('.hero-sport-img', { y: 28, opacity: 0, stagger: .08, duration: .8, ease: 'back.out(1.4)' }, '-=.9');
        gsap.utils.toArray<HTMLElement>('.reveal-section').forEach(section => {
          const heading = section.querySelector('.section-heading');
          const items = section.querySelectorAll('.reveal-item');
          const reveal = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 82%', once: true } });
          timelinesRef.current.push(reveal);
          if (heading) reveal.from(heading, { y: 32, opacity: 0, duration: .7, ease: 'power3.out' });
          if (items.length) reveal.from(items, { y: 30, opacity: 0, stagger: .1, duration: .6, ease: 'power3.out' }, '-=.35');
        });
        const hero = root.current?.querySelector<HTMLElement>('.landing-hero');
        const movers = gsap.utils.toArray<HTMLElement>('.hero-sport-img').map(card => ({ x: gsap.quickTo(card, 'x', { duration: .7, ease: 'power3.out' }), y: gsap.quickTo(card, 'y', { duration: .7, ease: 'power3.out' }) }));
        heroMoversRef.current = movers;
        const move = (event: PointerEvent) => { if (pausedRef.current) return; if (!window.matchMedia('(pointer: fine)').matches) return; const rect = hero?.getBoundingClientRect(); if (!rect) return; const x = (event.clientX - rect.left) / rect.width - .5; const y = (event.clientY - rect.top) / rect.height - .5; movers.forEach((m, i) => { m.x(x * (12 + i * 4)); m.y(y * (12 + i * 4)); }); };
        const reset = () => movers.forEach(m => { m.x(0); m.y(0); });
        hero?.addEventListener('pointermove', move); hero?.addEventListener('pointerleave', reset);
        return () => { hero?.removeEventListener('pointermove', move); hero?.removeEventListener('pointerleave', reset); entrance.current = null; timelinesRef.current = []; heroMoversRef.current = []; };
      });
      return () => media.revert();
    }, root);
    ScrollTrigger.refresh(); let active = true;
    document.fonts?.ready.then(() => { if (active) ScrollTrigger.refresh(); });
    return () => { active = false; ctx.revert(); };
  }, []);
  useEffect(() => {
    pausedRef.current = paused;
    if (paused) {
      /* Jump every tracked timeline to its final state so pausing
         mid-entrance or mid-reveal never strands content half-hidden,
         and stop pointer parallax dead in its resting position. */
      timelinesRef.current.forEach((t) => { t.pause(); t.progress(1); });
      heroMoversRef.current.forEach((m) => { m.x(0); m.y(0); });
      root.current?.querySelectorAll<HTMLElement>('.sport-card').forEach((card) => {
        card.style.setProperty('--px', '0');
        card.style.setProperty('--py', '0');
      });
    } else {
      timelinesRef.current.forEach((t) => t.resume());
    }
  }, [paused]);
  /* Athlete parallax inside sport cards (fine pointer, motion allowed).
     Writes --px/--py custom props only - never touches transforms GSAP owns. */
  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
    const cards = root.current?.querySelectorAll<HTMLElement>('.sport-card');
    if (!cards?.length) return;
    const cleanups: Array<() => void> = [];
    cards.forEach(card => {
      const onMove = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
        if (root.current?.classList.contains('paused')) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--px', (((e.clientX - r.left) / r.width) - .5).toFixed(3));
        card.style.setProperty('--py', (((e.clientY - r.top) / r.height) - .5).toFixed(3));
      };
      const onLeave = () => { card.style.setProperty('--px', '0'); card.style.setProperty('--py', '0'); };
      card.addEventListener('pointermove', onMove);
      card.addEventListener('pointerleave', onLeave);
      cleanups.push(() => { card.removeEventListener('pointermove', onMove); card.removeEventListener('pointerleave', onLeave); });
    });
    return () => cleanups.forEach(fn => fn());
  }, []);
  /* Public sport-details dialog: browsing needs no account; the login CTA
     inside it is only for players who want to join/form a team. */
  const [selectedSport, setSelectedSport] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (selectedSport === null) return;
    const scrollY = window.scrollY;
    const pathname = window.location.pathname;
    const body = document.body;
    const html = document.documentElement;
    const previousBodyStyle = { position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width };
    const previousOverflow = html.style.overflow;
    html.style.overflow = 'hidden';
    Object.assign(body.style, { position: 'fixed', top: `-${scrollY}px`, left: '0', right: '0', width: '100%' });
    return () => {
      Object.assign(body.style, previousBodyStyle);
      html.style.overflow = previousOverflow;
      if (window.location.pathname === pathname) window.scrollTo(0, scrollY);
    };
  }, [selectedSport]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedSport !== null && !dialog.open) dialog.showModal();
    if (selectedSport === null && dialog.open) dialog.close();
  }, [selectedSport]);
  return <div ref={root} className={`landing ${paused ? 'paused' : ''}`}>
    <section className="landing-hero" aria-labelledby="hero-title">
      <ShaderSkyCanvas paused={paused}/>
      <nav className="landing-nav" aria-label="Main navigation"><div className="nav-dock"><a href="#sports">Sports</a><Link to="/gallery">Gallery</Link><VolunteerLink>Volunteers</VolunteerLink><Link className="nav-dock-login" to="/login">Login <span aria-hidden="true">↗</span></Link></div></nav>
      <div id="top" className="hero-content"><Link to="/#top" aria-label="Go to home"><img className="hero-college-logo" src="/mes-logo.webp" srcSet="/mes-logo-small.webp 256w, /mes-logo-medium.webp 384w, /mes-logo.webp 512w" sizes="(max-width: 600px) 96px, 170px" width={512} height={527} fetchPriority="high" alt="Maharashtra Education Society emblem" /></Link><h1 id="hero-title" className="visually-hidden">MLCOE Sports</h1><img className="hero-logo-img" src="/mlcoe-sports-sticker.webp" srcSet="/mlcoe-sports-sticker-small.webp 700w, /mlcoe-sports-sticker-medium.webp 1000w, /mlcoe-sports-sticker.webp 1400w" sizes="(max-width: 600px) 60vw, (max-width: 913px) 420px, 46vw" width={1400} height={467} fetchPriority="high" alt="MLCOE Sports" /></div>
      <div className="sticker-set">{[['/sports/football.webp', 'Football player illustration', 'pos-1'], ['/sports/cricket.webp', 'Cricket player illustration', 'pos-2'], ['/sports/kabaddi.webp', 'Kabaddi players illustration', 'pos-3'], ['/sports/volleyball.webp', 'Volleyball player illustration', 'pos-4'], ['/sports/kho-kho.webp', 'Kho-Kho players illustration', 'pos-5'], ['/sports/badminton.webp', 'Badminton players illustration', 'pos-6'], ['/sports/table-tennis.webp', 'Table tennis players illustration', 'pos-7'], ['/sports/chess.webp', 'Chess illustration', 'pos-8']].map(([src, alt, cls]) => <img key={cls} src={src} srcSet={`${src.replace(".webp", "-small.webp")} 400w, ${src} 800w`} sizes="(max-width: 600px) 39vw, 215px" decoding="async" width={800} height={800} alt={alt} className={`hero-sport-img ${cls}`} />)}</div>
      <a className="scroll-cue" href="#sports">SCROLL TO EXPLORE <span>↓</span></a><button className="motion-toggle" type="button" onClick={() => setPaused(!paused)} aria-label={paused ? 'Play motion' : 'Pause motion'}>{paused ? '▶' : 'Ⅱ'}<span>{paused ? 'Play' : 'Pause'} motion</span></button>
    </section>
    <div className="marquee">
      <div className="marquee-track">
        {[0, 1].map((half) => (
          <div className="marquee-half" key={half} aria-hidden={half === 1 ? true : undefined}>
            {[0, 1, 2, 3].map((repeat) => (
              <span className="marquee-unit" key={repeat} aria-hidden={repeat > 0 ? true : undefined}>
                FOOTBALL ★ CRICKET ★ VOLLEYBALL ★ KABADDI ★ KHO-KHO ★ BADMINTON ★ TABLE TENNIS ★ CHESS ★
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
    <main>
      <section id="sports" className="sports-section reveal-section" aria-labelledby="sports-heading">
        <div className="section-wrap sports-inner">
          <div className="section-heading sports-heading">
            <div>
              <p className="section-kicker"><span aria-hidden="true">&#10022;</span> The lineup / 01</p>
              <h2 id="sports-heading">Pick your<br/><em>battleground.</em></h2>
            </div>
            <div className="sports-heading-side"><Link to="/#top" aria-label="Go to home"><img className="sports-heading-crest" src="/mes-logo-medium.webp" srcSet="/mes-logo-small.webp 256w, /mes-logo-medium.webp 384w, /mes-logo.webp 512w" sizes="(max-width: 800px) 80px, 140px" width={512} height={527} alt="Maharashtra Education Society emblem" /></Link></div>
          </div>
          <div className="sports-grid">
            {sports.map(([name, detail, squad, tint, img, tagline], i) => (
              <article className="sport-card reveal-item" key={name}>
                <button type="button" className="sport-card-link" aria-haspopup="dialog" onClick={() => setSelectedSport(i)}>
                <div className="sport-card-inner">
                  <div className={`sport-art tint-${tint}`}>
                    <span className="sport-num-chip" aria-hidden="true">{`0${i + 1}`}</span>
                    <span className="sport-ghost-num" aria-hidden="true">{`0${i + 1}`}</span>
                    <span className="sport-corner-star" aria-hidden="true">&#10022;</span>
                    <img src={img} srcSet={`${img.replace(".webp", "-small.webp")} 400w, ${img} 800w`} sizes="(max-width: 800px) 44vw, 300px" alt={`${name} illustration`} loading="lazy" decoding="async" />
                  </div>
                  <div className="sport-info">
                    <h3>{name}</h3>
                    <p className="sport-tagline">{tagline}</p>
                    <div className="sport-chips">
                      <span className="chip chip--format">{detail}</span>
                      <span className="chip">{squad}</span>
                    </div>
                  </div>
                </div>
                </button>
              </article>
            ))}
          </div>
          <p className="sports-footline"><span className="sports-footline-title">One ground. Eight games.</span><span className="sports-footline-sub">Your branch team is waiting.</span></p>
        </div>
      </section>
      <section className="schedule-section reveal-section"><div className="section-wrap schedule-layout"><div className="section-heading"><p className="section-kicker">THE GAME PLAN / 02</p><h2>Four days.<br/><em>All in.</em></h2><p>From the first whistle to the final cheer, here’s how the action unfolds.</p></div><div className="schedule-list">{days.map(([day, event]) => <div className="schedule-row reveal-item" key={day}><span>{day}</span><strong>{event}</strong><small>TBC</small></div>)}<p className="schedule-note">Exact dates and venue will be shared once announced.</p></div></div></section>
      <dialog ref={dialogRef} className="sport-dialog" data-lenis-prevent aria-labelledby="sport-dialog-title"
        onClick={e => { if (e.target === dialogRef.current) setSelectedSport(null); }}
        onClose={() => setSelectedSport(null)}>
        {selectedSport !== null && (() => { const [name, detail, squad, , img, tagline] = sports[selectedSport]; return (
          <div className="sport-dialog-card">
            <button type="button" className="sport-dialog-close" aria-label="Close dialog" onClick={() => setSelectedSport(null)}><span aria-hidden="true">&times;</span></button>
            <div className="sport-dialog-art" style={{ backgroundColor: SPORT_ART_COLORS[name] }}>
              <span className="sport-ghost-num" aria-hidden="true">{`0${selectedSport + 1}`}</span>
              <img src={img} srcSet={`${img.replace(".webp", "-small.webp")} 400w, ${img} 800w`} sizes="(max-width: 700px) 140px, 420px" width={800} height={800} alt="" />
            </div>
            <div className="sport-dialog-info">
              <p className="sports-temp-eyebrow"><span aria-hidden="true">&#10022;</span> Sport 0{selectedSport + 1} / 08</p>
              <h3 id="sport-dialog-title">{name}</h3>
              <p className="sport-dialog-tagline">{tagline}</p>
              <dl className="sport-dialog-facts">
                <div><dt>Format</dt><dd>{detail}</dd></div>
                <div><dt>Squad</dt><dd>{squad}</dd></div>
                <div><dt>Teams</dt><dd>Formed branch-wise - join a forming team by request, or create your own as captain.</dd></div>
              </dl>
              <div className="sport-dialog-actions">
                <Link className="sports-temp-btn sports-temp-btn--primary" to={`/login?next=${encodeURIComponent(`/app?sport=${name}`)}`}>Log in <span aria-hidden="true">&rarr;</span></Link>
                <Link className="sports-temp-btn sports-temp-btn--ghost" to={`/sport/${img.split('/').pop()?.replace(/\.webp$/, '')}`}>Keep exploring <span aria-hidden="true">&rarr;</span></Link>
              </div>
            </div>
          </div>); })()}
      </dialog></main>
    <SiteFooter />
  </div>;
}
