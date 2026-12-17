import { useEffect, useRef, useState } from "react";
import type { LoadProgress } from "@tilawa/core/web";
import type { TierName } from "../hooks/useTilawaSession";
import { formatArabicDigits } from "../lib/quran";
import { LoaderIcon } from "./Icons";

interface FirstRunDialogProps {
  open: boolean;
  online: boolean;
  tier: TierName;
  onTierChange: (tier: TierName) => void;
  modelCacheChecked: boolean;
  modelCached: boolean;
  preloading: boolean;
  loadProgress: LoadProgress | null;
  error: string | null;
  onPreload: () => void;
  onComplete: () => void;
}

const INTRO_STEPS = [
  {
    title: "اختر طريقة التلاوة",
    description:
      "ابدأ بمراجعة محفوظك، أو التسميع من الذاكرة، أو اتبع خطوات الحفظ الجديد مقطعًا بعد مقطع.",
  },
  {
    title: "حدّد موضعك وابدأ",
    description:
      "اختر السورة والآيات، ثم اسمح باستخدام الميكروفون. قرّب الهاتف منك واقرأ بوضوح؛ سيُظهر المصحف موضع التلاوة والتنبيهات.",
  },
  {
    title: "تابع تقدمك بأمان",
    description:
      "يعمل تحليل الصوت على جهازك، ويُحفظ سجل الجلسات محليًا. حمّل النموذج مرة واحدة وأنت متصل لتستخدمه لاحقًا دون إنترنت.",
  },
];

export function FirstRunDialog({
  open,
  online,
  tier,
  onTierChange,
  modelCacheChecked,
  modelCached,
  preloading,
  loadProgress,
  error,
  onPreload,
  onComplete,
}: FirstRunDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [screen, setScreen] = useState<"guide" | "checking-model" | "offline-model">("guide");
  const progressPercent = loadProgress
    ? Math.max(0, Math.min(100, Math.round(loadProgress.fraction * 100)))
    : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (screen !== "checking-model" || !modelCacheChecked) return;
    if (modelCached) {
      setScreen("guide");
      onComplete();
    } else {
      setScreen("offline-model");
    }
  }, [modelCacheChecked, modelCached, onComplete, screen]);

  function finishGuide() {
    if (!modelCacheChecked) {
      setScreen("checking-model");
    } else if (modelCached) {
      onComplete();
    } else {
      setScreen("offline-model");
    }
  }

  function deferOfflineSetup() {
    setScreen("guide");
    onComplete();
  }

  const currentStep = INTRO_STEPS[step];
  return (
    <dialog
      ref={dialogRef}
      className="session-summary-dialog first-run-dialog"
      aria-labelledby="first-run-title"
      aria-describedby="first-run-description"
      onCancel={(event) => event.preventDefault()}
    >
      {screen === "guide" && currentStep ? (
        <div className="summary-content first-run-content" dir="rtl">
          <span className="summary-kicker">دليلك السريع · {formatArabicDigits(step + 1)} من {formatArabicDigits(INTRO_STEPS.length)}</span>
          <div className="first-run-step-indicators" aria-hidden="true">
            {INTRO_STEPS.map((item, index) => (
              <span className={index === step ? "is-active" : ""} key={item.title} />
            ))}
          </div>
          <h2 id="first-run-title">{step === 0 ? "مرحبًا بك في رَتِيل" : currentStep.title}</h2>
          <p id="first-run-description" className="guided-completion-description">
            {currentStep.description}
          </p>
          <div className="first-run-showcase" aria-label="لقطات من التطبيق">
            <figure className="first-run-preview">
              <img
                src={`${import.meta.env.BASE_URL}onboarding/session-setup.jpeg`}
                alt="شاشة إعداد جلسة التسميع واختيار السورة"
              />
              <figcaption>إعداد الجلسة</figcaption>
            </figure>
            <figure className="first-run-preview">
              <img
                src={`${import.meta.env.BASE_URL}onboarding/mushaf-recitations.jpeg`}
                alt="متابعة التسميع والكلمات المخفية داخل المصحف"
              />
              <figcaption>التسميع داخل المصحف</figcaption>
            </figure>
          </div>
          <div className="summary-actions first-run-actions">
            {step > 0 ? (
              <button
                type="button"
                className="guided-completion-secondary"
                onClick={() => setStep((current) => current - 1)}
              >
                السابق
              </button>
            ) : null}
            <button
              type="button"
              className="summary-primary"
              onClick={() =>
                step < INTRO_STEPS.length - 1 ? setStep((current) => current + 1) : finishGuide()
              }
            >
              {step < INTRO_STEPS.length - 1 ? "التالي" : "متابعة الإعداد"}
            </button>
            {step < INTRO_STEPS.length - 1 ? (
              <button
                type="button"
                className="first-run-skip"
                onClick={finishGuide}
              >
                تخطي الشرح
              </button>
            ) : null}
          </div>
        </div>
      ) : screen === "checking-model" ? (
        <div className="loading-dialog-content" dir="rtl" role="status" aria-live="polite">
          <LoaderIcon className="loading-dialog-spinner" size={34} />
          <h2 id="first-run-title">نتحقق من النموذج المحفوظ</h2>
          <p id="first-run-description">لحظة من فضلك، نراجع جاهزية الاستخدام دون إنترنت.</p>
        </div>
      ) : (
        <div className="summary-content first-run-content" dir="rtl">
          <span className="summary-kicker">إعداد الاستخدام دون إنترنت</span>
          <h2 id="first-run-title">
            {modelCached ? "النموذج جاهز على جهازك" : "نزّل نموذج التلاوة الآن"}
          </h2>
          <p id="first-run-description" className="guided-completion-description">
            {modelCached
              ? "أصبح النموذج المحدد محفوظًا. سيظل الاتصال مطلوبًا لتنزيل النموذج الأول مرة واحدة فقط."
              : "اتصل بالإنترنت الآن لتنزيل النموذج المحدد وحفظه على هذا الجهاز. بعد اكتمال التنزيل يمكنك استخدامه دون اتصال."}
          </p>
          <label className="field first-run-model-field">
            <span>النموذج الذي سيُحفظ</span>
            <select
              value={tier}
              onChange={(event) => onTierChange(event.target.value as TierName)}
              disabled={preloading}
            >
              <option value="lite">خفيف — أنسب للجوال (نحو ٢٥ م.ب)</option>
              <option value="full">كامل — للأجهزة القوية (نحو ٦٥ م.ب)</option>
            </select>
          </label>
          {error ? <p className="first-run-error" role="alert">{error}</p> : null}
          {!online && !modelCached ? (
            <p className="offline-setup-note" role="status">
              اتصل بالإنترنت لتنزيل النموذج مرة واحدة، ثم استخدم التطبيق دون اتصال.
            </p>
          ) : null}
          {preloading ? (
            <div className="first-run-download-progress">
              <span>
                {loadProgress?.stage === "model"
                  ? "جارٍ تنزيل النموذج"
                  : loadProgress?.stage === "reference"
                    ? "جارٍ تجهيز مرجع القرآن"
                    : "جارٍ تهيئة المحرك"}
              </span>
              <div
                className="loading-dialog-progress"
                role="progressbar"
                aria-label="تقدم تنزيل النموذج"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent ?? undefined}
              >
                <span
                  className={progressPercent === null ? "is-indeterminate" : ""}
                  style={progressPercent === null ? undefined : { width: `${Math.max(3, progressPercent)}%` }}
                />
              </div>
              <span>{progressPercent === null ? "قد يستغرق التنزيل بضع دقائق" : `${formatArabicDigits(progressPercent)}٪`}</span>
            </div>
          ) : null}
          <div className="summary-actions first-run-actions">
            {modelCached ? (
              <button type="button" className="summary-primary" onClick={deferOfflineSetup}>
                ابدأ استخدام التطبيق
              </button>
            ) : (
              <button
                type="button"
                className="summary-primary"
                onClick={onPreload}
                disabled={preloading || !modelCacheChecked || !online}
              >
                {preloading
                  ? "جارٍ التنزيل..."
                  : online
                    ? "تنزيل النموذج"
                    : "اتصل بالإنترنت أولًا"}
              </button>
            )}
            {!preloading ? (
              <button type="button" className="first-run-skip" onClick={deferOfflineSetup}>
                سأفعل ذلك لاحقًا
              </button>
            ) : null}
          </div>
        </div>
      )}
    </dialog>
  );
}
