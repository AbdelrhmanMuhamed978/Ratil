import type { CheckerState, ErrorClass } from "@tilawa/core";

export const ERROR_LABELS: Record<string, string> = {
  wrong_word: "استبدال كلمة",
  omitted_word: "كلمة ساقطة",
  added_word: "كلمة زائدة / تكرار",
  skipped_passage: "تجاوز في الترتيب",
  out_of_passage: "خارج المقطع المحدد",
};

export const ERROR_DESCRIPTIONS: Record<string, string> = {
  wrong_word: "قُرئت كلمة مختلفة عن الكلمة المثبتة في المصحف.",
  omitted_word: "تم تجاوز هذه الكلمة دون قراءتها.",
  added_word: "رُصدت كلمة مضافة أو مكررة في هذا الموضع.",
  skipped_passage: "انتقلت التلاوة للأمام مع تجاوز جزء من الآيات.",
  out_of_passage: "خرجت التلاوة عن نطاق السورة أو الآيات المحددة.",
};

export const CHECKER_STATE_LABELS: Record<CheckerState, string> = {
  suspected: "غير متأكد",
  confirmed: "خطأ مؤكد",
  resolved: "تصحيح ذاتي",
  uncertain: "غير واضح",
};

export const TRACKER_STATE_LABELS: Record<string, string> = {
  idle: "جاهز للتلاوة",
  acquiring: "يتعرّف على الموضع",
  locked: "يتابع التلاوة",
  ambiguous: "موضع غير مؤكد",
  lost: "بانتظار صوت واضح",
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

export function errorDescription(errorClass: ErrorClass | string): string {
  return ERROR_DESCRIPTIONS[errorClass] ?? "موضع يحتاج إلى مراجعة.";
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
