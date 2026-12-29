export type ProgressTrack = "reading" | "tasmi";

export interface SurahProgressStore {
  /** Highest ayah number reached per surah in Reading/Review mode */
  reading: Record<number, number>;
  /** Highest ayah number reached per surah in Tasmi / Guided Hifz mode */
  tasmi: Record<number, number>;
}

const SURAH_PROGRESS_STORAGE_KEY = "ratil.surah-progress.v1";

function sanitizeTrackMap(raw: unknown): Record<number, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<number, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const surah = Number(key);
    if (
      Number.isInteger(surah) &&
      surah >= 1 &&
      surah <= 114 &&
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= 286
    ) {
      result[surah] = value;
    }
  }
  return result;
}

export function readSurahProgress(): SurahProgressStore {
  try {
    const stored = window.localStorage.getItem(SURAH_PROGRESS_STORAGE_KEY);
    if (!stored) return { reading: {}, tasmi: {} };
    const parsed = JSON.parse(stored) as Record<string, unknown>;
    return {
      reading: sanitizeTrackMap(parsed?.reading),
      tasmi: sanitizeTrackMap(parsed?.tasmi),
    };
  } catch (reason) {
    console.warn("تعذر قراءة تقدم السور المحفوظ.", reason);
    return { reading: {}, tasmi: {} };
  }
}

export function writeSurahProgress(store: SurahProgressStore): void {
  try {
    window.localStorage.setItem(SURAH_PROGRESS_STORAGE_KEY, JSON.stringify(store));
  } catch (reason) {
    console.warn("تعذر حفظ تقدم السور.", reason);
  }
}

/**
 * Updates highest reached ayah for a surah on the given track.
 * Returns null when no update is needed (so callers can skip redundant renders/writes).
 */
export function recordSurahAyahProgress(
  store: SurahProgressStore,
  track: ProgressTrack,
  surah: number,
  ayah: number,
): SurahProgressStore | null {
  if (
    !Number.isInteger(surah) ||
    surah < 1 ||
    surah > 114 ||
    !Number.isInteger(ayah) ||
    ayah < 1
  ) {
    return null;
  }
  const previous = store[track][surah] ?? 0;
  if (ayah <= previous) return null;
  return {
    ...store,
    [track]: {
      ...store[track],
      [surah]: ayah,
    },
  };
}

export function clearTrackProgress(
  store: SurahProgressStore,
  track: ProgressTrack,
): SurahProgressStore {
  return {
    ...store,
    [track]: {},
  };
}
