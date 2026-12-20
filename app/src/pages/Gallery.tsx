import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowLeftRight, Camera, X } from 'lucide-react';
import { gsap, ScrollTrigger } from '../lib/motion';
import { useLenis } from '../lib/SmoothScrollProvider';
import { queryKeys } from '../api/queryClient';
import SiteFooter from '../components/SiteFooter';
import { VolunteerLink } from '../components/VolunteerTransition';
import { fetchGalleryPhotos, isSanityConfigured, type GalleryPhoto } from '../sanity/client';
import './Gallery.css';

// Photos come from Sanity (`galleryPhoto` documents, managed at /studio) —
// editors publish there and the archive updates with no code changes.
// Until Sanity is connected (VITE_SANITY_PROJECT_ID, see SANITY.md) the
// page keeps its "coming soon" poster-wall state.

/* Archive categories shown as frames until photos land — colours and order
   mirror the landing sports lineup (SPORT_ART_COLORS in LandingPage). */
const SPORT_FRAMES: Array<[string, string]> = [
  ['Football', '#bfe0ff'], ['Cricket', '#ffe49a'], ['Volleyball', '#ffb59d'], ['Kabaddi', '#ffc9d9'],
  ['Kho-Kho', '#b9efd2'], ['Badminton', '#d9ccff'], ['Table Tennis', '#a8e6f5'], ['Chess', '#d8dbe8'],
];
const FRAME_TILTS = ['-1.6deg', '1.3deg', '-0.9deg', '1.8deg', '1.1deg', '-1.4deg', '1.6deg', '-1.1deg'];

export default function Gallery() {
  const [sport, setSport] = useState('All sports');
  const [year, setYear] = useState('All years');
  const [selected, setSelected] = useState<GalleryPhoto | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lenis = useLenis();

  const {
    data,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.sanity.gallery,
    queryFn: ({ signal }) => fetchGalleryPhotos(signal),
    enabled: isSanityConfigured,
    staleTime: 5 * 60_000,
  });

  const loadingCms = isSanityConfigured && isLoading;
  const photos = useMemo(() => data ?? [], [data]);
  const sports = useMemo(() => [...new Set(photos.map((photo) => photo.sport))].sort(), [photos]);
  const years = useMemo(
    () => [...new Set(photos.map((photo) => photo.year).filter(Boolean))].sort().reverse(),
    [photos],
  );
  const filtered = useMemo(
    () =>
      photos.filter(
        (photo) =>
          (sport === 'All sports' || photo.sport === sport) &&
          (year === 'All years' || photo.year === year),
      ),
    [photos, sport, year],
  );

  /* Lightbox dialog open/close + Lenis scroll lock so background never scrolls behind the modal. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected) {
      if (!dialog.open) dialog.showModal();
      lenis?.stop();
    } else {
      if (dialog.open) dialog.close();
      lenis?.start();
    }
    return () => {
      lenis?.start();
    };
  }, [selected, lenis]);

  /* Header + intro entrance: plays once on mount. */
  useEffect(() => {
    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const tl = gsap.timeline({ defaults: { ease: 'back.out(1.6)' } });
        tl.from('.gallery-header > *', { y: -16, opacity: 0, stagger: 0.08, duration: 0.5, ease: 'power3.out' })
          .from('.gallery-intro .gallery-kicker', { scale: 0, rotation: -24, opacity: 0, duration: 0.5 }, '-=0.2')
          .from('.gallery-intro h1', { y: 44, rotation: -1.5, opacity: 0, duration: 0.7, ease: 'back.out(1.4)' }, '-=0.25')
          .from('.gallery-intro-side', { y: 20, opacity: 0, duration: 0.55, ease: 'power3.out' }, '-=0.35');
      });
      return () => media.revert();
    }, root);
    return () => ctx.revert();
  }, []);

  /* Content reveal (poster wall OR photo grid): runs once Sanity settles so
     ScrollTrigger attaches to the actual rendered DOM nodes instead of racing
     the async fetch. Uses scoped `root.current` queries rather than global `document`. */
  useEffect(() => {
    if (loadingCms || isError) return;
    const container = root.current;
    if (!container) return;

    const ctx = gsap.context(() => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        if (container.querySelector('.gallery-empty-message')) {
          const tl = gsap.timeline({ defaults: { ease: 'back.out(1.6)' } });
          tl.from('.g-frame', {
            y: 40,
            opacity: 0,
            rotation: () => gsap.utils.random(-4, 4),
            duration: 0.6,
            stagger: 0.06,
          }).from(
            '.gallery-empty-message',
            { scale: 0.7, opacity: 0, rotation: -6, y: 24, duration: 0.7, ease: 'elastic.out(1, 0.6)' },
            '-=0.35',
          );
        }
        const grid = container.querySelector('.gallery-grid');
        if (grid) {
          gsap.from('.gallery-grid li', {
            y: 36,
            opacity: 0,
            duration: 0.6,
            stagger: 0.06,
            ease: 'back.out(1.4)',
            clearProps: 'transform,opacity',
            scrollTrigger: { trigger: grid, start: 'top 85%', once: true },
          });
        }
      });
      return () => media.revert();
    }, root);

    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => {
      cancelAnimationFrame(raf);
      ctx.revert();
    };
  }, [loadingCms, isError, photos.length]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(raf);
  }, [filtered.length]);

  return (
    <div ref={root} className="gallery-page">
      <header className="gallery-header">
        <Link to="/" className="gallery-home">
          <ArrowLeft size={16} aria-hidden="true" /> <span>MLCOE Sports</span>
        </Link>
        <nav aria-label="Gallery navigation" className="gallery-nav">
          <Link to="/#sports">Sports</Link>
          <Link to="/gallery" aria-current="page">Gallery</Link>
          <VolunteerLink>Volunteers</VolunteerLink>
        </nav>
      </header>
      <main className="gallery-content">
        <div className="gallery-intro">
          <div>
            <p className="gallery-kicker"><span aria-hidden="true">✦</span> MLCOE sports archive</p>
            <h1>Moments from<br /><em>the ground.</em></h1>
          </div>
          <div className="gallery-intro-side">
            <p>Frames from every whistle, every final — the archive of MLCOE sports, opening soon.</p>
            <ul className="gallery-stats">
              <li><strong>08</strong> sports covered</li>
              <li>
                {loadingCms
                  ? 'Loading archive…'
                  : photos.length > 0
                    ? `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'} in the archive`
                    : 'Photos dropping soon'}
              </li>
            </ul>
          </div>
        </div>
        {loadingCms ? (
          <p className="gallery-no-results" role="status">Loading photos from the gallery…</p>
        ) : isSanityConfigured && isError ? (
          <div className="gallery-error" role="alert">
            <p>Couldn&rsquo;t load photos from the gallery right now. Please try again in a moment.</p>
            <button type="button" className="gallery-retry" onClick={() => void refetch()}>
              Try again
            </button>
          </div>
        ) : photos.length > 0 ? (
          <>
            <div className="gallery-controls" aria-label="Filter gallery">
              <label>
                Sport{' '}
                <select value={sport} onChange={(event) => setSport(event.target.value)}>
                  <option>All sports</option>
                  {sports.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label>
                Year{' '}
                <select value={year} onChange={(event) => setYear(event.target.value)}>
                  <option>All years</option>
                  {years.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <span>{filtered.length} {filtered.length === 1 ? 'photo' : 'photos'}</span>
            </div>
            {filtered.length ? (
              <ul className="gallery-grid">
                {filtered.map((photo) => (
                  <li key={photo.id}>
                    <figure className="gallery-card">
                      <button
                        type="button"
                        className="gallery-photo"
                        onClick={() => setSelected(photo)}
                        aria-label={`View ${photo.alt}`}
                      >
                        <img
                          src={photo.thumbSrc ?? photo.src}
                          srcSet={
                            photo.thumbSrc && photo.thumbSrc !== photo.src
                              ? `${photo.thumbSrc} 640w, ${photo.src} 1200w`
                              : undefined
                          }
                          sizes="(max-width: 800px) 46vw, 320px"
                          width={photo.width}
                          height={photo.height}
                          alt={photo.alt}
                          loading="lazy"
                          decoding="async"
                        />
                        <span className="gallery-sport-chip">{photo.sport}</span>
                        <span className="gallery-corner-star" aria-hidden="true">✦</span>
                      </button>
                      <figcaption>
                        <span>{photo.caption}</span>
                        <span>{photo.year}</span>
                      </figcaption>
                    </figure>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="gallery-no-results">No photos match these filters.</p>
            )}
          </>
        ) : (
          <section className="gallery-empty" aria-labelledby="gallery-empty-title">
            <div className="g-frames" aria-hidden="true">
              {SPORT_FRAMES.map(([name, color], i) => (
                <div className="g-frame" key={name}>
                  <figure className="g-frame-card" style={{ '--tilt': FRAME_TILTS[i % FRAME_TILTS.length] } as CSSProperties}>
                    <div className="g-frame-art" style={{ backgroundColor: color }}>
                      <span className="g-frame-num">{`0${i + 1}`}</span>
                      <span className="g-frame-star">✦</span>
                      <span className="g-frame-icon"><Camera size={26} strokeWidth={1.8} /></span>
                    </div>
                    <figcaption><strong>{name}</strong><span>Coming soon</span></figcaption>
                  </figure>
                </div>
              ))}
            </div>
            <div className="gallery-empty-message">
              <div className="gallery-camera"><Camera size={24} strokeWidth={1.5} aria-hidden="true" /></div>
              <h2 id="gallery-empty-title">The gallery is coming soon.</h2>
              <p>Photos from our college sports events will be here soon.</p>
              <div className="gallery-empty-actions">
                <Link to="/#sports">Explore the sports <span aria-hidden="true">↗</span></Link>
                <VolunteerLink className="gallery-empty-ghost">Meet the crew <span aria-hidden="true">↗</span></VolunteerLink>
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
      <dialog
        className="gallery-dialog"
        data-lenis-prevent
        ref={dialogRef}
        onClose={() => setSelected(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setSelected(null);
        }}
      >
        {selected && (
          <div className="gallery-viewer">
            <button
              type="button"
              className="gallery-close"
              onClick={() => setSelected(null)}
              aria-label="Close photo"
            >
              <X size={20} />
            </button>
            <img
              src={selected.src}
              width={selected.width}
              height={selected.height}
              alt={selected.alt}
              decoding="async"
            />
            <div className="gallery-viewer-info">
              <span><ArrowLeftRight size={15} aria-hidden="true" /> {selected.sport}</span>
              <p>{selected.caption}</p>
              <span>{selected.year}</span>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
