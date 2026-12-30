import type { SessionPhase } from "../hooks/useTilawaSession";
import { formatDuration } from "../lib/format";
import { formatArabicDigits } from "../lib/quran";
import { VoiceWave } from "./kokonutui/ai-voice";
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  SettingsIcon,
  StopIcon,
} from "./Icons";

interface RecitationBarProps {
  phase: SessionPhase;
  statusLabel: string;
  positionUncertain: boolean;
  audioLevel: number;
  elapsedMs: number;
  confirmedMistakesCount: number;
  accuracyPercent: number | null;
  mode: "memorization" | "tasmi" | "guided";
  guidedStepLabel: string;
  dataReady: boolean;
  canPrevPage: boolean;
  canNextPage: boolean;
  canHint: boolean;
  versesHidden: boolean;
  activeVerseLabel: string | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onHintWord: () => void;
  onHintAyah: () => void;
  onToggleVersesHidden: () => void;
  onOpenSettings: () => void;
  onOpenMistakes: () => void;
}

function levelRatio(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(1, (level + 60) / 60));
}

export function RecitationBar({
  phase,
  statusLabel,
  positionUncertain,
  audioLevel,
  elapsedMs,
  confirmedMistakesCount,
  accuracyPercent,
  mode,
  guidedStepLabel,
  dataReady,
  canPrevPage,
  canNextPage,
  canHint,
  versesHidden,
  activeVerseLabel,
  onStart,
  onPause,
  onResume,
  onStop,
  onPrevPage,
  onNextPage,
  onHintWord,
  onHintAyah,
  onToggleVersesHidden,
  onOpenSettings,
  onOpenMistakes,
}: RecitationBarProps) {
  const listening = phase === "listening";
  const paused = phase === "paused";
  const idle = phase === "idle";
  const busy =
    phase === "starting" ||
    phase === "stopping" ||
    phase === "pausing" ||
    phase === "resuming";
  const active = listening || paused;

  const primaryTitle = busy
    ? statusLabel
    : listening
      ? "إيقاف مؤقت للتلاوة"
      : paused
        ? "استئناف التلاوة"
        : mode === "guided"
          ? guidedStepLabel
          : mode === "tasmi"
            ? "بدء التسميع"
            : "بدء التلاوة";

  const amplitude = listening ? levelRatio(audioLevel) : 0;

  return (
    <div
      className={`recitation-bar-wrap ${listening ? "is-listening" : ""} ${paused ? "is-paused" : ""}`}
      role="region"
      aria-label="لوحة التحكم بالتلاوة"
    >
      <div className="recitation-bar">
        {/* Status & live microphone meter */}
        <div className="rec-status-group">
          {!idle ? (
            <div
              className={`rec-status-pill ${listening ? "is-live" : ""} ${
                paused ? "is-paused" : ""
              } ${positionUncertain && listening ? "is-uncertain" : ""}`}
              role="status"
              aria-live="polite"
            >
              <span className="rec-status-dot" aria-hidden="true" />
              <span className="rec-status-text">{statusLabel}</span>
              {active ? (
                <span className="rec-timer">{formatDuration(elapsedMs)}</span>
              ) : null}
            </div>
          ) : null}

          {listening ? (
            <VoiceWave
              active={listening}
              level={amplitude}
              barCount={18}
              height={30}
              className="rec-ai-voice-wave"
            />
          ) : activeVerseLabel ? (
            <span className="rec-verse-chip" title="الموضع الحالي">
              {activeVerseLabel}
            </span>
          ) : null}
        </div>

        {/* Center transport, page turn (Reading) & hint (Tasmi) controls */}
        <div className="rec-controls-group">
          <div className="rec-controls-side is-right-side">
            {mode !== "tasmi" ? (
              <button
                type="button"
                className="rec-icon-btn"
                onClick={onPrevPage}
                disabled={!canPrevPage || busy}
                title="الصفحة السابقة"
                aria-label="الصفحة السابقة"
              >
                <ChevronRightIcon size={18} />
              </button>
            ) : null}

            <button
              type="button"
              className="rec-icon-btn is-stop-btn"
              onClick={onStop}
              disabled={!active || busy}
              title={active ? "إنهاء الجلسة" : "لا توجد جلسة نشطة"}
              aria-label="إنهاء الجلسة"
            >
              <StopIcon size={16} />
            </button>
          </div>

          <button
            type="button"
            className={`rec-primary-btn ${listening ? "is-listening" : ""} ${
              paused ? "is-paused" : ""
            }`}
            disabled={busy || (idle && !dataReady)}
            onClick={listening ? onPause : paused ? onResume : onStart}
            title={primaryTitle}
            aria-label={primaryTitle}
          >
            {busy ? (
              <LoaderIcon size={20} />
            ) : listening ? (
              <PauseIcon size={20} />
            ) : paused ? (
              <PlayIcon size={20} />
            ) : (
              <MicIcon size={20} />
            )}
            <span className="rec-primary-label">
              {busy
                ? "جارٍ التحضير"
                : listening
                  ? "إيقاف مؤقت"
                  : paused
                    ? "استئناف"
                    : mode === "guided"
                      ? guidedStepLabel
                      : mode === "tasmi"
                        ? "ابدأ التسميع"
                        : "ابدأ التلاوة"}
            </span>
          </button>

          <div className="rec-controls-side is-left-side">
            <button
              type="button"
              className={`rec-icon-btn ${versesHidden ? "is-eye-active" : ""}`}
              onClick={onToggleVersesHidden}
              disabled={!idle || !dataReady}
              aria-pressed={versesHidden}
              title={
                !idle
                  ? "إخفاء أو إظهار الآيات متاح قبل بدء الجلسة أو بعد إنهائها"
                  : versesHidden
                    ? "إظهار الآيات والعودة للقراءة"
                    : "إخفاء الآيات لبدء التسميع"
              }
              aria-label={
                versesHidden ? "إظهار الآيات والعودة للقراءة" : "إخفاء الآيات لبدء التسميع"
              }
            >
              {versesHidden ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
            </button>

            {mode === "tasmi" ? (
              <>
                <button
                  type="button"
                  className="rec-icon-btn"
                  onClick={onHintWord}
                  disabled={!canHint || busy}
                  title="تلميح كلمة"
                  aria-label="تلميح كلمة"
                >
                  <ChevronLeftIcon size={18} />
                </button>

                <button
                  type="button"
                  className="rec-icon-btn"
                  onClick={onHintAyah}
                  disabled={!canHint || busy}
                  title="تلميح آية"
                  aria-label="تلميح آية"
                >
                  <ChevronsLeftIcon size={18} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="rec-icon-btn"
                onClick={onNextPage}
                disabled={!canNextPage || busy}
                title="الصفحة التالية"
                aria-label="الصفحة التالية"
              >
                <ChevronLeftIcon size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Utility actions */}
        <div className="rec-tools-group">
          {confirmedMistakesCount > 0 ? (
            <button
              type="button"
              className="rec-mistakes-pill"
              onClick={onOpenMistakes}
              title="عرض الأخطاء المرصودة"
              aria-label={`عرض ${formatArabicDigits(confirmedMistakesCount)} أخطاء مرصودة`}
            >
              <AlertIcon size={14} />
              <span>{formatArabicDigits(confirmedMistakesCount)}</span>
              {accuracyPercent !== null ? (
                <small>{formatArabicDigits(accuracyPercent)}٪</small>
              ) : null}
            </button>
          ) : accuracyPercent !== null ? (
            <span className="rec-accuracy-pill" title="نسبة الدقة">
              {formatArabicDigits(accuracyPercent)}٪
            </span>
          ) : null}

          <button
            type="button"
            className="rec-icon-btn"
            onClick={onOpenSettings}
            title="إعدادات الجلسة والصوت"
            aria-label="إعدادات الجلسة والصوت"
          >
            <SettingsIcon size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
