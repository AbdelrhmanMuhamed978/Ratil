import { useEffect, useRef } from "react";

interface OfflineSetupDialogProps {
  open: boolean;
  online: boolean;
  onClose: () => void;
  onRetry: () => void;
}

export function OfflineSetupDialog({
  open,
  online,
  onClose,
  onRetry,
}: OfflineSetupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="session-summary-dialog first-run-dialog offline-setup-dialog"
      aria-labelledby="offline-setup-title"
      aria-describedby="offline-setup-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="summary-content first-run-content" dir="rtl">
        <span className="summary-kicker">إعداد الاستخدام دون إنترنت</span>
        <h2 id="offline-setup-title">اتصل بالإنترنت مرة واحدة</h2>
        <p id="offline-setup-description" className="guided-completion-description">
          نحتاج الاتصال لتنزيل نموذج التلاوة وحفظه على هذا الجهاز. بعد اكتمال الإعداد، يمكنك التسميع دون اتصال.
        </p>
        {!online ? (
          <p className="offline-setup-note" role="status">
            لا يبدو أن هناك اتصالًا بالإنترنت الآن. اتصل بالشبكة ثم أعد المحاولة.
          </p>
        ) : null}
        <div className="summary-actions first-run-actions">
          <button type="button" className="guided-completion-secondary" onClick={onClose}>
            لاحقًا
          </button>
          <button
            type="button"
            className="summary-primary"
            onClick={onRetry}
            disabled={!online}
          >
            {online ? "تهيئة النموذج الآن" : "بانتظار الاتصال"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
