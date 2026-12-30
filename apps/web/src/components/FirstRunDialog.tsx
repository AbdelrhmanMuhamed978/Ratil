import { useEffect, useRef, useState } from "react";
import type { LoadProgress } from "@tilawa/core/web";
import type { TierName } from "../hooks/useTilawaSession";
import type { FontPackProgress } from "../lib/qcfFontLoader";
import { TOTAL_QCF_PAGES } from "../lib/qcfFontLoader";
import { formatArabicDigits } from "../lib/quran";
import {
  BookOpenIcon,
  CheckIcon,
  DownloadIcon,
  LoaderIcon,
  MicIcon,
  SparkIcon,
} from "./Icons";

interface FirstRunDialogProps {
  open: boolean;
  online: boolean;
  isDesktop?: boolean;
  tier: TierName;
  onTierChange: (tier: TierName) => void;
  modelCacheChecked: boolean;
  modelCached: boolean;
  preloading: boolean;
  loadProgress: LoadProgress | null;
  error: string | null;
  downloadFontsOnStart: boolean;
  onDownloadFontsOnStartChange: (enabled: boolean) => void;
  cachedFontCount: number;
  fontPackDownloading: boolean;
  fontPackProgress: FontPackProgress | null;
  onStartSetup: () => void;
  onComplete: () => void;
}

export function FirstRunDialog({
  open,
  online,
  isDesktop = false,
  tier,
  onTierChange,
  modelCacheChecked,
  modelCached,
  preloading,
  loadProgress,
  error,
  downloadFontsOnStart,
  onDownloadFontsOnStartChange,
  cachedFontCount,
  fontPackDownloading,
  fontPackProgress,
  onStartSetup,
  onComplete,
}: FirstRunDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<"welcome" | "setup">("welcome");

  const fontsComplete = isDesktop || cachedFontCount >= TOTAL_QCF_PAGES;
  const needsModel = !modelCached;
  const needsFonts = !isDesktop && downloadFontsOnStart && !fontsComplete;
  const busy = preloading || fontPackDownloading;

  const modelPercent = loadProgress
    ? Math.max(0, Math.min(100, Math.round(loadProgress.fraction * 100)))
    : null;
  const fontPercent = fontPackProgress
    ? Math.max(0, Math.min(100, Math.round(fontPackProgress.fraction * 100)))
    : Math.round((cachedFontCount / TOTAL_QCF_PAGES) * 100);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    }
    if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleClose() {
    setStep("welcome");
    onComplete();
  }

  let primaryLabel = "ابدأ استخدام رَتِّيل";
  if (preloading) {
    primaryLabel = "جارٍ تجهيز النموذج...";
  } else if (fontPackDownloading) {
    primaryLabel = "جارٍ تجهيز حزمة الخطوط...";
  } else if (needsModel && needsFonts) {
    primaryLabel = "تجهيز النموذج وحزمة الخطوط";
  } else if (needsModel) {
    primaryLabel = "تجهيز النموذج والبدء";
  } else if (needsFonts) {
    primaryLabel = "تجهيز حزمة الخطوط والبدء";
  }

  const allReady = !needsModel && !needsFonts;

  return (
    <dialog
      ref={dialogRef}
      className="session-summary-dialog first-run-dialog"
      aria-labelledby="first-run-title"
      aria-describedby="first-run-description"
      onCancel={(event) => {
        if (preloading) {
          event.preventDefault();
        } else {
          handleClose();
        }
      }}
    >
      <div className="setup-modal" dir="rtl">
        {/* Branded Islamic Header */}
        <header className="setup-modal-header">
          <div className="setup-brand-emblem">
            <img
              src={`${import.meta.env.BASE_URL}icons/icon-192.png`}
              alt="شعار رَتِّيل"
              width={56}
              height={56}
            />
          </div>
          <div className="setup-brand-text">
            <span className="setup-brand-name">رَتِّيل</span>
            <span className="setup-brand-ayah">﴿وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا﴾</span>
          </div>

          <div className="setup-stepper" aria-label="خطوات الإعداد">
            <button
              type="button"
              className={`setup-step-pill ${step === "welcome" ? "is-active" : "is-done"}`}
              onClick={() => !busy && setStep("welcome")}
              disabled={busy}
            >
              <span>١</span>
              <span>نظرة سريعة</span>
            </button>
            <span className="setup-step-line" aria-hidden="true" />
            <button
              type="button"
              className={`setup-step-pill ${step === "setup" ? "is-active" : ""}`}
              onClick={() => !busy && setStep("setup")}
              disabled={busy}
            >
              <span>٢</span>
              <span>النموذج والخطوط</span>
            </button>
          </div>
        </header>

        {step === "welcome" ? (
          <div className="setup-modal-body">
            <h2 id="first-run-title" className="setup-title">
              مصحفك الرقمي للمراجعة والتسميع
            </h2>
            <p id="first-run-description" className="setup-subtitle">
              قراءة مطابقة لمصحف المدينة المطبوع مع متابعة فورية للتلاوة وكشف أخطاء الحفظ بالكامل على جهازك.
            </p>

            <ul className="setup-feature-list" role="list">
              <li className="setup-feature-item">
                <span className="setup-feature-icon" aria-hidden="true">
                  <BookOpenIcon size={19} />
                </span>
                <div>
                  <strong>مصحف المدينة (١٥ سطرًا · ٦٠٤ صفحات)</strong>
                  <p>تخطيط ورسم عثماني مطابق للمصحف المطبوع مع فهرسة السور والأجزاء والعلامات.</p>
                </div>
              </li>
              <li className="setup-feature-item">
                <span className="setup-feature-icon" aria-hidden="true">
                  <MicIcon size={19} />
                </span>
                <div>
                  <strong>متابعة وتسميع لحظي بالصوت</strong>
                  <p>تلوين الكلمات أثناء القراءة، إخفاء الآيات بضغطة عين للتسميع، وتنبيه واضح للأخطاء.</p>
                </div>
              </li>
              <li className="setup-feature-item">
                <span className="setup-feature-icon" aria-hidden="true">
                  <SparkIcon size={19} />
                </span>
                <div>
                  <strong>خصوصية تامة وعمل دون إنترنت</strong>
                  <p>تتم معالجة الصوت محليًا على جهازك دون رفع أي تسجيلات وبعد التجهيز يعمل بلا اتصال.</p>
                </div>
              </li>
            </ul>

            <div className="setup-modal-actions">
              <button
                type="button"
                className="setup-primary-btn"
                onClick={() => setStep("setup")}
              >
                متابعة الإعداد
              </button>
              <button
                type="button"
                className="setup-ghost-btn"
                onClick={handleClose}
              >
                تخطي الآن
              </button>
            </div>
          </div>
        ) : (
          <div className="setup-modal-body">
            <h2 id="first-run-title" className="setup-title">
              اختر نموذج التلاوة وحزمة الخطوط
            </h2>
            <p id="first-run-description" className="setup-subtitle">
              يُحفظ النموذج والخطوط على جهازك لمرة واحدة فقط لتعمل بسلاسة ودون إنترنت لاحقًا.
            </p>

            {/* Model Selection Radio Buttons */}
            <div className="setup-section">
              <span className="setup-section-label">نموذج التعرّف على التلاوة</span>
              <div
                className="setup-radio-group"
                role="radiogroup"
                aria-label="اختيار نموذج التلاوة"
              >
                <label
                  className={`setup-radio-card ${tier === "lite" ? "is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="ratil-model-tier"
                    value="lite"
                    checked={tier === "lite"}
                    onChange={() => onTierChange("lite")}
                    disabled={busy}
                  />
                  <span className="setup-radio-dot" aria-hidden="true" />
                  <div className="setup-radio-copy">
                    <div className="setup-radio-head">
                      <strong>النموذج الخفيف (Lite)</strong>
                      <span className="setup-tag is-recommended">مُوصى به · ~٢٥ م.ب</span>
                    </div>
                    <p>أسرع تحميلًا واستجابة، ومثالي للجوال والأجهزة اليومية.</p>
                  </div>
                </label>

                <label
                  className={`setup-radio-card ${tier === "full" ? "is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="ratil-model-tier"
                    value="full"
                    checked={tier === "full"}
                    onChange={() => onTierChange("full")}
                    disabled={busy}
                  />
                  <span className="setup-radio-dot" aria-hidden="true" />
                  <div className="setup-radio-copy">
                    <div className="setup-radio-head">
                      <strong>النموذج الكامل (Full)</strong>
                      <span className="setup-tag">دقة أعلى · ~٦٥ م.ب</span>
                    </div>
                    <p>أعلى دقة في تمييز التلاوة، وأنسب لأجهزة الحاسوب القوية.</p>
                  </div>
                </label>
              </div>

              {modelCacheChecked && modelCached ? (
                <div className="setup-cached-note">
                  <CheckIcon size={14} />
                  <span>النموذج المختار محفوظ مسبقًا وجاهز على جهازك.</span>
                </div>
              ) : null}
            </div>

            {/* Font Pack Download Checkbox directly underneath (web mode only) */}
            {!isDesktop ? (
              <div className="setup-section">
                <label
                  className={`setup-checkbox-card ${
                    downloadFontsOnStart ? "is-checked" : ""
                  } ${fontsComplete ? "is-complete" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={downloadFontsOnStart}
                    onChange={(event) => onDownloadFontsOnStartChange(event.target.checked)}
                    disabled={busy}
                  />
                  <span className="setup-checkbox-box" aria-hidden="true">
                    {downloadFontsOnStart ? <CheckIcon size={13} /> : null}
                  </span>
                  <div className="setup-checkbox-copy">
                    <div className="setup-radio-head">
                      <strong>تحميل حزمة خطوط المصحف كاملة عند التشغيل</strong>
                      {fontsComplete ? (
                        <span className="setup-tag is-success">
                          <CheckIcon size={12} /> محفوظة (٦٠٤/٦٠٤)
                        </span>
                      ) : (
                        <span className="setup-tag">٦٠٤ صفحات · مدمجة محليًا</span>
                      )}
                    </div>
                    <p>
                      يحفظ خطوط مصحف المدينة في ذاكرة المتصفح لتقليب فوري دون انتظار وبلا إنترنت.
                      عند عدم تفعيله تُحمَّل كل صفحة تلقائيًا عند فتحها.
                    </p>
                  </div>
                </label>
              </div>
            ) : null}

            {error ? (
              <p className="first-run-error" role="alert">
                {error}
              </p>
            ) : null}

            {!online && (needsModel || needsFonts) ? (
              <p className="offline-setup-note" role="status">
                النماذج والخطوط مدمجة محليًا داخل التطبيق وتعمل دون اتصال بالإنترنت.
              </p>
            ) : null}

            {/* Live Progress Bars */}
            {preloading ? (
              <div className="setup-progress-box" role="status" aria-live="polite">
                <div className="setup-progress-head">
                  <span>
                    {loadProgress?.stage === "model"
                      ? "جارٍ تنزيل نموذج التلاوة"
                      : loadProgress?.stage === "reference"
                        ? "جارٍ تجهيز مرجع القرآن"
                        : "جارٍ تهيئة المحرك"}
                  </span>
                  <strong>
                    {modelPercent === null ? "..." : `${formatArabicDigits(modelPercent)}٪`}
                  </strong>
                </div>
                <div
                  className="loading-dialog-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={modelPercent ?? undefined}
                >
                  <span
                    className={modelPercent === null ? "is-indeterminate" : ""}
                    style={
                      modelPercent === null
                        ? undefined
                        : { width: `${Math.max(3, modelPercent)}%` }
                    }
                  />
                </div>
              </div>
            ) : null}

            {fontPackDownloading ? (
              <div className="setup-progress-box" role="status" aria-live="polite">
                <div className="setup-progress-head">
                  <span>
                    جارٍ تحميل حزمة خطوط المصحف ({formatArabicDigits(fontPackProgress?.completed ?? cachedFontCount)} / {formatArabicDigits(TOTAL_QCF_PAGES)})
                  </span>
                  <strong>{formatArabicDigits(fontPercent)}٪</strong>
                </div>
                <div
                  className="loading-dialog-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={fontPercent}
                >
                  <span style={{ width: `${Math.max(3, fontPercent)}%` }} />
                </div>
              </div>
            ) : null}

            <div className="setup-modal-actions">
              {allReady ? (
                <button
                  type="button"
                  className="setup-primary-btn"
                  onClick={handleClose}
                >
                  <CheckIcon size={17} />
                  <span>ابدأ استخدام رَتِّيل</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="setup-primary-btn"
                  onClick={onStartSetup}
                  disabled={busy || !modelCacheChecked}
                >
                  {busy ? <LoaderIcon size={17} /> : <DownloadIcon size={17} />}
                  <span>{primaryLabel}</span>
                </button>
              )}

              {fontPackDownloading && !preloading ? (
                <button
                  type="button"
                  className="setup-secondary-btn"
                  onClick={handleClose}
                >
                  المتابعة للمصحف (استكمال الخطوط في الخلفية)
                </button>
              ) : !preloading ? (
                <button
                  type="button"
                  className="setup-ghost-btn"
                  onClick={handleClose}
                >
                  سأقوم بذلك لاحقًا
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
