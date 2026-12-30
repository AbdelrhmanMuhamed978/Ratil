import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppearancePanel,
  DEFAULT_READING_COLOR,
  type LightThemeEdition,
} from "./components/AppearancePanel";
import { ControlPanel, type SessionSubMode } from "./components/ControlPanel";
import { ErrorCorrectionPopover } from "./components/ErrorCorrectionPopover";
import { FirstRunDialog } from "./components/FirstRunDialog";
import Loader from "./components/kokonutui/loader";
import {
  AnimatedThemeToggler,
  runThemeViewTransition,
} from "./components/ui/animated-theme-toggler";
import MetallicPaint from "./components/ui/MetallicPaint";
import { NavigationDrawer, type NavigationTab } from "./components/NavigationDrawer";
import { OfflineSetupDialog } from "./components/OfflineSetupDialog";
import { RecitationBar } from "./components/RecitationBar";
import { SessionHistoryPanel } from "./components/SessionHistoryPanel";
import { MistakesPanel } from "./components/MistakesPanel";
import { MushafPage } from "./components/MushafPage";
import { TajweedPanel } from "./components/TajweedPanel";
import { PwaInstallButton } from "./components/PwaInstallButton";
import {
  AlertIcon,
  BookmarkFilledIcon,
  BookmarkIcon,
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  HistoryIcon,
  MaximizeIcon,
  MinimizeIcon,
  SearchIcon,
  SettingsIcon,
} from "./components/Icons";
import { useQuranData } from "./hooks/useQuranData";
import { useMushafLayout } from "./hooks/useMushafLayout";
import {
  useTilawaSession,
  type AutoSurahInfo,
  type DisplayMistake,
  type DisplayTajweedEvent,
  type Passage,
  type StartOptions,
  type SkipRecoveryAction,
  type TierName,
} from "./hooks/useTilawaSession";
import {
  ayahLocation,
  buildGuidedChunks,
  clampPage,
  formatArabicDigits,
  pageOfAyah,
  TOTAL_PAGES,
  wordLocation,
  type GuidedChunk,
} from "./lib/quran";
import { TRACKER_STATE_LABELS, formatDuration } from "./lib/format";
import {
  downloadAllQcfFonts,
  getCachedQcfFontCount,
  requestPersistentStorage,
  TOTAL_QCF_PAGES,
  type FontPackProgress,
} from "./lib/qcfFontLoader";
import {
  bookmarkIdForAyah,
  bookmarkIdForPage,
  readBookmarks,
  readLastPosition,
  writeBookmarks,
  writeLastPosition,
  type LastReadingPosition,
  type QuranBookmark,
} from "./lib/bookmarks";
import {
  appendSessionHistory,
  clearSessionHistory,
  readSessionHistory,
  type SessionActivity,
  type SessionHistoryDetail,
  type SessionHistoryEntry,
} from "./lib/sessionHistory";
import {
  clearTrackProgress,
  readSurahProgress,
  recordSurahAyahProgress,
  writeSurahProgress,
  type ProgressTrack,
  type SurahProgressStore,
} from "./lib/surahProgress";

type Mode = "memorization" | "tasmi" | "guided";
type GuidedStep = "study" | "review" | "recall" | "cumulative" | "complete";
type GuidedInstructionStep = Exclude<GuidedStep, "complete">;
type GuidedAttemptKind = "study" | "recall" | "cumulative";
type GuidedReviewTarget = Exclude<GuidedAttemptKind, "study">;
type Theme = "light" | "dark";
type SidebarTab = "session" | "mistakes" | "history";
interface AppPreferences {
  mode: Mode;
  readingSubMode: SessionSubMode;
  tasmiSubMode: SessionSubMode;
  specificRangeEnabled: boolean;
  surahNumber: number;
  fromAyah: number;
  toAyah: number;
  page: number;
  autoFollow: boolean;
  tier: TierName;
  theme: Theme;
  lightTheme: LightThemeEdition;
  readingColor: string;
  highlightPastWords: boolean;
  downloadFontsOnStart: boolean;
  guidedCleanAttemptsRequired: number;
  tajweedEnabled: boolean;
  hideSkipCards: boolean;
  hideWrongWordCards: boolean;
  hideAddedWordCards: boolean;
  hideSessionSummary: boolean;
  hideStageFooter: boolean;
  scrollTracking: boolean;
  promptOnReadingSurahSwitch: boolean;
}

interface HistoryStartDraft {
  activity: SessionActivity;
  passage: Passage | null;
  tier: TierName;
  detailLabel: string;
}

interface GuidedHistoryGroup {
  passage: Passage | null;
  tier: TierName;
  durationMs: number;
  details: SessionHistoryDetail[];
  recitedAyahLocations: Set<string>;
  mistakeCount: number;
  accuracyWeightedTotal: number;
  accuracyWeight: number;
  attemptCount: number;
}

const GUIDED_READ_REPETITIONS = 3;
const GUIDED_INTRO_STORAGE_KEY = "ratil.guided-intro-seen.v1";
const APP_PREFERENCES_STORAGE_KEY = "ratil.preferences.v1";
const FIRST_RUN_STORAGE_KEY = "ratil.first-run-complete.v2";
const EMPTY_TAJWEED = new Map<string, DisplayTajweedEvent>();
const IS_ELECTRON_DESKTOP =
  typeof navigator !== "undefined" && /\bElectron\b/i.test(navigator.userAgent);

function readFirstRunComplete(): boolean {
  try {
    return window.localStorage.getItem(FIRST_RUN_STORAGE_KEY) === "true";
  } catch (reason) {
    console.warn("تعذر قراءة حالة الإعداد الأولي.", reason);
    return false;
  }
}

function saveFirstRunComplete(): void {
  try {
    window.localStorage.setItem(FIRST_RUN_STORAGE_KEY, "true");
  } catch (reason) {
    console.warn("تعذر حفظ إكمال الإعداد الأولي.", reason);
  }
}

function readAppPreferences(): AppPreferences {
  const defaults: AppPreferences = {
    mode: "memorization",
    readingSubMode: "auto",
    tasmiSubMode: "auto",
    specificRangeEnabled: false,
    surahNumber: 1,
    fromAyah: 1,
    toAyah: 7,
    page: 1,
    autoFollow: false,
    tier: "lite",
    theme: "light",
    lightTheme: "classic",
    readingColor: DEFAULT_READING_COLOR,
    highlightPastWords: false,
    downloadFontsOnStart: true,
    guidedCleanAttemptsRequired: 2,
    tajweedEnabled: false,
    hideSkipCards: false,
    hideWrongWordCards: false,
    hideAddedWordCards: false,
    hideSessionSummary: false,
    hideStageFooter: false,
    scrollTracking: true,
    promptOnReadingSurahSwitch: true,
  };
  try {
    const stored = window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY);
    if (!stored) return defaults;
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== "object") return defaults;
    const saved = value as Record<string, unknown>;
    const integerInRange = (
      candidate: unknown,
      min: number,
      max: number,
      fallback: number,
    ) =>
      typeof candidate === "number" &&
        Number.isInteger(candidate) &&
        candidate >= min &&
        candidate <= max
        ? candidate
        : fallback;
    return {
      mode:
        saved.mode === "memorization" || saved.mode === "tasmi" || saved.mode === "guided"
          ? saved.mode
          : defaults.mode,
      readingSubMode:
        saved.readingSubMode === "auto" ||
          saved.readingSubMode === "free" ||
          saved.readingSubMode === "specific"
          ? saved.readingSubMode
          : defaults.readingSubMode,
      tasmiSubMode:
        saved.tasmiSubMode === "auto" ||
          saved.tasmiSubMode === "free" ||
          saved.tasmiSubMode === "specific"
          ? saved.tasmiSubMode
          : defaults.tasmiSubMode,
      specificRangeEnabled:
        typeof saved.specificRangeEnabled === "boolean"
          ? saved.specificRangeEnabled
          : defaults.specificRangeEnabled,
      surahNumber: integerInRange(saved.surahNumber, 1, 114, defaults.surahNumber),
      fromAyah: integerInRange(saved.fromAyah, 1, 286, defaults.fromAyah),
      toAyah: integerInRange(saved.toAyah, 1, 286, defaults.toAyah),
      page: integerInRange(saved.page, 1, TOTAL_PAGES, defaults.page),
      autoFollow: typeof saved.autoFollow === "boolean" ? saved.autoFollow : defaults.autoFollow,
      tier: saved.tier === "full" || saved.tier === "lite" ? saved.tier : defaults.tier,
      theme: saved.theme === "dark" || saved.theme === "light" ? saved.theme : defaults.theme,
      lightTheme:
        saved.lightTheme === "green" ||
          saved.lightTheme === "blue" ||
          saved.lightTheme === "red" ||
          saved.lightTheme === "classic"
          ? saved.lightTheme
          : defaults.lightTheme,
      readingColor:
        typeof saved.readingColor === "string" && /^#[0-9a-f]{6}$/i.test(saved.readingColor)
          ? saved.readingColor
          : defaults.readingColor,
      highlightPastWords:
        typeof saved.highlightPastWords === "boolean"
          ? saved.highlightPastWords
          : defaults.highlightPastWords,
      downloadFontsOnStart:
        typeof saved.downloadFontsOnStart === "boolean"
          ? saved.downloadFontsOnStart
          : defaults.downloadFontsOnStart,
      guidedCleanAttemptsRequired:
        typeof saved.guidedCleanAttemptsRequired === "number" &&
          [1, 2, 3].includes(saved.guidedCleanAttemptsRequired)
          ? saved.guidedCleanAttemptsRequired
          : defaults.guidedCleanAttemptsRequired,
      tajweedEnabled:
        typeof saved.tajweedEnabled === "boolean"
          ? saved.tajweedEnabled
          : defaults.tajweedEnabled,
      hideSkipCards:
        typeof saved.hideSkipCards === "boolean"
          ? saved.hideSkipCards
          : defaults.hideSkipCards,
      hideWrongWordCards:
        typeof saved.hideWrongWordCards === "boolean"
          ? saved.hideWrongWordCards
          : defaults.hideWrongWordCards,
      hideAddedWordCards:
        typeof saved.hideAddedWordCards === "boolean"
          ? saved.hideAddedWordCards
          : defaults.hideAddedWordCards,
      hideSessionSummary:
        typeof saved.hideSessionSummary === "boolean"
          ? saved.hideSessionSummary
          : defaults.hideSessionSummary,
      hideStageFooter:
        typeof saved.hideStageFooter === "boolean"
          ? saved.hideStageFooter
          : defaults.hideStageFooter,
      scrollTracking:
        typeof saved.scrollTracking === "boolean"
          ? saved.scrollTracking
          : defaults.scrollTracking,
      promptOnReadingSurahSwitch:
        typeof saved.promptOnReadingSurahSwitch === "boolean"
          ? saved.promptOnReadingSurahSwitch
          : defaults.promptOnReadingSurahSwitch,
    };
  } catch (reason) {
    console.warn("تعذر استعادة تفضيلات الجلسة المحفوظة.", reason);
    return defaults;
  }
}

function readGuidedIntroSeen(): boolean {
  try {
    return window.localStorage.getItem(GUIDED_INTRO_STORAGE_KEY) === "true";
  } catch (reason) {
    console.warn("تعذر قراءة تفضيل إرشادات الحفظ الجديد.", reason);
    return false;
  }
}

function saveGuidedIntroSeen(): void {
  try {
    window.localStorage.setItem(GUIDED_INTRO_STORAGE_KEY, "true");
  } catch (reason) {
    console.warn("تعذر حفظ إكمال إرشادات الحفظ الجديد.", reason);
  }
}

const FEEDBACK_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSc2YwtD47wavJ2OW4oiZstNCQgdZL-QGildLGbnDr9o0LI3bw/viewform";

function passageLocations(data: NonNullable<ReturnType<typeof useQuranData>["data"]>, passage: Passage) {
  const surah = data.surahs.find((item) => item.number === passage.surah);
  if (!surah) return [];
  return surah.ayahs
    .filter((ayah) => ayah.number >= passage.fromAyah && ayah.number <= passage.toAyah)
    .flatMap((ayah) =>
      ayah.words.map((_, wordIndex) =>
        wordLocation({
          surah: passage.surah,
          ayah: ayah.number,
          word: wordIndex + 1,
        }),
      ),
    );
}

function groupMistakesBySurah(mistakes: DisplayMistake[]): Passage[] {
  const groups = new Map<number, DisplayMistake[]>();
  for (const mistake of mistakes) {
    if (mistake.errorClass === "out_of_passage") continue;
    const list = groups.get(mistake.location.surah) ?? [];
    list.push(mistake);
    groups.set(mistake.location.surah, list);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([surah, items]) => ({
      surah,
      fromAyah: Math.min(...items.map((item) => item.location.ayah)),
      toAyah: Math.max(...items.map((item) => item.location.ayah)),
    }));
}

function parseArabicOrLatinPage(raw: string): number | null {
  const normalized = raw
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, "");
  if (!normalized) return null;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function isPassageSkip(errorClass: string): boolean {
  return errorClass === "omitted_word" || errorClass === "skipped_passage";
}

export default function App() {
  const { data, index, error: dataError, loading: dataLoading } = useQuranData();
  const {
    layout: mushafLayout,
    wordMap,
    error: layoutError,
    loading: layoutLoading,
  } = useMushafLayout();
  const [initialPreferences] = useState(readAppPreferences);
  const [mode, setMode] = useState<Mode>(initialPreferences.mode);
  const [readingSubMode, setReadingSubMode] = useState<SessionSubMode>(
    initialPreferences.readingSubMode,
  );
  const [tasmiSubMode, setTasmiSubMode] = useState<SessionSubMode>(
    initialPreferences.tasmiSubMode,
  );
  const [specificRangeEnabled, setSpecificRangeEnabled] = useState(initialPreferences.specificRangeEnabled);
  const [surahNumber, setSurahNumber] = useState(initialPreferences.surahNumber);
  const [fromAyah, setFromAyah] = useState(initialPreferences.fromAyah);
  const [toAyah, setToAyah] = useState(initialPreferences.toAyah);
  const [page, setPage] = useState(initialPreferences.page);
  const [pageInputDraft, setPageInputDraft] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState(initialPreferences.autoFollow);
  const [tier, setTier] = useState<TierName>(initialPreferences.tier);
  const [theme, setTheme] = useState<Theme>(initialPreferences.theme);
  const [lightTheme, setLightTheme] = useState<LightThemeEdition>(initialPreferences.lightTheme);
  const [readingColor, setReadingColor] = useState<string>(initialPreferences.readingColor);
  const [highlightPastWords, setHighlightPastWords] = useState<boolean>(
    initialPreferences.highlightPastWords,
  );
  const [downloadFontsOnStart, setDownloadFontsOnStart] = useState<boolean>(
    initialPreferences.downloadFontsOnStart,
  );
  const [cachedFontCount, setCachedFontCount] = useState<number>(0);
  const [fontCacheChecked, setFontCacheChecked] = useState<boolean>(false);
  const [fontPackDownloading, setFontPackDownloading] = useState<boolean>(false);
  const [fontPackProgress, setFontPackProgress] = useState<FontPackProgress | null>(null);
  const fontPackRunningRef = useRef(false);
  const [tajweedEnabled, setTajweedEnabled] = useState(initialPreferences.tajweedEnabled);
  const [hideSkipCards, setHideSkipCards] = useState(initialPreferences.hideSkipCards);
  const [hideWrongWordCards, setHideWrongWordCards] = useState(
    initialPreferences.hideWrongWordCards,
  );
  const [hideAddedWordCards, setHideAddedWordCards] = useState(
    initialPreferences.hideAddedWordCards,
  );
  const [hideSessionSummary, setHideSessionSummary] = useState(
    initialPreferences.hideSessionSummary,
  );
  const [hideStageFooter, setHideStageFooter] = useState(
    initialPreferences.hideStageFooter,
  );
  const [scrollTracking, setScrollTracking] = useState(
    initialPreferences.scrollTracking,
  );
  const [promptOnReadingSurahSwitch, setPromptOnReadingSurahSwitch] = useState(
    initialPreferences.promptOnReadingSurahSwitch,
  );
  const [tasmiReviewVisible, setTasmiReviewVisible] = useState(false);
  const [retryQueue, setRetryQueue] = useState<Passage[]>([]);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("session");
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [navDrawerTab, setNavDrawerTab] = useState<NavigationTab>("surahs");
  const [sessionDrawerOpen, setSessionDrawerOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<QuranBookmark[]>(readBookmarks);
  const [surahProgress, setSurahProgress] = useState<SurahProgressStore>(readSurahProgress);
  const [lastPosition, setLastPosition] = useState<LastReadingPosition | null>(readLastPosition);
  const [focusedAyah, setFocusedAyah] = useState<{ surah: number; ayah: number } | null>(null);
  const [selectedMistake, setSelectedMistake] = useState<DisplayMistake | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bookmarkToast, setBookmarkToast] = useState<string | null>(null);
  const [inactivityToast, setInactivityToast] = useState<string | null>(null);
  const seenMistakeIdsRef = useRef(new Set<string>());
  const [historyEntries, setHistoryEntries] = useState(readSessionHistory);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [firstRunOpen, setFirstRunOpen] = useState(() => !readFirstRunComplete());
  const [offlineSetupWarningOpen, setOfflineSetupWarningOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  const [guidedStep, setGuidedStep] = useState<GuidedStep>("study");
  const [guidedChunkIndex, setGuidedChunkIndex] = useState(0);
  const [guidedReadRepetitions, setGuidedReadRepetitions] = useState(0);
  const [guidedPendingRepetition, setGuidedPendingRepetition] = useState<number | null>(null);
  const [guidedCleanAttempts, setGuidedCleanAttempts] = useState(0);
  const [guidedCleanAttemptsRequired, setGuidedCleanAttemptsRequired] = useState(
    initialPreferences.guidedCleanAttemptsRequired,
  );
  const [guidedReviewTarget, setGuidedReviewTarget] =
    useState<GuidedReviewTarget>("recall");
  const [guidedNotice, setGuidedNotice] = useState<string | null>(null);
  const [guidedIntroSeen, setGuidedIntroSeen] = useState(readGuidedIntroSeen);
  const [guidedStepDialogVisible, setGuidedStepDialogVisible] = useState(false);
  const [guidedCompletionVisible, setGuidedCompletionVisible] = useState(false);
  const [skipWarning, setSkipWarning] = useState<DisplayMistake | null>(null);
  const [skipRecoveryChoice, setSkipRecoveryChoice] = useState<{
    id: string;
    action: SkipRecoveryAction;
  } | null>(null);
  const [offlineReady, setOfflineReady] = useState(
    () =>
      typeof navigator !== "undefined" &&
      (/\bElectron\b/i.test(navigator.userAgent) ||
        ("serviceWorker" in navigator &&
          navigator.serviceWorker.controller !== null)),
  );
  const summaryDialogRef = useRef<HTMLDialogElement>(null);
  const guidedStepDialogRef = useRef<HTMLDialogElement>(null);
  const guidedCompletionDialogRef = useRef<HTMLDialogElement>(null);
  const loadingDialogRef = useRef<HTMLDialogElement>(null);
  const guidedShownStepsRef = useRef(new Set<GuidedInstructionStep>());
  const alertedSkipIdsRef = useRef(new Set<string>());
  const stageRef = useRef<HTMLElement>(null);
  const previousPageRef = useRef<number>(page);
  const skipNextPageTopScrollRef = useRef(false);
  const lastTrackedLineKeyRef = useRef<string | null>(null);
  const manualScrollPauseUntilRef = useRef<number>(0);
  const programmaticScrollUntilRef = useRef<number>(0);
  const scrollAnimRafRef = useRef<number | null>(null);

  const cancelSmoothScroll = useCallback(() => {
    if (scrollAnimRafRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = null;
    }
  }, []);

  const smoothScrollToY = useCallback(
    (targetY: number, minMs = 850, maxMs = 1450, msPerPx = 4.5) => {
      cancelSmoothScroll();
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const clampedTarget = Math.max(0, Math.min(maxScroll, targetY));
      const startY = window.scrollY;
      const distance = clampedTarget - startY;
      if (Math.abs(distance) <= 4) return;

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        programmaticScrollUntilRef.current = Date.now() + 250;
        window.scrollTo(0, clampedTarget);
        return;
      }

      const duration = Math.min(maxMs, Math.max(minMs, minMs * 0.8 + Math.abs(distance) * msPerPx));
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        // Velvety sine ease-in-out for calm, jitter-free Quran reading motion
        const eased = -(Math.cos(Math.PI * progress) - 1) / 2;
        programmaticScrollUntilRef.current = Date.now() + 220;
        window.scrollTo(0, startY + distance * eased);

        if (progress < 1) {
          scrollAnimRafRef.current = window.requestAnimationFrame(step);
        } else {
          scrollAnimRafRef.current = null;
        }
      };

      programmaticScrollUntilRef.current = Date.now() + 220;
      scrollAnimRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelSmoothScroll],
  );

  useEffect(() => cancelSmoothScroll, [cancelSmoothScroll]);
  const guidedAutoStopRef = useRef(false);
  const guidedAttemptProcessedRef = useRef(false);
  const guidedAttemptKindRef = useRef<GuidedAttemptKind>("recall");
  const historyStartDraftRef = useRef<HistoryStartDraft | null>(null);
  const guidedHistoryGroupRef = useRef<GuidedHistoryGroup | null>(null);

  const session = useTilawaSession(tier, { promptOnReadingSurahSwitch });
  const sessionErrorMessage = session.offlineSetupRequired
    ? "تعذر تجهيز نموذج التلاوة. تحقق من اتصال الإنترنت ثم أعد المحاولة؛ يلزم الاتصال مرة واحدة فقط لحفظ النموذج للاستخدام دون إنترنت."
    : session.error;
  const finishFirstRun = useCallback(() => {
    saveFirstRunComplete();
    setFirstRunOpen(false);
  }, []);
  const showLoadingDialog =
    session.phase === "starting" || (session.preloading && !firstRunOpen);
  const loadingProgressPercent = session.loadProgress
    ? Math.max(0, Math.min(100, Math.round(session.loadProgress.fraction * 100)))
    : null;

  useEffect(() => {
    const updateConnection = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  // Check cached QCF V2 page font count on mount (web only; Electron serves directly from disk)
  useEffect(() => {
    if (IS_ELECTRON_DESKTOP) {
      setCachedFontCount(TOTAL_QCF_PAGES);
      setFontCacheChecked(true);
      return;
    }
    let cancelled = false;
    void getCachedQcfFontCount(mushafLayout?.fontBaseUrl).then((count) => {
      if (!cancelled) {
        setCachedFontCount(count);
        setFontCacheChecked(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mushafLayout?.fontBaseUrl]);

  const startFontPackDownload = useCallback(async () => {
    if (IS_ELECTRON_DESKTOP || fontPackRunningRef.current) return;
    fontPackRunningRef.current = true;
    setFontPackDownloading(true);
    void requestPersistentStorage();
    try {
      const result = await downloadAllQcfFonts({
        fontBaseUrl: mushafLayout?.fontBaseUrl,
        onProgress: (progress) => {
          setFontPackProgress(progress);
          setCachedFontCount(progress.completed);
        },
      });
      setCachedFontCount(result.completed);
    } finally {
      fontPackRunningRef.current = false;
      setFontPackDownloading(false);
    }
  }, [mushafLayout?.fontBaseUrl]);

  // Auto-cache bundled local fonts on startup in web mode once cache check has finished
  useEffect(() => {
    if (
      IS_ELECTRON_DESKTOP ||
      firstRunOpen ||
      !fontCacheChecked ||
      !downloadFontsOnStart ||
      !mushafLayout ||
      fontPackRunningRef.current ||
      cachedFontCount >= TOTAL_QCF_PAGES
    ) {
      return;
    }
    void startFontPackDownload();
  }, [
    cachedFontCount,
    downloadFontsOnStart,
    firstRunOpen,
    fontCacheChecked,
    mushafLayout,
    startFontPackDownload,
  ]);

  const handleFirstRunSetup = useCallback(async () => {
    void requestPersistentStorage();
    if (!session.modelCached) {
      await session.preload();
    }
    if (!IS_ELECTRON_DESKTOP && downloadFontsOnStart && cachedFontCount < TOTAL_QCF_PAGES) {
      await startFontPackDownload();
    }
  }, [
    cachedFontCount,
    downloadFontsOnStart,
    session,
    startFontPackDownload,
  ]);

  useEffect(() => {
    if (session.offlineSetupRequired && !firstRunOpen) {
      setOfflineSetupWarningOpen(true);
    }
  }, [firstRunOpen, session.offlineSetupRequired]);

  function canUseSelectedModelOffline() {
    if (isOnline || !session.modelCacheChecked || session.modelCached) return true;
    setOfflineSetupWarningOpen(true);
    return false;
  }

  function handleModelPreload() {
    if (!canUseSelectedModelOffline()) return;
    void session.preload();
  }

  function retryOfflineSetup() {
    setOfflineSetupWarningOpen(false);
    void session.preload();
  }

  const retryableMistakes = session.mistakes.filter(
    (mistake) => mistake.errorClass !== "out_of_passage",
  );
  function persistHistoryEntry(entry: SessionHistoryEntry) {
    try {
      setHistoryEntries(appendSessionHistory(entry));
      setHistoryError(null);
    } catch (reason) {
      console.error("تعذر حفظ جلسة في سجل النشاط.", reason);
      setHistoryError("تعذر حفظ هذه الجلسة في سجل النشاط على هذا الجهاز.");
    }
  }

  function finalizeGuidedHistory() {
    const group = guidedHistoryGroupRef.current;
    if (!group) return;
    guidedHistoryGroupRef.current = null;
    historyStartDraftRef.current = null;
    if (group.attemptCount === 0) return;

    persistHistoryEntry({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      completedAt: new Date().toISOString(),
      activity: "hifz",
      surah: group.passage?.surah ?? null,
      fromAyah: group.passage?.fromAyah ?? null,
      toAyah: group.passage?.toAyah ?? null,
      tier: group.tier,
      durationMs: group.durationMs,
      details: group.details,
      recitedAyahs: group.recitedAyahLocations.size,
      mistakeCount: group.mistakeCount,
      accuracyPercent:
        group.accuracyWeight > 0
          ? Math.round(group.accuracyWeightedTotal / group.accuracyWeight)
          : null,
      attemptCount: group.attemptCount,
    });
  }

  useEffect(() => {
    if (session.phase !== "idle" || !session.hasFinishedSession) return;
    const draft = historyStartDraftRef.current;
    if (!draft) return;
    historyStartDraftRef.current = null;
    if (draft.activity === "hifz") {
      const group = guidedHistoryGroupRef.current;
      if (!group) return;
      group.durationMs += session.elapsedMs;
      group.mistakeCount += session.confirmedCount;
      for (const ayahLocation of session.recitedAyahLocations) {
        group.recitedAyahLocations.add(ayahLocation);
      }
      group.details.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        completedAt: new Date().toISOString(),
        label: draft.detailLabel,
        tier: draft.tier,
        durationMs: session.elapsedMs,
        recitedAyahs: session.recitedCount,
        mistakeCount: session.confirmedCount,
        accuracyPercent: session.accuracyPercent,
      });
      if (session.accuracyPercent !== null) {
        const weight = Math.max(1, session.recitedCount);
        group.accuracyWeightedTotal += session.accuracyPercent * weight;
        group.accuracyWeight += weight;
      }
      group.attemptCount += 1;
      return;
    }

    const resolvedHistorySurah =
      draft.passage?.surah ??
      (session.recitedSurahs.length === 1
        ? session.recitedSurahs[0]
        : session.recitedSurahs.length > 1
          ? null
          : session.observedWord?.surah ?? null);

    const entry: SessionHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      completedAt: new Date().toISOString(),
      activity: draft.activity,
      surah: resolvedHistorySurah,
      fromAyah: draft.passage?.fromAyah ?? null,
      toAyah: draft.passage?.toAyah ?? null,
      tier: draft.tier,
      durationMs: session.elapsedMs,
      recitedAyahs: session.recitedCount,
      mistakeCount: session.confirmedCount,
      accuracyPercent: session.accuracyPercent,
      attemptCount: 1,
    };
    persistHistoryEntry(entry);
  }, [
    session.accuracyPercent,
    session.confirmedCount,
    session.elapsedMs,
    session.hasFinishedSession,
    session.observedWord,
    session.phase,
    session.recitedAyahLocations,
    session.recitedCount,
    session.recitedSurahs,
  ]);

  useEffect(() => {
    if (session.phase === "starting") {
      alertedSkipIdsRef.current.clear();
    }
  }, [session.phase]);

  useEffect(() => {
    const dialog = loadingDialogRef.current;
    if (!dialog) return;
    if (showLoadingDialog && !dialog.open) dialog.showModal();
    if (!showLoadingDialog && dialog.open) dialog.close();
  }, [showLoadingDialog]);

  useEffect(() => {
    if (
      session.phase !== "listening" ||
      !window.matchMedia("(max-width: 1180px)").matches
    ) {
      return;
    }
    programmaticScrollUntilRef.current = Date.now() + 750;
    stageRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  }, [session.phase]);

  // Always start a newly turned page from the top when the viewport is scrolled down.
  useEffect(() => {
    setPageInputDraft(null);
    if (previousPageRef.current === page) return;
    previousPageRef.current = page;
    lastTrackedLineKeyRef.current = null;
    if (skipNextPageTopScrollRef.current) {
      skipNextPageTopScrollRef.current = false;
      return;
    }
    if (window.scrollY > 4) {
      smoothScrollToY(0, 620, 1050, 1.1);
    }
  }, [page, smoothScrollToY]);

  // Detect manual user scrolling during an active session to pause line-tracking briefly (~4s).
  useEffect(() => {
    if (!scrollTracking || session.phase !== "listening") return;
    const pauseTrackingBriefly = () => {
      cancelSmoothScroll();
      manualScrollPauseUntilRef.current = Date.now() + 4000;
    };
    const handleScroll = () => {
      if (Date.now() > programmaticScrollUntilRef.current) {
        pauseTrackingBriefly();
      }
    };
    const handleKeyScroll = (event: KeyboardEvent) => {
      if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "Home" ||
        event.key === "End"
      ) {
        pauseTrackingBriefly();
      }
    };
    window.addEventListener("wheel", pauseTrackingBriefly, { passive: true });
    window.addEventListener("touchmove", pauseTrackingBriefly, { passive: true });
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("keydown", handleKeyScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", pauseTrackingBriefly);
      window.removeEventListener("touchmove", pauseTrackingBriefly);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("keydown", handleKeyScroll);
    };
  }, [cancelSmoothScroll, scrollTracking, session.phase]);

  useEffect(() => {
    if (hideSkipCards) {
      if (skipWarning) setSkipWarning(null);
      return;
    }
    if (
      firstRunOpen ||
      (session.phase !== "listening" &&
        session.phase !== "paused" &&
        !(session.phase === "idle" && session.hasFinishedSession))
    ) {
      return;
    }
    if (skipWarning) {
      const currentWarning = session.skipWarnings.find(
        (warning) => warning.id === skipWarning.id,
      );
      if (!currentWarning) {
        setSkipWarning(null);
        return;
      }
      if (currentWarning !== skipWarning) setSkipWarning(currentWarning);
      return;
    }
    const skippedMistake = session.skipWarnings.find(
      (warning) => !alertedSkipIdsRef.current.has(warning.id),
    );
    if (!skippedMistake) return;
    alertedSkipIdsRef.current.add(skippedMistake.id);
    setSkipWarning(skippedMistake);
  }, [
    hideSkipCards,
    session.hasFinishedSession,
    session.skipWarnings,
    session.phase,
    firstRunOpen,
    skipWarning,
  ]);

  useEffect(() => {
    setSkipRecoveryChoice((current) =>
      current?.id === skipWarning?.id ? current : null,
    );
  }, [skipWarning?.id]);

  useEffect(() => {
    if (!session.skipRecoveryFeedback) return;
    const timer = window.setTimeout(() => {
      session.dismissSkipRecoveryFeedback();
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [session.skipRecoveryFeedback, session.dismissSkipRecoveryFeedback]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.lightTheme = lightTheme;
  }, [lightTheme, theme]);

  useEffect(() => {
    document.documentElement.style.setProperty("--reading-color", readingColor);
    document.documentElement.dataset.highlightPastWords = highlightPastWords ? "true" : "false";
  }, [highlightPastWords, readingColor]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        APP_PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          mode,
          readingSubMode,
          tasmiSubMode,
          specificRangeEnabled,
          surahNumber,
          fromAyah,
          toAyah,
          page,
          autoFollow,
          tier,
          theme,
          lightTheme,
          readingColor,
          highlightPastWords,
          downloadFontsOnStart,
          guidedCleanAttemptsRequired,
          tajweedEnabled,
          hideSkipCards,
          hideWrongWordCards,
          hideAddedWordCards,
          hideSessionSummary,
          hideStageFooter,
          scrollTracking,
          promptOnReadingSurahSwitch,
        } satisfies AppPreferences),
      );
    } catch (reason) {
      console.warn("تعذر حفظ تفضيلات الجلسة.", reason);
    }
  }, [
    autoFollow,
    downloadFontsOnStart,
    fromAyah,
    guidedCleanAttemptsRequired,
    hideSessionSummary,
    hideSkipCards,
    hideWrongWordCards,
    hideAddedWordCards,
    hideStageFooter,
    scrollTracking,
    promptOnReadingSurahSwitch,
    mode,
    page,
    readingColor,
    highlightPastWords,
    readingSubMode,
    specificRangeEnabled,
    surahNumber,
    tajweedEnabled,
    tasmiSubMode,
    theme,
    lightTheme,
    tier,
    toAyah,
  ]);

  useEffect(() => {
    const handleOfflineReady = () => setOfflineReady(true);
    window.addEventListener("ratil:offline-ready", handleOfflineReady);
    return () => window.removeEventListener("ratil:offline-ready", handleOfflineReady);
  }, []);

  const currentSurah = useMemo(
    () => data?.surahs.find((item) => item.number === surahNumber) ?? data?.surahs[0] ?? null,
    [data, surahNumber],
  );
  const maxAyah = currentSurah?.ayahs.length ?? 7;
  const isAutoMode =
    (mode === "memorization" && readingSubMode === "auto") ||
    (mode === "tasmi" && tasmiSubMode === "auto");
  const selectedPassage = useMemo<Passage | null>(() => {
    if (
      !currentSurah ||
      (mode === "memorization" && readingSubMode !== "specific") ||
      (mode === "tasmi" && tasmiSubMode !== "specific")
    ) {
      return null;
    }
    if (mode === "tasmi" && !specificRangeEnabled) {
      return { surah: currentSurah.number, fromAyah: 1, toAyah: currentSurah.ayahs.length };
    }
    return {
      surah: currentSurah.number,
      fromAyah: Math.min(fromAyah, toAyah),
      toAyah: Math.max(fromAyah, toAyah),
    };
  }, [currentSurah, fromAyah, mode, readingSubMode, specificRangeEnabled, tasmiSubMode, toAyah]);
  const specificPassageWordLocations = useMemo(
    () =>
      data && mode === "tasmi" && tasmiSubMode === "specific" && selectedPassage
        ? passageLocations(data, selectedPassage)
        : [],
    [data, mode, selectedPassage, tasmiSubMode],
  );
  const tajweedEnabledForMode =
    tajweedEnabled &&
    (mode === "guided" ||
      (mode === "memorization" && readingSubMode !== "free") ||
      (mode === "tasmi" && tasmiSubMode !== "free"));
  const guidedChunks = useMemo(
    () =>
      data && mode === "guided" && selectedPassage
        ? buildGuidedChunks(data, selectedPassage)
        : [],
    [data, mode, selectedPassage],
  );
  const guidedChunk: GuidedChunk | null = guidedChunks[guidedChunkIndex] ?? null;
  const guidedCumulativePassage = useMemo<Passage | null>(() => {
    const first = guidedChunks[0];
    if (!first || !guidedChunk) return null;
    return {
      surah: first.surah,
      fromAyah: first.fromAyah,
      toAyah: guidedChunk.toAyah,
    };
  }, [guidedChunk, guidedChunks]);
  const guidedDisplayedPassage = useMemo<Passage | null>(() => {
    if (mode !== "guided") return null;
    if (guidedStep === "complete") return selectedPassage;
    if (
      guidedStep === "cumulative" ||
      (guidedStep === "review" && guidedReviewTarget === "cumulative")
    ) {
      return guidedCumulativePassage;
    }
    return guidedChunk;
  }, [
    guidedChunk,
    guidedCumulativePassage,
    guidedReviewTarget,
    guidedStep,
    mode,
    selectedPassage,
  ]);
  const guidedTextMasked =
    mode === "guided" &&
    (guidedStep === "review" ||
      guidedStep === "recall" ||
      guidedStep === "cumulative");
  const guidedAttemptPassage =
    mode === "guided" &&
      (guidedStep === "study" ||
        guidedStep === "recall" ||
        guidedStep === "cumulative")
      ? guidedDisplayedPassage
      : null;
  const selectionKey = `${mode}:${readingSubMode}:${tasmiSubMode}:${specificRangeEnabled}:${surahNumber}:${fromAyah}:${toAyah}`;
  const previousSelectionRef = useRef(selectionKey);

  useEffect(() => {
    if (previousSelectionRef.current === selectionKey) return;
    const previousSelection = previousSelectionRef.current;
    previousSelectionRef.current = selectionKey;
    if (session.phase !== "idle") return;
    if (mode === "guided" || previousSelection.startsWith("guided:")) {
      finalizeGuidedHistory();
      session.reset();
    } else session.resetTasmiState();
    setTasmiReviewVisible(false);
    setGuidedStep("study");
    setGuidedCompletionVisible(false);
    setGuidedChunkIndex(0);
    setGuidedReadRepetitions(0);
    setGuidedCleanAttempts(0);
    setGuidedReviewTarget("recall");
    setGuidedNotice(null);
    guidedAutoStopRef.current = false;
    guidedAttemptProcessedRef.current = false;
    setGuidedPendingRepetition(null);
    guidedShownStepsRef.current.clear();
  }, [mode, selectionKey, session.phase, session.reset, session.resetTasmiState]);

  useEffect(() => {
    const dialog = summaryDialogRef.current;
    if (!dialog) return;
    const hasSkippedMistake = session.mistakes.some((mistake) =>
      isPassageSkip(mistake.errorClass),
    );
    const blockedBySkipCard =
      !hideSkipCards &&
      (hasSkippedMistake || session.skipWarnings.length > 0 || Boolean(skipWarning));
    if (
      !hideSessionSummary &&
      session.hasFinishedSession &&
      mode !== "guided" &&
      !blockedBySkipCard &&
      !firstRunOpen &&
      !dialog.open
    ) {
      dialog.showModal();
    }
    if (
      (hideSessionSummary ||
        !session.hasFinishedSession ||
        mode === "guided" ||
        blockedBySkipCard ||
        firstRunOpen) &&
      dialog.open
    ) {
      dialog.close();
    }
  }, [
    hideSessionSummary,
    hideSkipCards,
    mode,
    session.hasFinishedSession,
    session.mistakes,
    session.skipWarnings,
    skipWarning,
    firstRunOpen,
  ]);

  useEffect(() => {
    if (
      !firstRunOpen &&
      mode === "guided" &&
      guidedStep === "complete" &&
      session.phase === "idle" &&
      session.hasFinishedSession
    ) {
      finalizeGuidedHistory();
    }
  }, [firstRunOpen, guidedStep, mode, session.hasFinishedSession, session.phase]);

  useEffect(() => {
    if (firstRunOpen || mode !== "guided" || guidedStep === "complete" || !guidedChunk) return;
    if (guidedStep !== "review" && guidedShownStepsRef.current.has(guidedStep)) return;
    guidedShownStepsRef.current.add(guidedStep);
    setGuidedStepDialogVisible(true);
  }, [firstRunOpen, guidedChunk, guidedStep, mode]);

  useEffect(() => {
    const dialog = guidedStepDialogRef.current;
    if (!dialog) return;
    if (guidedStepDialogVisible && !firstRunOpen && mode === "guided" && !dialog.open) dialog.showModal();
    if ((!guidedStepDialogVisible || firstRunOpen || mode !== "guided") && dialog.open) dialog.close();
  }, [firstRunOpen, guidedStepDialogVisible, mode]);

  useEffect(() => {
    const dialog = guidedCompletionDialogRef.current;
    if (!dialog) return;
    if (guidedCompletionVisible && !firstRunOpen && mode === "guided" && !dialog.open) dialog.showModal();
    if ((!guidedCompletionVisible || firstRunOpen || mode !== "guided") && dialog.open) dialog.close();
  }, [firstRunOpen, guidedCompletionVisible, mode]);

  const pageAyahs = useMemo(
    () => (index ? (index.pageAyahs.get(page) ?? []).slice() : []),
    [index, page],
  );
  const displayedPageAyahs = useMemo(
    () =>
      mode === "guided" && guidedDisplayedPassage
        ? pageAyahs.filter(
          (entry) =>
            entry.surah.number === guidedDisplayedPassage.surah &&
            entry.ayah.number >= guidedDisplayedPassage.fromAyah &&
            entry.ayah.number <= guidedDisplayedPassage.toAyah,
        )
        : pageAyahs,
    [guidedDisplayedPassage, mode, pageAyahs],
  );
  const observedLoc = session.observedWord ? wordLocation(session.observedWord) : null;
  const expectedLoc = session.expectedWord ? wordLocation(session.expectedWord) : null;
  const followWord = session.positionState === "locked" ? session.observedWord : null;
  const observedSurah = followWord
    ? data?.surahs.find((item) => item.number === followWord.surah)
    : null;
  const tasmiEndAyah =
    mode === "tasmi" && tasmiSubMode === "specific"
      ? selectedPassage?.toAyah
      : mode === "tasmi"
        ? observedSurah?.ayahs.length
        : undefined;
  const tasmiEndAyahData = observedSurah?.ayahs.find(
    (ayah) => ayah.number === tasmiEndAyah,
  );
  const tasmiCompleted =
    mode === "tasmi" &&
    tasmiSubMode !== "auto" &&
    followWord !== null &&
    (tasmiSubMode === "free" ||
      Boolean(selectedPassage && followWord.surah === selectedPassage.surah)) &&
    followWord.ayah === tasmiEndAyah &&
    Boolean(tasmiEndAyahData && followWord.word >= tasmiEndAyahData.words.length);
  const followWordInPassage =
    followWord &&
    (!selectedPassage ||
      (followWord.surah === selectedPassage.surah &&
        followWord.ayah >= selectedPassage.fromAyah &&
        followWord.ayah <= selectedPassage.toAyah));
  const followWordLoc = followWord ? wordLocation(followWord) : null;
  const wordPage =
    followWord && followWordInPassage
      ? (followWordLoc ? wordMap?.byWordId.get(followWordLoc)?.page : undefined) ??
      pageOfAyah(index, followWord.surah, followWord.ayah)
      : null;
  const lastRenderedWordIdsOnPage = useMemo(() => {
    if (wordPage === null || !mushafLayout) return null;
    const layoutPage = mushafLayout.pages[wordPage - 1];
    if (!layoutPage) return null;
    for (let li = layoutPage.lines.length - 1; li >= 0; li -= 1) {
      const line = layoutPage.lines[li];
      if (line.t !== "ayah") continue;
      for (let wi = line.w.length - 1; wi >= 0; wi -= 1) {
        const tok = line.w[wi];
        if (tok.e) continue;
        if (tok.l && tok.l.length > 0) return tok.l;
        return [`${tok.s}:${tok.a}:${tok.i}`];
      }
    }
    return null;
  }, [mushafLayout, wordPage]);
  const finalAyahOnPage =
    wordPage === null ? undefined : index?.pageAyahs.get(wordPage)?.at(-1);
  const finishedPage = Boolean(
    followWord &&
    followWordLoc &&
    (lastRenderedWordIdsOnPage
      ? lastRenderedWordIdsOnPage.includes(followWordLoc)
      : finalAyahOnPage &&
      followWord.surah === finalAyahOnPage.surah.number &&
      followWord.ayah === finalAyahOnPage.ayah.number &&
      followWord.word >= finalAyahOnPage.ayah.words.length),
  );
  const followPage =
    wordPage === null
      ? null
      : finishedPage && wordPage < TOTAL_PAGES
        ? wordPage + 1
        : wordPage;
  const guidedFinalWordLocation = useMemo(() => {
    if (!data || !guidedAttemptPassage) return null;
    const surah = data.surahs.find((item) => item.number === guidedAttemptPassage.surah);
    const finalAyah = surah?.ayahs.find(
      (ayah) => ayah.number === guidedAttemptPassage.toAyah,
    );
    if (!finalAyah) return null;
    return wordLocation({
      surah: guidedAttemptPassage.surah,
      ayah: guidedAttemptPassage.toAyah,
      word: finalAyah.words.length,
    });
  }, [data, guidedAttemptPassage]);

  useEffect(() => {
    if (!tasmiCompleted || session.phase !== "listening") return;
    setAutoFollow(false);
    void session.stop();
  }, [session.phase, session.stop, tasmiCompleted]);

  useEffect(() => {
    if (
      !autoFollow ||
      tasmiCompleted ||
      session.phase !== "listening" ||
      followPage === null
    ) {
      return;
    }
    const timer = window.setTimeout(() => setPage(followPage), 420);
    return () => window.clearTimeout(timer);
  }, [autoFollow, followPage, session.phase, tasmiCompleted]);

  // Smoothly center the currently recited line in the visible viewport when moving to a new line.
  useEffect(() => {
    if (session.phase !== "listening") {
      lastTrackedLineKeyRef.current = null;
      return;
    }
    if (!scrollTracking || session.positionState !== "locked" || !observedLoc) {
      return;
    }
    const mapped = wordMap?.byWordId.get(observedLoc);
    if (mapped && mapped.page !== page) return;

    const lineKey = mapped ? `${mapped.page}:${mapped.lineNumber}` : null;
    if (lineKey && lineKey === lastTrackedLineKeyRef.current) return;
    if (Date.now() < manualScrollPauseUntilRef.current) return;

    const rafId = window.requestAnimationFrame(() => {
      if (Date.now() < manualScrollPauseUntilRef.current) return;
      const activeWordEl = document.querySelector<HTMLElement>(".mushaf-page .q-word.is-observed");
      const lineEl =
        activeWordEl?.closest<HTMLElement>(".mushaf-line") ??
        (mapped
          ? document.querySelector<HTMLElement>(
            `.mushaf-lines-grid[data-page="${page}"] .mushaf-line[data-line="${mapped.lineNumber}"]`,
          )
          : null);
      if (!lineEl) return;

      const resolvedKey = lineKey ?? `${page}:${lineEl.dataset.line ?? ""}`;
      if (resolvedKey === lastTrackedLineKeyRef.current) return;
      lastTrackedLineKeyRef.current = resolvedKey;

      const topbarHeight =
        document.querySelector<HTMLElement>(".topbar")?.getBoundingClientRect().height ?? 60;
      const recBarRect =
        document.querySelector<HTMLElement>(".recitation-bar-wrap")?.getBoundingClientRect();
      const visibleTop = topbarHeight;
      const visibleBottom = recBarRect ? recBarRect.top : window.innerHeight;
      const visibleCenter = visibleTop + Math.max(0, visibleBottom - visibleTop) / 2;

      const lineRect = lineEl.getBoundingClientRect();
      const lineCenter = lineRect.top + lineRect.height / 2;
      const delta = lineCenter - visibleCenter;
      if (Math.abs(delta) <= 14) return;

      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const targetScrollY = Math.max(0, Math.min(maxScroll, window.scrollY + delta));
      if (Math.abs(targetScrollY - window.scrollY) <= 8) return;

      smoothScrollToY(targetScrollY, 900, 1500, 4.8);
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [observedLoc, page, scrollTracking, session.phase, session.positionState, smoothScrollToY, wordMap]);

  useEffect(() => {
    if (
      mode !== "guided" ||
      session.phase !== "listening" ||
      session.positionState !== "locked" ||
      !guidedFinalWordLocation ||
      observedLoc !== guidedFinalWordLocation ||
      guidedAutoStopRef.current
    ) {
      return;
    }
    guidedAutoStopRef.current = true;
    guidedAttemptKindRef.current =
      guidedStep === "study" ? "study" : guidedStep === "cumulative" ? "cumulative" : "recall";
    setAutoFollow(false);
    void session.stop();
  }, [
    guidedFinalWordLocation,
    guidedStep,
    mode,
    observedLoc,
    session.phase,
    session.positionState,
    session.stop,
  ]);

  useEffect(() => {
    if (
      firstRunOpen ||
      mode !== "guided" ||
      !session.hasFinishedSession ||
      skipWarning !== null ||
      session.skipWarnings.length > 0 ||
      session.mistakes.some((mistake) => isPassageSkip(mistake.errorClass)) ||
      guidedAttemptProcessedRef.current
    ) {
      return;
    }
    guidedAttemptProcessedRef.current = true;
    const completedAtEnd = guidedAutoStopRef.current;
    const attemptKind = guidedAttemptKindRef.current;
    guidedAutoStopRef.current = false;

    if (!completedAtEnd) {
      if (attemptKind === "study") {
        setGuidedStep("study");
        setGuidedNotice("لم يكتمل المقطع؛ ابدأ القراءة من أوله مرة أخرى.");
        return;
      }
      setGuidedReviewTarget(attemptKind);
      setGuidedStep("review");
      setGuidedCleanAttempts(0);
      setGuidedNotice("أُنهيت المحاولة قبل بلوغ آخر كلمة؛ راجع الموضع ثم أعدها.");
      return;
    }

    if (attemptKind === "study") {
      const repetitions = Math.min(
        GUIDED_READ_REPETITIONS,
        guidedReadRepetitions + 1,
      );
      setGuidedReadRepetitions(repetitions);
      const mistakeNotice =
        session.mistakes.length > 0
          ? "رُصدت كلمات تحتاج مراجعة؛ راجع العلامات قبل متابعة التكرار."
          : null;
      if (repetitions >= GUIDED_READ_REPETITIONS) {
        setGuidedStep("recall");
        setGuidedPendingRepetition(repetitions);
        setGuidedStepDialogVisible(true);
        setGuidedNotice(
          mistakeNotice ?? "اكتملت القراءات الثلاث. اضغط موافق لبدء التسميع من الذاكرة.",
        );
      } else {
        setGuidedPendingRepetition(repetitions);
        setGuidedStepDialogVisible(true);
        setGuidedNotice(
          mistakeNotice ??
          `اكتمل التكرار ${formatArabicDigits(repetitions)} من ${formatArabicDigits(GUIDED_READ_REPETITIONS)}. اضغط موافق للمتابعة.`,
        );
      }
      return;
    }

    if (session.mistakes.length > 0) {
      setGuidedReviewTarget(attemptKind);
      setGuidedStep("review");
      setGuidedCleanAttempts(0);
      setGuidedNotice("ظهرت مواضع تحتاج تصحيحًا. راجع الكلمات المعلّمة ثم أعد المحاولة.");
      return;
    }

    if (attemptKind === "cumulative") {
      if (guidedChunkIndex + 1 >= guidedChunks.length) {
        setGuidedStep("complete");
        setGuidedCompletionVisible(true);
        setGuidedNotice("أحسنت، أتممت المقطع كاملًا مع المراجعة التراكمية.");
      } else {
        setGuidedChunkIndex((current) => current + 1);
        setGuidedReadRepetitions(0);
        setGuidedCleanAttempts(0);
        setGuidedStep("study");
        setGuidedNotice("أحسنت، ننتقل الآن إلى المقطع التالي.");
      }
      return;
    }

    const cleanAttempts = guidedCleanAttempts + 1;
    setGuidedCleanAttempts(cleanAttempts);
    if (cleanAttempts < guidedCleanAttemptsRequired) {
      setGuidedStep("recall");
      setGuidedNotice(
        `محاولة صحيحة ${formatArabicDigits(cleanAttempts)} من ${formatArabicDigits(guidedCleanAttemptsRequired)}؛ أعد التسميع للتثبيت.`,
      );
      return;
    }

    if (guidedChunkIndex === 0 && guidedChunks.length === 1) {
      setGuidedStep("complete");
      setGuidedCompletionVisible(true);
      setGuidedNotice("أحسنت، أتممت المقطع بعد المحاولات الصحيحة المطلوبة.");
    } else if (guidedChunkIndex === 0) {
      setGuidedChunkIndex(1);
      setGuidedReadRepetitions(0);
      setGuidedCleanAttempts(0);
      setGuidedStep("study");
      setGuidedNotice("أحسنت، ثُبّت المقطع الأول. نبدأ الآن بالمقطع التالي.");
    } else {
      setGuidedStep("cumulative");
      setGuidedNotice("أحسنت، حان وقت التسميع التراكمي من بداية المقطع.");
    }
  }, [
    guidedChunkIndex,
    guidedChunks.length,
    guidedCleanAttempts,
    guidedCleanAttemptsRequired,
    guidedReadRepetitions,
    mode,
    session.hasFinishedSession,
    session.mistakes,
    session.skipWarnings,
    skipWarning,
    firstRunOpen,
  ]);

  useEffect(() => {
    if (
      mode !== "guided" ||
      session.phase !== "idle" ||
      !guidedDisplayedPassage ||
      !index
    ) {
      return;
    }
    const startPage = pageOfAyah(
      index,
      guidedDisplayedPassage.surah,
      guidedDisplayedPassage.fromAyah,
    );
    if (startPage) setPage(startPage);
  }, [guidedDisplayedPassage, index, mode, session.phase]);

  function clampAyah(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(maxAyah, Math.max(1, Math.trunc(value)));
  }

  function handleSurahChange(nextSurah: number) {
    const surah = data?.surahs.find((item) => item.number === nextSurah);
    setSurahNumber(nextSurah);
    setFromAyah(1);
    setToAyah(surah?.ayahs.length ?? 1);
    if (index && surah) {
      const firstPage = pageOfAyah(index, surah.number, 1);
      if (firstPage) setPage(firstPage);
    }
    setAutoFollow(false);
  }

  function handleFromAyahChange(nextAyah: number) {
    const next = clampAyah(nextAyah);
    setFromAyah(next);
    if (next > toAyah) setToAyah(next);
    if (index) {
      const nextPage = pageOfAyah(index, surahNumber, next);
      if (nextPage) setPage(nextPage);
    }
  }

  function handleToAyahChange(nextAyah: number) {
    const next = clampAyah(nextAyah);
    setToAyah(Math.max(fromAyah, next));
  }

  function handleModeChange(nextMode: Mode) {
    if (session.phase !== "idle") return;
    if (mode === "guided" && nextMode !== "guided") finalizeGuidedHistory();
    setMode(nextMode);
    setAutoFollow(false);
    setGuidedCompletionVisible(false);
    setGuidedStepDialogVisible(false);
    guidedShownStepsRef.current.clear();
    if (nextMode === "guided") {
      setGuidedStep("study");
      setGuidedChunkIndex(0);
      setGuidedReadRepetitions(0);
      setGuidedPendingRepetition(null);
      setGuidedCleanAttempts(0);
      setGuidedNotice(null);
    }
    if (nextMode === "memorization" && index) {
      const nextPage = pageOfAyah(index, surahNumber, fromAyah);
      if (nextPage) setPage(nextPage);
    }
  }

  function handleReadingSubModeChange(nextMode: SessionSubMode) {
    if (session.phase !== "idle") return;
    setReadingSubMode(nextMode);
    setAutoFollow(false);
    if (nextMode === "specific" && index) {
      const nextPage = pageOfAyah(index, surahNumber, fromAyah);
      if (nextPage) setPage(nextPage);
    }
  }

  function handleTasmiSubModeChange(nextMode: SessionSubMode) {
    if (session.phase !== "idle") return;
    setTasmiSubMode(nextMode);
    setAutoFollow(false);
    if (nextMode === "specific" && index) {
      const nextPage = pageOfAyah(index, surahNumber, 1);
      if (nextPage) setPage(nextPage);
    }
  }

  const resolveAutoSurah = useCallback(
    (surah: number, startAyah: number): AutoSurahInfo | null => {
      if (!data) return null;
      const surahObj = data.surahs.find((item) => item.number === surah);
      if (!surahObj) return null;
      const clampedFrom = Math.max(1, Math.min(startAyah, surahObj.ayahs.length));
      const passage: Passage = {
        surah,
        fromAyah: clampedFrom,
        toAyah: surahObj.ayahs.length,
      };
      const lastAyah = surahObj.ayahs[surahObj.ayahs.length - 1];
      return {
        passage,
        wordLocations: passageLocations(data, passage),
        lastAyahWordCount: lastAyah?.words.length ?? 0,
      };
    },
    [data],
  );

  function startSessionWithHistory(
    options: StartOptions,
    activity: SessionActivity,
    passage: Passage | null = null,
    detailLabel = "محاولة",
  ) {
    if (!canUseSelectedModelOffline()) return;
    if (activity === "hifz" && !guidedHistoryGroupRef.current) {
      guidedHistoryGroupRef.current = {
        passage: selectedPassage,
        tier,
        durationMs: 0,
        details: [],
        recitedAyahLocations: new Set(),
        mistakeCount: 0,
        accuracyWeightedTotal: 0,
        accuracyWeight: 0,
        attemptCount: 0,
      };
    }
    historyStartDraftRef.current = { activity, passage, tier, detailLabel };
    void session.start({
      ...options,
      tajweed:
        tajweedEnabled &&
        options.mode !== "tasmi-free" &&
        options.mode !== "reading-free",
    });
  }

  function beginSpecificSession(passage: Passage) {
    if (!data || session.phase !== "idle") return;
    const selectedSurah = data.surahs.find((item) => item.number === passage.surah);
    if (!selectedSurah) return;
    const boundedPassage = {
      surah: passage.surah,
      fromAyah: Math.max(1, Math.min(passage.fromAyah, selectedSurah.ayahs.length)),
      toAyah: Math.max(1, Math.min(passage.toAyah, selectedSurah.ayahs.length)),
    };
    setMode("tasmi");
    setTasmiSubMode("specific");
    setSpecificRangeEnabled(true);
    setSurahNumber(boundedPassage.surah);
    setFromAyah(boundedPassage.fromAyah);
    setToAyah(boundedPassage.toAyah);
    const startPage = pageOfAyah(index, boundedPassage.surah, boundedPassage.fromAyah);
    if (startPage) setPage(startPage);
    setAutoFollow(true);
    setTasmiReviewVisible(false);
    summaryDialogRef.current?.close();
    session.resetTasmiState();
    startSessionWithHistory(
      {
        mode: "tasmi-specific",
        passage: boundedPassage,
        passageWordLocations: passageLocations(data, boundedPassage),
      },
      "tasmi",
      boundedPassage,
    );
  }

  function dismissGuidedStepDialog() {
    setGuidedStepDialogVisible(false);
    if (guidedStep === "study" && !guidedIntroSeen) {
      setGuidedIntroSeen(true);
      saveGuidedIntroSeen();
    }
  }

  function showGuidedMistakes() {
    dismissGuidedStepDialog();
    const passage = guidedDisplayedPassage ?? guidedChunk;
    if (passage && index) {
      const startPage = pageOfAyah(index, passage.surah, passage.fromAyah);
      if (startPage) setPage(startPage);
    }
    window.setTimeout(() => {
      stageRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      });
    }, 0);
  }

  function continueGuidedStep() {
    const pendingRepetition = guidedPendingRepetition;
    dismissGuidedStepDialog();
    if (pendingRepetition !== null) {
      setGuidedPendingRepetition(null);
      if (pendingRepetition < GUIDED_READ_REPETITIONS) {
        startGuidedStudyRepetition();
      } else {
        startGuidedAttempt("recall");
      }
      return;
    }
    if (guidedStep === "study") {
      startGuidedStudyRepetition();
    } else if (guidedStep === "recall" || guidedStep === "cumulative") {
      startGuidedAttempt(guidedStep);
    }
  }

  function reviewGuidedPassage() {
    setGuidedCompletionVisible(false);
    setAutoFollow(false);
    if (index && selectedPassage) {
      const startPage = pageOfAyah(index, selectedPassage.surah, selectedPassage.fromAyah);
      if (startPage) setPage(startPage);
    }
  }

  function startGuidedStudyRepetition() {
    if (!data || !index || !guidedChunk || session.phase !== "idle") return;
    guidedAttemptKindRef.current = "study";
    guidedAutoStopRef.current = false;
    guidedAttemptProcessedRef.current = false;
    setGuidedPendingRepetition(null);
    setGuidedNotice(null);
    setAutoFollow(false);
    const startPage = pageOfAyah(index, guidedChunk.surah, guidedChunk.fromAyah);
    if (startPage) setPage(startPage);
    startSessionWithHistory(
      {
        mode: "guided-study",
        passage: guidedChunk,
        passageWordLocations: passageLocations(data, guidedChunk),
      },
      "hifz",
      guidedChunk,
      "قراءة المقطع",
    );
  }

  function startGuidedAttempt(kind: GuidedReviewTarget) {
    if (!data || !index || session.phase !== "idle") return;
    const passage = kind === "cumulative" ? guidedCumulativePassage : guidedChunk;
    if (!passage) return;

    guidedAttemptKindRef.current = kind;
    guidedAutoStopRef.current = false;
    guidedAttemptProcessedRef.current = false;
    setGuidedPendingRepetition(null);
    setGuidedStep(kind);
    setGuidedNotice(null);
    setAutoFollow(true);
    const startPage = pageOfAyah(index, passage.surah, passage.fromAyah);
    if (startPage) setPage(startPage);
    startSessionWithHistory(
      {
        mode: "guided-recall",
        passage,
        passageWordLocations: passageLocations(data, passage),
      },
      "hifz",
      passage,
      kind === "cumulative" ? "التسميع التراكمي" : "التسميع من الذاكرة",
    );
  }

  function retryGuidedAttempt() {
    const target = guidedReviewTarget;
    setGuidedNotice(null);
    startGuidedAttempt(target);
  }

  function resetGuidedFlow() {
    if (session.phase !== "idle") return;
    finalizeGuidedHistory();
    setGuidedCompletionVisible(false);
    setGuidedStepDialogVisible(false);
    guidedShownStepsRef.current.clear();
    session.reset();
    setGuidedStep("study");
    setGuidedChunkIndex(0);
    setGuidedReadRepetitions(0);
    setGuidedCleanAttempts(0);
    setGuidedReviewTarget("recall");
    setGuidedNotice(null);
    guidedAutoStopRef.current = false;
    guidedAttemptProcessedRef.current = false;
    setGuidedPendingRepetition(null);
  }

  function handleStart() {
    if (!data || session.phase !== "idle") return;
    setTasmiReviewVisible(false);
    setRetryQueue([]);
    if (mode === "guided") {
      if (guidedStep === "study") {
        startGuidedStudyRepetition();
      } else if (guidedStep === "review") {
        retryGuidedAttempt();
      } else if (guidedStep === "complete") {
        resetGuidedFlow();
      } else {
        startGuidedAttempt(guidedStep);
      }
      return;
    }
    if (mode === "tasmi" && tasmiSubMode === "auto") {
      setAutoFollow(true);
      startSessionWithHistory(
        { mode: "tasmi-auto", resolveAutoSurah },
        "tasmi",
      );
      return;
    }
    if (mode === "tasmi" && tasmiSubMode === "specific" && selectedPassage) {
      setAutoFollow(true);
      const startPage = pageOfAyah(index, selectedPassage.surah, selectedPassage.fromAyah);
      if (startPage) setPage(startPage);
      startSessionWithHistory(
        {
          mode: "tasmi-specific",
          passage: selectedPassage,
          passageWordLocations: specificPassageWordLocations,
        },
        "tasmi",
        selectedPassage,
      );
      return;
    }
    setAutoFollow(true);
    if (mode === "memorization") {
      if (readingSubMode === "auto") {
        startSessionWithHistory(
          { mode: "reading-auto", resolveAutoSurah },
          "reading",
        );
        return;
      }
      if (readingSubMode === "free") {
        startSessionWithHistory({ mode: "reading-free" }, "reading");
        return;
      }
      if (selectedPassage) {
        setFromAyah(selectedPassage.fromAyah);
        setToAyah(selectedPassage.toAyah);
        const startPage = pageOfAyah(index, selectedPassage.surah, selectedPassage.fromAyah);
        if (startPage) setPage(startPage);
        startSessionWithHistory(
          {
            mode: "memorization",
            passage: selectedPassage,
            passageWordLocations: passageLocations(data, selectedPassage),
          },
          "reading",
          selectedPassage,
        );
        return;
      }
    }
    startSessionWithHistory({ mode: "tasmi-free" }, "tasmi");
  }

  function handleRetryAllErrors() {
    const passages = groupMistakesBySurah(retryableMistakes);
    if (passages.length === 0) return;
    setRetryQueue(passages.slice(1));
    beginSpecificSession(passages[0]);
  }

  function handleRetryNextPassage() {
    const [next, ...remaining] = retryQueue;
    if (!next) return;
    setRetryQueue(remaining);
    beginSpecificSession(next);
  }

  const isTasmiSessionActive =
    mode === "tasmi" && (session.phase === "listening" || session.phase === "paused");
  const lockedTasmiSurahNumber = isTasmiSessionActive
    ? tasmiSubMode === "auto"
      ? session.autoLockedSurah
      : tasmiSubMode === "specific"
        ? selectedPassage?.surah ?? null
        : null
    : null;
  const lockedTasmiPageRange = useMemo<{ min: number; max: number } | null>(() => {
    if (lockedTasmiSurahNumber === null || !data || !index) return null;
    const sObj = data.surahs.find((item) => item.number === lockedTasmiSurahNumber);
    if (!sObj || sObj.ayahs.length === 0) return null;
    const firstAyah = sObj.ayahs[0].number;
    const lastAyah = sObj.ayahs[sObj.ayahs.length - 1].number;
    const min =
      wordMap?.pageByAyah.get(`${lockedTasmiSurahNumber}:${firstAyah}`) ??
      pageOfAyah(index, lockedTasmiSurahNumber, firstAyah);
    const max =
      wordMap?.pageByAyah.get(`${lockedTasmiSurahNumber}:${lastAyah}`) ??
      pageOfAyah(index, lockedTasmiSurahNumber, lastAyah);
    if (!min || !max) return null;
    return { min: Math.min(min, max), max: Math.max(min, max) };
  }, [data, index, lockedTasmiSurahNumber, wordMap]);
  const minAllowedPage = lockedTasmiPageRange?.min ?? 1;
  const maxAllowedPage = lockedTasmiPageRange?.max ?? TOTAL_PAGES;
  const isSurahNavigationLocked = lockedTasmiSurahNumber !== null;

  const notifySurahLock = useCallback(() => {
    setInactivityToast("أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى");
  }, []);

  useEffect(() => {
    if (isSurahNavigationLocked && navDrawerOpen) {
      setNavDrawerOpen(false);
    }
  }, [isSurahNavigationLocked, navDrawerOpen]);

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = clampPage(nextPage);
      if (
        lockedTasmiPageRange &&
        (clamped < lockedTasmiPageRange.min || clamped > lockedTasmiPageRange.max)
      ) {
        notifySurahLock();
        return;
      }
      setPage(clamped);
      setAutoFollow(false);
    },
    [lockedTasmiPageRange, notifySurahLock],
  );

  function closeSummaryAndReset() {
    summaryDialogRef.current?.close();
    session.reset();
    setAutoFollow(false);
    setTasmiReviewVisible(false);
    setRetryQueue([]);
  }

  function handleClearHistory() {
    try {
      clearSessionHistory();
      setHistoryEntries([]);
      setHistoryError(null);
    } catch (reason) {
      console.error("تعذر مسح سجل النشاط.", reason);
      setHistoryError("تعذر مسح السجل. حاول مرة أخرى.");
    }
  }

  const detectedSurah = session.observedWord
    ? index?.surahByNumber.get(session.observedWord.surah)
    : null;
  const pendingSwitchSurah = session.pendingSurahSwitch
    ? index?.surahByNumber.get(session.pendingSurahSwitch.surah) ?? null
    : null;

  const handleConfirmSurahSwitch = useCallback(() => {
    const pending = session.pendingSurahSwitch;
    if (!pending) return;
    const loc = wordLocation(pending.word);
    const targetPage =
      wordMap?.byWordId.get(loc)?.page ??
      pageOfAyah(index, pending.word.surah, pending.word.ayah);
    session.confirmSurahSwitch();
    setAutoFollow(true);
    if (targetPage) setPage(targetPage);
  }, [index, session, wordMap]);
  const activeSkipRecoveryChoice =
    skipWarning && skipRecoveryChoice?.id === skipWarning.id
      ? skipRecoveryChoice.action
      : null;
  const outOfPassageMistake = session.mistakes.find(
    (mistake) => mistake.errorClass === "out_of_passage",
  );
  const outOfPassageWord =
    outOfPassageMistake?.sourceLocation ?? outOfPassageMistake?.location ?? null;
  const showOutOfPassageWarning =
    Boolean(outOfPassageWord) &&
    ((mode === "tasmi" && tasmiSubMode === "specific") ||
      mode === "guided");
  const outOfPassageSurah = outOfPassageWord
    ? index?.surahByNumber.get(outOfPassageWord.surah)
    : null;
  const statusLabel =
    session.phase === "starting"
      ? "جارٍ التحضير"
      : session.phase === "stopping"
        ? "جارٍ الإيقاف"
        : session.phase === "pausing"
          ? "جارٍ الإيقاف المؤقت"
          : session.phase === "resuming"
            ? "جارٍ الاستئناف"
            : session.phase === "paused"
              ? "متوقف مؤقتًا"
              : TRACKER_STATE_LABELS[session.positionState] ?? "جاهز للتلاوة";
  const audioDetected = session.audioLevel > -55;
  const positionUncertain =
    session.phase === "listening" &&
    (session.positionState === "ambiguous" || session.positionState === "lost");
  const firstPageEntry = displayedPageAyahs[0] ?? pageAyahs[0] ?? null;
  const currentPageLayout = mushafLayout?.pages[page - 1] ?? null;
  const currentPageSurah =
    (currentPageLayout?.s[0] ? index?.surahByNumber.get(currentPageLayout.s[0]) : null) ??
    firstPageEntry?.surah ??
    currentSurah;

  const activeVerse = useMemo<{ surah: number; ayah: number } | null>(() => {
    if (session.observedWord) {
      return { surah: session.observedWord.surah, ayah: session.observedWord.ayah };
    }
    if (focusedAyah) return focusedAyah;
    if (firstPageEntry) {
      return { surah: firstPageEntry.surah.number, ayah: firstPageEntry.ayah.number };
    }
    return currentSurah ? { surah: currentSurah.number, ayah: 1 } : null;
  }, [currentSurah, firstPageEntry, focusedAyah, session.observedWord]);

  const activeVerseSurah = activeVerse
    ? index?.surahByNumber.get(activeVerse.surah) ?? null
    : null;
  const activeVerseLabel = activeVerse
    ? `${activeVerseSurah?.name ?? `سورة ${formatArabicDigits(activeVerse.surah)}`} · ${formatArabicDigits(activeVerse.ayah)}`
    : null;

  const bookmarkedAyahSet = useMemo(() => {
    const set = new Set<string>();
    for (const bm of bookmarks) {
      if (bm.ayah !== null) set.add(ayahLocation(bm.surah, bm.ayah));
    }
    return set;
  }, [bookmarks]);

  const currentPageBookmarked = useMemo(
    () => bookmarks.some((bm) => bm.id === bookmarkIdForPage(page)),
    [bookmarks, page],
  );

  const activeProgressTrack: ProgressTrack = mode === "memorization" ? "reading" : "tasmi";

  // Update per-Surah progress live whenever the engine locks on a recited ayah
  useEffect(() => {
    if (session.positionState !== "locked" || !session.observedWord) return;
    const { surah, ayah } = session.observedWord;
    setSurahProgress((previous) => {
      const updated = recordSurahAyahProgress(previous, activeProgressTrack, surah, ayah);
      if (!updated) return previous;
      writeSurahProgress(updated);
      return updated;
    });
  }, [activeProgressTrack, session.observedWord, session.positionState]);

  const handleResetSurahProgress = useCallback(() => {
    setSurahProgress((previous) => {
      const updated = clearTrackProgress(previous, activeProgressTrack);
      writeSurahProgress(updated);
      return updated;
    });
  }, [activeProgressTrack]);

  // Persist last reading position whenever page or active verse updates.
  useEffect(() => {
    if (!firstPageEntry) return;
    const targetSurah =
      session.observedWord
        ? index?.surahByNumber.get(session.observedWord.surah) ?? firstPageEntry.surah
        : firstPageEntry.surah;
    const targetAyah = session.observedWord?.ayah ?? firstPageEntry.ayah.number;
    const nextPos: LastReadingPosition = {
      page,
      surah: targetSurah.number,
      ayah: targetAyah,
      surahName: targetSurah.name,
      updatedAt: new Date().toISOString(),
    };
    setLastPosition(nextPos);
    writeLastPosition(nextPos);
  }, [firstPageEntry, index, page, session.observedWord]);

  // Surface newly confirmed mistakes gently in the contextual error popover.
  useEffect(() => {
    if (session.phase === "starting") {
      seenMistakeIdsRef.current.clear();
      setSelectedMistake(null);
      return;
    }
    const latestConfirmed = session.mistakes.find(
      (m) => m.state === "confirmed" && !seenMistakeIdsRef.current.has(m.id),
    );
    if (latestConfirmed) {
      seenMistakeIdsRef.current.add(latestConfirmed.id);
      if (
        !skipWarning &&
        !(hideSkipCards && isPassageSkip(latestConfirmed.errorClass)) &&
        !(hideWrongWordCards && latestConfirmed.errorClass === "wrong_word") &&
        !(hideAddedWordCards && latestConfirmed.errorClass === "added_word")
      ) {
        setSelectedMistake(latestConfirmed);
      }
    }
  }, [
    hideAddedWordCards,
    hideSkipCards,
    hideWrongWordCards,
    session.mistakes,
    session.phase,
    skipWarning,
  ]);

  // Clear an open popover immediately if the user hides its card type in Settings.
  useEffect(() => {
    if (
      (hideWrongWordCards && selectedMistake?.errorClass === "wrong_word") ||
      (hideAddedWordCards && selectedMistake?.errorClass === "added_word")
    ) {
      setSelectedMistake(null);
    }
  }, [hideAddedWordCards, hideWrongWordCards, selectedMistake]);

  // Sync fullscreen state with browser.
  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // Auto-hide bookmark confirmation toast.
  useEffect(() => {
    if (!bookmarkToast) return;
    const timer = window.setTimeout(() => setBookmarkToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [bookmarkToast]);

  // Surface a brief non-blocking notice when a session ends due to inactivity/unrecognized speech.
  useEffect(() => {
    if (!session.endedByInactivity || session.phase !== "idle") return;
    setInactivityToast("انتهت الجلسة تلقائيًا لعدم رصد تلاوة واضحة");
  }, [session.endedByInactivity, session.phase]);

  useEffect(() => {
    if (!inactivityToast) return;
    const timer = window.setTimeout(() => setInactivityToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [inactivityToast]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => { });
    } else {
      void document.exitFullscreen?.().catch(() => { });
    }
  }, []);

  // Keyboard shortcuts for comfortable reading (RTL page turn, Search, Fullscreen, Esc).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (event.key === "Escape") {
        if (navDrawerOpen) setNavDrawerOpen(false);
        else if (sessionDrawerOpen) setSessionDrawerOpen(false);
        else if (selectedMistake) setSelectedMistake(null);
        else if (skipWarning) setSkipWarning(null);
        return;
      }

      if (isEditable || firstRunOpen) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (isSurahNavigationLocked) {
          notifySurahLock();
          return;
        }
        setNavDrawerTab("search");
        setNavDrawerOpen(true);
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        if (isSurahNavigationLocked) {
          notifySurahLock();
          return;
        }
        setNavDrawerTab("search");
        setNavDrawerOpen(true);
        return;
      }

      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === "ArrowLeft" && !navDrawerOpen && !sessionDrawerOpen) {
          event.preventDefault();
          goToPage(previousPageRef.current + 1);
        } else if (event.key === "ArrowRight" && !navDrawerOpen && !sessionDrawerOpen) {
          event.preventDefault();
          goToPage(previousPageRef.current - 1);
        } else if (event.key.toLowerCase() === "f" && !navDrawerOpen && !sessionDrawerOpen) {
          event.preventDefault();
          toggleFullscreen();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    firstRunOpen,
    goToPage,
    isSurahNavigationLocked,
    navDrawerOpen,
    notifySurahLock,
    selectedMistake,
    sessionDrawerOpen,
    skipWarning,
    toggleFullscreen,
  ]);

  const jumpToAyah = useCallback(
    (targetSurah: number, targetAyah: number) => {
      if (lockedTasmiSurahNumber !== null && targetSurah !== lockedTasmiSurahNumber) {
        notifySurahLock();
        return;
      }
      const targetPage =
        wordMap?.pageByAyah.get(`${targetSurah}:${targetAyah}`) ??
        pageOfAyah(index, targetSurah, targetAyah);
      if (targetPage) {
        if (targetPage !== previousPageRef.current) skipNextPageTopScrollRef.current = true;
        setPage(targetPage);
      }
      setFocusedAyah({ surah: targetSurah, ayah: targetAyah });
      setAutoFollow(false);
      if (session.phase === "idle") {
        const sObj = index?.surahByNumber.get(targetSurah);
        setSurahNumber(targetSurah);
        setFromAyah(targetAyah);
        if (sObj) setToAyah(sObj.ayahs.length);
      }
      window.setTimeout(() => {
        const el = document.querySelector(
          `[data-ayah="${ayahLocation(targetSurah, targetAyah)}"]`,
        );
        el?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
          block: "center",
        });
      }, 60);
    },
    [index, lockedTasmiSurahNumber, notifySurahLock, session.phase, wordMap],
  );

  const handleToggleCurrentPageBookmark = useCallback(() => {
    const id = bookmarkIdForPage(page);
    setBookmarks((previous) => {
      const exists = previous.some((bm) => bm.id === id);
      const next = exists
        ? previous.filter((bm) => bm.id !== id)
        : [
          {
            id,
            page,
            surah: currentPageSurah?.number ?? 1,
            ayah: null,
            surahName: currentPageSurah?.name ?? `صفحة ${formatArabicDigits(page)}`,
            createdAt: new Date().toISOString(),
          },
          ...previous,
        ];
      writeBookmarks(next);
      setBookmarkToast(
        exists
          ? `أُزيلت علامة الصفحة ${formatArabicDigits(page)}`
          : `حُفظت علامة للصفحة ${formatArabicDigits(page)}`,
      );
      return next;
    });
  }, [currentPageSurah, page]);

  const handleSelectAyah = useCallback(
    (targetSurah: number, targetAyah: number) => {
      setFocusedAyah({ surah: targetSurah, ayah: targetAyah });
      const id = bookmarkIdForAyah(targetSurah, targetAyah);
      const sObj = index?.surahByNumber.get(targetSurah);
      const targetPage = pageOfAyah(index, targetSurah, targetAyah) ?? page;
      setBookmarks((previous) => {
        const exists = previous.some((bm) => bm.id === id);
        const next = exists
          ? previous.filter((bm) => bm.id !== id)
          : [
            {
              id,
              page: targetPage,
              surah: targetSurah,
              ayah: targetAyah,
              surahName: sObj?.name ?? `سورة ${formatArabicDigits(targetSurah)}`,
              createdAt: new Date().toISOString(),
            },
            ...previous,
          ];
        writeBookmarks(next);
        setBookmarkToast(
          exists
            ? `أُزيلت علامة ${sObj?.name ?? ""} · الآية ${formatArabicDigits(targetAyah)}`
            : `حُفظت علامة ${sObj?.name ?? ""} · الآية ${formatArabicDigits(targetAyah)}`,
        );
        return next;
      });
    },
    [index, page],
  );

  const handleRemoveBookmark = useCallback((id: string) => {
    setBookmarks((previous) => {
      const next = previous.filter((bm) => bm.id !== id);
      writeBookmarks(next);
      return next;
    });
  }, []);

  const handleJumpToMistake = useCallback(
    (mistake: DisplayMistake) => {
      if (
        !(hideWrongWordCards && mistake.errorClass === "wrong_word") &&
        !(hideAddedWordCards && mistake.errorClass === "added_word")
      ) {
        setSelectedMistake(mistake);
      }
      setSessionDrawerOpen(false);
      jumpToAyah(mistake.location.surah, mistake.location.ayah);
    },
    [hideAddedWordCards, hideWrongWordCards, jumpToAyah],
  );

  const handleRepeatFromAyah = useCallback(
    (targetSurah: number, targetAyah: number) => {
      if (!data) return;
      const sObj = index?.surahByNumber.get(targetSurah);
      if (!sObj) return;
      const clampedAyah = Math.max(1, Math.min(targetAyah, sObj.ayahs.length));
      const passage: Passage = {
        surah: targetSurah,
        fromAyah: clampedAyah,
        toAyah: Math.min(sObj.ayahs.length, Math.max(clampedAyah, toAyah)),
      };
      setSurahNumber(targetSurah);
      setFromAyah(clampedAyah);
      setToAyah(passage.toAyah);
      const targetPage = pageOfAyah(index, targetSurah, clampedAyah);
      if (targetPage) setPage(targetPage);
      setFocusedAyah({ surah: targetSurah, ayah: clampedAyah });
      setSelectedMistake(null);
      setSessionDrawerOpen(false);

      if (session.phase === "idle") {
        setAutoFollow(true);
        const startMode =
          mode === "tasmi" ? "tasmi-specific" : "memorization";
        if (mode === "tasmi") {
          setTasmiSubMode("specific");
          setSpecificRangeEnabled(true);
        } else if (mode === "memorization") {
          setReadingSubMode("specific");
        }
        startSessionWithHistory(
          {
            mode: startMode,
            passage,
            passageWordLocations: passageLocations(data, passage),
          },
          mode === "tasmi" ? "tasmi" : "reading",
          passage,
        );
      }
    },
    [data, index, mode, session.phase, toAyah],
  );

  const handleRepeatMistake = useCallback(
    (mistake: DisplayMistake) => {
      if (skipWarning && skipWarning.id === mistake.id && session.phase === "listening") {
        session.chooseSkipRecovery(skipWarning.id, "repeat");
        setSkipRecoveryChoice({ id: skipWarning.id, action: "repeat" });
        jumpToAyah(mistake.location.surah, mistake.location.ayah);
        return;
      }
      if (session.phase === "idle") {
        handleRepeatFromAyah(mistake.location.surah, mistake.location.ayah);
      } else {
        jumpToAyah(mistake.location.surah, mistake.location.ayah);
      }
    },
    [handleRepeatFromAyah, jumpToAyah, session, skipWarning],
  );

  const activePopoverMistake = skipWarning ?? selectedMistake;
  const visiblePopoverMistake =
    activePopoverMistake &&
      ((hideSkipCards && isPassageSkip(activePopoverMistake.errorClass)) ||
        (hideWrongWordCards && activePopoverMistake.errorClass === "wrong_word") ||
        (hideAddedWordCards && activePopoverMistake.errorClass === "added_word"))
      ? null
      : activePopoverMistake;
  const activePopoverLoc = visiblePopoverMistake
    ? wordLocation(visiblePopoverMistake.location)
    : null;
  const guidedStepLabel =
    guidedStep === "study"
      ? "ابدأ القراءة"
      : guidedStep === "review"
        ? "أعد المحاولة"
        : guidedStep === "complete"
          ? "ابدأ من جديد"
          : "ابدأ الاسترجاع";

  const versesHidden =
    (mode === "tasmi" && !tasmiReviewVisible) || (mode === "guided" && guidedTextMasked);

  // Ordered candidate words for Tasmi word (<) and ayah (<<) hints, working both
  // before starting (from current page / passage) and during active recitation.
  const tasmiHintCandidates = useMemo(() => {
    if (!data || mode !== "tasmi" || tasmiReviewVisible) return [];

    type HintWordEntry = { loc: string; surah: number; ayah: number; word: number };
    const entries: HintWordEntry[] = [];

    const pushSurahRange = (sNum: number, from: number, to: number) => {
      const sObj = data.surahs.find((item) => item.number === sNum);
      if (!sObj) return;
      for (const ayah of sObj.ayahs) {
        if (ayah.number < from || ayah.number > to) continue;
        for (let idx = 0; idx < ayah.words.length; idx += 1) {
          const wNum = idx + 1;
          entries.push({
            loc: wordLocation({ surah: sNum, ayah: ayah.number, word: wNum }),
            surah: sNum,
            ayah: ayah.number,
            word: wNum,
          });
        }
      }
    };

    if (tasmiSubMode === "specific" && selectedPassage) {
      pushSurahRange(
        selectedPassage.surah,
        selectedPassage.fromAyah,
        selectedPassage.toAyah,
      );
      return entries;
    }

    const cursor = session.expectedWord ?? session.observedWord;
    if (cursor) {
      const sObj = data.surahs.find((item) => item.number === cursor.surah);
      if (sObj) {
        pushSurahRange(cursor.surah, 1, sObj.ayahs.length);
      }
      if (cursor.surah < 114) {
        const nextObj = data.surahs.find((item) => item.number === cursor.surah + 1);
        if (nextObj) {
          pushSurahRange(nextObj.number, 1, nextObj.ayahs.length);
        }
      }
      return entries;
    }

    // Before any word is recognized in Auto/Free Tasmi: use words on the current page.
    for (const entry of pageAyahs) {
      for (let idx = 0; idx < entry.ayah.words.length; idx += 1) {
        const wNum = idx + 1;
        entries.push({
          loc: wordLocation({
            surah: entry.surah.number,
            ayah: entry.ayah.number,
            word: wNum,
          }),
          surah: entry.surah.number,
          ayah: entry.ayah.number,
          word: wNum,
        });
      }
    }
    return entries;
  }, [
    data,
    mode,
    pageAyahs,
    selectedPassage,
    session.expectedWord,
    session.observedWord,
    tasmiReviewVisible,
    tasmiSubMode,
  ]);

  const isTasmiWordHidden = useCallback(
    (entry: { loc: string; surah: number; ayah: number; word: number }) => {
      if (session.revealedWordLocations.has(entry.loc)) return false;
      const furthest = session.furthestRecitedWord;
      if (furthest) {
        if (entry.surah < furthest.surah) return false;
        if (entry.surah === furthest.surah && entry.ayah < furthest.ayah) return false;
        if (
          entry.surah === furthest.surah &&
          entry.ayah === furthest.ayah &&
          entry.word <= furthest.word
        ) {
          return false;
        }
      }
      return true;
    },
    [session.furthestRecitedWord, session.revealedWordLocations],
  );

  const tasmiHintStartIndex = useMemo(() => {
    if (tasmiHintCandidates.length === 0) return 0;
    if (session.expectedWord) {
      const idx = tasmiHintCandidates.findIndex(
        (entry) => entry.loc === wordLocation(session.expectedWord!),
      );
      if (idx >= 0) return idx;
    }
    if (session.observedWord) {
      const idx = tasmiHintCandidates.findIndex(
        (entry) => entry.loc === wordLocation(session.observedWord!),
      );
      if (idx >= 0) return idx + 1;
    }
    return 0;
  }, [session.expectedWord, session.observedWord, tasmiHintCandidates]);

  const nextHiddenHintEntry = useMemo(() => {
    for (let i = tasmiHintStartIndex; i < tasmiHintCandidates.length; i += 1) {
      const entry = tasmiHintCandidates[i];
      if (isTasmiWordHidden(entry)) return entry;
    }
    return null;
  }, [isTasmiWordHidden, tasmiHintCandidates, tasmiHintStartIndex]);

  const canTasmiHint = Boolean(nextHiddenHintEntry);

  const handleHintWord = useCallback(() => {
    if (!nextHiddenHintEntry) return;
    session.revealHintLocations([nextHiddenHintEntry.loc]);
  }, [nextHiddenHintEntry, session]);

  const handleHintAyah = useCallback(() => {
    if (!nextHiddenHintEntry) return;
    const { surah: targetSurah, ayah: targetAyah } = nextHiddenHintEntry;
    const remainingInAyah = tasmiHintCandidates
      .filter(
        (entry) =>
          entry.surah === targetSurah &&
          entry.ayah === targetAyah &&
          isTasmiWordHidden(entry),
      )
      .map((entry) => entry.loc);
    if (remainingInAyah.length === 0) return;
    session.revealHintLocations(remainingInAyah);
  }, [isTasmiWordHidden, nextHiddenHintEntry, session, tasmiHintCandidates]);

  function handleToggleVersesHidden() {
    if (session.phase !== "idle") return;
    if (mode === "guided") finalizeGuidedHistory();
    if (versesHidden) {
      setMode("memorization");
      setTasmiReviewVisible(false);
      setAutoFollow(false);
    } else {
      setMode("tasmi");
      setTasmiSubMode("auto");
      setTasmiReviewVisible(false);
      setAutoFollow(false);
      session.resetTasmiState();
    }
  }

  return (
    <div className={`app-shell theme-${theme} ${isFullscreen ? "is-fullscreen" : ""}`}>
      <header className="topbar">
        <div className="topbar-start">
          <div className="brand">
            <div className="brand-mark-metallic">
              <img
                className="brand-mark-bg"
                src={`${import.meta.env.BASE_URL}icons/logo-bg.png`}
                alt=""
                aria-hidden="true"
                width={42}
                height={42}
              />
              <MetallicPaint
                className="brand-mark-fg"
                imageSrc={`${import.meta.env.BASE_URL}icons/logo-mark.png`}
                color="#39d7a9"
                edgeBend={0.9}
                density={2.5}
                scale={0.68}
                lightMode={false}
                ariaLabel="شعار رَتِّيل"
              />
            </div>
            <div className="brand-copy">
              <span className="brand-title">رَتِّيل</span>
            </div>
          </div>

          <button
            type="button"
            className="location-pill"
            disabled={isSurahNavigationLocked}
            onClick={() => {
              setNavDrawerTab("surahs");
              setNavDrawerOpen(true);
            }}
            title={
              isSurahNavigationLocked
                ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                : "فتح فهرس السور والأجزاء والصفحات"
            }
            aria-label="فتح فهرس السور والأجزاء"
          >
            <BookOpenIcon size={16} />
            <span className="location-pill-surah">
              {currentPageSurah?.name ?? "المصحف الشريف"}
            </span>
            <span className="location-pill-sep" aria-hidden="true">·</span>
            <span className="location-pill-meta">
              الجزء {formatArabicDigits(currentPageLayout?.j ?? firstPageEntry?.ayah.juz ?? 1)}
            </span>
            <span className="location-pill-sep" aria-hidden="true">·</span>
            <span className="location-pill-meta">
              ص {formatArabicDigits(page)}
            </span>
          </button>
        </div>

        <div className="topbar-center">
          <div className="page-nav">
            <button
              type="button"
              className="icon-button"
              onClick={() => goToPage(page - 1)}
              disabled={page <= minAllowedPage}
              aria-label="الصفحة السابقة"
              title={
                isSurahNavigationLocked && page <= minAllowedPage
                  ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                  : "الصفحة السابقة (سهم يمين)"
              }
            >
              <ChevronRightIcon size={18} />
            </button>

            <label className="page-input" title="انتقال مباشر لرقم الصفحة">
              <input
                type="text"
                inputMode="numeric"
                value={pageInputDraft ?? formatArabicDigits(page)}
                disabled={isSurahNavigationLocked && minAllowedPage === maxAllowedPage}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  const raw = event.target.value;
                  const normalized = raw
                    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
                    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
                    .replace(/[^0-9]/g, "")
                    .slice(0, 3);
                  setPageInputDraft(normalized ? formatArabicDigits(normalized) : "");
                }}
                onBlur={() => {
                  if (pageInputDraft !== null) {
                    const parsed = parseArabicOrLatinPage(pageInputDraft);
                    if (parsed !== null) goToPage(parsed);
                    setPageInputDraft(null);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    const parsed = parseArabicOrLatinPage(
                      pageInputDraft ?? formatArabicDigits(page),
                    );
                    if (parsed !== null) goToPage(parsed);
                    setPageInputDraft(null);
                    event.currentTarget.blur();
                  } else if (event.key === "Escape") {
                    setPageInputDraft(null);
                    event.currentTarget.blur();
                  }
                }}
                aria-label="رقم الصفحة"
              />
              <span className="page-total">/ {formatArabicDigits(TOTAL_PAGES)}</span>
            </label>

            <button
              type="button"
              className="icon-button"
              onClick={() => goToPage(page + 1)}
              disabled={page >= maxAllowedPage}
              aria-label="الصفحة التالية"
              title={
                isSurahNavigationLocked && page >= maxAllowedPage
                  ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                  : "الصفحة التالية (سهم يسار)"
              }
            >
              <ChevronLeftIcon size={18} />
            </button>
          </div>

          {!isAutoMode ? (
            <button
              type="button"
              className={`follow-toggle ${autoFollow ? "is-active" : ""}`}
              onClick={() => setAutoFollow((value) => !value)}
              aria-pressed={autoFollow}
              title="تحويل الصفحة تلقائيًا مع التلاوة"
            >
              <span className="follow-dot" />
              <span>متابعة تلقائية</span>
            </button>
          ) : null}
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-button"
            disabled={isSurahNavigationLocked}
            onClick={() => {
              setNavDrawerTab("search");
              setNavDrawerOpen(true);
            }}
            aria-label="بحث في القرآن الكريم"
            title={
              isSurahNavigationLocked
                ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                : "بحث في السور والآيات (/)"
            }
          >
            <SearchIcon size={18} />
          </button>

          <button
            type="button"
            className={`icon-button ${currentPageBookmarked ? "is-bookmarked-btn" : ""}`}
            onClick={handleToggleCurrentPageBookmark}
            aria-label={
              currentPageBookmarked
                ? "إزالة العلامة المرجعية للصفحة"
                : "إضافة علامة مرجعية للصفحة"
            }
            title={
              currentPageBookmarked
                ? "إزالة علامة الصفحة الحالية"
                : "حفظ علامة للصفحة الحالية"
            }
            aria-pressed={currentPageBookmarked}
          >
            {currentPageBookmarked ? (
              <BookmarkFilledIcon size={18} />
            ) : (
              <BookmarkIcon size={18} />
            )}
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={() => {
              setSidebarTab("history");
              setSessionDrawerOpen(true);
            }}
            aria-label="سجل التلاوات"
            title="سجل التلاوات"
          >
            <HistoryIcon size={18} />
          </button>

          <AnimatedThemeToggler
            theme={theme}
            onThemeChange={setTheme}
            className="icon-button"
          />

          <button
            type="button"
            className="icon-button is-desktop-only"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? "إنهاء ملء الشاشة" : "وضع ملء الشاشة"}
            title={isFullscreen ? "إنهاء ملء الشاشة (F)" : "وضع ملء الشاشة (F)"}
          >
            {isFullscreen ? <MinimizeIcon size={18} /> : <MaximizeIcon size={18} />}
          </button>

          <button
            type="button"
            className={`icon-button ${sessionDrawerOpen ? "is-active" : ""}`}
            onClick={() => {
              setSidebarTab("session");
              setSessionDrawerOpen((open) => !open);
            }}
            aria-label="إعدادات الجلسة والوضع"
            title="إعدادات التلاوة، الحفظ، والنموذج"
          >
            <SettingsIcon size={18} />
            {session.confirmedCount > 0 ? (
              <span className="icon-button-badge">
                {formatArabicDigits(session.confirmedCount)}
              </span>
            ) : null}
          </button>
        </div>
      </header>

      {dataError || layoutError ? (
        <div className="global-error" role="alert">
          <AlertIcon size={17} />
          <strong>تعذر تحميل بيانات المصحف.</strong>
          <span>{dataError ?? layoutError}</span>
        </div>
      ) : null}

      {session.pendingSurahSwitch && session.phase !== "idle" ? (
        <div
          className="surah-switch-banner"
          role="dialog"
          aria-live="polite"
          aria-label="تأكيد تبديل السورة"
        >
          <div className="surah-switch-copy">
            <BookOpenIcon size={16} />
            <span>
              هل تريد التبديل إلى{" "}
              <strong>
                {pendingSwitchSurah?.name ??
                  `سورة ${formatArabicDigits(session.pendingSurahSwitch.surah)}`}
              </strong>
              {" · "}
              <small>
                الآية {formatArabicDigits(session.pendingSurahSwitch.word.ayah)}
              </small>
              ؟
            </span>
          </div>
          <div className="surah-switch-actions">
            <button
              type="button"
              className="btn-emerald-xs"
              onClick={handleConfirmSurahSwitch}
            >
              تبديل
            </button>
            <button
              type="button"
              className="btn-neutral-xs"
              onClick={session.dismissSurahSwitch}
            >
              البقاء
            </button>
          </div>
        </div>
      ) : bookmarkToast ? (
        <div className="bookmark-toast" role="status" aria-live="polite">
          <BookmarkFilledIcon size={14} />
          <span>{bookmarkToast}</span>
        </div>
      ) : inactivityToast ? (
        <div className="bookmark-toast" role="status" aria-live="polite">
          <AlertIcon size={14} />
          <span>{inactivityToast}</span>
        </div>
      ) : null}

      <main className="reading-workspace">
        <section className="stage" ref={stageRef}>
          {mode === "guided" && guidedChunk && guidedStep !== "review" ? (
            <section className="guided-flow-card" aria-live="polite">
              <div className="guided-flow-heading">
                <div>
                  <strong>
                    {guidedStep === "complete"
                      ? "اكتمل الحفظ الجديد"
                      : guidedStep === "study"
                        ? "اقرأ المقطع بصوت مسموع"
                        : guidedStep === "cumulative"
                          ? "التسميع التراكمي"
                          : "استرجع المقطع من حفظك"}
                  </strong>
                  <span>
                    المقطع {formatArabicDigits(guidedChunkIndex + 1)} من{" "}
                    {formatArabicDigits(guidedChunks.length)} · نحو{" "}
                    {formatArabicDigits(guidedChunk.estimatedLines)} أسطر
                  </span>
                </div>
                {guidedStep !== "complete" ? (
                  <span className="guided-clean-count">
                    الصحيح {formatArabicDigits(guidedCleanAttempts)} /{" "}
                    {formatArabicDigits(guidedCleanAttemptsRequired)}
                  </span>
                ) : null}
              </div>
              <p>
                {guidedStep === "study"
                  ? `اقرأ المقطع الظاهر بصوتك؛ سيُحتسب التكرار تلقائيًا عند بلوغ آخر كلمة (${formatArabicDigits(guidedReadRepetitions)} / ${formatArabicDigits(GUIDED_READ_REPETITIONS)}).`
                  : guidedStep === "cumulative"
                    ? "أعد من بداية المقطع الذي حفظته حتى نهاية المقطع الجديد."
                    : guidedStep === "complete"
                      ? "أتممت المقاطع والمحاولات المطلوبة. يمكنك مراجعة النص الظاهر أو بدء دورة جديدة."
                      : "النص مخفي الآن؛ أكمل التلاوة حتى آخر كلمة ليُسجّل التثبيت."}
              </p>
              {guidedNotice ? <p className="guided-flow-notice">{guidedNotice}</p> : null}
              <div className="guided-flow-actions">
                {guidedStep === "study" && session.phase === "idle" ? (
                  <button type="button" className="guided-primary" onClick={() => startGuidedStudyRepetition()}>
                    ابدأ القراءة
                  </button>
                ) : null}
                {(guidedStep === "recall" || guidedStep === "cumulative") &&
                  session.phase === "idle" ? (
                  <button
                    type="button"
                    className="guided-primary"
                    onClick={() => startGuidedAttempt(guidedStep)}
                  >
                    {guidedStep === "cumulative" ? "ابدأ التسميع التراكمي" : "ابدأ التسميع من الذاكرة"}
                  </button>
                ) : null}
                {guidedStep === "complete" ? (
                  <button
                    type="button"
                    className="guided-primary"
                    onClick={() => setGuidedCompletionVisible(true)}
                  >
                    عرض خيارات الإكمال
                  </button>
                ) : null}
                {session.phase === "starting" ? <span>جارٍ تجهيز جلسة التسميع...</span> : null}
                {session.phase === "listening" ? (
                  <span>
                    {guidedStep === "study"
                      ? "اقرأ حتى آخر كلمة؛ سيُسجّل هذا التكرار تلقائيًا."
                      : "يستمع الآن؛ أوقف عند الحاجة من شريط التلاوة."}
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}

          {((mode === "tasmi" && tasmiSubMode === "free") ||
            (mode === "memorization" && readingSubMode === "free")) &&
            session.observedWord ? (
            <div className="detected-surah-banner" role="status" aria-live="polite">
              <span>الموضع المكتشف</span>
              <strong>
                {detectedSurah?.name ?? `سورة ${formatArabicDigits(session.observedWord.surah)}`}
                {" · "}
                الآية {formatArabicDigits(session.observedWord.ayah)}
              </strong>
            </div>
          ) : null}

          {showOutOfPassageWarning && outOfPassageWord ? (
            <div className="detected-surah-banner is-warning" role="alert" aria-live="assertive">
              <span>موضع خارج المقطع</span>
              <strong>
                {outOfPassageWord.surah !== selectedPassage?.surah
                  ? `رُصدت سورة ${outOfPassageSurah?.name ?? formatArabicDigits(outOfPassageWord.surah)}`
                  : `رُصدت آية خارج النطاق في ${currentSurah?.name ?? "السورة المحددة"}`}
                {" · "}
                الآية {formatArabicDigits(outOfPassageWord.ayah)}
              </strong>
              <span>
                المطلوب {currentSurah?.name ?? "السورة المحددة"}، واحتُسب هذا الموضع خطأً.
              </span>
            </div>
          ) : null}

          <div className="mushaf-stage-frame">
            <button
              type="button"
              className="mushaf-side-turn is-prev"
              onClick={() => goToPage(page - 1)}
              disabled={page <= minAllowedPage}
              aria-label="الصفحة السابقة"
              title={
                isSurahNavigationLocked && page <= minAllowedPage
                  ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                  : "الصفحة السابقة"
              }
            >
              <ChevronRightIcon size={22} />
            </button>

            {dataLoading || layoutLoading ? (
              <div className="stage-loading">
                <Loader
                  size="md"
                  title="جارٍ تحميل مصحف المدينة النبوية..."
                  subtitle="يرجى الانتظار قليلًا"
                />
              </div>
            ) : (
              <MushafPage
                key={page}
                page={page}
                pageLayout={currentPageLayout}
                fontBaseUrl={mushafLayout?.fontBaseUrl}
                surahByNumber={index?.surahByNumber ?? null}
                observed={observedLoc}
                expected={expectedLoc}
                observedWordLocations={session.observedWordLocations}
                mistakes={session.mistakesByLocation}
                tajweed={tajweedEnabledForMode ? session.tajweedByLocation : EMPTY_TAJWEED}
                listening={session.phase === "listening"}
                positionUncertain={positionUncertain}
                focusedAyah={
                  focusedAyah ? ayahLocation(focusedAyah.surah, focusedAyah.ayah) : null
                }
                selectedMistakeLoc={activePopoverLoc}
                bookmarkedAyahs={bookmarkedAyahSet}
                guidedFocusPassage={mode === "guided" ? guidedDisplayedPassage : null}
                tasmiSubMode={
                  mode === "guided"
                    ? guidedTextMasked
                      ? "specific"
                      : null
                    : mode === "tasmi"
                      ? tasmiSubMode === "specific"
                        ? "specific"
                        : "free"
                      : null
                }
                passage={
                  mode === "tasmi" && tasmiSubMode === "specific"
                    ? selectedPassage
                    : mode === "guided" && guidedTextMasked
                      ? guidedDisplayedPassage
                      : null
                }
                revealedWordLocations={session.revealedWordLocations}
                revealUpToWord={mode === "tasmi" ? session.furthestRecitedWord : null}
                hintedWordLocations={session.hintedWordLocations}
                onRevealHintWord={session.revealHintWord}
                onSelectMistake={(mistake) => {
                  if (hideWrongWordCards && mistake.errorClass === "wrong_word") return;
                  if (hideAddedWordCards && mistake.errorClass === "added_word") return;
                  if (hideSkipCards && isPassageSkip(mistake.errorClass)) return;
                  setSelectedMistake(mistake);
                }}
                onSelectAyah={handleSelectAyah}
                hintsEnabled={false}
                revealAll={tasmiReviewVisible}
              />
            )}

            <button
              type="button"
              className="mushaf-side-turn is-next"
              onClick={() => goToPage(page + 1)}
              disabled={page >= maxAllowedPage}
              aria-label="الصفحة التالية"
              title={
                isSurahNavigationLocked && page >= maxAllowedPage
                  ? "أنهِ السورة الحالية أو أنهِ الجلسة للانتقال لسورة أخرى"
                  : "الصفحة التالية"
              }
            >
              <ChevronLeftIcon size={22} />
            </button>
          </div>

          {!hideStageFooter ? (
            <div className="stage-footer">
              <div className="stage-hint">
                <span className={`hint-pulse ${session.phase === "listening" ? "is-live" : ""}`} />
                {session.phase === "listening" ? (
                  <span>
                    {positionUncertain
                      ? "الصوت غير واضح أو الموضع قيد التحقق — واصل القراءة بهدوء."
                      : session.expectedWord
                        ? `الموضع المتوقع: ${detectedSurah?.name ?? currentSurah?.name ?? ""} · الآية ${formatArabicDigits(session.expectedWord.ayah)} · ${audioDetected ? "نلتقط صوتك" : "الميكروفون جاهز"}`
                        : session.observedWord
                          ? `يتابع عند: ${detectedSurah?.name ?? currentSurah?.name ?? ""} · الآية ${formatArabicDigits(session.observedWord.ayah)}`
                          : audioDetected
                            ? "نلتقط صوتك؛ واصل التلاوة بوضوح."
                            : "الميكروفون جاهز؛ ابدأ التلاوة بصوت واضح."}
                  </span>
                ) : (
                  <span>
                    {mode === "guided"
                      ? "وضع الحفظ الجديد · اضغط بدء من شريط التلاوة أو افتح الإعدادات لتغيير المقطع."
                      : mode === "tasmi"
                        ? tasmiSubMode === "auto"
                          ? "التسميع التلقائي · ابدأ من أي سورة وسيتعرف عليها تلقائيًا ويتابع معك حتى سورة الناس."
                          : tasmiSubMode === "free"
                            ? "التسميع الحر · ابدأ من أي موضع وسيظهر النص تدريجيًا مع تلاوتك."
                            : "التسميع المحدد · اقرأ من حفظك وانقر أي كلمة مخفية عند الحاجة لتلميح."
                        : readingSubMode === "auto"
                          ? "التلاوة التلقائية · اقرأ من أي سورة وسيتحول للمتابعة المتخصصة تلقائيًا."
                          : readingSubMode === "free"
                            ? "التلاوة الحرة · اقرأ من أي موضع في المصحف للمتابعة الفورية."
                            : "مصحف حفص · انقر بدء التلاوة للمتابعة الفورية أو انقر أي رقم آية لحفظ علامة."}
                  </span>
                )}
              </div>

              <div className="legend" aria-label="دليل ألوان المصحف">
                <span className="legend-item">
                  <span className="legend-swatch is-observed" /> قراءة حالية
                </span>
                <span className="legend-item">
                  <span className="legend-swatch is-correct" /> صحيح
                </span>
                <span className="legend-item">
                  <span className="legend-swatch is-wrong" /> خطأ
                </span>
                <span className="legend-item">
                  <span className="legend-swatch is-skipped" /> متجاوز
                </span>
                <span className="legend-item">
                  <span className="legend-swatch is-uncertain" /> غير مؤكد
                </span>
                {tajweedEnabledForMode ? (
                  <span className="legend-item">
                    <span className="legend-swatch is-tajweed" /> تجويد
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-footer-meta">
          <span>
            محرك <a href="https://tilawa.dev" target="_blank" rel="noreferrer">Tilawa</a> (على الجهاز)
          </span>
          {offlineReady ? (
            <span className="offline-ready-badge" role="status">
              <span className="offline-ready-dot" />
              متاح دون إنترنت
            </span>
          ) : null}
        </div>
        <div className="site-footer-links">
          <a
            className="feedback-link"
            href={FEEDBACK_FORM_URL}
            target="_blank"
            rel="noreferrer"
          >
            الإبلاغ عن مشكلة
          </a>
        </div>
      </footer>

      {/* Contextual non-blocking error correction & skip recovery popover */}
      <ErrorCorrectionPopover
        mistake={visiblePopoverMistake}
        isSkipPrompt={Boolean(!hideSkipCards && skipWarning && visiblePopoverMistake?.id === skipWarning.id)}
        skipRecoveryChoice={activeSkipRecoveryChoice}
        skipRecoveryFeedback={hideSkipCards ? null : session.skipRecoveryFeedback}
        index={index}
        currentPage={page}
        listening={session.phase === "listening"}
        onRepeatVerse={handleRepeatMistake}
        onResumeFromDetected={(mistake) => {
          session.chooseSkipRecovery(mistake.id, "resume");
          setSkipRecoveryChoice({ id: mistake.id, action: "resume" });
        }}
        onJumpToMistake={handleJumpToMistake}
        onDismiss={() => {
          if (skipWarning) setSkipWarning(null);
          setSelectedMistake(null);
        }}
        onDismissFeedback={session.dismissSkipRecoveryFeedback}
      />

      {/* Modern minimal Tarteel-inspired recitation bar */}
      <RecitationBar
        phase={session.phase}
        statusLabel={statusLabel}
        positionUncertain={positionUncertain}
        audioLevel={session.audioLevel}
        elapsedMs={session.elapsedMs}
        confirmedMistakesCount={session.confirmedCount}
        accuracyPercent={session.accuracyPercent}
        mode={mode}
        guidedStepLabel={guidedStepLabel}
        dataReady={Boolean(data)}
        canPrevPage={page > 1}
        canNextPage={page < TOTAL_PAGES}
        canHint={canTasmiHint}
        versesHidden={versesHidden}
        activeVerseLabel={activeVerseLabel}
        onStart={handleStart}
        onPause={() => void session.pause()}
        onResume={() => void session.resume()}
        onStop={() => void session.stop()}
        onPrevPage={() => goToPage(page - 1)}
        onNextPage={() => goToPage(page + 1)}
        onHintWord={handleHintWord}
        onHintAyah={handleHintAyah}
        onToggleVersesHidden={handleToggleVersesHidden}
        onOpenSettings={() => {
          setSidebarTab("session");
          setSessionDrawerOpen(true);
        }}
        onOpenMistakes={() => {
          setSidebarTab("mistakes");
          setSessionDrawerOpen(true);
        }}
      />

      {/* Navigation Drawer: Surahs, Juz/Hizb/Page/Verse Jump, Search, Bookmarks */}
      <NavigationDrawer
        open={navDrawerOpen}
        initialTab={navDrawerTab}
        onClose={() => setNavDrawerOpen(false)}
        data={data}
        index={index}
        currentPage={page}
        currentSurahNumber={currentPageSurah?.number ?? surahNumber}
        currentPageBookmarked={currentPageBookmarked}
        bookmarks={bookmarks}
        lastPosition={lastPosition}
        progressTrack={activeProgressTrack}
        surahProgress={surahProgress[activeProgressTrack]}
        onResetSurahProgress={handleResetSurahProgress}
        onJumpToPage={goToPage}
        onJumpToAyah={jumpToAyah}
        onToggleCurrentPageBookmark={handleToggleCurrentPageBookmark}
        onRemoveBookmark={handleRemoveBookmark}
      />

      {/* Session, Audio Settings, Mistakes & History Slide-over Drawer */}
      {sessionDrawerOpen ? (
        <div
          className="drawer-backdrop"
          onClick={() => setSessionDrawerOpen(false)}
          role="presentation"
        >
          <aside
            className="drawer-sheet is-session-drawer"
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-label="إعدادات الجلسة والأخطاء والسجل"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="drawer-header">
              <div className="drawer-title">
                <SettingsIcon size={18} />
                <h2>الجلسة والإعدادات</h2>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setSessionDrawerOpen(false)}
                aria-label="إغلاق لوحة الإعدادات"
                title="إغلاق"
              >
                <CloseIcon size={18} />
              </button>
            </header>

            <nav className="drawer-tabs is-three" role="tablist" aria-label="أقسام الجلسة">
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === "session"}
                className={sidebarTab === "session" ? "is-active" : ""}
                onClick={() => setSidebarTab("session")}
              >
                <span>الإعدادات</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === "mistakes"}
                className={sidebarTab === "mistakes" ? "is-active" : ""}
                onClick={() => setSidebarTab("mistakes")}
              >
                <span>الأخطاء</span>
                {session.confirmedCount > 0 ? (
                  <span className="drawer-badge is-alert">
                    {formatArabicDigits(session.confirmedCount)}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === "history"}
                className={sidebarTab === "history" ? "is-active" : ""}
                onClick={() => setSidebarTab("history")}
              >
                <span>السجل</span>
                {historyEntries.length > 0 ? (
                  <span className="drawer-badge">
                    {formatArabicDigits(historyEntries.length)}
                  </span>
                ) : null}
              </button>
            </nav>

            <div className="drawer-body">
              {sidebarTab === "session" ? (
                <div className="sidebar-tab-content">
                  <ControlPanel
                    data={data}
                    mode={mode}
                    onModeChange={handleModeChange}
                    readingSubMode={readingSubMode}
                    onReadingSubModeChange={handleReadingSubModeChange}
                    tasmiSubMode={tasmiSubMode}
                    onTasmiSubModeChange={handleTasmiSubModeChange}
                    specificRangeEnabled={specificRangeEnabled}
                    onSpecificRangeEnabledChange={setSpecificRangeEnabled}
                    surah={surahNumber}
                    onSurahChange={handleSurahChange}
                    fromAyah={fromAyah}
                    onFromAyahChange={handleFromAyahChange}
                    toAyah={toAyah}
                    onToAyahChange={handleToAyahChange}
                    guidedCleanAttemptsRequired={guidedCleanAttemptsRequired}
                    onGuidedCleanAttemptsRequiredChange={setGuidedCleanAttemptsRequired}
                    tier={tier}
                    onTierChange={setTier}
                    phase={session.phase}
                    loadProgress={session.loadProgress}
                    modelInfo={session.modelInfo}
                    modelCacheChecked={session.modelCacheChecked}
                    modelCached={session.modelCached}
                    preloading={session.preloading}
                    tajweedEnabled={tajweedEnabled}
                    onTajweedEnabledChange={setTajweedEnabled}
                    hideSkipCards={hideSkipCards}
                    onHideSkipCardsChange={setHideSkipCards}
                    hideWrongWordCards={hideWrongWordCards}
                    onHideWrongWordCardsChange={setHideWrongWordCards}
                    hideAddedWordCards={hideAddedWordCards}
                    onHideAddedWordCardsChange={setHideAddedWordCards}
                    hideSessionSummary={hideSessionSummary}
                    onHideSessionSummaryChange={setHideSessionSummary}
                    hideStageFooter={hideStageFooter}
                    onHideStageFooterChange={setHideStageFooter}
                    scrollTracking={scrollTracking}
                    onScrollTrackingChange={setScrollTracking}
                    promptOnReadingSurahSwitch={promptOnReadingSurahSwitch}
                    onPromptOnReadingSurahSwitchChange={setPromptOnReadingSurahSwitch}
                    error={sessionErrorMessage}
                    elapsedMs={session.elapsedMs}
                    recitedCount={session.recitedCount}
                    confirmedCount={session.confirmedCount}
                    accuracyPercent={session.accuracyPercent}
                    audioLevel={session.audioLevel}
                    onStart={() => {
                      setSessionDrawerOpen(false);
                      handleStart();
                    }}
                    onPause={() => void session.pause()}
                    onResume={() => void session.resume()}
                    onStop={() => void session.stop()}
                    onPreload={handleModelPreload}
                  />
                  <AppearancePanel
                    isDesktop={IS_ELECTRON_DESKTOP}
                    theme={theme}
                    onThemeChange={(nextTheme, originEl) => {
                      if (nextTheme === theme) return;
                      void runThemeViewTransition(originEl ?? null, () => {
                        document.documentElement.dataset.theme = nextTheme;
                        setTheme(nextTheme);
                      });
                    }}
                    lightTheme={lightTheme}
                    onLightThemeChange={setLightTheme}
                    readingColor={readingColor}
                    onReadingColorChange={setReadingColor}
                    highlightPastWords={highlightPastWords}
                    onHighlightPastWordsChange={setHighlightPastWords}
                    downloadFontsOnStart={downloadFontsOnStart}
                    onDownloadFontsOnStartChange={setDownloadFontsOnStart}
                    cachedFontCount={cachedFontCount}
                    fontPackDownloading={fontPackDownloading}
                    fontPackProgress={fontPackProgress}
                    onDownloadFontPack={() => void startFontPackDownload()}
                    onOpenSetupWizard={() => {
                      setSessionDrawerOpen(false);
                      setFirstRunOpen(true);
                    }}
                  />
                  <PwaInstallButton variant="note" />
                </div>
              ) : sidebarTab === "mistakes" ? (
                <div className="sidebar-tab-content">
                  <MistakesPanel
                    mistakes={session.mistakes}
                    index={index}
                    hintsUsedCount={session.hintsUsedCount}
                    hintedWordsCount={session.hintedWordsCount}
                    onJumpToMistake={handleJumpToMistake}
                    onRepeatMistake={handleRepeatMistake}
                  />
                  {tajweedEnabledForMode ? (
                    <TajweedPanel events={session.tajweedEvents} index={index} />
                  ) : null}
                </div>
              ) : (
                <div className="sidebar-tab-content">
                  <SessionHistoryPanel
                    entries={historyEntries}
                    index={index}
                    error={historyError}
                    onClear={handleClearHistory}
                  />
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : null}

      <FirstRunDialog
        open={firstRunOpen}
        online={isOnline}
        isDesktop={IS_ELECTRON_DESKTOP}
        tier={tier}
        onTierChange={setTier}
        modelCacheChecked={session.modelCacheChecked}
        modelCached={session.modelCached}
        preloading={session.preloading}
        loadProgress={session.loadProgress}
        error={sessionErrorMessage}
        downloadFontsOnStart={downloadFontsOnStart}
        onDownloadFontsOnStartChange={setDownloadFontsOnStart}
        cachedFontCount={cachedFontCount}
        fontPackDownloading={fontPackDownloading}
        fontPackProgress={fontPackProgress}
        onStartSetup={() => void handleFirstRunSetup()}
        onComplete={finishFirstRun}
      />
      <OfflineSetupDialog
        open={offlineSetupWarningOpen && !firstRunOpen}
        online={isOnline}
        onClose={() => setOfflineSetupWarningOpen(false)}
        onRetry={retryOfflineSetup}
      />

      <dialog
        ref={loadingDialogRef}
        className="session-summary-dialog loading-dialog"
        aria-labelledby="loading-dialog-title"
        aria-describedby="loading-dialog-description"
        aria-busy="true"
        onCancel={(event) => event.preventDefault()}
      >
        <div className="loading-dialog-content" dir="rtl" role="status" aria-live="polite">
          <Loader
            className="loading-dialog-kokonut"
            size="sm"
            title=""
            subtitle=""
          />
          <h2 id="loading-dialog-title">
            {session.preloading ? "جارٍ تجهيز النموذج" : "جارٍ تجهيز جلسة التلاوة"}
          </h2>
          <p id="loading-dialog-description">
            {session.loadProgress?.stage === "model"
              ? "يتم تحميل نموذج التلاوة على جهازك."
              : session.loadProgress?.stage === "reference"
                ? "يتم تجهيز مرجع القرآن."
                : session.loadProgress?.stage === "warmup"
                  ? "يتم تهيئة المحرك للتلاوة."
                  : session.preloading
                    ? session.modelCached
                      ? "نهيئ النموذج المحفوظ للتأكد من جاهزيته."
                      : "نحمل النموذج ونجهزه للاستخدام."
                    : session.modelCached
                      ? "نعيد تهيئة النموذج المحفوظ والميكروفون."
                      : "نجهز النموذج والميكروفون؛ سيبدأ الاستماع تلقائيًا عند الاكتمال."}
          </p>
          <div
            className="loading-dialog-progress"
            role="progressbar"
            aria-label="تقدم تجهيز جلسة التلاوة"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={loadingProgressPercent ?? undefined}
          >
            <span
              className={loadingProgressPercent === null ? "is-indeterminate" : ""}
              style={
                loadingProgressPercent === null
                  ? undefined
                  : { width: `${Math.max(3, loadingProgressPercent)}%` }
              }
            />
          </div>
          <span className="loading-dialog-stage">
            {session.loadProgress
              ? `${session.loadProgress.stage === "model"
                ? "تحميل النموذج"
                : session.loadProgress.stage === "reference"
                  ? "تحميل مرجع القرآن"
                  : "تهيئة المحرك"}${loadingProgressPercent === null
                    ? ""
                    : ` · ${formatArabicDigits(loadingProgressPercent)}٪`
              }`
              : "يرجى الانتظار قليلًا"}
          </span>
        </div>
      </dialog>

      <dialog
        ref={guidedStepDialogRef}
        className="session-summary-dialog guided-step-dialog"
        aria-labelledby="guided-step-title"
        aria-describedby="guided-step-description"
        onCancel={(event) => {
          if (guidedPendingRepetition !== null) {
            event.preventDefault();
          } else {
            dismissGuidedStepDialog();
          }
        }}
      >
        <div className="summary-content" dir="rtl">
          {guidedPendingRepetition === null ? (
            <button
              type="button"
              className="summary-close"
              onClick={dismissGuidedStepDialog}
              aria-label="إغلاق إرشادات المرحلة"
            >
              ×
            </button>
          ) : null}
          <span className="summary-kicker">
            المقطع {formatArabicDigits(guidedChunkIndex + 1)} من{" "}
            {formatArabicDigits(guidedChunks.length)}
          </span>
          <h2 id="guided-step-title">
            {guidedPendingRepetition !== null
              ? `اكتمل التكرار ${formatArabicDigits(guidedPendingRepetition)} من ${formatArabicDigits(GUIDED_READ_REPETITIONS)}`
              : guidedStep === "study"
                ? guidedIntroSeen
                  ? "اقرأ المقطع بصوت مسموع"
                  : "مرحبًا بك في الحفظ الجديد"
                : guidedStep === "review"
                  ? "راجع مواضع الخطأ"
                  : guidedStep === "cumulative"
                    ? "حان وقت التسميع التراكمي"
                    : "استرجع المقطع من حفظك"}
          </h2>
          <p id="guided-step-description" className="guided-completion-description">
            {guidedPendingRepetition !== null
              ? session.mistakes.length > 0
                ? `اكتمل التكرار، ورُصدت ${formatArabicDigits(session.mistakes.length)} مواضع تحتاج مراجعة. يمكنك عرض الكلمات المعلّمة ثم المتابعة.`
                : guidedPendingRepetition < GUIDED_READ_REPETITIONS
                  ? "اكتمل التكرار. اضغط موافق للبدء بالتكرار التالي."
                  : "اكتملت القراءات الثلاث. اضغط موافق لبدء التسميع من الذاكرة."
              : guidedStep === "study"
                ? guidedIntroSeen
                  ? `اقرأ المقطع الظاهر حتى آخر كلمة. التكرارات المكتملة: ${formatArabicDigits(guidedReadRepetitions)} من ${formatArabicDigits(GUIDED_READ_REPETITIONS)}.`
                  : "اقرأ الآيات الظاهرة بصوتك ثلاث مرات. سيُحتسب كل تكرار تلقائيًا عند بلوغ آخر كلمة، ثم يُخفى النص لتسترجعه من ذاكرتك."
                : guidedStep === "review"
                  ? "الكلمات التي تحتاج إلى تصحيح مكشوفة في المصحف. راجعها، ثم أعد تسميع المقطع."
                  : guidedStep === "cumulative"
                    ? "ابدأ من أول مقطع حفظته، وأكمل حتى نهاية المقطع الجديد."
                    : "النص مخفي الآن. انطق الكلمات من حفظك، وستظهر الكلمات الصحيحة تدريجيًا."}
          </p>
          {mode === "guided" &&
            guidedStep === "study" &&
            guidedReadRepetitions === 0 &&
            guidedPendingRepetition === null ? (
            <div className="guided-setup-fields">
              <label className="field">
                <span>السورة</span>
                <select
                  value={surahNumber}
                  onChange={(event) => handleSurahChange(Number(event.target.value))}
                  disabled={!data || session.phase !== "idle"}
                >
                  {data?.surahs.map((surah) => (
                    <option key={surah.number} value={surah.number}>
                      {surah.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field-row">
                <label className="field">
                  <span>من الآية</span>
                  <input
                    type="number"
                    min={1}
                    max={maxAyah}
                    value={fromAyah}
                    onChange={(event) => handleFromAyahChange(Number(event.target.value))}
                    disabled={session.phase !== "idle"}
                  />
                </label>
                <label className="field">
                  <span>إلى الآية</span>
                  <input
                    type="number"
                    min={1}
                    max={maxAyah}
                    value={toAyah}
                    onChange={(event) => handleToAyahChange(Number(event.target.value))}
                    disabled={session.phase !== "idle"}
                  />
                </label>
              </div>
              <label className="field">
                <span>نموذج التلاوة</span>
                <select
                  value={tier}
                  onChange={(event) => setTier(event.target.value as TierName)}
                  disabled={session.phase !== "idle"}
                >
                  <option value="lite">خفيف — أسرع وأنسب للجوال</option>
                  <option value="full">كامل — أدق على الأجهزة القوية</option>
                </select>
              </label>
            </div>
          ) : null}
          {guidedNotice && guidedPendingRepetition === null ? (
            <p className="guided-completion-description">{guidedNotice}</p>
          ) : null}
          <div className="summary-actions">
            {guidedStep === "review" ? (
              <>
                <button
                  type="button"
                  className="summary-primary"
                  onClick={showGuidedMistakes}
                >
                  عرض الكلمات المعلّمة
                </button>
                <button
                  type="button"
                  className="guided-completion-secondary"
                  onClick={() => {
                    dismissGuidedStepDialog();
                    retryGuidedAttempt();
                  }}
                  disabled={session.phase !== "idle"}
                >
                  أعد المحاولة الآن
                </button>
              </>
            ) : (
              <>
                {guidedPendingRepetition !== null && session.mistakes.length > 0 ? (
                  <button
                    type="button"
                    className="guided-completion-secondary"
                    onClick={showGuidedMistakes}
                  >
                    عرض الكلمات المعلّمة
                  </button>
                ) : null}
                <button
                  type="button"
                  className="summary-primary"
                  onClick={continueGuidedStep}
                  disabled={session.phase !== "idle"}
                >
                  {guidedPendingRepetition !== null
                    ? "موافق، تابع"
                    : guidedStep === "study"
                      ? "ابدأ القراءة"
                      : guidedStep === "cumulative"
                        ? "ابدأ التسميع التراكمي"
                        : "ابدأ التسميع من الذاكرة"}
                </button>
              </>
            )}
          </div>
        </div>
      </dialog>

      <dialog
        ref={guidedCompletionDialogRef}
        className="session-summary-dialog"
        aria-labelledby="guided-completion-title"
        aria-describedby="guided-completion-description"
        onCancel={() => setGuidedCompletionVisible(false)}
      >
        <div className="summary-content" dir="rtl">
          <button
            type="button"
            className="summary-close"
            onClick={() => setGuidedCompletionVisible(false)}
            aria-label="إغلاق نافذة إكمال الحفظ"
          >
            ×
          </button>
          <span className="summary-kicker">اكتمل الحفظ الجديد</span>
          <h2 id="guided-completion-title">أحسنت، أتممت المقطع</h2>
          <p id="guided-completion-description" className="guided-completion-description">
            {currentSurah?.name ?? "السورة المحددة"}
            {selectedPassage
              ? ` · الآيات ${formatArabicDigits(selectedPassage.fromAyah)}–${formatArabicDigits(selectedPassage.toAyah)}`
              : ""}
            {" · "}
            المقطع {formatArabicDigits(guidedChunkIndex + 1)} من{" "}
            {formatArabicDigits(guidedChunks.length)}، نحو{" "}
            {formatArabicDigits(guidedChunk?.estimatedLines ?? 0)} أسطر.
          </p>
          <div className="summary-actions">
            <button type="button" className="summary-primary" onClick={reviewGuidedPassage}>
              مراجعة النص
            </button>
            <button
              type="button"
              className="guided-completion-secondary"
              onClick={resetGuidedFlow}
            >
              ابدأ من جديد
            </button>
          </div>
        </div>
      </dialog>

      <dialog
        ref={summaryDialogRef}
        className="session-summary-dialog"
        aria-labelledby="summary-title"
        onCancel={(event) => {
          event.preventDefault();
          closeSummaryAndReset();
        }}
      >
        <div className="summary-content" dir="rtl">
          <button
            type="button"
            className="summary-close"
            onClick={closeSummaryAndReset}
            aria-label="إغلاق الملخص"
          >
            ×
          </button>
          <button type="button" className="summary-kicker" onClick={closeSummaryAndReset}>
            انتهت الجلسة
          </button>
          <h2 id="summary-title">{mode === "tasmi" ? "ملخص التسميع" : "ملخص المراجعة"}</h2>
          <div className="summary-stats">
            <div><span>الآيات</span><strong>{formatArabicDigits(session.recitedCount)}</strong></div>
            <div><span>الدقة</span><strong>{session.accuracyPercent === null ? "—" : `${formatArabicDigits(session.accuracyPercent)}٪`}</strong></div>
            <div><span>المدة</span><strong>{formatDuration(session.elapsedMs)}</strong></div>
            <div><span>التلميحات</span><strong>{formatArabicDigits(session.hintsUsedCount)}</strong></div>
            {session.hintedWordsCount > 0 ? (
              <div><span>كلمات مكشوفة</span><strong>{formatArabicDigits(session.hintedWordsCount)}</strong></div>
            ) : null}
          </div>
          <div className="summary-breakdown">
            <span>أخطاء الحفظ <strong>{formatArabicDigits(session.mistakes.length)}</strong></span>
            {tajweedEnabledForMode ? (
              <span>
                تنبيهات التجويد <strong>{formatArabicDigits(session.tajweedConfirmedCount)}</strong>
              </span>
            ) : null}
          </div>
          <div className="summary-actions">
            {retryQueue.length > 0 ? (
              <button type="button" className="summary-primary" onClick={handleRetryNextPassage}>
                تسميع المقطع التالي من الأخطاء ({formatArabicDigits(retryQueue.length)})
              </button>
            ) : retryableMistakes.length > 0 ? (
              <button type="button" className="summary-primary" onClick={handleRetryAllErrors}>
                إعادة تسميع الأخطاء
              </button>
            ) : null}
            <a href={FEEDBACK_FORM_URL} target="_blank" rel="noreferrer" className="summary-feedback">
              شاركنا رأيك أو اقتراحك
            </a>
          </div>
          <p className="summary-note">
            التقييم مساعد للمراجعة، ولا يغني عن التلقي على يد معلّم متقن.
          </p>
        </div>
      </dialog>
    </div>
  );
}
