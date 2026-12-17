import { defineConfig } from 'sanity';
import { structureTool } from 'sanity/structure';
import { SANITY_DATASET, SANITY_PROJECT_ID } from './client';
import { schemaTypes } from './schemaTypes';

/* Embedded Studio config — the dashboard editors use lives at
   /studio on this site's own domain (see src/pages/Studio.tsx).
   When no Project ID is set the Studio page shows setup instructions
   instead of rendering this config. */
export default defineConfig({
  name: 'default',
  title: 'MLCOE Sports Fest',
  projectId: SANITY_PROJECT_ID ?? '',
  dataset: SANITY_DATASET,
  basePath: '/studio',
  plugins: [structureTool()],
  schema: { types: schemaTypes },
});
