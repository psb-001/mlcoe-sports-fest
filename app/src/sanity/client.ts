/* Lightweight, zero-dependency Sanity CMS client for the two
   dashboard-managed public pages: Gallery photos (`galleryPhoto`) and
   Volunteers (`volunteer`). Editors publish documents at /studio and
   the public site reads them directly from Sanity's global CDN.

   One-time setup (see SANITY.md):
   - VITE_SANITY_PROJECT_ID — Project ID from sanity.io/manage
   - VITE_SANITY_DATASET — defaults to "production"; keep it PUBLIC so
     the website can read it without a token (never ship a token to
     the browser). */

export const SANITY_API_VERSION = '2025-02-06';

const rawProjectId = (import.meta.env.VITE_SANITY_PROJECT_ID as string | undefined)?.trim();
export const SANITY_PROJECT_ID =
  rawProjectId && /^[a-z0-9-]+$/i.test(rawProjectId) ? rawProjectId : undefined;

export const SANITY_DATASET =
  (import.meta.env.VITE_SANITY_DATASET as string | undefined)?.trim() || 'production';

export const isSanityConfigured = Boolean(SANITY_PROJECT_ID);

export const sanityConfig = {
  projectId: SANITY_PROJECT_ID,
  dataset: SANITY_DATASET,
  apiVersion: SANITY_API_VERSION,
  isConfigured: isSanityConfigured,
} as const;

/* ---------- Sanity CDN Image URL Builder ---------- */

export interface SanityImageAssetRef {
  _ref?: string;
  _id?: string;
  url?: string;
}

export interface SanityImageObject {
  asset?: SanityImageAssetRef | null;
  hotspot?: { x: number; y: number; width?: number; height?: number } | null;
  crop?: { top: number; bottom: number; left: number; right: number } | null;
}

export type SanityImageSource = string | SanityImageObject | SanityImageAssetRef;

export interface SanityImageUrlOptions {
  width?: number;
  height?: number;
  quality?: number;
  fit?: 'clip' | 'crop' | 'fill' | 'fillmax' | 'max' | 'scale' | 'min';
  auto?: 'format' | false;
}

const IMAGE_ASSET_REF_RE = /^image-([a-zA-Z0-9_-]+)-(\d+)x(\d+)-([a-z0-9]+)$/i;

function extractAssetRef(source: SanityImageSource | null | undefined): {
  ref?: string;
  directUrl?: string;
  hotspot?: { x: number; y: number };
} {
  if (!source) return {};
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return { directUrl: trimmed };
    }
    return { ref: trimmed };
  }
  const obj = source as SanityImageObject & SanityImageAssetRef;
  const asset = obj.asset ?? obj;
  const hotspot =
    obj.hotspot && typeof obj.hotspot.x === 'number' && typeof obj.hotspot.y === 'number'
      ? { x: obj.hotspot.x, y: obj.hotspot.y }
      : undefined;
  return {
    ref: asset?._ref || asset?._id || undefined,
    directUrl: asset?.url || undefined,
    hotspot,
  };
}

function parseImageDimensions(ref?: string): { width: number; height: number } | null {
  if (!ref) return null;
  const match = IMAGE_ASSET_REF_RE.exec(ref);
  if (!match) return null;
  const width = Number(match[2]);
  const height = Number(match[3]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

/**
 * Build an optimized Sanity CDN image URL without pulling in `@sanity/image-url`.
 * Converts `image-<id>-<w>x<h>-<ext>` to:
 * `https://cdn.sanity.io/images/${projectId}/${dataset}/${id}-${w}x${h}.${ext}?...`
 */
export function sanityImageUrl(
  source: SanityImageSource | null | undefined,
  options: SanityImageUrlOptions = {},
): string {
  const { ref, directUrl, hotspot } = extractAssetRef(source);

  let baseUrl = '';
  if (directUrl) {
    baseUrl = directUrl;
  } else if (ref && SANITY_PROJECT_ID) {
    const match = IMAGE_ASSET_REF_RE.exec(ref);
    if (!match) return '';
    const [, id, w, h, ext] = match;
    baseUrl = `https://cdn.sanity.io/images/${SANITY_PROJECT_ID}/${encodeURIComponent(SANITY_DATASET)}/${id}-${w}x${h}.${ext}`;
  } else {
    return '';
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return '';
  }

  if (options.width && Number.isFinite(options.width) && options.width > 0) {
    url.searchParams.set('w', String(Math.round(options.width)));
  }
  if (options.height && Number.isFinite(options.height) && options.height > 0) {
    url.searchParams.set('h', String(Math.round(options.height)));
  }
  if (options.quality && Number.isFinite(options.quality) && options.quality > 0) {
    url.searchParams.set('q', String(Math.min(100, Math.max(1, Math.round(options.quality)))));
  }

  const fit = options.fit ?? 'max';
  url.searchParams.set('fit', fit);

  if (fit === 'crop' && hotspot && options.width && options.height) {
    url.searchParams.set('crop', 'focalpoint');
    url.searchParams.set('fp-x', hotspot.x.toFixed(4));
    url.searchParams.set('fp-y', hotspot.y.toFixed(4));
  }

  if (options.auto !== false) {
    url.searchParams.set('auto', options.auto ?? 'format');
  }

  return url.toString();
}

/* ---------- Native GROQ Fetch Client ---------- */

export async function fetchGroq<T>(query: string, signal?: AbortSignal): Promise<T> {
  if (!SANITY_PROJECT_ID) {
    throw new Error('Sanity is not configured (VITE_SANITY_PROJECT_ID is missing)');
  }

  const endpoint = new URL(
    `https://${SANITY_PROJECT_ID}.apicdn.sanity.co/v${SANITY_API_VERSION}/data/query/${encodeURIComponent(SANITY_DATASET)}`,
  );
  endpoint.searchParams.set('query', query);
  endpoint.searchParams.set('perspective', 'published');

  const response = await fetch(endpoint.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Sanity query failed (${response.status} ${response.statusText})`);
  }

  const payload = (await response.json()) as { result?: T };
  if (payload.result === undefined) {
    throw new Error('Sanity query response missing result payload');
  }

  return payload.result;
}

/* ---------- Gallery ---------- */

export type GalleryPhotoData = {
  id: string;
  src: string;
  thumbSrc?: string;
  width?: number;
  height?: number;
  alt: string;
  sport: string;
  year: string;
  caption: string;
};

export type GalleryPhoto = GalleryPhotoData;

type RawGalleryPhoto = {
  _id: string;
  title?: string | null;
  sport?: string | null;
  year?: string | null;
  alt?: string | null;
  image?: SanityImageSource | null;
};

const GALLERY_GROQ =
  '*[_type == "galleryPhoto" && defined(image)] | order(order asc, _createdAt asc) { _id, title, sport, year, alt, image }';

/**
 * Returns `null` when Sanity is not configured; otherwise returns published
 * gallery photos (possibly `[]`). Throws on HTTP/network errors so
 * TanStack Query can retry and surface clean error states.
 */
export async function fetchGalleryPhotos(
  signal?: AbortSignal,
): Promise<GalleryPhotoData[] | null> {
  if (!isSanityConfigured) return null;

  const docs = await fetchGroq<RawGalleryPhoto[]>(GALLERY_GROQ, signal);
  return docs.flatMap((doc) => {
    if (!doc.image) return [];
    const src = sanityImageUrl(doc.image, { width: 1200, quality: 82, auto: 'format' });
    if (!src) return [];
    const thumbSrc =
      sanityImageUrl(doc.image, { width: 640, quality: 80, auto: 'format' }) || src;
    const dims = parseImageDimensions(extractAssetRef(doc.image).ref);
    const caption = doc.title?.trim() || doc.sport?.trim() || 'MLCOE Sports Fest';
    return [
      {
        id: doc._id,
        src,
        thumbSrc,
        width: dims?.width,
        height: dims?.height,
        alt: doc.alt?.trim() || caption,
        sport: doc.sport?.trim() || 'Sports Fest',
        year: doc.year?.trim() || '',
        caption,
      },
    ];
  });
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

export type VolunteerPerson = VolunteerData;

type RawVolunteer = {
  _id: string;
  name?: string | null;
  role?: string | null;
  group?: string | null;
  phone?: string | null;
  image?: SanityImageSource | null;
};

const VOLUNTEERS_GROQ =
  '*[_type == "volunteer"] | order(group asc, order asc, _createdAt asc) { _id, name, role, group, phone, image }';

/** Same configuration & error contract as `fetchGalleryPhotos`. */
export async function fetchVolunteers(
  signal?: AbortSignal,
): Promise<VolunteerData[] | null> {
  if (!isSanityConfigured) return null;

  const docs = await fetchGroq<RawVolunteer[]>(VOLUNTEERS_GROQ, signal);
  return docs.flatMap((doc) => {
    const name = doc.name?.trim();
    if (!name) return [];
    const group: VolunteerGroup =
      doc.group === 'principal' || doc.group === 'coordinator' || doc.group === 'student'
        ? doc.group
        : 'student';
    const photo = doc.image
      ? sanityImageUrl(doc.image, {
          width: 240,
          height: 240,
          fit: 'crop',
          quality: 82,
          auto: 'format',
        }) || undefined
      : undefined;
    return [
      {
        id: doc._id,
        name,
        role: doc.role?.trim() || '',
        group,
        phone: doc.phone?.trim() || undefined,
        photo,
      },
    ];
  });
}
