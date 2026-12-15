import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowLeftRight, Camera, X } from 'lucide-react';
import SiteFooter from '../components/SiteFooter';
import './Gallery.css';

// Add college photographs here when they are available. Image paths are relative to public/.
type GalleryPhoto = { src: string; alt: string; sport: string; year: string; caption: string };
const photos: GalleryPhoto[] = [];

export default function Gallery() {
  const [sport, setSport] = useState('All sports');
  const [year, setYear] = useState('All years');
  const [selected, setSelected] = useState<GalleryPhoto | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sports = [...new Set(photos.map(photo => photo.sport))].sort();
  const years = [...new Set(photos.map(photo => photo.year))].sort().reverse();
  const filtered = photos.filter(photo => (sport === 'All sports' || photo.sport === sport) && (year === 'All years' || photo.year === year));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  return (
    <div className="gallery-page">
      <header className="gallery-header">
        <Link to="/" className="gallery-home"><ArrowLeft size={16} aria-hidden="true" /> <span>MLCOE Sports</span></Link>
        <nav aria-label="Gallery navigation" className="gallery-nav"><Link to="/#sports">Sports</Link><Link to="/gallery" aria-current="page">Gallery</Link><Link to="/volunteers">Volunteers</Link></nav>
      </header>
      <main className="gallery-content">
        <div className="gallery-intro">
          <div><p className="gallery-kicker">MLCOE sports archive</p><h1>Moments from<br /><em>the ground.</em></h1></div>
        </div>
        {photos.length > 0 ? (
          <>
            <div className="gallery-controls" aria-label="Filter gallery">
              <label>Sport <select value={sport} onChange={event => setSport(event.target.value)}><option>All sports</option>{sports.map(item => <option key={item}>{item}</option>)}</select></label>
              <label>Year <select value={year} onChange={event => setYear(event.target.value)}><option>All years</option>{years.map(item => <option key={item}>{item}</option>)}</select></label>
              <span>{filtered.length} {filtered.length === 1 ? 'photo' : 'photos'}</span>
            </div>
            {filtered.length ? <ul className="gallery-grid">{filtered.map(photo => <li key={photo.src}><figure><button type="button" className="gallery-photo" onClick={() => setSelected(photo)} aria-label={`View ${photo.alt}`}><img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" /></button><figcaption><span>{photo.caption}</span><span>{photo.sport} · {photo.year}</span></figcaption></figure></li>)}</ul> : <p className="gallery-no-results">No photos match these filters.</p>}
          </>
        ) : (
          <section className="gallery-empty" aria-labelledby="gallery-empty-title">
            <div className="gallery-empty-grid" aria-hidden="true"><span /><span /><span /><span /></div>
            <div className="gallery-empty-message"><div className="gallery-camera"><Camera size={24} strokeWidth={1.5} aria-hidden="true" /></div><h2 id="gallery-empty-title">The gallery is coming soon.</h2><p>Photos from our college sports events will be here soon.</p><Link to="/#sports">Explore the sports <span aria-hidden="true">↗</span></Link></div>
          </section>
        )}
      </main>
      <SiteFooter />
      <dialog className="gallery-dialog" ref={dialogRef} onClose={() => setSelected(null)} onClick={event => { if (event.target === event.currentTarget) setSelected(null); }}>
        {selected && <div className="gallery-viewer"><button type="button" className="gallery-close" onClick={() => setSelected(null)} aria-label="Close photo"><X size={20} /></button><img src={selected.src} alt={selected.alt} /><div className="gallery-viewer-info"><span><ArrowLeftRight size={15} aria-hidden="true" /> {selected.sport}</span><p>{selected.caption}</p><span>{selected.year}</span></div></div>}
      </dialog>
    </div>
  );
}
