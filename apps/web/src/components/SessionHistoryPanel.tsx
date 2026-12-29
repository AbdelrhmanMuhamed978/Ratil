import { useMemo, useState } from "react";
import type { QuranIndex } from "../lib/quran";
import { formatArabicDigits } from "../lib/quran";
import { formatDuration } from "../lib/format";
import type { SessionHistoryDetail, SessionHistoryEntry } from "../lib/sessionHistory";

interface SessionHistoryPanelProps {
  entries: SessionHistoryEntry[];
  index: QuranIndex | null;
  error: string | null;
  onClear: () => void;
}

function localDateKey(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dateHeading(value: string): string {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (localDateKey(value) === localDateKey(today.toISOString())) return "اليوم";
  if (localDateKey(value) === localDateKey(yesterday.toISOString())) return "أمس";
  return new Intl.DateTimeFormat("ar", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function activityName(activity: SessionHistoryEntry["activity"]): string {
  if (activity === "hifz") return "حفظ جديد";
  if (activity === "tasmi") return "تسميع";
  return "قراءة ومراجعة";
}

function activityIcon(activity: SessionHistoryEntry["activity"]): string {
  if (activity === "hifz") return "ح";
  if (activity === "tasmi") return "ت";
  return "ق";
}

function attemptTime(detail: SessionHistoryDetail): string {
  return new Intl.DateTimeFormat("ar", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(detail.completedAt));
}

export function SessionHistoryPanel({
  entries,
  index,
  error,
  onClear,
}: SessionHistoryPanelProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const groupedEntries = useMemo(() => {
    const groups = new Map<string, SessionHistoryEntry[]>();
    for (const entry of entries) {
      const key = localDateKey(entry.completedAt);
      const group = groups.get(key) ?? [];
      group.push(entry);
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [entries]);

  function clearHistory() {
    onClear();
    setConfirmClear(false);
  }

  return (
    <section className="panel session-history-panel" aria-labelledby="history-heading">
      <div className="panel-heading">
        <div>
          <h2 id="history-heading">سجل الجلسات</h2>
          <p>تابع ما أنجزته يومًا بعد يوم.</p>
        </div>
        {entries.length > 0 ? (
          <button
            type="button"
            className="history-clear-button"
            onClick={() => setConfirmClear((visible) => !visible)}
          >
            مسح السجل
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="history-error" role="alert">
          {error}
        </p>
      ) : null}

      {confirmClear ? (
        <div className="history-clear-confirm" role="group" aria-label="تأكيد مسح السجل">
          <span>هل تريد حذف سجل الجلسات من هذا الجهاز؟</span>
          <button type="button" onClick={clearHistory}>نعم، امسح</button>
          <button type="button" onClick={() => setConfirmClear(false)}>إلغاء</button>
        </div>
      ) : null}

      {entries.length === 0 ? (
        <div className="history-empty">
          <span className="history-empty-mark" aria-hidden="true">۞</span>
          <strong>ستظهر جلساتك هنا</strong>
          <p>ابدأ جلسة قراءة أو تسميع أو حفظ جديد، وستجد ملخصها حسب اليوم.</p>
        </div>
      ) : (
        <div className="history-days">
          {groupedEntries.map((dayEntries) => (
            <section className="history-day" key={localDateKey(dayEntries[0].completedAt)}>
              <h3>{dateHeading(dayEntries[0].completedAt)}</h3>
              <ul className="history-list">
                {dayEntries.map((entry) => {
                  const surah = entry.surah ? index?.surahByNumber.get(entry.surah) : null;
                  const range =
                    entry.fromAyah !== null && entry.toAyah !== null
                      ? entry.fromAyah === entry.toAyah
                        ? `الآية ${formatArabicDigits(entry.fromAyah)}`
                        : `الآيات ${formatArabicDigits(entry.fromAyah)}–${formatArabicDigits(entry.toAyah)}`
                      : null;
                  const time = new Intl.DateTimeFormat("ar", {
                    hour: "numeric",
                    minute: "2-digit",
                  }).format(new Date(entry.completedAt));
                  return (
                    <li className="history-card" key={entry.id}>
                      <span className={`history-activity-mark activity-${entry.activity}`} aria-hidden="true">
                        {activityIcon(entry.activity)}
                      </span>
                      <div className="history-card-content">
                        <div className="history-card-heading">
                          <strong>{activityName(entry.activity)}</strong>
                          <time dateTime={entry.completedAt}>{time}</time>
                        </div>
                        <p>
                          {surah?.name ?? (entry.surah ? `السورة ${formatArabicDigits(entry.surah)}` : "مواضع متعددة")}
                          {range ? ` · ${range}` : ""}
                        </p>
                        <div className="history-card-stats">
                          <span>{formatDuration(entry.durationMs)}</span>
                          <span>{formatArabicDigits(entry.recitedAyahs)} آيات</span>
                          <span>{formatArabicDigits(entry.mistakeCount)} أخطاء</span>
                          {entry.accuracyPercent !== null ? (
                            <span>الدقة {formatArabicDigits(entry.accuracyPercent)}٪</span>
                          ) : null}
                          <span>نموذج {entry.tier === "full" ? "كامل" : "خفيف"}</span>
                          {entry.activity === "hifz" ? (
                            <span>{formatArabicDigits(entry.attemptCount ?? 1)} محاولات</span>
                          ) : null}
                        </div>
                        {entry.details && entry.details.length > 0 ? (
                          <details className="history-attempts">
                            <summary>
                              تفاصيل الجلسة ({formatArabicDigits(entry.details.length)})
                            </summary>
                            <ol className="history-attempt-list">
                              {entry.details.map((detail) => (
                                <li key={detail.id}>
                                  <div className="history-attempt-heading">
                                    <strong>{detail.label}</strong>
                                    <time dateTime={detail.completedAt}>{attemptTime(detail)}</time>
                                  </div>
                                  <div className="history-card-stats">
                                    <span>{formatDuration(detail.durationMs)}</span>
                                    <span>{formatArabicDigits(detail.recitedAyahs)} آيات</span>
                                    <span>{formatArabicDigits(detail.mistakeCount)} أخطاء</span>
                                    {detail.accuracyPercent !== null ? (
                                      <span>الدقة {formatArabicDigits(detail.accuracyPercent)}٪</span>
                                    ) : null}
                                    <span>نموذج {detail.tier === "full" ? "كامل" : "خفيف"}</span>
                                  </div>
                                </li>
                              ))}
                            </ol>
                          </details>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
