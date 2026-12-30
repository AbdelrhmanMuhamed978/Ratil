/**
 * Layer B — Word Mapping Engine.
 *
 * Maintains stable word identifiers (`surah:ayah:word`) bridging Layer C
 * (Tilawa Recitation Recognition Engine) and Layer A (Madinah Mushaf 15-Line
 * Rendering Engine) without modifying underlying Quran source text or layout.
 */

import type { WordRef } from "@tilawa/core";
import type {
  DisplayMistake,
  DisplayTajweedEvent,
  Passage,
} from "../hooks/useTilawaSession";
import type { MushafLayoutData, MushafToken } from "./mushafLayout";
import { tajweedTone } from "./tajweed";

export type WordHighlightState =
  | "normal"
  | "current"
  | "expected"
  | "correct"
  | "wrong"
  | "skipped"
  | "uncertain";

export interface MappedWordPosition {
  /** Stable Tilawa identifier (`surah:ayah:word`) */
  id: string;
  surah: number;
  ayah: number;
  wordIndex: number;
  page: number;
  lineNumber: number;
  tokenPosition: number;
  textUthmani: string;
}

export interface WordMappingIndex {
  /** Lookup exact Mushaf (page, line, token) from a Tilawa `surah:ayah:word` ID */
  byWordId: Map<string, MappedWordPosition>;
  /** Lookup first Mushaf page of any `surah:ayah` */
  pageByAyah: Map<string, number>;
  /** Lookup first Mushaf line of any `surah:ayah` */
  lineByAyah: Map<string, number>;
}

export function buildWordMappingIndex(layout: MushafLayoutData): WordMappingIndex {
  const byWordId = new Map<string, MappedWordPosition>();
  const pageByAyah = new Map<string, number>();
  const lineByAyah = new Map<string, number>();

  for (const page of layout.pages) {
    for (const line of page.lines) {
      if (line.t !== "ayah") continue;
      for (const token of line.w) {
        const ayahKey = `${token.s}:${token.a}`;
        if (!pageByAyah.has(ayahKey)) {
          pageByAyah.set(ayahKey, page.p);
          lineByAyah.set(ayahKey, line.n);
        }
        if (token.e || !token.l) continue;
        for (const id of token.l) {
          if (byWordId.has(id)) continue;
          const parts = id.split(":").map(Number);
          byWordId.set(id, {
            id,
            surah: token.s,
            ayah: token.a,
            wordIndex: parts[2] ?? token.i,
            page: page.p,
            lineNumber: line.n,
            tokenPosition: token.i,
            textUthmani: token.u,
          });
        }
      }
    }
  }

  return { byWordId, pageByAyah, lineByAyah };
}

export function isSkippedErrorClass(errorClass: DisplayMistake["errorClass"]): boolean {
  return errorClass === "omitted_word" || errorClass === "skipped_passage";
}

function isLocAtOrBeforeCursor(loc: string, cursor: WordRef): boolean {
  const parts = loc.split(":").map(Number);
  const surah = parts[0];
  const ayah = parts[1];
  const word = parts[2];
  if (surah !== cursor.surah) return surah < cursor.surah;
  if (ayah !== cursor.ayah) return ayah < cursor.ayah;
  return word <= cursor.word;
}

export interface TokenVisualResolution {
  primaryLoc: string;
  state: WordHighlightState;
  mistake: DisplayMistake | undefined;
  tajweed: DisplayTajweedEvent | undefined;
  masked: boolean;
  hinted: boolean;
  selectedMistake: boolean;
  className: string;
}

/**
 * Resolves the exact visual state of a single Mushaf token from stable Tilawa
 * word identifiers, handling both 1-to-1 and rare cross-orthography multi-ID tokens.
 */
export function resolveTokenVisualState(
  token: MushafToken,
  params: {
    observed: string | null;
    expected: string | null;
    observedWordLocations: Set<string>;
    mistakes: Map<string, DisplayMistake>;
    tajweed: Map<string, DisplayTajweedEvent>;
    tasmiSubMode: "free" | "specific" | null;
    passage: Passage | null;
    revealedWordLocations: Set<string>;
    revealUpToWord?: WordRef | null;
    hintedWordLocations: Set<string>;
    selectedMistakeLoc: string | null | undefined;
    revealAll: boolean;
  },
): TokenVisualResolution {
  const locs = token.l && token.l.length > 0 ? token.l : [`${token.s}:${token.a}:${token.i}`];
  const primaryLoc = locs[0];

  const inTasmiPassage =
    params.passage?.surah === token.s &&
    token.a >= params.passage.fromAyah &&
    token.a <= params.passage.toAyah;

  const revealedByCursor =
    Boolean(params.revealUpToWord) &&
    locs.some((loc) => isLocAtOrBeforeCursor(loc, params.revealUpToWord!));
  const isRevealed =
    revealedByCursor || locs.some((loc) => params.revealedWordLocations.has(loc));
  const masked =
    !params.revealAll &&
    ((params.tasmiSubMode === "specific" && inTasmiPassage && !isRevealed) ||
      (params.tasmiSubMode === "free" && !isRevealed));

  let mistake: DisplayMistake | undefined;
  if (!masked) {
    for (const loc of locs) {
      const m = params.mistakes.get(loc);
      if (m && (!mistake || (mistake.state !== "confirmed" && m.state === "confirmed"))) {
        mistake = m;
      }
    }
  }

  let tajweed: DisplayTajweedEvent | undefined;
  if (!masked) {
    for (const loc of locs) {
      const t = params.tajweed.get(loc);
      if (t) {
        tajweed = t;
        break;
      }
    }
  }

  const isCurrent = params.observed !== null && locs.includes(params.observed);
  const isExpected = params.expected !== null && locs.includes(params.expected);
  const isObservedPast = locs.some((loc) => params.observedWordLocations.has(loc));
  const hinted = locs.some((loc) => params.hintedWordLocations.has(loc));
  const selectedMistake =
    Boolean(params.selectedMistakeLoc) && locs.includes(params.selectedMistakeLoc!);

  let state: WordHighlightState = "normal";
  if (mistake) {
    if (mistake.state === "confirmed") {
      state = isSkippedErrorClass(mistake.errorClass) ? "skipped" : "wrong";
    } else {
      state = "uncertain";
    }
  } else if (isCurrent) {
    state = "current";
  } else if (isExpected) {
    state = "expected";
  } else if (isObservedPast) {
    state = "correct";
  }

  const classes = ["q-word"];
  if (isCurrent) classes.push("is-observed");
  else if (isExpected) classes.push("is-expected");
  else if (isObservedPast && !mistake) classes.push("is-correct");

  if (mistake) {
    if (mistake.state === "confirmed") {
      classes.push(isSkippedErrorClass(mistake.errorClass) ? "is-skipped" : "is-wrong");
    } else {
      classes.push("is-uncertain");
    }
    if (selectedMistake) classes.push("is-selected-mistake");
  }

  if (tajweed) {
    classes.push("is-tajweed", `tajweed-${tajweedTone(tajweed.errorClass)}`);
  }
  if (hinted) classes.push("is-hinted");
  if (masked) classes.push("is-masked");

  return {
    primaryLoc,
    state,
    mistake,
    tajweed,
    masked,
    hinted,
    selectedMistake,
    className: classes.join(" "),
  };
}
