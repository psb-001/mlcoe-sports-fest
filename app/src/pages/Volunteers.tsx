import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Crown, Flag, Phone, Sparkles, Users, type LucideIcon } from 'lucide-react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import SiteFooter from '../components/SiteFooter';
import { VOLUNTEER_REVEAL_KEY } from '../components/VolunteerTransition';
import { fetchVolunteers, isSanityConfigured, type VolunteerData } from '../sanity/client';
import './Gallery.css';
import './Volunteers.css';

gsap.registerPlugin(ScrollTrigger);

type Person = { name: string; role: string; photo?: string };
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

type Volunteer = { name: string; phone: string; role: string; tint: 'sand' | 'sky' | 'clay' | 'rose'; photo?: string };

/* Fallback student list, shown only until Sanity is connected
   (VITE_SANITY_PROJECT_ID — see SANITY.md). Once editors publish
   volunteers at /studio, this sample data is replaced entirely. */
const VOLUNTEERS: Volunteer[] = [
  { name: 'Aarav Patil', phone: '+91 98220 41763', role: 'Ground crew', tint: 'sky' },
  { name: 'Sneha Kulkarni', phone: '+91 90110 28457', role: 'Score desk', tint: 'sand' },
  { name: 'Rohan Deshmukh', phone: '+91 97645 90312', role: 'Help desk', tint: 'clay' },
  { name: 'Priya Sharma', phone: '+91 99231 67804', role: 'Logistics', tint: 'rose' },
  { name: 'Aditya Joshi', phone: '+91 95527 34019', role: 'Ground crew', tint: 'sand' },
  { name: 'Kunal Pawar', phone: '+91 96890 52174', role: 'First-aid desk', tint: 'sky' },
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
  /* Sanity volunteers (null = not connected yet → sample fallback list;
     [] = connected but nothing published → honest empty states). */
  const [cmsVolunteers, setCmsVolunteers] = useState<VolunteerData[] | null>(null);

  useEffect(() => {
    if (!isSanityConfigured) return;
    let cancelled = false;
    fetchVolunteers().then((data) => {
      if (!cancelled) setCmsVolunteers(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const peopleFor = (group: TeamGroup['key']): Person[] =>
    (cmsVolunteers ?? [])
      .filter((v) => v.group === group)
      .map((v) => ({
        name: v.name,
        role: v.role || (group === 'principal' ? 'Principal' : group === 'coordinator' ? 'Sports coordinator' : ''),
        photo: v.photo,
      }));

  const groups: TeamGroup[] = GROUP_TEMPLATE.map((g) => ({ ...g, people: peopleFor(g.key) }));

  const studentVolunteers: Volunteer[] = cmsVolunteers
    ? cmsVolunteers
        .filter((v) => v.group === 'student')
        .map((v, i) => ({ name: v.name, phone: v.phone ?? '', role: v.role, tint: STUDENT_TINTS[i % STUDENT_TINTS.length], photo: v.photo }))
    : VOLUNTEERS;

  /* Expand/collapse the volunteer list below the Student Volunteers card. */
  const toggleVolunteers = () => {
    const panel = panelRef.current;
    const next = !studentOpen;
    setStudentOpen(next);
    if (!panel) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.set(panel, { height: next ? 'auto' : 0, opacity: next ? 1 : 0 });
      return;
    }
    if (next) {
      gsap.fromTo(panel, { height: 0, opacity: 0 }, { height: 'auto', opacity: 1, duration: 0.55, ease: 'power3.inOut' });
      const items = panel.querySelectorAll('.vv-vol-row');
      if (items.length) {
        gsap.fromTo(items, { y: 22, opacity: 0, scale: 0.95 }, { y: 0, opacity: 1, scale: 1, duration: 0.5, stagger: 0.07, delay: 0.15, ease: 'back.out(1.6)' });
      }
    } else {
      gsap.to(panel, { height: 0, opacity: 0, duration: 0.4, ease: 'power3.inOut' });
    }
  };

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
            y: 44, opacity: 0, rotation: i % 2 ? 2 : -2,
            duration: 0.75, ease: 'back.out(1.3)',
            scrollTrigger: { trigger: el, start: 'top 88%', once: true },
          });
        });
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  /* Squad card pointer parallax (fine pointers only; writes CSS vars so it
     never fights the GSAP reveal on the outer card). */
  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const inners = root.current?.querySelectorAll<HTMLElement>('.vv-squad-inner');
    if (!inners?.length) return;
    const cleanups: Array<() => void> = [];
    inners.forEach((inner) => {
      const onMove = (e: PointerEvent) => {
        const r = inner.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        inner.style.setProperty('--ry', `${((px - 0.5) * 6).toFixed(2)}deg`);
        inner.style.setProperty('--rx', `${((0.5 - py) * 5).toFixed(2)}deg`);
        inner.classList.add('is-tilting');
      };
      const onLeave = () => {
        inner.style.setProperty('--rx', '0deg');
        inner.style.setProperty('--ry', '0deg');
        inner.classList.remove('is-tilting');
      };
      inner.addEventListener('pointermove', onMove);
      inner.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        inner.removeEventListener('pointermove', onMove);
        inner.removeEventListener('pointerleave', onLeave);
      });
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  return (
    <div ref={root} className="gallery-page volunteers-page">
      <header className="gallery-header">
        <Link to="/" className="gallery-home"><ArrowLeft size={16} aria-hidden="true" /> <span>MLCOE Sports</span></Link>
        <nav className="gallery-nav" aria-label="Page navigation"><Link to="/#sports">Sports</Link><Link to="/gallery">Gallery</Link><Link to="/volunteers" aria-current="page">Volunteers</Link></nav>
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
            const listContent = group.people.length ? (
              <ul className="vv-people">
                {group.people.map((person) => (
                  <li className="vv-person" key={`${person.name}-${person.role}`}>
                    {person.photo ? (
                      <img className="vv-person-photo" src={person.photo} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="vv-person-photo vv-person-initials" aria-hidden="true">{initials(person.name)}</span>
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
                  onKeyDown={group.volunteers ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleVolunteers(); } } : undefined}
                  tabIndex={group.volunteers ? 0 : undefined}
                  role={group.volunteers ? 'button' : undefined}
                  aria-expanded={group.volunteers ? studentOpen : undefined}
                  aria-controls={group.volunteers ? 'volunteer-list-panel' : undefined}
                  aria-label={group.volunteers ? `${group.title} — ${studentOpen ? 'hide' : 'show'} volunteer list` : undefined}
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
                          className="vv-volunteers-panel"
                          style={{ height: 0, opacity: 0 }}
                          aria-hidden={!studentOpen}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="vv-volunteers-panel-inner">
                            <ul className="vv-vol-list">
                              {studentVolunteers.length ? studentVolunteers.map((volunteer, vi) => (
                                <li
                                  className="vv-vol-row"
                                  key={volunteer.name}
                                  style={{ '--tilt': vi % 2 ? '0.7deg' : '-0.8deg' } as CSSProperties}
                                >
                                  <div className={`vv-vol-inner vv-vol--${volunteer.tint}`}>
                                    <span className="vv-vol-chip" aria-hidden="true">{`0${vi + 1}`}</span>
                                    {volunteer.photo ? (
                                      <img className="vv-vol-avatar" src={volunteer.photo} alt="" loading="lazy" decoding="async" />
                                    ) : (
                                      <span className="vv-vol-avatar" aria-hidden="true">{initials(volunteer.name)}</span>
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
                              )) : (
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
