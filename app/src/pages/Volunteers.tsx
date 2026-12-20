import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, Crown, Flag, Phone, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { gsap, ScrollTrigger, prefersReducedMotion, bindCachedPointerTilt } from '../lib/motion';
import { useLenis } from '../lib/SmoothScrollProvider';
import { queryKeys } from '../api/queryClient';
import SiteFooter from '../components/SiteFooter';
import { VOLUNTEER_REVEAL_KEY } from '../components/VolunteerTransition';
import { fetchVolunteers, isSanityConfigured, type VolunteerData } from '../sanity/client';
import './Gallery.css';
import './Volunteers.css';

type Person = { id: string; name: string; role: string; photo?: string };
type TeamGroup = {
  /* Sanity `volunteer.group` value this card lists. */
  key: 'principal' | 'coordinator' | 'student';
  title: string;
  description: string;
  tint: 'sand' | 'sky' | 'clay' | 'rose';
  icon: LucideIcon;
  people: Person[];
  /* Student volunteers: clicking the card expands the volunteer list
     (name + phone) open below it, on this same page. */
  volunteers?: boolean;
};

type Volunteer = {
  id: string;
  name: string;
  phone: string;
  role: string;
  tint: 'sand' | 'sky' | 'clay' | 'rose';
  photo?: string;
};

/* Fallback student list, shown ONLY when Sanity is not connected
   (VITE_SANITY_PROJECT_ID — see SANITY.md). Once Sanity is connected,
   we show a subtle loading state until CMS data settles — never flashing
   sample data. */
const VOLUNTEERS: Volunteer[] = [
  { id: 'sample-1', name: 'Aarav Patil', phone: '+91 98220 41763', role: 'Ground crew', tint: 'sky' },
  { id: 'sample-2', name: 'Sneha Kulkarni', phone: '+91 90110 28457', role: 'Score desk', tint: 'sand' },
  { id: 'sample-3', name: 'Rohan Deshmukh', phone: '+91 97645 90312', role: 'Help desk', tint: 'clay' },
  { id: 'sample-4', name: 'Priya Sharma', phone: '+91 99231 67804', role: 'Logistics', tint: 'rose' },
  { id: 'sample-5', name: 'Aditya Joshi', phone: '+91 95527 34019', role: 'Ground crew', tint: 'sand' },
  { id: 'sample-6', name: 'Kunal Pawar', phone: '+91 96890 52174', role: 'First-aid desk', tint: 'sky' },
];

/* Squad cards (name/photo/role per person) are filled from Sanity
   `volunteer` documents by group — editors manage them at /studio. */
const GROUP_TEMPLATE: Array<Omit<TeamGroup, 'people'>> = [
  { key: 'principal', title: 'Principal', description: 'Our college leadership', tint: 'sand', icon: Crown },
  { key: 'coordinator', title: 'Sports coordinator', description: 'Guiding college sports', tint: 'sky', icon: Flag },
  { key: 'student', title: 'Student volunteers', description: 'The team behind the scenes', tint: 'rose', icon: Users, volunteers: true },
];

const STUDENT_TINTS: Volunteer['tint'][] = ['sand', 'sky', 'clay', 'rose'];

const initials = (name: string) =>
  name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

const TILTS = ['-1.6deg', '1.3deg', '-0.9deg', '1.8deg'];

export default function Volunteers() {
  const root = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [studentOpen, setStudentOpen] = useState(false);
  const lenis = useLenis();

  const {
    data: cmsVolunteers,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.sanity.volunteers,
    queryFn: ({ signal }) => fetchVolunteers(signal),
    enabled: isSanityConfigured,
    staleTime: 5 * 60_000,
  });

  const loadingCms = isSanityConfigured && isLoading;

  const groups: TeamGroup[] = useMemo(() => {
    const resolved: VolunteerData[] = cmsVolunteers ?? [];
    return GROUP_TEMPLATE.map((g) => ({
      ...g,
      people: resolved
        .filter((v) => v.group === g.key)
        .map((v) => ({
          id: v.id,
          name: v.name,
          role: v.role || (g.key === 'principal' ? 'Principal' : g.key === 'coordinator' ? 'Sports coordinator' : ''),
          photo: v.photo,
        })),
    }));
  }, [cmsVolunteers]);

  const studentVolunteers: Volunteer[] = useMemo(() => {
    if (!isSanityConfigured) return VOLUNTEERS;
    if (!cmsVolunteers) return [];
    return cmsVolunteers
      .filter((v) => v.group === 'student')
      .map((v, i) => ({
        id: v.id,
        name: v.name,
        phone: v.phone ?? '',
        role: v.role,
        tint: STUDENT_TINTS[i % STUDENT_TINTS.length],
        photo: v.photo,
      }));
  }, [cmsVolunteers]);

  const toggleVolunteers = () => {
    setStudentOpen((open) => !open);
  };

  /* Clean opacity/transform stagger for volunteer rows when opening the CSS
     Grid accordion; reduced-motion immediately syncs ScrollTrigger + Lenis. */
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (prefersReducedMotion()) {
      const raf = requestAnimationFrame(() => {
        ScrollTrigger.refresh();
        lenis?.resize();
      });
      return () => cancelAnimationFrame(raf);
    }
    if (!studentOpen) return;
    const items = panel.querySelectorAll<HTMLElement>('.vv-vol-row');
    if (!items.length) return;
    const tween = gsap.fromTo(
      items,
      { y: 18, opacity: 0, scale: 0.96 },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: 0.45,
        stagger: 0.055,
        delay: 0.1,
        ease: 'back.out(1.5)',
        clearProps: 'transform,opacity',
      },
    );
    return () => {
      tween.kill();
    };
  }, [studentOpen, loadingCms, studentVolunteers.length, lenis]);

  /* Refresh ScrollTrigger & Lenis whenever CMS volunteer data resolves. */
  const cmsCount = cmsVolunteers?.length ?? 0;
  useEffect(() => {
    if (loadingCms) return;
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.refresh();
      lenis?.resize();
    });
    return () => cancelAnimationFrame(raf);
  }, [loadingCms, isError, cmsCount, lenis]);

  /* Entrance: header pills drop in, kicker pops, heading rises, then squad
     cards reveal on scroll (same timings as the sport pages). When arrived
     via the click transition, the reveal timestamp in sessionStorage holds
     the timeline until the curtain starts lifting; direct loads play now. */
  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        let delay = 0;
        try {
          const target = Number(sessionStorage.getItem(VOLUNTEER_REVEAL_KEY) || 0);
          sessionStorage.removeItem(VOLUNTEER_REVEAL_KEY);
          delay = Math.max(0, (target - Date.now()) / 1000);
        } catch {
          delay = 0;
        }
        const tl = gsap.timeline({ delay, defaults: { ease: 'back.out(1.6)' } });
        tl.from('.gallery-header > *', { y: -16, opacity: 0, stagger: 0.08, duration: 0.5, ease: 'power3.out' })
          .from('.volunteers-intro .gallery-kicker', { scale: 0, rotation: -24, opacity: 0, duration: 0.5 }, '-=0.2')
          .from('.volunteers-title', { y: 44, rotation: -1.5, opacity: 0, duration: 0.7, ease: 'back.out(1.4)' }, '-=0.25')
          .from('.vv-intro-side', { y: 20, opacity: 0, duration: 0.55, ease: 'power3.out' }, '-=0.35')
          .from('.vv-stats li', { scale: 0, opacity: 0, duration: 0.4, stagger: 0.07 }, '-=0.3');

        gsap.utils.toArray<HTMLElement>('.vv-reveal').forEach((el, i) => {
          gsap.from(el, {
            y: 44,
            opacity: 0,
            rotation: i % 2 ? 2 : -2,
            duration: 0.75,
            ease: 'back.out(1.3)',
            scrollTrigger: { trigger: el, start: 'top 88%', once: true },
          });
        });
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  /* Squad card 3D pointer tilt via cached bounding rect helper (no per-frame
     getBoundingClientRect forced reflows; toggles `.is-tilting` cleanly). */
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const inners = root.current?.querySelectorAll<HTMLElement>('.vv-squad-inner');
    if (!inners?.length) return;
    const cleanups: Array<() => void> = [];
    inners.forEach((inner) => {
      cleanups.push(
        bindCachedPointerTilt(
          inner,
          (nx, ny) => {
            inner.style.setProperty('--ry', `${(nx * 6).toFixed(2)}deg`);
            inner.style.setProperty('--rx', `${(-ny * 5).toFixed(2)}deg`);
          },
          () => {
            inner.style.setProperty('--rx', '0deg');
            inner.style.setProperty('--ry', '0deg');
          },
        ),
      );
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  return (
    <div ref={root} className="gallery-page volunteers-page">
      <header className="gallery-header">
        <Link to="/" className="gallery-home">
          <ArrowLeft size={16} aria-hidden="true" /> <span>MLCOE Sports</span>
        </Link>
        <nav className="gallery-nav" aria-label="Page navigation">
          <Link to="/#sports">Sports</Link>
          <Link to="/gallery">Gallery</Link>
          <Link to="/volunteers" aria-current="page">Volunteers</Link>
        </nav>
      </header>

      <main className="gallery-content volunteers-content">
        <div className="gallery-intro volunteers-intro">
          <div>
            <p className="gallery-kicker"><span aria-hidden="true">✦</span> The people behind the games</p>
            <h1 className="volunteers-title">Meet the<br /><em>crew.</em></h1>
          </div>
          <div className="vv-intro-side">
            <p>The whistles, scorecards and last-second saves off the field — meet the squads behind four days of fixtures.</p>
            <ul className="vv-stats">
              <li><strong>03</strong> squads on the poster</li>
              <li><strong>01</strong> family behind it all</li>
              <li><strong>∞</strong> cheers on the ground</li>
            </ul>
          </div>
        </div>

        <section className="vv-squads" aria-label="Volunteer groups">
          {groups.map((group, i) => {
            const Icon = group.icon;
            const listContent = loadingCms ? (
              <div className="vv-empty" role="status">
                <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                <div>
                  <strong>Loading crew…</strong>
                  <p>Fetching published names and roles for this squad.</p>
                </div>
              </div>
            ) : isSanityConfigured && isError ? (
              <div className="vv-empty" role="alert">
                <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                <div>
                  <strong>Couldn&rsquo;t load this squad</strong>
                  <p>Check your connection and try again.</p>
                  <button
                    type="button"
                    className="gallery-retry"
                    style={{ marginTop: 10 }}
                    onClick={() => void refetch()}
                  >
                    Try again
                  </button>
                </div>
              </div>
            ) : group.people.length ? (
              <ul className="vv-people">
                {group.people.map((person) => (
                  <li className="vv-person" key={person.id}>
                    {person.photo ? (
                      <img
                        className="vv-person-photo"
                        src={person.photo}
                        width={80}
                        height={80}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span className="vv-person-photo vv-person-initials" aria-hidden="true">
                        {initials(person.name)}
                      </span>
                    )}
                    <h3>{person.name}</h3>
                    <p>{person.role}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="vv-empty">
                <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                <div>
                  <strong>Names dropping soon</strong>
                  <p>Faces, roles &amp; shout-outs land here the moment this squad is locked.</p>
                </div>
              </div>
            );

            return (
              <article
                className={`vv-squad vv-reveal${group.volunteers ? ' vv-squad--wide' : ''}`}
                key={group.title}
                style={{ '--tilt': TILTS[i % TILTS.length] } as CSSProperties}
              >
                <div
                  className={`vv-squad-inner vv-squad--${group.tint}${group.volunteers ? ' vv-squad-inner--toggle' : ''}`}
                  onClick={group.volunteers ? toggleVolunteers : undefined}
                  onKeyDown={
                    group.volunteers
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleVolunteers();
                          }
                        }
                      : undefined
                  }
                  tabIndex={group.volunteers ? 0 : undefined}
                  role={group.volunteers ? 'button' : undefined}
                  aria-expanded={group.volunteers ? studentOpen : undefined}
                  aria-controls={group.volunteers ? 'volunteer-list-panel' : undefined}
                  aria-label={
                    group.volunteers
                      ? `${group.title} — ${studentOpen ? 'hide' : 'show'} volunteer list`
                      : undefined
                  }
                >
                  <div className="vv-squad-art">
                    <span className="vv-num-chip" aria-hidden="true">{`0${i + 1}`}</span>
                    <span className="vv-ghost-num" aria-hidden="true">{`0${i + 1}`}</span>
                    <span className="vv-corner-star" aria-hidden="true">✦</span>
                    <span className="vv-squad-icon" aria-hidden="true"><Icon size={36} strokeWidth={1.8} /></span>
                  </div>
                  <div className="vv-squad-info">
                    <h3>{group.title}</h3>
                    <p className="vv-tagline">{group.description}</p>
                    {group.volunteers ? (
                      <>
                        <span className={`vv-expand-hint${studentOpen ? ' is-open' : ''}`} aria-hidden="true">
                          {studentOpen ? 'Tap card to close the list' : 'Tap card to see the volunteer list'}
                          <ChevronDown size={15} />
                        </span>
                        <div
                          ref={panelRef}
                          id="volunteer-list-panel"
                          className={`vv-volunteers-panel${studentOpen ? ' is-open' : ''}`}
                          aria-hidden={!studentOpen}
                          inert={!studentOpen}
                          onClick={(e) => e.stopPropagation()}
                          onTransitionEnd={(e) => {
                            if (
                              e.target === e.currentTarget &&
                              e.propertyName === 'grid-template-rows'
                            ) {
                              ScrollTrigger.refresh();
                              lenis?.resize();
                            }
                          }}
                        >
                          <div className="vv-volunteers-panel-clip">
                            <div className="vv-volunteers-panel-inner">
                              {loadingCms ? (
                                <div className="vv-empty" role="status">
                                  <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                                  <div>
                                    <strong>Loading volunteers…</strong>
                                    <p>Fetching the published student volunteer roster.</p>
                                  </div>
                                </div>
                              ) : isSanityConfigured && isError ? (
                                <div className="vv-empty" role="alert">
                                  <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                                  <div>
                                    <strong>Couldn&rsquo;t load volunteers</strong>
                                    <p>Check your connection and try again.</p>
                                    <button
                                      type="button"
                                      className="gallery-retry"
                                      style={{ marginTop: 10 }}
                                      onClick={() => void refetch()}
                                    >
                                      Try again
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <ul className="vv-vol-list">
                                  {studentVolunteers.length ? (
                                    studentVolunteers.map((volunteer, vi) => (
                                      <li
                                        className="vv-vol-row"
                                        key={volunteer.id}
                                        style={{ '--tilt': vi % 2 ? '0.7deg' : '-0.8deg' } as CSSProperties}
                                      >
                                        <div className={`vv-vol-inner vv-vol--${volunteer.tint}`}>
                                          <span className="vv-vol-chip" aria-hidden="true">{`0${vi + 1}`}</span>
                                          {volunteer.photo ? (
                                            <img
                                              className="vv-vol-avatar"
                                              src={volunteer.photo}
                                              width={56}
                                              height={56}
                                              alt=""
                                              loading="lazy"
                                              decoding="async"
                                            />
                                          ) : (
                                            <span className="vv-vol-avatar" aria-hidden="true">
                                              {initials(volunteer.name)}
                                            </span>
                                          )}
                                          <div className="vv-vol-person">
                                            <h3>{volunteer.name}</h3>
                                            <p><em>{volunteer.role}</em></p>
                                          </div>
                                          {volunteer.phone ? (
                                            <a
                                              className="vv-vol-phone"
                                              href={`tel:${volunteer.phone.replace(/[^+\d]/g, '')}`}
                                              aria-label={`Call ${volunteer.name} at ${volunteer.phone}`}
                                            >
                                              <Phone size={14} aria-hidden="true" />
                                              <span>{volunteer.phone}</span>
                                            </a>
                                          ) : null}
                                        </div>
                                      </li>
                                    ))
                                  ) : (
                                    <li className="vv-vol-row">
                                      <div className="vv-empty">
                                        <span className="vv-empty-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.8} /></span>
                                        <div>
                                          <strong>Names dropping soon</strong>
                                          <p>Volunteer names, roles &amp; photos land here once this squad is published.</p>
                                        </div>
                                      </div>
                                    </li>
                                  )}
                                </ul>
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      listContent
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
