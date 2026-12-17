import { createClient } from '@sanity/client';
import { createImageUrlBuilder, type SanityImageSource } from '@sanity/image-url';

/* Sanity CMS connection for the two dashboard-managed pages:
   Gallery photos (`galleryPhoto`) and Volunteers (`volunteer`).
   Editors never touch code — they add/publish documents in the Studio
   at /studio and the site reflects them here.

   One-time setup (see SANITY.md):
   - VITE_SANITY_PROJECT_ID — Project ID from sanity.io/manage
   - VITE_SANITY_DATASET — defaults to "production"; keep it PUBLIC so
     the website can read it without a token (never ship a token to
     the browser). */
export const SANITY_PROJECT_ID =
  (import.meta.env.VITE_SANITY_PROJECT_ID as string | undefined)?.trim() || undefined;
export const SANITY_DATASET =
  (import.meta.env.VITE_SANITY_DATASET as string | undefined)?.trim() || 'production';
export const isSanityConfigured = Boolean(SANITY_PROJECT_ID);

const client = SANITY_PROJECT_ID
  ? createClient({
      projectId: SANITY_PROJECT_ID,
      dataset: SANITY_DATASET,
      apiVersion: '2025-02-06', // pinned per Sanity guidance — never dynamic
      useCdn: true,
      perspective: 'published', // drafts stay hidden until an editor publishes
    })
  : null;

const imageBuilder = SANITY_PROJECT_ID
  ? createImageUrlBuilder({ projectId: SANITY_PROJECT_ID, dataset: SANITY_DATASET })
  : null;

/* ---------- Gallery ---------- */

export type GalleryPhotoData = {
  id: string;
  src: string;
  alt: string;
  sport: string;
  year: string;
  caption: string;
};

type RawGalleryPhoto = {
  _id: string;
  title?: string | null;
  sport?: string | null;
  year?: string | null;
  alt?: string | null;
  image?: SanityImageSource | null;
};

/** Returns null when Sanity is not configured or the fetch fails
    (callers fall back to their built-in state); [] means the CMS is
    connected but no photos are published yet. */
export async function fetchGalleryPhotos(): Promise<GalleryPhotoData[] | null> {
  if (!client || !imageBuilder) return null;
  try {
    const docs = await client.fetch<RawGalleryPhoto[]>(
      `*[_type == "galleryPhoto" && defined(image)] | order(order asc, _createdAt asc) { _id, title, sport, year, alt, image }`,
    );
    return docs.flatMap((doc) => {
      if (!doc.image) return [];
      const caption = doc.title?.trim() || doc.sport?.trim() || 'MLCOE Sports Fest';
      return [
        {
          id: doc._id,
          src: imageBuilder.image(doc.image).width(1200).auto('format').url(),
          alt: doc.alt?.trim() || caption,
          sport: doc.sport?.trim() || 'Sports Fest',
          year: doc.year?.trim() || '',
          caption,
        },
      ];
    });
  } catch {
    return null;
  }
}

/* ---------- Volunteers ---------- */

export type VolunteerGroup = 'principal' | 'coordinator' | 'student';

export type VolunteerData = {
  id: string;
  name: string;
  role: string;
  group: VolunteerGroup;
  phone?: string;
  photo?: string;
};

type RawVolunteer = {
  _id: string;
  name?: string | null;
  role?: string | null;
  group?: string | null;
  phone?: string | null;
  image?: SanityImageSource | null;
};

/** Same null contract as fetchGalleryPhotos. */
export async function fetchVolunteers(): Promise<VolunteerData[] | null> {
  if (!client || !imageBuilder) return null;
  try {
    const docs = await client.fetch<RawVolunteer[]>(
      `*[_type == "volunteer"] | order(group asc, order asc, _createdAt asc) { _id, name, role, group, phone, image }`,
    );
    return docs.flatMap((doc) => {
      const name = doc.name?.trim();
      if (!name) return [];
      const group: VolunteerGroup =
        doc.group === 'principal' || doc.group === 'coordinator' || doc.group === 'student'
          ? doc.group
          : 'student';
      return [
        {
          id: doc._id,
          name,
          role: doc.role?.trim() || '',
          group,
          phone: doc.phone?.trim() || undefined,
          photo: doc.image
            ? imageBuilder.image(doc.image).width(240).height(240).fit('crop').auto('format').url()
            : undefined,
        },
      ];
    });
  } catch {
    return null;
  }
}
