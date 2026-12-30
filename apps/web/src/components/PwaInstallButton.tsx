import { useEffect, useRef, useState } from "react";
import { usePwaInstall } from "../hooks/usePwaInstall";
import { DownloadIcon } from "./Icons";

interface PwaInstallButtonProps {
  variant?: "button" | "note";
}

export function PwaInstallButton({ variant = "button" }: PwaInstallButtonProps) {
  const { canInstall, installed, install, platform } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (guideOpen && !dialog.open) dialog.showModal();
    if (!guideOpen && dialog.open) dialog.close();
  }, [guideOpen]);

  async function handleInstall() {
    setInstallError(null);
    if (!canInstall) {
      setGuideOpen(true);
      return;
    }
    try {
      const outcome = await install();
      if (outcome === "dismissed" || outcome === "unavailable") setGuideOpen(true);
    } catch (reason) {
      console.error("تعذر بدء تثبيت التطبيق.", reason);
      setInstallError("تعذر فتح نافذة التثبيت. استخدم قائمة المتصفح لإضافة التطبيق إلى الشاشة الرئيسية.");
      setGuideOpen(true);
    }
  }

  const isElectron =
    typeof navigator !== "undefined" && /\bElectron\b/i.test(navigator.userAgent);
  if (installed || isElectron) return null;

  return (
    <>
      {variant === "note" ? (
        <section className="install-settings-note" aria-label="تثبيت التطبيق">
          <div className="install-settings-note-copy">
            <strong>ملحوظة · تثبيت التطبيق</strong>
            <p>يمكنك تثبيت «رَتِّيل» على جهازك للوصول السريع والعمل دون إنترنت بالكامل.</p>
          </div>
          <button
            type="button"
            className="btn-neutral-sm install-settings-note-btn"
            onClick={() => void handleInstall()}
            aria-label="تثبيت تطبيق رَتِّيل"
          >
            <DownloadIcon size={14} />
            <span>تثبيت</span>
          </button>
        </section>
      ) : (
        <button
          type="button"
          className="dock-install-button"
          onClick={() => void handleInstall()}
          aria-label="تثبيت تطبيق رَتِّيل"
        >
          <DownloadIcon size={17} />
          <span>تثبيت</span>
        </button>
      )}
      <dialog
        ref={dialogRef}
        className="session-summary-dialog install-guide-dialog"
        aria-labelledby="install-guide-title"
        onCancel={(event) => {
          event.preventDefault();
          setGuideOpen(false);
        }}
      >
        <div className="summary-content" dir="rtl">
          <button
            type="button"
            className="summary-close"
            onClick={() => setGuideOpen(false)}
            aria-label="إغلاق إرشادات التثبيت"
          >
            ×
          </button>
          <span className="summary-kicker">تثبيت التطبيق</span>
          <h2 id="install-guide-title">أضف رَتِّيل إلى شاشتك الرئيسية</h2>
          {installError ? <p className="first-run-error" role="alert">{installError}</p> : null}
          {platform === "ios" ? (
            <ol className="install-guide-steps">
              <li>افتح هذه الصفحة في متصفح Safari.</li>
              <li>اضغط زر المشاركة في أسفل الشاشة.</li>
              <li>اختر «إضافة إلى الشاشة الرئيسية»، ثم اضغط «إضافة».</li>
            </ol>
          ) : platform === "android" ? (
            <ol className="install-guide-steps">
              <li>افتح قائمة المتصفح ⋮.</li>
              <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
              <li>أكّد الإضافة لفتح رَتِّيل كتطبيق.</li>
            </ol>
          ) : (
            <p className="guided-completion-description">
              افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إنشاء اختصار» لإضافته إلى جهازك.
            </p>
          )}
          <div className="summary-actions">
            <button type="button" className="summary-primary" onClick={() => setGuideOpen(false)}>
              فهمت
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
