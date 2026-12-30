/**
 * Layer A (Typography) — Official KFGQPC QCF V2 per-page WOFF2 font loader
 * with persistent Browser Cache API storage (works in both dev & production PWA).
 *
 * Each Mushaf page (1..604) has a dedicated KFGQPC glyph font `p{page}.woff2`
 * reproducing the exact printed 1421H Madinah Mushaf calligraphy of Uthman Taha.
 * Pages can be loaded lazily on demand or pre-downloaded as a full 604-page
 * offline font pack into Cache API for zero-latency page turning.
 */

export const DEFAULT_FONT_BASE_URL = "fonts/qcf-v2";
export const TOTAL_QCF_PAGES = 604;
const FONT_CACHE_NAME = "ratil-qcf-v2-fonts";

const loadedPages = new Set<number>();
const inFlight = new Map<number, Promise<boolean>>();

export interface FontPackProgress {
  completed: number;
  failed: number;
  total: number;
  fraction: number;
}

export function isLocalFontBaseUrl(fontBaseUrl = DEFAULT_FONT_BASE_URL): boolean {
  return !/^https?:\/\//i.test(fontBaseUrl);
}

function resolveFontBaseUrl(fontBaseUrl = DEFAULT_FONT_BASE_URL): string {
  const trimmed = fontBaseUrl.replace(/\/$/, "");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  const rel = trimmed.replace(/^\//, "");
  const pathname = `${base}/${rel}`;
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${pathname}`;
  }
  return pathname;
}

export function qcfPageFontFamily(page: number): string {
  return `QCF_V2_P${String(page).padStart(3, "0")}`;
}

export function qcfPageFontUrl(
  page: number,
  fontBaseUrl = DEFAULT_FONT_BASE_URL,
): string {
  return `${resolveFontBaseUrl(fontBaseUrl)}/p${page}.woff2`;
}

export function isQcfPageFontLoaded(page: number): boolean {
  return loadedPages.has(page);
}

async function openFontCache(): Promise<Cache | null> {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(FONT_CACHE_NAME);
  } catch {
    return null;
  }
}

/**
 * Requests persistent browser storage so the OS/browser won't automatically
 * evict cached Tilawa models and QCF V2 Mushaf fonts between visits.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Fetches a page font from Cache API first (instant offline hit), falling back
 * to network and storing the verified response into Cache API for future visits.
 */
async function fetchQcfFontBuffer(
  page: number,
  fontBaseUrl = DEFAULT_FONT_BASE_URL,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  const url = qcfPageFontUrl(page, fontBaseUrl);
  const cache = await openFontCache();

  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        return await cached.arrayBuffer();
      }
    } catch {
      // Fall through to network fetch.
    }
  }

  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    if (cache) {
      // Store a clone in Cache API without blocking buffer read.
      void cache.put(url, response.clone()).catch(() => {});
    }
    return await response.arrayBuffer();
  } catch {
    return null;
  }
}

export function loadQcfPageFont(
  page: number,
  fontBaseUrl = DEFAULT_FONT_BASE_URL,
): Promise<boolean> {
  if (page < 1 || page > TOTAL_QCF_PAGES) return Promise.resolve(false);
  if (loadedPages.has(page)) return Promise.resolve(true);

  const existing = inFlight.get(page);
  if (existing) return existing;

  const family = qcfPageFontFamily(page);

  const promise = (async () => {
    try {
      if (typeof FontFace === "undefined" || !document.fonts) {
        return false;
      }

      const buffer = await fetchQcfFontBuffer(page, fontBaseUrl);
      if (!buffer) return false;

      const face = new FontFace(family, buffer, { display: "swap" });
      const loaded = await face.load();
      document.fonts.add(loaded);
      loadedPages.add(page);
      return true;
    } catch {
      // Offline or unreachable CDN: renderer cleanly uses bundled KFGQPC Uthmanic Hafs.
      return false;
    } finally {
      inFlight.delete(page);
    }
  })();

  inFlight.set(page, promise);
  return promise;
}

export function preloadAdjacentQcfFonts(
  page: number,
  fontBaseUrl = DEFAULT_FONT_BASE_URL,
): void {
  const offsets = [-1, 1, -2, 2];
  for (const offset of offsets) {
    const target = page + offset;
    if (target >= 1 && target <= TOTAL_QCF_PAGES) {
      void loadQcfPageFont(target, fontBaseUrl);
    }
  }
}

/**
 * Counts how many of the 604 QCF V2 page fonts are currently saved in Cache API.
 */
export async function getCachedQcfFontCount(
  fontBaseUrl = DEFAULT_FONT_BASE_URL,
): Promise<number> {
  const cache = await openFontCache();
  if (!cache) return 0;
  try {
    const keys = await cache.keys();
    const prefix = `${resolveFontBaseUrl(fontBaseUrl)}/p`;
    let count = 0;
    for (const req of keys) {
      if (req.url.startsWith(prefix) && req.url.endsWith(".woff2")) {
        count += 1;
      }
    }
    return Math.min(TOTAL_QCF_PAGES, count);
  } catch {
    return 0;
  }
}

/**
 * Downloads all uncached QCF V2 page fonts (1..604) into Cache API concurrently
 * so every Mushaf page renders instantaneously offline and online.
 */
export async function downloadAllQcfFonts(options: {
  fontBaseUrl?: string;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (progress: FontPackProgress) => void;
}): Promise<FontPackProgress> {
  const fontBaseUrl = options.fontBaseUrl ?? DEFAULT_FONT_BASE_URL;
  const concurrency = options.concurrency ?? 10;
  const cache = await openFontCache();

  const existingUrls = new Set<string>();
  if (cache) {
    try {
      const keys = await cache.keys();
      for (const req of keys) existingUrls.add(req.url);
    } catch {
      // Ignore cache key listing failures.
    }
  }

  const missingPages: number[] = [];
  for (let p = 1; p <= TOTAL_QCF_PAGES; p += 1) {
    const url = qcfPageFontUrl(p, fontBaseUrl);
    if (!existingUrls.has(url)) {
      missingPages.push(p);
    }
  }

  let completed = TOTAL_QCF_PAGES - missingPages.length;
  let failed = 0;

  const emit = () => {
    options.onProgress?.({
      completed,
      failed,
      total: TOTAL_QCF_PAGES,
      fraction: completed / TOTAL_QCF_PAGES,
    });
  };
  emit();

  if (missingPages.length === 0) {
    return { completed, failed, total: TOTAL_QCF_PAGES, fraction: 1 };
  }

  let cursor = 0;

  async function worker() {
    while (cursor < missingPages.length) {
      if (options.signal?.aborted) return;
      const pageNum = missingPages[cursor++];
      const url = qcfPageFontUrl(pageNum, fontBaseUrl);
      let ok = false;

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        if (options.signal?.aborted) return;
        try {
          const response = await fetch(url, { signal: options.signal });
          if (response.ok) {
            if (cache) {
              await cache.put(url, response.clone());
            }
            ok = true;
            break;
          }
        } catch {
          if (options.signal?.aborted) return;
        }
      }

      if (ok) completed += 1;
      else failed += 1;
      emit();
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, missingPages.length) }, () => worker()),
  );

  return {
    completed,
    failed,
    total: TOTAL_QCF_PAGES,
    fraction: completed / TOTAL_QCF_PAGES,
  };
}
