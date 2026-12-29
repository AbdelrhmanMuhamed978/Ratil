export interface QuranBookmark {
  id: string;
  page: number;
  surah: number;
  ayah: number | null;
  surahName: string;
  createdAt: string;
}

export interface LastReadingPosition {
  page: number;
  surah: number;
  ayah: number;
  surahName: string;
  updatedAt: string;
}

const BOOKMARKS_KEY = "ratil.bookmarks.v1";
const LAST_POSITION_KEY = "ratil.last-position.v1";
const MAX_BOOKMARKS = 100;

export function readBookmarks(): QuranBookmark[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QuranBookmark =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as QuranBookmark).id === "string" &&
        typeof (item as QuranBookmark).page === "number" &&
        typeof (item as QuranBookmark).surah === "number" &&
        typeof (item as QuranBookmark).surahName === "string",
    );
  } catch {
    return [];
  }
}

export function writeBookmarks(bookmarks: QuranBookmark[]): void {
  try {
    window.localStorage.setItem(
      BOOKMARKS_KEY,
      JSON.stringify(bookmarks.slice(0, MAX_BOOKMARKS)),
    );
  } catch (reason) {
    console.warn("تعذر حفظ العلامات المرجعية.", reason);
  }
}

export function bookmarkIdForPage(page: number): string {
  return `page:${page}`;
}

export function bookmarkIdForAyah(surah: number, ayah: number): string {
  return `ayah:${surah}:${ayah}`;
}

export function readLastPosition(): LastReadingPosition | null {
  try {
    const raw = window.localStorage.getItem(LAST_POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastReadingPosition>;
    if (
      typeof parsed.page === "number" &&
      typeof parsed.surah === "number" &&
      typeof parsed.ayah === "number" &&
      typeof parsed.surahName === "string"
    ) {
      return {
        page: parsed.page,
        surah: parsed.surah,
        ayah: parsed.ayah,
        surahName: parsed.surahName,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLastPosition(position: LastReadingPosition): void {
  try {
    window.localStorage.setItem(LAST_POSITION_KEY, JSON.stringify(position));
  } catch {
    // Ignore storage quota errors.
  }
}
