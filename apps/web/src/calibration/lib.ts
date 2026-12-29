import type {
  CheckerEvent,
  CheckerState,
  EngineEvent,
  PronunciationConfig,
  WordRef,
} from "@tilawa/core";
import type { QuranData } from "../lib/quran";

import {
  PRONUNCIATION_CLASSES,
  PRONUNCIATION_GROUPS,
  PRONUNCIATION_LABELS,
  isPronunciationClass,
  type PronunciationClass,
} from "../lib/tajweed";

export {
  PRONUNCIATION_CLASSES,
  PRONUNCIATION_GROUPS,
  PRONUNCIATION_LABELS,
  isPronunciationClass,
};
export type { PronunciationClass };

export const CALIBRATION_SCHEMA = "ratil-tajweed-calibration/v1";

export const HIFZ_CLASSES = [
  "wrong_word",
  "omitted_word",
  "added_word",
  "skipped_passage",
  "out_of_passage",
] as const;

export const HIFZ_LABELS: Record<string, string> = {
  wrong_word: "كلمة خاطئة",
  omitted_word: "كلمة ساقطة",
  added_word: "كلمة زائدة",
  skipped_passage: "مقطع متجاوز",
  out_of_passage: "خارج المقطع",
};

export const STATE_LABELS: Record<CheckerState, string> = {
  suspected: "قيد التأكد",
  confirmed: "مؤكد",
  resolved: "تصحيح ذاتي",
  uncertain: "غير واضح",
};

export const VALUE_LABELS: Record<string, string> = {
  mofakham: "مفخّم",
  moraqaq: "مرقّق",
  kubra: "كبرى",
  sughra: "صغرى",
};

export function valueLabel(value: string | undefined): string {
  if (!value) return "—";
  return VALUE_LABELS[value] ?? value;
}

export function classLabel(value: string): string {
  return isPronunciationClass(value)
    ? PRONUNCIATION_LABELS[value]
    : (HIFZ_LABELS[value] ?? value);
}

export type Verdict = "tp" | "fp" | "unsure";

export const VERDICT_LABELS: Record<Verdict, string> = {
  tp: "خطأ حقيقي",
  fp: "إنذار خاطئ",
  unsure: "غير متأكد",
};

export type PolicyMode = "permissive" | "default" | "custom";

export interface CalibrationPolicy {
  minConf: number;
  slipNeed: number;
  gemProbBelow: number;
  gemRatioBelow: number;
  articulatoryBelow: number;
  maddShort: number;
  alpha: number;
  agreeShare: number;
}

export const PERMISSIVE_POLICY: CalibrationPolicy = {
  minConf: 0,
  slipNeed: 1,
  gemProbBelow: 0.99,
  gemRatioBelow: 0.99,
  articulatoryBelow: 0.99,
  maddShort: 1,
  alpha: 0.5,
  agreeShare: 0.5,
};

export const DEFAULT_POLICY: CalibrationPolicy = {
  minConf: 0.75,
  slipNeed: 5,
  gemProbBelow: 0.25,
  gemRatioBelow: 0.85,
  articulatoryBelow: 0.2,
  maddShort: 1.6,
  alpha: 0.5,
  agreeShare: 0.5,
};

export function resolvePolicy(mode: PolicyMode, custom: CalibrationPolicy): CalibrationPolicy {
  if (mode === "permissive") return { ...PERMISSIVE_POLICY };
  if (mode === "default") return { ...DEFAULT_POLICY };
  return { ...custom };
}

export function buildPronunciationConfig(
  policy: CalibrationPolicy,
  classes: readonly PronunciationClass[],
): PronunciationConfig {
  return {
    classes,
    minConf: policy.minConf,
    slipNeed: policy.slipNeed,
    alpha: policy.alpha,
    agreeShare: policy.agreeShare,
    maddShort: policy.maddShort,
    gemProbBelow: policy.gemProbBelow,
    gemRatioBelow: policy.gemRatioBelow,
    articulatoryBelow: policy.articulatoryBelow,
  };
}

export interface Passage {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export type SourceKind = "reference" | "upload";
export type ExpectedQuality = "clean" | "errors" | "unknown";

export interface SourceInfo {
  kind: SourceKind;
  label: string;
  fileName?: string;
  url?: string;
  durationSec: number;
  sampleRate: number;
  silenceMs: number;
  ayahCount?: number;
}

export interface EngineInfo {
  id: string;
  backend: string;
  tier: string;
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  userAgent: string;
}

export interface RunMetrics {
  audioSec: number;
  processingMs: number;
  rtf: number;
  checkerEvents: number;
  pronunciationEvents: number;
  hifzEvents: number;
  positionsLocked: number;
}

export interface PronEventRecord {
  id: string;
  errorClass: PronunciationClass;
  state: CheckerState;
  states: CheckerState[];
  timeMs: number;
  location: WordRef;
  wordText: string;
  ayahText: string;
  confidence: number;
  expected?: string;
  observed?: string;
  verdict: Verdict | null;
  note: string;
}

export interface HifzEventRecord {
  id: string;
  errorClass: string;
  state: CheckerState;
  states: CheckerState[];
  timeMs: number;
  location: WordRef;
  wordText: string;
  confidence: number;
  expected?: string;
  observed?: string;
}

export interface MissedRecord {
  id: string;
  errorClass: PronunciationClass;
  location: WordRef;
  wordText: string;
  note: string;
}

export interface SavedRun {
  id: string;
  createdAt: string;
  passage: Passage;
  tier: string;
  policyMode: PolicyMode;
  policy: CalibrationPolicy;
  classes: PronunciationClass[];
  source: SourceInfo;
  engine: EngineInfo;
  expectedQuality: ExpectedQuality;
  reciterLabel: string;
  notes: string;
  metrics: RunMetrics;
  positions: {
    locked: number;
    first: WordRef | null;
    last: WordRef | null;
  };
  events: PronEventRecord[];
  hifzEvents: HifzEventRecord[];
  missed: MissedRecord[];
}

export interface CalibrationExport {
  schema: typeof CALIBRATION_SCHEMA;
  exportedAt: string;
  environment: {
    userAgent: string;
    crossOriginIsolated: boolean;
    hardwareConcurrency: number;
    deviceMemory?: number;
  };
  runs: SavedRun[];
}

export interface WordLookup {
  word(ref: WordRef): string;
  ayah(ref: WordRef): string;
}

export function buildWordLookup(data: QuranData): WordLookup {
  const ayahs = new Map<string, string[]>();
  for (const surah of data.surahs) {
    for (const ayah of surah.ayahs) {
      ayahs.set(`${surah.number}:${ayah.number}`, ayah.words);
    }
  }

  return {
    word(ref) {
      return ayahs.get(`${ref.surah}:${ref.ayah}`)?.[ref.word - 1] ?? "";
    },
    ayah(ref) {
      return ayahs.get(`${ref.surah}:${ref.ayah}`)?.join(" ") ?? "";
    },
  };
}

export function passageWordCount(data: QuranData, passage: Passage): number {
  const surah = data.surahs.find((item) => item.number === passage.surah);
  if (!surah) return 0;
  return surah.ayahs
    .filter((ayah) => ayah.number >= passage.fromAyah && ayah.number <= passage.toAyah)
    .reduce((total, ayah) => total + ayah.words.length, 0);
}

export interface PassageAyah {
  ayah: number;
  words: Array<{ ref: WordRef; text: string }>;
}

export function passageAyahWords(data: QuranData, passage: Passage): PassageAyah[] {
  const surah = data.surahs.find((item) => item.number === passage.surah);
  if (!surah) return [];
  return surah.ayahs
    .filter((ayah) => ayah.number >= passage.fromAyah && ayah.number <= passage.toAyah)
    .map((ayah) => ({
      ayah: ayah.number,
      words: ayah.words.map((text, index) => ({
        ref: { surah: passage.surah, ayah: ayah.number, word: index + 1 },
        text,
      })),
    }));
}

export function groupCheckerEvents(
  events: EngineEvent[],
  lookup: WordLookup,
): { pronunciation: PronEventRecord[]; hifz: HifzEventRecord[] } {
  const grouped = new Map<
    string,
    { event: CheckerEvent; states: CheckerState[] }
  >();

  for (const event of events) {
    if (event.type !== "checker") continue;
    const existing = grouped.get(event.id);
    if (existing) {
      existing.event = event;
      existing.states.push(event.state);
    } else {
      grouped.set(event.id, { event, states: [event.state] });
    }
  }

  const pronunciation: PronEventRecord[] = [];
  const hifz: HifzEventRecord[] = [];

  for (const { event, states } of grouped.values()) {
    const wordText = lookup.word(event.location);
    const ayahText = lookup.ayah(event.location);

    if (isPronunciationClass(event.errorClass)) {
      pronunciation.push({
        id: event.id,
        errorClass: event.errorClass,
        state: event.state,
        states,
        timeMs: event.timeMs,
        location: event.location,
        wordText,
        ayahText,
        confidence: event.confidence,
        expected: event.expected,
        observed: event.observed,
        verdict: null,
        note: "",
      });
    } else if ((HIFZ_CLASSES as readonly string[]).includes(event.errorClass)) {
      hifz.push({
        id: event.id,
        errorClass: event.errorClass,
        state: event.state,
        states,
        timeMs: event.timeMs,
        location: event.location,
        wordText,
        confidence: event.confidence,
        expected: event.expected,
        observed: event.observed,
      });
    }
  }

  pronunciation.sort((a, b) => a.timeMs - b.timeMs);
  hifz.sort((a, b) => a.timeMs - b.timeMs);
  return { pronunciation, hifz };
}

export function expectedEqualsObserved(record: PronEventRecord): boolean {
  return Boolean(
    record.expected && record.observed && record.expected === record.observed,
  );
}

export function downmixAudio(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels;
  if (channels <= 1) return buffer.getChannelData(0).slice();

  const length = buffer.length;
  const mixed = new Float32Array(length);
  for (let channel = 0; channel < channels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      mixed[index] += data[index] / channels;
    }
  }
  return mixed;
}

export function mergeAudioChunks(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

export function silence(seconds: number, sampleRate: number): Float32Array {
  return new Float32Array(Math.max(0, Math.round(seconds * sampleRate)));
}

export function makeId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${random}`;
}

export function wordKey(ref: WordRef): string {
  return `${ref.surah}:${ref.ayah}:${ref.word}`;
}

export function parseWordKey(key: string): WordRef | null {
  const [surah, ayah, word] = key.split(":").map(Number);
  if (!surah || !ayah || !word) return null;
  return { surah, ayah, word };
}

export function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ar", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function expectedQualityLabel(value: ExpectedQuality): string {
  if (value === "clean") return "تلاوة سليمة";
  if (value === "errors") return "تحتوي أخطاء";
  return "غير محدّد";
}

export function summarizeRun(run: SavedRun) {
  const judged = run.events.filter((event) => event.verdict === "tp" || event.verdict === "fp");
  const tp = judged.filter((event) => event.verdict === "tp").length;
  const fp = judged.filter((event) => event.verdict === "fp").length;
  const unsure = run.events.filter((event) => event.verdict === "unsure").length;
  const unjudged = run.events.filter(
    (event) =>
      (!event.verdict) &&
      (event.state === "confirmed" || event.state === "uncertain"),
  ).length;
  const fn = run.missed.length;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  return { tp, fp, fn, unsure, unjudged, precision, recall };
}

export function validateExport(input: unknown): CalibrationExport | null {
  if (!input || typeof input !== "object") return null;
  const candidate = input as Partial<CalibrationExport>;
  if (candidate.schema !== CALIBRATION_SCHEMA || !Array.isArray(candidate.runs)) {
    return null;
  }
  return candidate as CalibrationExport;
}

export function environmentInfo() {
  return {
    userAgent: navigator.userAgent,
    crossOriginIsolated: self.crossOriginIsolated,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory:
      "deviceMemory" in navigator
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined,
  };
}
