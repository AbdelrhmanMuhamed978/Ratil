import type { LoadProgress, TilawaModelInfo } from "@tilawa/core/web";
import type { QuranData } from "../lib/quran";
import { formatArabicDigits, surahLabel } from "../lib/quran";
import type { SessionPhase, TierName } from "../hooks/useTilawaSession";
import { formatDuration } from "../lib/format";
import {
  AlertIcon,
  LoaderIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  SparkIcon,
  StopIcon,
} from "./Icons";

interface ControlPanelProps {
  data: QuranData | null;
  mode: "memorization" | "tasmi" | "guided";
  onModeChange: (mode: "memorization" | "tasmi" | "guided") => void;
  tasmiSubMode: "free" | "specific";
  onTasmiSubModeChange: (mode: "free" | "specific") => void;
  specificRangeEnabled: boolean;
  onSpecificRangeEnabledChange: (enabled: boolean) => void;
  surah: number;
  onSurahChange: (surah: number) => void;
  fromAyah: number;
  onFromAyahChange: (ayah: number) => void;
  toAyah: number;
  onToAyahChange: (ayah: number) => void;
  guidedCleanAttemptsRequired: number;
  onGuidedCleanAttemptsRequiredChange: (attempts: number) => void;
  tier: TierName;
  onTierChange: (tier: TierName) => void;
  phase: SessionPhase;
  loadProgress: LoadProgress | null;
  modelInfo: TilawaModelInfo | null;
  modelCacheChecked: boolean;
  modelCached: boolean;
  preloading: boolean;
  tajweedEnabled: boolean;
  onTajweedEnabledChange: (enabled: boolean) => void;
  error: string | null;
  elapsedMs: number;
  recitedCount: number;
  confirmedCount: number;
  accuracyPercent: number | null;
  audioLevel: number;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onPreload: () => void;
}

const STAGE_LABELS: Record<LoadProgress["stage"], string> = {
  model: "تحميل النموذج",
  reference: "تحميل مرجع القرآن",
  warmup: "تهيئة المحرك",
};

function levelPercent(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(100, ((level + 60) / 60) * 100));
}

export function ControlPanel({
  data,
  mode,
  onModeChange,
  tasmiSubMode,
  onTasmiSubModeChange,
  specificRangeEnabled,
  onSpecificRangeEnabledChange,
  surah,
  onSurahChange,
  fromAyah,
  onFromAyahChange,
  toAyah,
  onToAyahChange,
  guidedCleanAttemptsRequired,
  onGuidedCleanAttemptsRequiredChange,
  tier,
  onTierChange,
  phase,
  loadProgress,
  modelInfo,
  modelCacheChecked,
  modelCached,
  preloading,
  tajweedEnabled,
  onTajweedEnabledChange,
  error,
  elapsedMs,
  recitedCount,
  confirmedCount,
  accuracyPercent,
  audioLevel,
  onStart,
  onPause,
  onResume,
  onStop,
  onPreload,
}: ControlPanelProps) {
  const currentSurah = data?.surahs.find((item) => item.number === surah) ?? data?.surahs[0];
  const maxAyah = currentSurah?.ayahs.length ?? 7;
  const idle = phase === "idle";
  const busy =
    phase === "starting" ||
    phase === "stopping" ||
    phase === "pausing" ||
    phase === "resuming";
  const listening = phase === "listening";
  const paused = phase === "paused";
  const showPassageControls = mode !== "tasmi" || tasmiSubMode === "specific";
  const tajweedAvailable = mode !== "tasmi" || tasmiSubMode === "specific";
  return (
    <section className="panel control-panel">
      <div className="panel-heading">
        <div>
          <h2>إعداد الجلسة</h2>
          <p>اختر المقطع ثم ابدأ التلاوة.</p>
        </div>
        <span className={`live-dot ${listening ? "is-on" : ""}`} />
      </div>

      <div className="segmented main-mode-segment" role="group" aria-label="نمط الجلسة">
        <button
          type="button"
          className={mode === "memorization" ? "is-active" : ""}
          onClick={() => onModeChange("memorization")}
          disabled={!idle}
        >
          مراجعة محفوظ
        </button>
        <button
          type="button"
          className={mode === "tasmi" ? "is-active" : ""}
          onClick={() => onModeChange("tasmi")}
          disabled={!idle}
        >
          التسميع
        </button>
        <button
          type="button"
          className={mode === "guided" ? "is-active" : ""}
          onClick={() => onModeChange("guided")}
          disabled={!idle}
        >
          حفظ جديد
        </button>
      </div>

      {mode === "tasmi" ? (
        <div className="tasmi-submode segmented" role="group" aria-label="نوع التسميع">
          <button
            type="button"
            className={tasmiSubMode === "free" ? "is-active" : ""}
            onClick={() => onTasmiSubModeChange("free")}
            disabled={!idle}
          >
            تسميع حر
          </button>
          <button
            type="button"
            className={tasmiSubMode === "specific" ? "is-active" : ""}
            onClick={() => onTasmiSubModeChange("specific")}
            disabled={!idle}
          >
            تسميع سورة محددة
          </button>
        </div>
      ) : null}

      {showPassageControls ? (
        <div className="field-stack">
          <label className="field">
            <span>السورة</span>
            <select
              dir="rtl"
              value={surah}
              onChange={(event) => onSurahChange(Number(event.target.value))}
              disabled={!idle || !data}
            >
              {data?.surahs.map((item) => (
                <option key={item.number} value={item.number}>
                  {surahLabel(item)}
                </option>
              ))}
            </select>
          </label>

          {mode === "tasmi" ? (
            <label className="range-toggle">
              <input
                type="checkbox"
                checked={specificRangeEnabled}
                onChange={(event) => onSpecificRangeEnabledChange(event.target.checked)}
                disabled={!idle}
              />
              <span>تحديد نطاق آيات بدل السورة كاملة</span>
            </label>
          ) : null}

          {mode !== "tasmi" || specificRangeEnabled ? (
            <div className="field-row">
              <label className="field">
                <span>من الآية</span>
                <input
                  type="number"
                  min={1}
                  max={maxAyah}
                  value={fromAyah}
                  onChange={(event) => onFromAyahChange(Number(event.target.value))}
                  disabled={!idle}
                />
              </label>
              <label className="field">
                <span>إلى الآية</span>
                <input
                  type="number"
                  min={1}
                  max={maxAyah}
                  value={toAyah}
                  onChange={(event) => onToAyahChange(Number(event.target.value))}
                  disabled={!idle}
                />
              </label>
            </div>
          ) : null}
          <p className="field-hint">
            {currentSurah
              ? `${currentSurah.name} — ${formatArabicDigits(currentSurah.ayahs.length)} آية`
              : "جارٍ تحميل بيانات المصحف..."}
          </p>
          {mode === "guided" ? (
            <div className="guided-settings">
              <p className="guided-plan-hint">
                يُقسّم النطاق إلى مقاطع قصيرة تقارب ثلاثة أسطر، مع إبقاء نهاية كل مقطع عند آخر الآية.
              </p>
              <label className="field">
                <span>المحاولات الصحيحة قبل التقدم</span>
                <select
                  value={guidedCleanAttemptsRequired}
                  onChange={(event) =>
                    onGuidedCleanAttemptsRequiredChange(Number(event.target.value))
                  }
                  disabled={!idle}
                >
                  <option value={1}>محاولة صحيحة واحدة</option>
                  <option value={2}>محاولتان صحيحتان</option>
                  <option value={3}>ثلاث محاولات صحيحة</option>
                </select>
              </label>
            </div>
          ) : mode === "tasmi" ? (
            <p className="tasmi-hint">
              {specificRangeEnabled
                ? "ستُخفى آيات النطاق المحدد. تظهر الكلمات بعد تثبيت التلاوة."
                : "سيُخفى نص السورة أثناء التسميع، ويمكنك طلب كشف كلمة تالية."}
            </p>
          ) : null}
        </div>
      ) : mode === "tasmi" ? (
        <p className="free-hint">
          ابدأ من أي موضع في القرآن بلا اختيار سورة؛ سيُخفى النص حتى يحدد المحرك موضع التلاوة.
        </p>
      ) : null}

      <label className="field">
        <span>النموذج</span>
        <select
          value={tier}
          onChange={(event) => onTierChange(event.target.value as TierName)}
          disabled={!idle}
        >
          <option value="lite">خفيف — أسرع وأنسب للجوال</option>
          <option value="full">كامل — أدق على الأجهزة القوية</option>
        </select>
      </label>

      <div className={`model-status ${modelInfo ? "is-ready" : ""}`}>
        <SparkIcon size={15} />
        <span>
          {modelInfo
            ? `${modelInfo.tier ?? "نموذج"} · ${modelInfo.backend ?? "onnxruntime"}`
            : !modelCacheChecked
              ? "جارٍ التحقق من وجود نموذج محفوظ على الجهاز..."
              : modelCached
                ? "عُثر على النموذج المحفوظ — سيُعاد استخدامه عند بدء الجلسة."
                : "النموذج غير محفوظ بعد — سيُحمّل عند بدء أول جلسة."}
        </span>
        {!modelInfo && idle && modelCacheChecked ? (
          <button
            type="button"
            className="model-preload"
            onClick={onPreload}
            disabled={preloading || Boolean(loadProgress)}
            aria-busy={preloading}
          >
            {preloading ? (
              <>
                <LoaderIcon className="model-preload-spinner" size={13} />
                {loadProgress ? "جارٍ تحميل النموذج" : "جارٍ تهيئة المحرك..."}
              </>
            ) : modelCached ? (
              "تهيئة النموذج المحفوظ"
            ) : (
              "تحميل الآن"
            )}
          </button>
        ) : null}
      </div>

      <div className={`experimental-toggle ${tajweedEnabled && tajweedAvailable ? "is-on" : ""}`}>
        <label className="range-toggle">
          <input
            type="checkbox"
            checked={tajweedEnabled}
            onChange={(event) => onTajweedEnabledChange(event.target.checked)}
            disabled={!idle || !tajweedAvailable}
          />
          <span>
            فحص التجويد <span className="experimental-badge">تجريبي</span>
          </span>
        </label>
        <p>
          {tajweedAvailable
            ? "يعرض تنبيهات المدّ والغنة والقلقلة والمخارج. لا يؤثر على دقة الحفظ أو أخطائه."
            : "فحص التجويد يعمل في الأنماط ذات المقطع المحدد، وليس في التسميع الحر."}
        </p>
      </div>

      {loadProgress ? (
        <div className="load-progress">
          <div className="load-progress-head">
            <span>{STAGE_LABELS[loadProgress.stage]}</span>
            <span>
              {formatArabicDigits(Math.round(loadProgress.fraction * 100))}%
              {loadProgress.fromCache ? " · من الذاكرة" : ""}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.max(2, Math.round(loadProgress.fraction * 100))}%` }}
            />
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="inline-error">
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="session-actions">
        {mode !== "guided" ? (
          <button
            type="button"
            className={`session-button ${listening ? "is-stop" : ""}`}
            onClick={listening ? onPause : paused ? onResume : onStart}
            disabled={busy || (!listening && !paused && (!data || !idle))}
          >
            {busy ? (
              <>
                <LoaderIcon size={20} />
                <span>
                  {phase === "starting"
                    ? "جارٍ التحضير..."
                    : phase === "pausing"
                      ? "جارٍ الإيقاف المؤقت..."
                      : phase === "resuming"
                        ? "جارٍ الاستئناف..."
                        : "جارٍ الإيقاف..."}
                </span>
              </>
            ) : listening ? (
              <>
                <PauseIcon size={18} />
                <span>إيقاف مؤقت</span>
              </>
            ) : paused ? (
              <>
                <PlayIcon size={18} />
                <span>استئناف التلاوة</span>
              </>
            ) : (
              <>
                <MicIcon size={20} />
                <span>{mode === "tasmi" ? "ابدأ التسميع" : "بدء المراجعة"}</span>
              </>
            )}
          </button>
        ) : null}
        {listening || paused ? (
          <button
            type="button"
            className="session-stop-button"
            onClick={onStop}
            disabled={busy}
            aria-label="إنهاء الجلسة"
          >
            <StopIcon size={17} />
            إنهاء
          </button>
        ) : null}
      </div>

      <div className={`audio-waveform ${listening ? "is-live" : paused ? "is-paused" : ""}`} aria-hidden="true">
        {[0.3, 0.6, 1, 0.55, 0.82, 0.45, 0.72, 0.35, 0.62].map((factor, index) => {
          const amplitude = listening ? Math.max(0.16, levelPercent(audioLevel) / 100) : paused ? 0.16 : 0.1;
          return (
            <span
              key={index}
              style={{ height: `${Math.max(4, amplitude * factor * 28)}px` }}
            />
          );
        })}
      </div>

      <div className="stats-grid">
        <div className="stat">
          <span className="stat-label">الوقت</span>
          <strong>{formatDuration(elapsedMs)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">الآيات</span>
          <strong>{formatArabicDigits(recitedCount)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">التنبيهات</span>
          <strong className={confirmedCount > 0 ? "is-alert" : ""}>
            {formatArabicDigits(confirmedCount)}
          </strong>
        </div>
        <div className="stat">
          <span className="stat-label">الدقة</span>
          <strong>{accuracyPercent === null ? "—" : `${formatArabicDigits(accuracyPercent)}٪`}</strong>
        </div>
      </div>

    </section>
  );
}
