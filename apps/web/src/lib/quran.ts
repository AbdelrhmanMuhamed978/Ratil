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

export interface QuranIndex {
  pageAyahs: Map<number, PageAyah[]>;
  ayahByLocation: Map<string, PageAyah>;
  pageByAyah: Map<string, number>;
  surahByNumber: Map<number, Surah>;
}

export interface GuidedChunk {
  surah: number;
  fromAyah: number;
  toAyah: number;
  page: number;
  estimatedLines: number;
}

const ESTIMATED_ARABIC_LINE_CAPACITY = 58;

function ayahTextUnits(ayah: Ayah): number {
  return ayah.words.reduce(
    (total, word) =>
      total + word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "").length + 1,
    0,
  );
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

export const TOTAL_PAGES = 604;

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

  for (const surah of data.surahs) {
    surahByNumber.set(surah.number, surah);
    for (const ayah of surah.ayahs) {
      const entry = { surah, ayah };
      const ayahKey = `${surah.number}:${ayah.number}`;
      ayahByLocation.set(ayahKey, entry);
      pageByAyah.set(ayahKey, ayah.page);

      const list = pageAyahs.get(ayah.page);
      if (list) list.push(entry);
      else pageAyahs.set(ayah.page, [entry]);
    }
  }

  return { pageAyahs, ayahByLocation, pageByAyah, surahByNumber };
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
