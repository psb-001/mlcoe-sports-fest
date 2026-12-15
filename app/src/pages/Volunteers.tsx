import { Link } from 'react-router-dom';
import { ArrowLeft, Users } from 'lucide-react';
import SiteFooter from '../components/SiteFooter';
import './Gallery.css';
import './Volunteers.css';

type Person = { name: string; role: string; photo?: string };
type TeamGroup = { title: string; description: string; people: Person[] };

// Add approved names, roles and photo paths when the college provides them.
const groups: TeamGroup[] = [
  { title: 'Principal', description: 'Our college leadership', people: [] },
  { title: 'Sports coordinator', description: 'Guiding college sports', people: [] },
  { title: 'Faculty', description: 'Supporting the events', people: [] },
  { title: 'Student volunteers', description: 'The team behind the scenes', people: [] },
];

export default function Volunteers() {
  return <div className="gallery-page volunteers-page">
    <header className="gallery-header">
      <Link to="/" className="gallery-home" aria-label="Back to home"><ArrowLeft size={16} aria-hidden="true" /><span>MLCOE Sports</span></Link>
      <nav aria-label="Page navigation" className="gallery-nav"><Link to="/#sports">Sports</Link><Link to="/gallery">Gallery</Link><Link to="/volunteers" aria-current="page">Volunteers</Link></nav>
    </header>
    <main className="gallery-content volunteers-content">
      <div className="gallery-intro volunteers-intro"><div><p className="gallery-kicker">The people behind the games</p><h1>Meet the<br /><em>team.</em></h1></div></div>
      <p className="volunteers-note">Our team details are coming soon.</p>
      <div className="volunteers-groups">
        {groups.map(group => <section className="volunteers-group" key={group.title}>
          <div className="volunteers-group-heading"><div><h2>{group.title}</h2><p>{group.description}</p></div></div>
          {group.people.length ? <ul className="volunteers-list">{group.people.map(person => <li className="volunteer-card" key={`${person.name}-${person.role}`}>
            {person.photo ? <img src={person.photo} alt="" loading="lazy" /> : <span className="volunteer-avatar" aria-hidden="true"><Users size={28} /></span>}
            <div><h3>{person.name}</h3><p>{person.role}</p></div>
          </li>)}</ul> : <div className="volunteers-empty"><Users size={21} aria-hidden="true" /><span>Details coming soon</span></div>}
        </section>)}
      </div>
    </main>
    <SiteFooter />
  </div>;
}
