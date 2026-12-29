/**
 * Layer A (Data) — Exact 15-line Madinah Mushaf (KFGQPC QCF V2, 1421H) layout types & loader.
 *
 * Every page preserves the official 15-line structure (lines 1..15) and exact
 * word/glyph order without CSS reflow or text normalization.
 */

export interface MushafToken {
  /** KFGQPC QCF V2 glyph code for page font p{page}.woff2 */
  k: string;
  /** Authentic Uthmani Hafs text (used for KFGQPC Hafs offline fallback, a11y, and inspection) */
  u: string;
  /** Surah number (1..114) */
  s: number;
  /** Ayah number within Surah */
  a: number;
  /** 1-based QCF token position within the ayah */
  i: number;
  /** Present and equal to 1 when this token is the printed Ayah-end rosette glyph */
  e?: 1;
  /** Mapped Tilawa stable word identifier(s) ("surah:ayah:word") */
  l?: string[];
}

export interface MushafSurahHeaderLine {
  n: number;
  t: "surah";
  s: number;
}

export interface MushafBismillahLine {
  n: number;
  t: "bismillah";
  s: number;
}

export interface MushafAyahLine {
  n: number;
  t: "ayah";
  /** True when the printed Madinah Mushaf centers this line (pages 1–2 or short surah ending) */
  c?: boolean;
  w: MushafToken[];
}

export type MushafLineLayout =
  | MushafSurahHeaderLine
  | MushafBismillahLine
  | MushafAyahLine;

export interface MushafPageLayout {
  /** Page number (1..604) */
  p: number;
  /** Juz number (1..30) */
  j: number;
  /** Hizb number (1..60) */
  h: number;
  /** Rub el Hizb number (1..240) */
  r: number;
  /** Surah numbers present on this page */
  s: number[];
  /** Ordered Madinah Mushaf lines (1..15) */
  lines: MushafLineLayout[];
}

export interface MushafLayoutData {
  version: string;
  source: string;
  fontBaseUrl: string;
  pages: MushafPageLayout[];
}

export function loadMushafLayout(): Promise<MushafLayoutData> {
  return fetch(`${import.meta.env.BASE_URL}mushaf-layout.json`).then((response) => {
    if (!response.ok) {
      throw new Error(`تعذر تحميل تخطيط مصحف المدينة (${response.status})`);
    }
    return response.json() as Promise<MushafLayoutData>;
  });
}
