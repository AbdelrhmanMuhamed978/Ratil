import { AlertIcon, CheckIcon, MapPinIcon, RotateCcwIcon } from "./Icons";
import type { DisplayMistake } from "../hooks/useTilawaSession";
import type { QuranIndex } from "../lib/quran";
import { formatArabicDigits } from "../lib/quran";
import {
  CHECKER_STATE_LABELS,
  CLASS_TONES,
  errorLabel,
  formatDuration,
  formatPercent,
  isHifzError,
} from "../lib/format";

interface MistakesPanelProps {
  mistakes: DisplayMistake[];
  index: QuranIndex | null;
  hintsUsedCount: number;
  hintedWordsCount: number;
  onJumpToMistake?: (mistake: DisplayMistake) => void;
  onRepeatMistake?: (mistake: DisplayMistake) => void;
}

export function MistakesPanel({
  mistakes,
  index,
  hintsUsedCount,
  hintedWordsCount,
  onJumpToMistake,
  onRepeatMistake,
}: MistakesPanelProps) {
  const hifzMistakes = mistakes.filter((mistake) => isHifzError(mistake.errorClass));

  return (
    <section className="panel mistakes-panel">
      <div className="panel-heading">
        <div>
          <h2>أخطاء الجلسة</h2>
          <p>تُعرض الأخطاء المؤكدة فقط لمراجعتها والرجوع إليها.</p>
        </div>
        <span className={`count-badge ${hifzMistakes.length > 0 ? "has-count" : ""}`}>
          {formatArabicDigits(hifzMistakes.length)}
        </span>
      </div>

      <div className="mistake-counters" aria-label="ملخص الأخطاء">
        <span className="mistake-counter hifz-counter">
          أخطاء الحفظ <strong>{formatArabicDigits(hifzMistakes.length)}</strong>
        </span>
        <span className="mistake-counter hint-counter">
          عدد التلميحات <strong>{formatArabicDigits(hintsUsedCount)}</strong>
        </span>
        {hintedWordsCount > 0 ? (
          <span className="mistake-counter hinted-words-counter">
            كلمات مكشوفة <strong>{formatArabicDigits(hintedWordsCount)}</strong>
          </span>
        ) : null}
      </div>

      {hifzMistakes.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <CheckIcon size={22} />
          </span>
          <p>لا توجد أخطاء مؤكدة بعد.</p>
          <small>ابدأ التلاوة وسيظهر هنا ما يحتاج مراجعة.</small>
        </div>
      ) : (
        <ul className="mistake-list">
          {hifzMistakes.map((mistake) => {
            const surah = index?.surahByNumber.get(mistake.location.surah);
            const surahName = surah?.name ?? `سورة ${mistake.location.surah}`;
            const wordText = index?.ayahByLocation
              .get(`${mistake.location.surah}:${mistake.location.ayah}`)
              ?.ayah.words[mistake.location.word - 1];
            const sourceSurah = mistake.sourceLocation
              ? index?.surahByNumber.get(mistake.sourceLocation.surah)
              : null;
            return (
              <li
                key={mistake.id}
                className={`mistake-card tone-${CLASS_TONES[mistake.errorClass] ?? "danger"}`}
              >
                <div className="mistake-top">
                  <span className={`mistake-class tone-${CLASS_TONES[mistake.errorClass] ?? "danger"}`}>
                    {errorLabel(mistake.errorClass)}
                  </span>
                  <span className={`mistake-state state-${mistake.state}`}>
                    {CHECKER_STATE_LABELS[mistake.state]}
                  </span>
                </div>
                <div className="mistake-location">
                  <span>{surahName}</span>
                  <span className="dot" />
                  <span>الآية {formatArabicDigits(mistake.location.ayah)}</span>
                  <span className="dot" />
                  <span>الكلمة {formatArabicDigits(mistake.location.word)}</span>
                </div>
                {wordText ? <div className="mistake-word">{wordText}</div> : null}
                {mistake.message ? (
                  <p className="mistake-message">
                    {mistake.message}
                    {mistake.sourceLocation
                      ? ` الموضع المرصود: ${sourceSurah?.name ?? `سورة ${mistake.sourceLocation.surah}`}، الآية ${formatArabicDigits(mistake.sourceLocation.ayah)}.`
                      : ""}
                  </p>
                ) : null}
                <div className="mistake-meta">
                  <span>الثقة {formatPercent(mistake.confidence)}</span>
                  <span>{formatDuration(mistake.timeMs)}</span>
                </div>
                {onJumpToMistake || onRepeatMistake ? (
                  <div className="mistake-card-actions">
                    {onJumpToMistake ? (
                      <button
                        type="button"
                        className="btn-neutral-xs"
                        onClick={() => onJumpToMistake(mistake)}
                      >
                        <MapPinIcon size={13} />
                        <span>انتقال للموضع</span>
                      </button>
                    ) : null}
                    {onRepeatMistake ? (
                      <button
                        type="button"
                        className="btn-emerald-xs"
                        onClick={() => onRepeatMistake(mistake)}
                      >
                        <RotateCcwIcon size={13} />
                        <span>إعادة الآية</span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {mistake.expected || mistake.observed ? (
                  <details className="mistake-details">
                    <summary>التسلسل الصوتي</summary>
                    {mistake.expected ? (
                      <div className="phoneme-row">
                        <span>المتوقع</span>
                        <code>{mistake.expected}</code>
                      </div>
                    ) : null}
                    {mistake.observed ? (
                      <div className="phoneme-row">
                        <span>المسموع</span>
                        <code>{mistake.observed}</code>
                      </div>
                    ) : null}
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="panel-footnote">
        <AlertIcon size={14} />
        <span>التنبيه دعوة للمراجعة، والحكم للقارئ أو معلمه.</span>
      </div>
    </section>
  );
}
