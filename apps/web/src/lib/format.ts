import type { CheckerState, ErrorClass } from "@tilawa/core";

export const ERROR_LABELS: Record<string, string> = {
  wrong_word: "كلمة خاطئة",
  omitted_word: "كلمة ساقطة",
  added_word: "كلمة زائدة",
  skipped_passage: "مقطع متجاوز",
  out_of_passage: "موضع خارج المقطع",
};

export const CHECKER_STATE_LABELS: Record<CheckerState, string> = {
  suspected: "قيد التأكد",
  confirmed: "مؤكد",
  resolved: "تصحيح ذاتي",
  uncertain: "غير واضح",
};

export const TRACKER_STATE_LABELS: Record<string, string> = {
  idle: "جاهز",
  acquiring: "يبحث عن الموضع",
  locked: "يتابع التلاوة",
  ambiguous: "موضع محتمل",
  lost: "فقد الموضع",
};

export const CLASS_TONES: Record<string, string> = {
  wrong_word: "danger",
  omitted_word: "warn",
  added_word: "warn",
  skipped_passage: "danger",
  out_of_passage: "danger",
};

const HIFZ_CLASSES = new Set([
  "wrong_word",
  "omitted_word",
  "added_word",
  "skipped_passage",
  "out_of_passage",
]);

export function isHifzError(errorClass: string): boolean {
  return HIFZ_CLASSES.has(errorClass);
}

export function errorLabel(errorClass: ErrorClass | string): string {
  return ERROR_LABELS[errorClass] ?? errorClass;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function formatClockMs(ms: number): string {
  return formatDuration(ms);
}
