import type {
  DisplayMistake,
  SkipRecoveryAction,
  SkipRecoveryFeedback,
} from "../hooks/useTilawaSession";
import type { QuranIndex } from "../lib/quran";
import { formatArabicDigits, pageOfAyah } from "../lib/quran";
import { errorDescription, errorLabel } from "../lib/format";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  MapPinIcon,
  RotateCcwIcon,
} from "./Icons";

interface ErrorCorrectionPopoverProps {
  mistake: DisplayMistake | null;
  isSkipPrompt: boolean;
  skipRecoveryChoice: SkipRecoveryAction | null;
  skipRecoveryFeedback: SkipRecoveryFeedback | null;
  index: QuranIndex | null;
  currentPage: number;
  listening: boolean;
  onRepeatVerse: (mistake: DisplayMistake) => void;
  onResumeFromDetected?: (mistake: DisplayMistake) => void;
  onJumpToMistake: (mistake: DisplayMistake) => void;
  onDismiss: () => void;
  onDismissFeedback: () => void;
}

export function ErrorCorrectionPopover({
  mistake,
  isSkipPrompt,
  skipRecoveryChoice,
  skipRecoveryFeedback,
  index,
  currentPage,
  listening,
  onRepeatVerse,
  onResumeFromDetected,
  onJumpToMistake,
  onDismiss,
  onDismissFeedback,
}: ErrorCorrectionPopoverProps) {
  if (!mistake && skipRecoveryFeedback) {
    return (
      <aside
        className="error-popover is-feedback"
        dir="rtl"
        role="status"
        aria-live="polite"
      >
        <div className="error-popover-head">
          <span className="error-popover-badge is-success">
            <CheckIcon size={14} />
            {skipRecoveryFeedback.outcome === "corrected"
              ? "تم تصحيح التجاوز"
              : "تمت مزامنة التتبع"}
          </span>
          <button
            type="button"
            className="error-popover-close"
            onClick={onDismissFeedback}
            aria-label="إغلاق"
            title="إغلاق"
          >
            <CloseIcon size={15} />
          </button>
        </div>
        <p className="error-popover-desc">
          {skipRecoveryFeedback.outcome === "corrected"
            ? "تعرّف المحرك على إعادة الآية الفائتة وأزال هذا التجاوز من احتساب الأخطاء."
            : `استمر التتبع من الموضع المرصود. الآية ${formatArabicDigits(skipRecoveryFeedback.location.ayah)} ما زالت مسجلة للمراجعة.`}
        </p>
      </aside>
    );
  }

  if (!mistake) return null;

  const surah = index?.surahByNumber.get(mistake.location.surah);
  const surahName = surah?.name ?? `سورة ${formatArabicDigits(mistake.location.surah)}`;
  const ayahEntry = index?.ayahByLocation.get(
    `${mistake.location.surah}:${mistake.location.ayah}`,
  );
  const expectedWordText = ayahEntry?.ayah.words[mistake.location.word - 1];
  const mistakePage = pageOfAyah(index, mistake.location.surah, mistake.location.ayah);
  const isDifferentPage = mistakePage !== null && mistakePage !== currentPage;

  const sourceSurah = mistake.sourceLocation
    ? index?.surahByNumber.get(mistake.sourceLocation.surah)
    : null;
  const sourceWordText = mistake.sourceLocation
    ? index?.ayahByLocation.get(
        `${mistake.sourceLocation.surah}:${mistake.sourceLocation.ayah}`,
      )?.ayah.words[mistake.sourceLocation.word - 1]
    : undefined;

  const isSkipType =
    mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage";

  return (
    <aside
      className={`error-popover ${isSkipType ? "is-warn" : "is-error"}`}
      dir="rtl"
      role="region"
      aria-label="تنبيه خطأ في التلاوة"
    >
      <div className="error-popover-head">
        <div className="error-popover-title-row">
          <span className={`error-popover-badge ${isSkipType ? "is-warn" : "is-error"}`}>
            <AlertIcon size={13} />
            {errorLabel(mistake.errorClass)}
          </span>
          <span className="error-popover-loc">
            {surahName} · الآية {formatArabicDigits(mistake.location.ayah)} · الكلمة{" "}
            {formatArabicDigits(mistake.location.word)}
          </span>
        </div>
        <button
          type="button"
          className="error-popover-close"
          onClick={onDismiss}
          aria-label="متابعة وإغلاق التنبيه"
          title="إغلاق"
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <div className="error-popover-body">
        <div className="error-word-comparison">
          {expectedWordText ? (
            <div className="error-word-box is-expected-box">
              <span className="error-word-label">الكلمة الصحيحة</span>
              <strong className="error-word-quran">{expectedWordText}</strong>
            </div>
          ) : null}

          {sourceWordText ? (
            <div className="error-word-box is-observed-box">
              <span className="error-word-label">
                الموضع المرصود ({sourceSurah?.name ?? ""} · {formatArabicDigits(mistake.sourceLocation!.ayah)})
              </span>
              <strong className="error-word-quran">{sourceWordText}</strong>
            </div>
          ) : mistake.observed ? (
            <div className="error-word-box is-observed-box">
              <span className="error-word-label">النطق المرصود</span>
              <code className="error-word-phoneme">{mistake.observed}</code>
            </div>
          ) : null}
        </div>

        <p className="error-popover-desc">
          {isSkipPrompt && skipRecoveryChoice === "repeat"
            ? "نستمع الآن — أعد تلاوة الآية الفائتة وسيُزال التجاوز تلقائيًا."
            : isSkipPrompt && skipRecoveryChoice === "resume"
              ? "نستمع الآن — واصل من الموضع المرصود لمزامنة التتبع."
              : mistake.message ?? errorDescription(mistake.errorClass)}
        </p>
      </div>

      <div className="error-popover-actions">
        <button
          type="button"
          className="btn-emerald-sm"
          onClick={() => onRepeatVerse(mistake)}
        >
          <RotateCcwIcon size={14} />
          <span>
            {isSkipPrompt && skipRecoveryChoice === "repeat"
              ? "بانتظار إعادة الآية..."
              : listening && isSkipPrompt
                ? "إعادة الآية الفائتة"
                : "إعادة الآية"}
          </span>
        </button>

        {isSkipPrompt && mistake.sourceLocation && onResumeFromDetected ? (
          <button
            type="button"
            className="btn-neutral-sm"
            onClick={() => onResumeFromDetected(mistake)}
          >
            {skipRecoveryChoice === "resume"
              ? "بانتظار الاستئناف..."
              : "الاستئناف من المرصود"}
          </button>
        ) : null}

        {isDifferentPage ? (
          <button
            type="button"
            className="btn-neutral-sm"
            onClick={() => onJumpToMistake(mistake)}
          >
            <MapPinIcon size={14} />
            <span>الانتقال للموضع</span>
          </button>
        ) : null}

        <button type="button" className="btn-ghost-sm" onClick={onDismiss}>
          متابعة
        </button>
      </div>
    </aside>
  );
}
