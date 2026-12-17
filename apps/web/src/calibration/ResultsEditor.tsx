import { useMemo, useState } from "react";
import type { WordRef } from "@tilawa/core";
import {
  PRONUNCIATION_CLASSES,
  PRONUNCIATION_GROUPS,
  PRONUNCIATION_LABELS,
  STATE_LABELS,
  VERDICT_LABELS,
  classLabel,
  expectedEqualsObserved,
  expectedQualityLabel,
  formatDate,
  makeId,
  summarizeRun,
  valueLabel,
  wordKey,
  type MissedRecord,
  type PassageAyah,
  type PronEventRecord,
  type PronunciationClass,
  type SavedRun,
  type Verdict,
} from "./lib";
import { CheckIcon } from "../components/Icons";

interface ResultsEditorProps {
  run: SavedRun;
  surahName: string;
  ayahs: PassageAyah[];
  isSaved: boolean;
  onChange: (run: SavedRun) => void;
  onSave: () => void;
  onDiscard: () => void;
}

const CLASS_TONES: Record<PronunciationClass, string> = {
  short_vowel: "tone-vowel",
  consonant_h_ha: "tone-makhraj",
  consonant_ain_hamza: "tone-makhraj",
  consonant_sad_sin: "tone-makhraj",
  consonant_dad_dal: "tone-makhraj",
  consonant_ta_ta: "tone-makhraj",
  consonant_qaf_kaf: "tone-makhraj",
  consonant_dhal_zay: "tone-makhraj",
  consonant_tha_sin: "tone-makhraj",
  missing_shadda: "tone-vowel",
  madd_natural: "tone-madd",
  tafkheem: "tone-tajweed",
  ghunna: "tone-tajweed",
  qalqalah: "tone-tajweed",
};

type StateFilter = "all" | "confirmed" | "uncertain" | "other";
type VerdictFilter = "all" | "unjudged" | Verdict;

function verdictClass(verdict: Verdict | null): string {
  if (verdict === "tp") return "is-tp";
  if (verdict === "fp") return "is-fp";
  if (verdict === "unsure") return "is-unsure";
  return "";
}

function VerdictButtons({
  value,
  onChange,
}: {
  value: Verdict | null;
  onChange: (verdict: Verdict | null) => void;
}) {
  return (
    <div className="verdict-buttons" role="group" aria-label="حكم الخطأ">
      {(["tp", "fp", "unsure"] as const).map((verdict) => (
        <button
          key={verdict}
          type="button"
          className={`verdict ${verdictClass(verdict)} ${value === verdict ? "is-active" : ""}`}
          aria-pressed={value === verdict}
          onClick={() => onChange(value === verdict ? null : verdict)}
        >
          {VERDICT_LABELS[verdict]}
        </button>
      ))}
    </div>
  );
}

function EventCard({
  event,
  onChange,
}: {
  event: PronEventRecord;
  onChange: (event: PronEventRecord) => void;
}) {
  const suspicious = expectedEqualsObserved(event);
  return (
    <article className={`event-card ${verdictClass(event.verdict)} ${suspicious ? "is-suspicious" : ""}`}>
      <header className="event-head">
        <span className={`class-badge ${CLASS_TONES[event.errorClass]}`}>
          {PRONUNCIATION_LABELS[event.errorClass]}
        </span>
        <span className={`state-badge state-${event.state}`}>{STATE_LABELS[event.state]}</span>
        <span className="event-conf">ثقة {event.confidence.toFixed(2)}</span>
        <span className="event-loc" dir="ltr">
          {event.location.surah}:{event.location.ayah}:{event.location.word}
        </span>
      </header>

      <div className="event-word-row">
        <strong className="event-word">{event.wordText || "—"}</strong>
        <span className="event-ayah">{event.ayahText}</span>
      </div>

      <div className="event-values">
        <span>
          المتوقع: <b>{valueLabel(event.expected)}</b>
        </span>
        <span className="event-arrow">←</span>
        <span>
          الملاحظ: <b>{valueLabel(event.observed)}</b>
        </span>
        {suspicious ? (
          <span className="suspicious-flag" title="قد يكون إنذارًا خاطئًا: الفئة المتوقعة هي نفسها الملاحظة">
            المتوقع = الملاحظ
          </span>
        ) : null}
      </div>

      <div className="event-footer">
        <VerdictButtons
          value={event.verdict}
          onChange={(verdict) => onChange({ ...event, verdict })}
        />
        <input
          className="event-note"
          type="text"
          value={event.note}
          placeholder="ملاحظة المعايرة (اختياري)"
          onChange={(input) => onChange({ ...event, note: input.target.value })}
        />
      </div>
    </article>
  );
}

export function ResultsEditor({
  run,
  surahName,
  ayahs,
  isSaved,
  onChange,
  onSave,
  onDiscard,
}: ResultsEditorProps) {
  const [classFilter, setClassFilter] = useState<"all" | PronunciationClass>("all");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("all");
  const [missedClass, setMissedClass] = useState<PronunciationClass>("madd_natural");
  const [pickerOpen, setPickerOpen] = useState(false);

  const summary = summarizeRun(run);

  const visibleEvents = useMemo(
    () =>
      run.events.filter((event) => {
        if (classFilter !== "all" && event.errorClass !== classFilter) return false;
        if (stateFilter === "confirmed" && event.state !== "confirmed") return false;
        if (stateFilter === "uncertain" && event.state !== "uncertain") return false;
        if (
          stateFilter === "other" &&
          (event.state === "confirmed" || event.state === "uncertain")
        ) {
          return false;
        }
        if (verdictFilter === "unjudged" && event.verdict !== null) return false;
        if (
          verdictFilter !== "all" &&
          verdictFilter !== "unjudged" &&
          event.verdict !== verdictFilter
        ) {
          return false;
        }
        return true;
      }),
    [run.events, classFilter, stateFilter, verdictFilter],
  );

  function updateEvent(next: PronEventRecord) {
    onChange({
      ...run,
      events: run.events.map((event) => (event.id === next.id ? next : event)),
    });
  }

  function setAllVisible(verdict: Verdict | null) {
    const ids = new Set(visibleEvents.map((event) => event.id));
    onChange({
      ...run,
      events: run.events.map((event) =>
        ids.has(event.id) ? { ...event, verdict } : event,
      ),
    });
  }

  function addMissed(ref: WordRef, text: string) {
    const key = `${missedClass}|${wordKey(ref)}`;
    if (run.missed.some((item) => `${item.errorClass}|${wordKey(item.location)}` === key)) {
      return;
    }
    const record: MissedRecord = {
      id: makeId("missed"),
      errorClass: missedClass,
      location: ref,
      wordText: text,
      note: "",
    };
    onChange({ ...run, missed: [...run.missed, record] });
  }

  function updateMissed(next: MissedRecord) {
    onChange({
      ...run,
      missed: run.missed.map((item) => (item.id === next.id ? next : item)),
    });
  }

  function removeMissed(id: string) {
    onChange({ ...run, missed: run.missed.filter((item) => item.id !== id) });
  }

  return (
    <section className="cal-panel results-panel" id="calibration-results">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">نتيجة الفحص</p>
          <h2>مراجعة التنبيهات ووسمها</h2>
          <p className="panel-hint">
            وسم كل تنبيه بأنه خطأ حقيقي أو إنذار خاطئ، ثم أضف الأخطاء التي فاتت المحرك
            من نصّ المقطع. التصدير يحفظ كل الأحداث الخام والأحكام.
          </p>
        </div>
        <span className={`quality-tag quality-${run.expectedQuality}`}>
          {expectedQualityLabel(run.expectedQuality)}
        </span>
      </div>

      <div className="run-meta">
        <span>
          <b>المقطع:</b> {surahName} {run.passage.fromAyah}–{run.passage.toAyah}
        </span>
        <span>
          <b>المصدر:</b> {run.reciterLabel || run.source.label}
        </span>
        <span>
          <b>المدة:</b> {run.source.durationSec.toFixed(1)} ث
        </span>
        <span>
          <b>المعالجة:</b> {(run.metrics.processingMs / 1000).toFixed(1)} ث (RTF{" "}
          {run.metrics.rtf.toFixed(2)})
        </span>
        <span>
          <b>النموذج:</b> {run.tier}
        </span>
        <span>
          <b>الحالة:</b> {isSaved ? "محفوظة" : "غير محفوظة"} · {formatDate(run.createdAt)}
        </span>
      </div>

      <div className="metric-row">
        <div className="metric-card">
          <strong>{run.metrics.pronunciationEvents}</strong>
          <span>تنبيهات تجويد</span>
        </div>
        <div className="metric-card metric-ok">
          <strong>{summary.tp}</strong>
          <span>خطأ حقيقي</span>
        </div>
        <div className="metric-card metric-bad">
          <strong>{summary.fp}</strong>
          <span>إنذار خاطئ</span>
        </div>
        <div className="metric-card metric-missed">
          <strong>{summary.fn}</strong>
          <span>خطأ فائت</span>
        </div>
        <div className="metric-card">
          <strong>{summary.unsure + summary.unjudged}</strong>
          <span>بانتظار الحكم</span>
        </div>
        <div className="metric-card">
          <strong>{run.metrics.hifzEvents}</strong>
          <span>أحداث حفظ</span>
        </div>
      </div>

      <div className="results-toolbar">
        <label>
          الفئة
          <select
            value={classFilter}
            onChange={(event) =>
              setClassFilter(event.target.value as "all" | PronunciationClass)
            }
          >
            <option value="all">كل الفئات</option>
            {PRONUNCIATION_CLASSES.map((item) => (
              <option key={item} value={item}>
                {PRONUNCIATION_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          الحالة
          <select
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value as StateFilter)}
          >
            <option value="all">كل الحالات</option>
            <option value="confirmed">مؤكد</option>
            <option value="uncertain">غير واضح</option>
            <option value="other">أخرى</option>
          </select>
        </label>
        <label>
          الحكم
          <select
            value={verdictFilter}
            onChange={(event) => setVerdictFilter(event.target.value as VerdictFilter)}
          >
            <option value="all">الكل</option>
            <option value="unjudged">بدون حكم</option>
            <option value="tp">خطأ حقيقي</option>
            <option value="fp">إنذار خاطئ</option>
            <option value="unsure">غير متأكد</option>
          </select>
        </label>
        <div className="toolbar-actions">
          <button type="button" className="mini-button" onClick={() => setAllVisible("tp")}>
            الظاهر: حقيقي
          </button>
          <button type="button" className="mini-button" onClick={() => setAllVisible("fp")}>
            الظاهر: خاطئ
          </button>
          <button type="button" className="mini-button" onClick={() => setAllVisible(null)}>
            مسح الحكم
          </button>
        </div>
      </div>

      <p className="filter-count">
        ظاهر {visibleEvents.length} من {run.events.length} تنبيهًا.
        {summary.unjudged > 0 ? ` بقي ${summary.unjudged} بلا حكم.` : ""}
      </p>

      <div className="event-list">
        {visibleEvents.length === 0 ? (
          <div className="empty-state">
            لا توجد تنبيهات مطابقة للمرشّح الحالي.
            {run.events.length === 0
              ? " لم يصدر المحرك أي تنبيه تجويد على هذا المقطع."
              : ""}
          </div>
        ) : (
          visibleEvents.map((event) => (
            <EventCard key={event.id} event={event} onChange={updateEvent} />
          ))
        )}
      </div>

      <div className="missed-section">
        <div className="missed-heading">
          <div>
            <h3>أخطاء فاتت المحرك</h3>
            <p className="panel-hint">
              اختر الفئة، ثم اضغط الكلمة التي وقع فيها الخطأ في نصّ المقطع. تُحتسب في
              الاستدعاء (Recall).
            </p>
          </div>
          <button
            type="button"
            className="ghost-button"
            onClick={() => setPickerOpen((open) => !open)}
          >
            {pickerOpen ? "إخفاء الكلمات" : "إضافة خطأ فائت"}
          </button>
        </div>

        <div className="missed-controls">
          <label>
            فئة الخطأ الفائت
            <select
              value={missedClass}
              onChange={(event) => setMissedClass(event.target.value as PronunciationClass)}
            >
              {PRONUNCIATION_GROUPS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.classes.map((item) => (
                    <option key={item} value={item}>
                      {PRONUNCIATION_LABELS[item]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="missed-tip">
            التلميح: «{PRONUNCIATION_LABELS[missedClass]}» — اضغط الكلمة لإضافتها.
          </span>
        </div>

        {pickerOpen ? (
          <div className="passage-picker">
            {ayahs.map((ayah) => (
              <div className="picker-ayah" key={ayah.ayah}>
                <span className="picker-ayah-no">{ayah.ayah}</span>
                <div className="picker-words">
                  {ayah.words.map((word) => {
                    const added = run.missed.some(
                      (item) =>
                        item.errorClass === missedClass &&
                        wordKey(item.location) === wordKey(word.ref),
                    );
                    return (
                      <button
                        key={wordKey(word.ref)}
                        type="button"
                        className={`picker-word ${added ? "is-added" : ""}`}
                        title={`${word.ref.ayah}:${word.ref.word}`}
                        onClick={() => addMissed(word.ref, word.text)}
                      >
                        {word.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="missed-list">
          {run.missed.length === 0 ? (
            <p className="panel-hint">لم تُضف أي خطأ فائت بعد.</p>
          ) : (
            run.missed.map((item) => (
              <div className="missed-item" key={item.id}>
                <span className={`class-badge ${CLASS_TONES[item.errorClass]}`}>
                  {classLabel(item.errorClass)}
                </span>
                <span className="missed-word">{item.wordText}</span>
                <span className="event-loc" dir="ltr">
                  {item.location.surah}:{item.location.ayah}:{item.location.word}
                </span>
                <input
                  type="text"
                  value={item.note}
                  placeholder="ملاحظة"
                  onChange={(event) => updateMissed({ ...item, note: event.target.value })}
                />
                <button
                  type="button"
                  className="icon-button"
                  title="حذف"
                  onClick={() => removeMissed(item.id)}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="results-footer">
        <button type="button" className="primary-button" onClick={onSave}>
          <CheckIcon size={18} />
          {isSaved ? "تحديث الجلسة المحفوظة" : "حفظ الجلسة في المجموعة"}
        </button>
        <button type="button" className="ghost-button" onClick={onDiscard}>
          تجاهل هذه النتيجة
        </button>
        <span className="save-note">
          {summary.tp + summary.fp + summary.unsure === 0 && run.events.length > 0
            ? "لم تحكم على أي تنبيه بعد؛ يمكنك الحفظ ثم المتابعة لاحقًا."
            : "التصدير متاح من لوحة المجموعة أسفل الصفحة."}
        </span>
      </div>
    </section>
  );
}
