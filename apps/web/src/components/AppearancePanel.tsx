import type { FontPackProgress } from "../lib/qcfFontLoader";
import { TOTAL_QCF_PAGES } from "../lib/qcfFontLoader";
import { formatArabicDigits } from "../lib/quran";
import { CheckIcon, DownloadIcon, LoaderIcon, MoonIcon, SparkIcon, SunIcon } from "./Icons";

export type LightThemeEdition = "classic" | "green" | "blue" | "red";

export const LIGHT_THEME_EDITIONS: {
  id: LightThemeEdition;
  label: string;
  light: { paper: string; accent: string; frame: string };
  dark: { paper: string; accent: string; frame: string };
}[] = [
  {
    id: "classic",
    label: "الافتراضي",
    light: { paper: "#fdfbf5", accent: "#0f4c45", frame: "#9a7638" },
    dark: { paper: "#13201e", accent: "#1c6b5e", frame: "#c9a65e" },
  },
  {
    id: "green",
    label: "أخضر",
    light: { paper: "#f7fbf7", accent: "#145c3f", frame: "#247353" },
    dark: { paper: "#0f2118", accent: "#1e7a52", frame: "#5cb88a" },
  },
  {
    id: "blue",
    label: "أزرق",
    light: { paper: "#f8fbfe", accent: "#184e82", frame: "#2d6aa3" },
    dark: { paper: "#0f1d2c", accent: "#2267a8", frame: "#68a6e0" },
  },
  {
    id: "red",
    label: "أحمر",
    light: { paper: "#fdf9f7", accent: "#7e1d29", frame: "#9b3a3a" },
    dark: { paper: "#1e0f12", accent: "#9c2938", frame: "#d97c85" },
  },
];

export interface ReadingColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const READING_COLOR_PRESETS: ReadingColorPreset[] = [
  { id: "emerald", label: "أخضر زمردي", hex: "#148f7c" },
  { id: "gold", label: "ذهبي مصحفي", hex: "#c59532" },
  { id: "sapphire", label: "أزرق هادئ", hex: "#2574a9" },
  { id: "teal", label: "فيروزي", hex: "#0d9488" },
  { id: "amber", label: "عنبري دافئ", hex: "#c26a1b" },
  { id: "violet", label: "بنفسجي هادئ", hex: "#7c5cbf" },
];

export const DEFAULT_READING_COLOR = READING_COLOR_PRESETS[0].hex;

interface AppearancePanelProps {
  isDesktop?: boolean;
  theme: "light" | "dark";
  onThemeChange: (theme: "light" | "dark", originEl?: HTMLElement | null) => void;
  lightTheme: LightThemeEdition;
  onLightThemeChange: (edition: LightThemeEdition) => void;
  readingColor: string;
  onReadingColorChange: (color: string) => void;
  highlightPastWords: boolean;
  onHighlightPastWordsChange: (enabled: boolean) => void;
  downloadFontsOnStart: boolean;
  onDownloadFontsOnStartChange: (enabled: boolean) => void;
  cachedFontCount: number;
  fontPackDownloading: boolean;
  fontPackProgress: FontPackProgress | null;
  onDownloadFontPack: () => void;
  onOpenSetupWizard: () => void;
}

export function AppearancePanel({
  isDesktop = false,
  theme,
  onThemeChange,
  lightTheme,
  onLightThemeChange,
  readingColor,
  onReadingColorChange,
  highlightPastWords,
  onHighlightPastWordsChange,
  downloadFontsOnStart,
  onDownloadFontsOnStartChange,
  cachedFontCount,
  fontPackDownloading,
  fontPackProgress,
  onDownloadFontPack,
  onOpenSetupWizard,
}: AppearancePanelProps) {
  const normalizedCurrent = readingColor.toLowerCase();
  const isCustomColor = !READING_COLOR_PRESETS.some(
    (preset) => preset.hex.toLowerCase() === normalizedCurrent,
  );
  const fontsComplete = cachedFontCount >= TOTAL_QCF_PAGES;
  const completedCount = fontPackProgress?.completed ?? cachedFontCount;
  const percent = Math.min(100, Math.round((completedCount / TOTAL_QCF_PAGES) * 100));

  return (
    <section className="panel appearance-panel" aria-labelledby="appearance-heading">
      <div className="panel-heading">
        <div>
          <h2 id="appearance-heading">تخصيصات المظهر</h2>
          <p>اختر المظهر ولون الكلمة أثناء القراءة وإعداد خطوط المصحف.</p>
        </div>
      </div>

      <div className="appearance-group">
        <span className="appearance-label">مظهر المصحف</span>
        <div className="segmented appearance-theme-seg" role="group" aria-label="مظهر المصحف">
          <button
            type="button"
            className={theme === "light" ? "is-active" : ""}
            onClick={(event) => onThemeChange("light", event.currentTarget)}
          >
            <SunIcon size={15} />
            <span>فاتح</span>
          </button>
          <button
            type="button"
            className={theme === "dark" ? "is-active" : ""}
            onClick={(event) => onThemeChange("dark", event.currentTarget)}
          >
            <MoonIcon size={15} />
            <span>ليلي</span>
          </button>
        </div>
      </div>

      <div className="appearance-group">
        <div className="appearance-label-row">
          <span className="appearance-label">طبعة المصحف</span>
        </div>
        <div
          className="light-edition-grid"
          role="radiogroup"
          aria-label="طبعة المصحف"
        >
          {LIGHT_THEME_EDITIONS.map((edition) => {
            const active = lightTheme === edition.id;
            const palette = theme === "dark" ? edition.dark : edition.light;
            return (
              <button
                key={edition.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`light-edition-card ${active ? "is-active is-selected" : ""}`}
                onClick={() => onLightThemeChange(edition.id)}
              >
                <span
                  className="light-edition-preview"
                  style={{
                    backgroundColor: palette.paper,
                    borderColor: palette.frame,
                  }}
                  aria-hidden="true"
                >
                  <span
                    className="light-edition-header"
                    style={{ backgroundColor: palette.accent }}
                  />
                  <span
                    className="light-edition-lines"
                    style={{ color: palette.frame }}
                  >
                    <i />
                    <i />
                  </span>
                  {active ? (
                    <span
                      className="light-edition-check"
                      style={{ backgroundColor: palette.accent }}
                    >
                      <CheckIcon size={10} />
                    </span>
                  ) : null}
                </span>
                <span className="light-edition-label">{edition.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="appearance-group">
        <div className="appearance-label-row">
          <span className="appearance-label">لون الكلمة أثناء القراءة</span>
          <span className="appearance-hex">{normalizedCurrent.toUpperCase()}</span>
        </div>

        <div className="color-swatches" role="radiogroup" aria-label="ألوان تلوين الكلمة أثناء القراءة">
          {READING_COLOR_PRESETS.map((preset) => {
            const active = preset.hex.toLowerCase() === normalizedCurrent;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={preset.label}
                title={preset.label}
                className={`color-swatch ${active ? "is-active" : ""}`}
                style={{ backgroundColor: preset.hex }}
                onClick={() => onReadingColorChange(preset.hex)}
              >
                {active ? <CheckIcon size={14} /> : null}
              </button>
            );
          })}

          <label
            className={`color-swatch is-custom ${isCustomColor ? "is-active" : ""}`}
            title="اختيار لون مخصص"
            style={isCustomColor ? { backgroundColor: readingColor } : undefined}
          >
            <input
              type="color"
              value={readingColor}
              onChange={(event) => onReadingColorChange(event.target.value)}
              aria-label="اختيار لون مخصص للكلمة أثناء القراءة"
            />
            <span className="color-swatch-plus" aria-hidden="true">
              {isCustomColor ? <CheckIcon size={14} /> : "+"}
            </span>
          </label>
        </div>

        <div className="reading-color-preview" aria-label="معاينة لون القراءة">
          <span className={`preview-word ${highlightPastWords ? "is-past" : ""}`}>بِسْمِ</span>
          <span className={`preview-word ${highlightPastWords ? "is-past" : ""}`}>ٱللَّهِ</span>
          <span className="preview-word is-current">ٱلرَّحْمَـٰنِ</span>
          <span className="preview-word">ٱلرَّحِيمِ</span>
        </div>

        <label className="range-toggle">
          <input
            type="checkbox"
            checked={highlightPastWords}
            onChange={(event) => onHighlightPastWordsChange(event.target.checked)}
          />
          <span>تلوين الكلمات المقروءة قبل الكلمة الحالية بلون خفيف</span>
        </label>
      </div>

      {/* Mushaf QCF V2 Font Pack Controls (hidden in Electron where fonts live directly on disk) */}
      <div className="appearance-group appearance-fonts-box">
        {!isDesktop ? (
          <>
            <div className="appearance-label-row">
              <span className="appearance-label">حزمة خطوط مصحف المدينة</span>
              <span className={`fonts-status-pill ${fontsComplete ? "is-complete" : ""}`}>
                {fontsComplete ? (
                  <>
                    <CheckIcon size={12} /> محفوظة بالكامل
                  </>
                ) : (
                  `${formatArabicDigits(completedCount)} / ${formatArabicDigits(TOTAL_QCF_PAGES)}`
                )}
              </span>
            </div>

            <label className="range-toggle">
              <input
                type="checkbox"
                checked={downloadFontsOnStart}
                onChange={(event) => onDownloadFontsOnStartChange(event.target.checked)}
              />
              <span>تحميل حزمة الخطوط تلقائيًا عند بدء التشغيل</span>
            </label>

            {fontPackDownloading ? (
              <div className="load-progress" style={{ marginBottom: 0 }}>
                <div className="load-progress-head">
                  <span>جارٍ حفظ خطوط الصفحات...</span>
                  <span>{formatArabicDigits(percent)}٪</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.max(3, percent)}%` }} />
                </div>
              </div>
            ) : !fontsComplete ? (
              <button
                type="button"
                className="btn-neutral-sm"
                onClick={onDownloadFontPack}
              >
                <DownloadIcon size={14} />
                <span>حفظ جميع الخطوط في الذاكرة السريعة (٦٠٤ صفحات)</span>
              </button>
            ) : null}
          </>
        ) : null}

        <button
          type="button"
          className="setup-reopen-btn"
          onClick={onOpenSetupWizard}
        >
          {fontPackDownloading ? <LoaderIcon size={14} /> : <SparkIcon size={14} />}
          <span>فتح نافذة الإعداد الأولي</span>
        </button>
      </div>
    </section>
  );
}
