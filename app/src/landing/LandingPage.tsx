import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import ShaderSkyCanvas from '../sky/ShaderSkyCanvas';
import './landing.css';

gsap.registerPlugin(ScrollTrigger);
const sports = [
  ['Football', '11-a-side', 'Squad of 15', 'sky', '/sports/football.png'],
  ['Cricket', '11-a-side', 'Squad of 15', 'sand', '/sports/cricket.png'],
  ['Volleyball', '6-a-side', 'Squad of 12', 'clay', '/sports/volleyball.png'],
  ['Kabaddi', '7 on court', 'Squad of 12', 'clay', '/sports/kabaddi.png'],
  ['Kho-Kho', '9 on court', 'Squad of 12', 'pitch', '/sports/kho-kho.png'],
  ['Badminton', 'Single · Double · Mixed', 'Pairs for doubles', 'pitch', '/sports/badminton.png'],
  ['Table Tennis', 'Single · Double · Mixed', 'Pairs for doubles', 'sky', '/sports/table-tennis.png'],
  ['Chess', 'Single entry', 'One board, one brain', 'sand', '/sports/chess.png'],
];
const days = [['Day 01', 'Opening + Cricket & Football qualifiers'], ['Day 02', 'Kabaddi + Badminton'], ['Day 03', 'Semi-finals'], ['Day 04', 'The finals']];


export default function LandingPage() {
  const [paused, setPaused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const entrance = useRef<gsap.core.Timeline | null>(null);
  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const timeline = gsap.timeline({ defaults: { ease: 'power3.out' } });
        entrance.current = timeline;
        timeline.from('.hero-logo-img', { y: 35, opacity: 0, scale: .96, duration: .9, ease: 'back.out(1.4)' }).from('.hero-sport-img', { y: 28, opacity: 0, stagger: .08, duration: .8, ease: 'back.out(1.4)' }, '-=.9');
        gsap.utils.toArray<HTMLElement>('.reveal-section').forEach(section => {
          const heading = section.querySelector('.section-heading');
          const items = section.querySelectorAll('.reveal-item');
          const reveal = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 82%', once: true } });
          if (heading) reveal.from(heading, { y: 32, opacity: 0, duration: .7, ease: 'power3.out' });
          if (items.length) reveal.from(items, { y: 30, opacity: 0, stagger: .1, duration: .6, ease: 'power3.out' }, '-=.35');
        });
        const hero = root.current?.querySelector<HTMLElement>('.landing-hero');
        const movers = gsap.utils.toArray<HTMLElement>('.hero-sport-img').map(card => ({ x: gsap.quickTo(card, 'x', { duration: .7, ease: 'power3.out' }), y: gsap.quickTo(card, 'y', { duration: .7, ease: 'power3.out' }) }));
        const move = (event: PointerEvent) => { if (!window.matchMedia('(pointer: fine)').matches) return; const rect = hero?.getBoundingClientRect(); if (!rect) return; const x = (event.clientX - rect.left) / rect.width - .5; const y = (event.clientY - rect.top) / rect.height - .5; movers.forEach((m, i) => { m.x(x * (12 + i * 4)); m.y(y * (12 + i * 4)); }); };
        const reset = () => movers.forEach(m => { m.x(0); m.y(0); });
        hero?.addEventListener('pointermove', move); hero?.addEventListener('pointerleave', reset);
        return () => { hero?.removeEventListener('pointermove', move); hero?.removeEventListener('pointerleave', reset); entrance.current = null; };
      });
      return () => media.revert();
    }, root);
    ScrollTrigger.refresh(); let active = true;
    document.fonts?.ready.then(() => { if (active) ScrollTrigger.refresh(); });
    return () => { active = false; ctx.revert(); };
  }, []);
  useEffect(() => { if (paused) entrance.current?.pause(); else entrance.current?.resume(); }, [paused]);
  return <div ref={root} className={`landing ${paused ? 'paused' : ''}`}>
    <section className="landing-hero" aria-labelledby="hero-title">
      <ShaderSkyCanvas paused={paused}/>
      <nav className="landing-nav" aria-label="Main navigation"><a className="landing-brand" href="#top" aria-label="MLCOE Sports Fest home"><img className="brand-logo" src="/mes-logo.png" alt="Maharashtra Education Society emblem" /><b>MLCOE<br/>SPORTS FEST</b></a><div className="nav-links"><a href="#sports">Sports</a><a href="#how">How it works</a></div><Link className="pill pill-dark nav-login" to="/login">Student Login <span aria-hidden="true">↗</span></Link></nav>
      <div id="top" className="hero-content"><h1 id="hero-title" className="visually-hidden">MLCOE Sports</h1><img className="hero-logo-img" src="/mlcoe-sports-sticker.png" alt="MLCOE Sports" /></div>
      <div className="sticker-set">{[['/sports/football.png', 'Football player illustration', 'pos-1'], ['/sports/cricket.png', 'Cricket player illustration', 'pos-2'], ['/sports/kabaddi.png', 'Kabaddi players illustration', 'pos-3'], ['/sports/volleyball.png', 'Volleyball player illustration', 'pos-4'], ['/sports/kho-kho.png', 'Kho-Kho players illustration', 'pos-5'], ['/sports/badminton.png', 'Badminton players illustration', 'pos-6'], ['/sports/table-tennis.png', 'Table tennis players illustration', 'pos-7'], ['/sports/chess.png', 'Chess illustration', 'pos-8']].map(([src, alt, cls]) => <img key={cls} src={src} alt={alt} className={`hero-sport-img ${cls}`} />)}</div>
      <a className="scroll-cue" href="#sports">SCROLL TO EXPLORE <span>↓</span></a><button className="motion-toggle" type="button" onClick={() => setPaused(!paused)} aria-label={paused ? 'Play motion' : 'Pause motion'} aria-pressed={paused}>{paused ? '▶' : 'Ⅱ'}<span>{paused ? 'Play' : 'Pause'} motion</span></button>
    </section>
    <div className="marquee" aria-label="Football, cricket, volleyball, kabaddi, kho-kho, badminton, table tennis, chess"><div className="marquee-track"><span>FOOTBALL ★ CRICKET ★ VOLLEYBALL ★ KABADDI ★ KHO-KHO ★ BADMINTON ★ TABLE TENNIS ★ CHESS ★ &nbsp;</span><span aria-hidden="true">FOOTBALL ★ CRICKET ★ VOLLEYBALL ★ KABADDI ★ KHO-KHO ★ BADMINTON ★ TABLE TENNIS ★ CHESS ★ &nbsp;</span></div></div>
    <main><section id="sports" className="sports-section section-wrap reveal-section"><div className="section-heading"><div><p className="section-kicker">THE LINEUP / 01</p><h2>Pick your<br/><em>battleground.</em></h2></div><p>Eight sports. Plenty of reasons to show up. Find your game and bring your people.</p></div><div className="sports-grid">{sports.map(([name, detail, squad, tint, img], i) => <article className="sport-card reveal-item" key={name}><div className={`sport-art tint-${tint}`}><span>0{i + 1} / 08</span><img src={img} alt={`${name} illustration`} /></div><div className="sport-info"><h3>{name}</h3><div><span>{detail}</span><span>{squad}</span></div></div></article>)}</div></section>
      <section className="schedule-section reveal-section"><div className="section-wrap schedule-layout"><div className="section-heading"><p className="section-kicker">THE GAME PLAN / 02</p><h2>Four days.<br/><em>All in.</em></h2><p>From the first whistle to the final cheer, here’s how the action unfolds.</p></div><div className="schedule-list">{days.map(([day, event]) => <div className="schedule-row reveal-item" key={day}><span>{day}</span><strong>{event}</strong><small>TBC</small></div>)}<p className="schedule-note">Exact dates and venue will be shared once announced.</p></div></div></section>
      <section id="how" className="how-section section-wrap reveal-section"><div className="section-heading"><div><p className="section-kicker">GET IN THE GAME / 03</p><h2>It starts with<br/><em>your team.</em></h2></div><p>Three easy steps from your first login to the field.</p></div><div className="steps-grid">{[['01', 'Log in', 'Your account is already pre-registered. Just log in — no sign-up needed.'], ['02', 'Find your branch team', 'Explore teams forming in your branch and find your people.'], ['03', 'Join and play', 'Send a request to join, get your squad together and bring your best game.']].map(([number, title, copy]) => <article className="step reveal-item" key={number}><span>{number} ↗</span><h3>{title}</h3><p>{copy}</p></article>)}</div></section>
      <section className="cta-band reveal-section"><div className="section-wrap cta-inner"><div className="section-heading"><p className="section-kicker">READY WHEN YOU ARE</p><h2>Your branch. Your team.<br/><em>One trophy.</em></h2></div><Link to="/login" className="pill pill-white reveal-item">Student Login <span aria-hidden="true">→</span></Link></div></section></main>
    <footer className="landing-footer"><span>MLCOE Sports Fest</span><span>Sky shader adapted from 23rd.dev — check licence.</span><a href="#top">Back to top ↑</a></footer>
  </div>;
}
