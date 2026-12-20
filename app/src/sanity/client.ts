/* Lightweight, zero-dependency Sanity CMS client for the two
   dashboard-managed public pages: Gallery photos (`galleryPhoto`) and
   Volunteers (`volunteer`). Editors publish documents at /studio and
   the public site reads them directly from Sanity's global CDN.

   One-time setup (see SANITY.md):
   - VITE_SANITY_PROJECT_ID — Project ID from sanity.io/manage
   - VITE_SANITY_DATASET — defaults to "production"; keep it PUBLIC so
     the website can read it without a token (never ship a token to
     the browser). */

import { ApiError } from '../api/client';

export const SANITY_API_VERSION = '2025-02-06';
const SANITY_FETCH_TIMEOUT_MS = 10_000;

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
const IMAGE_URL_DIMS_RE = /-(\d+)x(\d+)\.[a-z0-9]+$/i;

function extractAssetRef(source: SanityImageSource | null | undefined): {
  ref?: string;
  directUrl?: string;
  hotspot?: { x: number; y: number };
  crop?: { top: number; bottom: number; left: number; right: number };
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
    obj.hotspot &&
    typeof obj.hotspot.x === 'number' &&
    Number.isFinite(obj.hotspot.x) &&
    typeof obj.hotspot.y === 'number' &&
    Number.isFinite(obj.hotspot.y)
      ? { x: obj.hotspot.x, y: obj.hotspot.y }
      : undefined;
  const crop =
    obj.crop &&
    typeof obj.crop.top === 'number' &&
    Number.isFinite(obj.crop.top) &&
    typeof obj.crop.bottom === 'number' &&
    Number.isFinite(obj.crop.bottom) &&
    typeof obj.crop.left === 'number' &&
    Number.isFinite(obj.crop.left) &&
    typeof obj.crop.right === 'number' &&
    Number.isFinite(obj.crop.right)
      ? {
          top: obj.crop.top,
          bottom: obj.crop.bottom,
          left: obj.crop.left,
          right: obj.crop.right,
        }
      : undefined;
  return {
    ref: asset?._ref || asset?._id || undefined,
    directUrl: asset?.url || undefined,
    hotspot,
    crop,
  };
}

function parseImageDimensions(
  ref?: string,
  pathname?: string,
): { width: number; height: number } | null {
  const match = ref
    ? IMAGE_ASSET_REF_RE.exec(ref)
    : pathname
      ? IMAGE_URL_DIMS_RE.exec(pathname)
      : null;
  if (!match) return null;
  const width = Number(ref ? match[2] : match[1]);
  const height = Number(ref ? match[3] : match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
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
  const { ref, directUrl, hotspot, crop } = extractAssetRef(source);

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

  const dims = parseImageDimensions(ref, url.pathname);
  let cropRect: { left: number; top: number; width: number; height: number } | null = null;

  if (crop && dims) {
    const left = Math.max(0, Math.round(crop.left * dims.width));
    const top = Math.max(0, Math.round(crop.top * dims.height));
    const rectWidth = Math.round(dims.width - crop.left * dims.width - crop.right * dims.width);
    const rectHeight = Math.round(dims.height - crop.top * dims.height - crop.bottom * dims.height);
    if (
      rectWidth > 0 &&
      rectHeight > 0 &&
      (left > 0 || top > 0 || rectWidth < dims.width || rectHeight < dims.height)
    ) {
      cropRect = { left, top, width: rectWidth, height: rectHeight };
      url.searchParams.set('rect', `${left},${top},${rectWidth},${rectHeight}`);
    }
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
    const fpX =
      cropRect && dims
        ? clamp01((hotspot.x * dims.width - cropRect.left) / cropRect.width)
        : clamp01(hotspot.x);
    const fpY =
      cropRect && dims
        ? clamp01((hotspot.y * dims.height - cropRect.top) / cropRect.height)
        : clamp01(hotspot.y);
    url.searchParams.set('crop', 'focalpoint');
    url.searchParams.set('fp-x', fpX.toFixed(4));
    url.searchParams.set('fp-y', fpY.toFixed(4));
  }

  if (options.auto !== false) {
    url.searchParams.set('auto', options.auto ?? 'format');
  }

  return url.toString();
}

/* ---------- Native GROQ Fetch Client ---------- */

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export async function fetchGroq<T>(query: string, signal?: AbortSignal): Promise<T> {
  if (!SANITY_PROJECT_ID) {
    throw new ApiError(400, 'Sanity is not configured (VITE_SANITY_PROJECT_ID is missing)');
  }

  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The operation was aborted.', 'AbortError');
  }

  const endpoint = new URL(
    `https://${SANITY_PROJECT_ID}.apicdn.sanity.io/v${SANITY_API_VERSION}/data/query/${encodeURIComponent(SANITY_DATASET)}`,
  );
  endpoint.searchParams.set('query', query);
  endpoint.searchParams.set('perspective', 'published');

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(signal?.reason);
  };
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SANITY_FETCH_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(endpoint.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new ApiError(408, 'Content request timed out. Check your connection and try again.');
      }
      if (isAbortError(err) || signal?.aborted) {
        throw err;
      }
      throw new ApiError(0, 'Could not reach the content server. Check your connection and try again.');
    }

    if (!response.ok) {
      throw new ApiError(
        response.status,
        `Sanity query failed (${response.status}${response.statusText ? ` ${response.statusText}` : ''})`,
      );
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new ApiError(
        502,
        'Unexpected content server response — check your Wi-Fi connection and try again.',
      );
    }

    let payload: { result?: T } | null;
    try {
      payload = (await response.json()) as { result?: T } | null;
    } catch (err) {
      if (timedOut) {
        throw new ApiError(408, 'Content request timed out. Check your connection and try again.');
      }
      if (isAbortError(err) || signal?.aborted) {
        throw err;
      }
      throw new ApiError(
        502,
        'Unexpected content server response — check your Wi-Fi connection and try again.',
      );
    }

    if (!payload || typeof payload !== 'object' || payload.result === undefined) {
      throw new ApiError(502, 'Sanity query response missing result payload');
    }

    return payload.result;
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }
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
  '*[_type == "galleryPhoto" && defined(image)] | order(order asc, _createdAt asc) [0...150] { _id, title, sport, year, alt, image }';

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
  '*[_type == "volunteer"] | order(group asc, order asc, _createdAt asc) [0...150] { _id, name, role, group, phone, image }';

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
