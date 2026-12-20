import { Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import { isSanityConfigured } from '../sanity/client';
import './Studio.css';

/* Truly lazy Sanity Studio chunk: `sanity`, `sanity/bundle.css`, and
   `studioConfig` are ONLY fetched when `isSanityConfigured` is true and
   an editor actually visits /studio. When Sanity is not connected, zero
   Studio JS or CSS is ever downloaded. */
const LazySanityStudio = lazy(async () => {
  const [{ Studio: SanityStudio }, { default: sanityConfig }] = await Promise.all([
    import('sanity'),
    import('../sanity/studioConfig'),
    import('sanity/bundle.css'),
  ]);
  return {
    default: function EmbeddedSanityStudio() {
      return (
        <div className="studio-shell">
          <SanityStudio config={sanityConfig} />
        </div>
      );
    },
  };
});

/* Content dashboard at /studio. Editors sign in with their Sanity
   account and manage Gallery photos + Volunteers — publishing there
   updates /gallery and /volunteers with no code changes. Until
   VITE_SANITY_PROJECT_ID is set (see SANITY.md), this page explains
   the one-time connection instead of crashing. */
export default function StudioPage() {
  if (!isSanityConfigured) {
    return (
      <main className="studio-setup">
        <div className="studio-setup-card">
          <p className="studio-setup-kicker">✦ MLCOE Sports Fest dashboard</p>
          <h1>The content dashboard is not connected yet.</h1>
          <p>
            Gallery photos and volunteer profiles are managed in Sanity at <code>/studio</code> —
            one small connection is needed first:
          </p>
          <ol>
            <li>
              Create a free project at sanity.io/manage and copy its{' '}
              <strong>Project ID</strong>.
            </li>
            <li>
              Set <code>VITE_SANITY_PROJECT_ID</code> in <code>app/.env.local</code> (and in the
              Cloudflare build environment for production), with{' '}
              <code>VITE_SANITY_DATASET=production</code>.
            </li>
            <li>Redeploy, then open <code>/studio</code> and sign in.</li>
          </ol>
          <p>Full steps: <code>app/SANITY.md</code>.</p>
          <Link className="studio-setup-home" to="/">← Back to the site</Link>
        </div>
      </main>
    );
  }

  return (
    <Suspense
      fallback={
        <main className="studio-setup" role="status">
          <div className="studio-setup-card">
            <p className="studio-setup-kicker">✦ MLCOE Sports Fest dashboard</p>
            <h1>Loading Sanity Studio…</h1>
          </div>
        </main>
      }
    >
      <LazySanityStudio />
    </Suspense>
  );
}
