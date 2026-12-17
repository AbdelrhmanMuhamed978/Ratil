import { AlertIcon, SparkIcon } from "./Icons";
import type { DisplayTajweedEvent } from "../hooks/useTilawaSession";
import type { QuranIndex } from "../lib/quran";
import { formatArabicDigits } from "../lib/quran";
import { CHECKER_STATE_LABELS, formatDuration, formatPercent } from "../lib/format";
import {
  PRONUNCIATION_LABELS,
  pronunciationValueLabel,
  tajweedTone,
} from "../lib/tajweed";

interface TajweedPanelProps {
  events: DisplayTajweedEvent[];
  index: QuranIndex | null;
}

export function TajweedPanel({ events, index }: TajweedPanelProps) {
  const visible = events.filter(
    (event) => event.state === "confirmed" || event.state === "uncertain",
  );
  const confirmed = visible.filter((event) => event.state === "confirmed").length;
  const uncertain = visible.length - confirmed;

  return (
    <section className="panel tajweed-panel">
      <div className="panel-heading">
        <div>
          <h2>
            تنبيهات التجويد
            <span className="tajweed-experimental">تجريبي</span>
          </h2>
          <p>فحص اختياري للمدّ والغنة والقلقلة والمخارج أثناء التلاوة.</p>
        </div>
        <span className={`count-badge tajweed-count ${confirmed > 0 ? "has-count" : ""}`}>
          {formatArabicDigits(confirmed)}
        </span>
      </div>

      <div className="mistake-counters tajweed-counters" aria-label="ملخص تنبيهات التجويد">
        <span className="mistake-counter tajweed-counter">
          مؤكد <strong>{formatArabicDigits(confirmed)}</strong>
        </span>
        <span className="mistake-counter">
          غير واضح <strong>{formatArabicDigits(uncertain)}</strong>
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon tajweed-empty-icon">
            <SparkIcon size={20} />
          </span>
          <p>لا توجد تنبيهات تجويد بعد.</p>
          <small>ستظهر هنا المواضع التي يشير إليها المحرك، ولا تُحتسب كأخطاء حفظ.</small>
        </div>
      ) : (
        <ul className="mistake-list tajweed-list">
          {visible.map((event) => {
            const surah = index?.surahByNumber.get(event.location.surah);
            const surahName = surah?.name ?? `سورة ${event.location.surah}`;
            const wordText = index?.ayahByLocation
              .get(`${event.location.surah}:${event.location.ayah}`)
              ?.ayah.words[event.location.word - 1];
            const tone = tajweedTone(event.errorClass);

            return (
              <li key={event.id} className={`tajweed-card tone-${tone}`}>
                <div className="tajweed-top">
                  <span className={`tajweed-class tone-${tone}`}>
                    {PRONUNCIATION_LABELS[event.errorClass]}
                  </span>
                  <span className={`tajweed-state state-${event.state}`}>
                    {CHECKER_STATE_LABELS[event.state]}
                  </span>
                </div>
                <div className="tajweed-location">
                  <span>{surahName}</span>
                  <span className="dot" />
                  <span>الآية {formatArabicDigits(event.location.ayah)}</span>
                  <span className="dot" />
                  <span>الكلمة {formatArabicDigits(event.location.word)}</span>
                </div>
                {wordText ? <div className="tajweed-word">{wordText}</div> : null}
                {event.expected || event.observed ? (
                  <div className="tajweed-values">
                    <span>
                      المتوقع <strong>{pronunciationValueLabel(event.expected)}</strong>
                    </span>
                    <span className="tajweed-arrow">←</span>
                    <span>
                      الملاحظ <strong>{pronunciationValueLabel(event.observed)}</strong>
                    </span>
                  </div>
                ) : null}
                <div className="tajweed-meta">
                  <span>الثقة {formatPercent(event.confidence)}</span>
                  <span>{formatDuration(event.timeMs)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="panel-footnote tajweed-footnote">
        <AlertIcon size={14} />
        <span>تجريبي وغير معاير بشريًا بعد؛ لا يؤثر على الدقة أو أخطاء الحفظ.</span>
      </div>
    </section>
  );
}
