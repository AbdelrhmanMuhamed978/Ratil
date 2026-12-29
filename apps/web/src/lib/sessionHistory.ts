import type { TierName } from "../hooks/useTilawaSession";

export type SessionActivity = "reading" | "tasmi" | "hifz";

export interface SessionHistoryDetail {
  id: string;
  completedAt: string;
  label: string;
  tier: TierName;
  durationMs: number;
  recitedAyahs: number;
  mistakeCount: number;
  accuracyPercent: number | null;
}

export interface SessionHistoryEntry {
  id: string;
  completedAt: string;
  activity: SessionActivity;
  surah: number | null;
  fromAyah: number | null;
  toAyah: number | null;
  tier: TierName;
  durationMs: number;
  recitedAyahs: number;
  mistakeCount: number;
  accuracyPercent: number | null;
  attemptCount?: number;
  details?: SessionHistoryDetail[];
}

const STORAGE_KEY = "ratil.session-history.v1";
const MAX_HISTORY_ENTRIES = 200;
const LEGACY_GUIDED_GROUP_WINDOW_MS = 5 * 60 * 1000;

function isSessionHistoryDetail(value: unknown): value is SessionHistoryDetail {
  if (!value || typeof value !== "object") return false;
  const detail = value as Record<string, unknown>;
  return (
    typeof detail.id === "string" &&
    typeof detail.completedAt === "string" &&
    Number.isFinite(Date.parse(detail.completedAt)) &&
    typeof detail.label === "string" &&
    (detail.tier === "lite" || detail.tier === "full") &&
    typeof detail.durationMs === "number" &&
    Number.isFinite(detail.durationMs) &&
    typeof detail.recitedAyahs === "number" &&
    Number.isInteger(detail.recitedAyahs) &&
    typeof detail.mistakeCount === "number" &&
    Number.isInteger(detail.mistakeCount) &&
    (detail.accuracyPercent === null ||
      (typeof detail.accuracyPercent === "number" &&
        Number.isFinite(detail.accuracyPercent)))
  );
}

function isSessionHistoryEntry(value: unknown): value is SessionHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.completedAt === "string" &&
    Number.isFinite(Date.parse(entry.completedAt)) &&
    (entry.activity === "reading" || entry.activity === "tasmi" || entry.activity === "hifz") &&
    (entry.surah === null || (typeof entry.surah === "number" && Number.isInteger(entry.surah))) &&
    (entry.fromAyah === null ||
      (typeof entry.fromAyah === "number" && Number.isInteger(entry.fromAyah))) &&
    (entry.toAyah === null || (typeof entry.toAyah === "number" && Number.isInteger(entry.toAyah))) &&
    (entry.tier === "lite" || entry.tier === "full") &&
    typeof entry.durationMs === "number" &&
    Number.isFinite(entry.durationMs) &&
    typeof entry.recitedAyahs === "number" &&
    Number.isInteger(entry.recitedAyahs) &&
    typeof entry.mistakeCount === "number" &&
    Number.isInteger(entry.mistakeCount) &&
    (entry.attemptCount === undefined ||
      (typeof entry.attemptCount === "number" && Number.isInteger(entry.attemptCount))) &&
    (entry.accuracyPercent === null ||
      (typeof entry.accuracyPercent === "number" && Number.isFinite(entry.accuracyPercent))) &&
    (entry.details === undefined ||
      (Array.isArray(entry.details) && entry.details.every(isSessionHistoryDetail)))
  );
}

function canMergeLegacyGuidedEntries(
  previous: SessionHistoryEntry,
  next: SessionHistoryEntry,
): boolean {
  return (
    previous.activity === "hifz" &&
    next.activity === "hifz" &&
    !previous.details &&
    !next.details &&
    previous.surah === next.surah &&
    previous.fromAyah === next.fromAyah &&
    previous.toAyah === next.toAyah &&
    previous.tier === next.tier &&
    Math.abs(Date.parse(previous.completedAt) - Date.parse(next.completedAt)) <=
      LEGACY_GUIDED_GROUP_WINDOW_MS
  );
}

function mergeLegacyGuidedEntries(entries: SessionHistoryEntry[]): SessionHistoryEntry[] {
  const merged: SessionHistoryEntry[] = [];
  let position = 0;
  while (position < entries.length) {
    const first = entries[position];
    if (!first || first.activity !== "hifz" || first.details) {
      if (first) merged.push(first);
      position += 1;
      continue;
    }

    const group = [first];
    let nextPosition = position + 1;
    while (nextPosition < entries.length) {
      const next = entries[nextPosition];
      const previous = group[group.length - 1];
      if (!next || !previous || !canMergeLegacyGuidedEntries(previous, next)) break;
      group.push(next);
      nextPosition += 1;
    }

    if (group.length === 1) {
      merged.push(first);
    } else {
      const accuracyEntries = group.filter((entry) => entry.accuracyPercent !== null);
      const accuracyWeight = accuracyEntries.reduce(
        (total, entry) => total + Math.max(1, entry.recitedAyahs),
        0,
      );
      const details = group
        .map((entry) => ({
          id: entry.id,
          completedAt: entry.completedAt,
          label: "محاولة حفظ",
          tier: entry.tier,
          durationMs: entry.durationMs,
          recitedAyahs: entry.recitedAyahs,
          mistakeCount: entry.mistakeCount,
          accuracyPercent: entry.accuracyPercent,
        }))
        .reverse();
      merged.push({
        ...first,
        id: `guided-group:${first.id}`,
        durationMs: group.reduce((total, entry) => total + entry.durationMs, 0),
        recitedAyahs: Math.max(...group.map((entry) => entry.recitedAyahs)),
        mistakeCount: group.reduce((total, entry) => total + entry.mistakeCount, 0),
        accuracyPercent:
          accuracyWeight > 0
            ? Math.round(
                accuracyEntries.reduce(
                  (total, entry) =>
                    total + (entry.accuracyPercent ?? 0) * Math.max(1, entry.recitedAyahs),
                  0,
                ) / accuracyWeight,
              )
            : null,
        attemptCount: group.reduce((total, entry) => total + (entry.attemptCount ?? 1), 0),
        details,
      });
    }
    position = nextPosition;
  }
  return merged;
}

export function readSessionHistory(): SessionHistoryEntry[] {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    const entries = parsed
      .filter(isSessionHistoryEntry)
      .map((entry) => ({ ...entry, attemptCount: entry.attemptCount ?? 1 }))
      .sort((left, right) => Date.parse(right.completedAt) - Date.parse(left.completedAt));
    return mergeLegacyGuidedEntries(entries).slice(0, MAX_HISTORY_ENTRIES);
  } catch (reason) {
    console.warn("تعذر قراءة سجل الجلسات المحفوظ.", reason);
    return [];
  }
}

export function appendSessionHistory(entry: SessionHistoryEntry): SessionHistoryEntry[] {
  const next = [entry, ...readSessionHistory()].slice(0, MAX_HISTORY_ENTRIES);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearSessionHistory(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}
