import type { WordRef } from "@tilawa/core";

export interface Ayah {
  number: number;
  words: string[];
  page: number;
  juz: number;
}

export interface Surah {
  number: number;
  name: string;
  englishName: string;
  revelationType?: string;
  ayahs: Ayah[];
}

export interface QuranData {
  reference: string;
  surahs: Surah[];
}

export interface PageAyah {
  surah: Surah;
  ayah: Ayah;
}

export interface JuzInfo {
  number: number;
  startPage: number;
  endPage: number;
  firstSurah: Surah;
  firstAyah: number;
  startHizb: number;
  endHizb: number;
}

export interface QuranSearchHit {
  kind: "surah" | "ayah";
  surah: Surah;
  ayahNumber: number;
  page: number;
  juz: number;
  text: string;
}

export interface QuranIndex {
  pageAyahs: Map<number, PageAyah[]>;
  ayahByLocation: Map<string, PageAyah>;
  pageByAyah: Map<string, number>;
  surahByNumber: Map<number, Surah>;
  surahFirstPage: Map<number, number>;
  juzList: JuzInfo[];
  hizbByPage: Map<number, number>;
}

export interface GuidedChunk {
  surah: number;
  fromAyah: number;
  toAyah: number;
  page: number;
  estimatedLines: number;
}

const ESTIMATED_ARABIC_LINE_CAPACITY = 58;
export const TOTAL_PAGES = 604;
export const TOTAL_JUZS = 30;
export const TOTAL_HIZBS = 60;

function ayahTextUnits(ayah: Ayah): number {
  return ayah.words.reduce(
    (total, word) =>
      total + word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "").length + 1,
    0,
  );
}

export function normalizeArabicForSearch(text: string): string {
  return text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function buildGuidedChunks(
  data: QuranData,
  passage: Pick<GuidedChunk, "surah" | "fromAyah" | "toAyah">,
  maxLines = 3,
): GuidedChunk[] {
  const surah = data.surahs.find((item) => item.number === passage.surah);
  if (!surah) return [];

  const ayahs = surah.ayahs.filter(
    (ayah) => ayah.number >= passage.fromAyah && ayah.number <= passage.toAyah,
  );
  const chunks: GuidedChunk[] = [];
  let chunkAyahs: Ayah[] = [];
  let chunkUnits = 0;

  const flushChunk = () => {
    const first = chunkAyahs[0];
    const last = chunkAyahs[chunkAyahs.length - 1];
    if (!first || !last) return;
    chunks.push({
      surah: surah.number,
      fromAyah: first.number,
      toAyah: last.number,
      page: first.page,
      estimatedLines: Math.max(1, Math.ceil(chunkUnits / ESTIMATED_ARABIC_LINE_CAPACITY)),
    });
    chunkAyahs = [];
    chunkUnits = 0;
  };

  for (const ayah of ayahs) {
    const units = ayahTextUnits(ayah);
    const startsNewPage = chunkAyahs.length > 0 && chunkAyahs[0].page !== ayah.page;
    const exceedsLineLimit =
      chunkAyahs.length > 0 &&
      Math.ceil((chunkUnits + units) / ESTIMATED_ARABIC_LINE_CAPACITY) > maxLines;
    if (startsNewPage || exceedsLineLimit) flushChunk();
    chunkAyahs.push(ayah);
    chunkUnits += units;
  }
  flushChunk();

  return chunks;
}

export function loadQuranData(): Promise<QuranData> {
  return fetch(`${import.meta.env.BASE_URL}quran-data.json`).then((response) => {
    if (!response.ok) {
      throw new Error(`تعذر تحميل بيانات المصحف (${response.status})`);
    }
    return response.json() as Promise<QuranData>;
  });
}

export function buildQuranIndex(data: QuranData): QuranIndex {
  const pageAyahs = new Map<number, PageAyah[]>();
  const ayahByLocation = new Map<string, PageAyah>();
  const pageByAyah = new Map<string, number>();
  const surahByNumber = new Map<number, Surah>();
  const surahFirstPage = new Map<number, number>();
  const juzMap = new Map<number, JuzInfo>();

  for (const surah of data.surahs) {
    surahByNumber.set(surah.number, surah);
    if (surah.ayahs[0]) {
      surahFirstPage.set(surah.number, surah.ayahs[0].page);
    }
    for (const ayah of surah.ayahs) {
      const entry = { surah, ayah };
      const ayahKey = `${surah.number}:${ayah.number}`;
      ayahByLocation.set(ayahKey, entry);
      pageByAyah.set(ayahKey, ayah.page);

      const list = pageAyahs.get(ayah.page);
      if (list) list.push(entry);
      else pageAyahs.set(ayah.page, [entry]);

      const existingJuz = juzMap.get(ayah.juz);
      if (!existingJuz) {
        juzMap.set(ayah.juz, {
          number: ayah.juz,
          startPage: ayah.page,
          endPage: ayah.page,
          firstSurah: surah,
          firstAyah: ayah.number,
          startHizb: (ayah.juz - 1) * 2 + 1,
          endHizb: ayah.juz * 2,
        });
      } else {
        if (ayah.page < existingJuz.startPage) existingJuz.startPage = ayah.page;
        if (ayah.page > existingJuz.endPage) existingJuz.endPage = ayah.page;
      }
    }
  }

  const juzList = [...juzMap.values()].sort((a, b) => a.number - b.number);
  const hizbByPage = new Map<number, number>();
  for (const juz of juzList) {
    const midPage = Math.floor((juz.startPage + juz.endPage) / 2);
    for (let p = juz.startPage; p <= juz.endPage; p++) {
      if (!hizbByPage.has(p)) {
        hizbByPage.set(p, p <= midPage ? juz.startHizb : juz.endHizb);
      }
    }
  }

  return {
    pageAyahs,
    ayahByLocation,
    pageByAyah,
    surahByNumber,
    surahFirstPage,
    juzList,
    hizbByPage,
  };
}

export function searchQuran(
  data: QuranData,
  index: QuranIndex,
  rawQuery: string,
  limit = 40,
): QuranSearchHit[] {
  const normalized = normalizeArabicForSearch(rawQuery);
  if (!normalized) return [];

  const hits: QuranSearchHit[] = [];

  // Direct "surah:ayah" numeric jump (e.g., "2:255")
  const colonMatch = rawQuery.trim().match(/^(\d{1,3})\s*[:：]\s*(\d{1,3})$/);
  if (colonMatch) {
    const sNum = Number(colonMatch[1]);
    const aNum = Number(colonMatch[2]);
    const entry = index.ayahByLocation.get(`${sNum}:${aNum}`);
    if (entry) {
      return [
        {
          kind: "ayah",
          surah: entry.surah,
          ayahNumber: entry.ayah.number,
          page: entry.ayah.page,
          juz: entry.ayah.juz,
          text: entry.ayah.words.join(" "),
        },
      ];
    }
  }

  // Match Surahs first
  for (const surah of data.surahs) {
    const surahNorm = normalizeArabicForSearch(surah.name);
    const englishNorm = surah.englishName.toLowerCase();
    if (
      surahNorm.includes(normalized) ||
      englishNorm.includes(normalized) ||
      String(surah.number) === rawQuery.trim()
    ) {
      const firstAyah = surah.ayahs[0];
      hits.push({
        kind: "surah",
        surah,
        ayahNumber: 1,
        page: firstAyah?.page ?? 1,
        juz: firstAyah?.juz ?? 1,
        text: `${surah.name} · ${formatArabicDigits(surah.ayahs.length)} آية`,
      });
      if (hits.length >= limit) return hits;
    }
  }

  // Match verses when query is at least 2 characters
  if (normalized.length < 2) return hits;

  for (const surah of data.surahs) {
    for (const ayah of surah.ayahs) {
      const joined = ayah.words.join(" ");
      if (normalizeArabicForSearch(joined).includes(normalized)) {
        hits.push({
          kind: "ayah",
          surah,
          ayahNumber: ayah.number,
          page: ayah.page,
          juz: ayah.juz,
          text: joined,
        });
        if (hits.length >= limit) return hits;
      }
    }
  }

  return hits;
}

export function getAdjacentAyah(
  data: QuranData | null,
  surahNumber: number,
  ayahNumber: number,
  delta: -1 | 1,
): { surah: number; ayah: number; page: number } | null {
  if (!data) return null;
  const surahIdx = data.surahs.findIndex((s) => s.number === surahNumber);
  if (surahIdx < 0) return null;
  const surah = data.surahs[surahIdx];
  const nextAyahNum = ayahNumber + delta;
  if (nextAyahNum >= 1 && nextAyahNum <= surah.ayahs.length) {
    const target = surah.ayahs[nextAyahNum - 1];
    return { surah: surah.number, ayah: target.number, page: target.page };
  }
  const adjSurah = data.surahs[surahIdx + delta];
  if (!adjSurah) return null;
  const target = delta > 0 ? adjSurah.ayahs[0] : adjSurah.ayahs[adjSurah.ayahs.length - 1];
  if (!target) return null;
  return { surah: adjSurah.number, ayah: target.number, page: target.page };
}

export function pageOfAyah(index: QuranIndex | null, surah: number, ayah: number): number | null {
  if (!index) return null;
  return index.pageByAyah.get(`${surah}:${ayah}`) ?? null;
}

export function wordLocation(ref: WordRef): string {
  return `${ref.surah}:${ref.ayah}:${ref.word}`;
}

export function ayahLocation(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

export function formatArabicDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]);
}

export function clampPage(page: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(TOTAL_PAGES, Math.max(1, Math.trunc(page)));
}

export function surahLabel(surah: Surah): string {
  const readableName = surah.name.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "");
  return `${readableName} \u2066(${formatArabicDigits(surah.number)})\u2069`;
}
