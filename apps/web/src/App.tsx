import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ControlPanel } from "./components/ControlPanel";
import { FirstRunDialog } from "./components/FirstRunDialog";
import { OfflineSetupDialog } from "./components/OfflineSetupDialog";
import { SessionHistoryPanel } from "./components/SessionHistoryPanel";
import { MistakesPanel } from "./components/MistakesPanel";
import { MushafPage } from "./components/MushafPage";
import { TajweedPanel } from "./components/TajweedPanel";
import { PwaInstallButton } from "./components/PwaInstallButton";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  LoaderIcon,
  MicIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  SunIcon,
} from "./components/Icons";
import { useQuranData } from "./hooks/useQuranData";
import {
  useTilawaSession,
  type DisplayMistake,
  type DisplayTajweedEvent,
  type Passage,
  type StartOptions,
  type SkipRecoveryAction,
  type TierName,
} from "./hooks/useTilawaSession";
import {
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
  appendSessionHistory,
  clearSessionHistory,
  readSessionHistory,
  type SessionActivity,
  type SessionHistoryDetail,
  type SessionHistoryEntry,
} from "./lib/sessionHistory";

type Mode = "memorization" | "tasmi" | "guided";
type TasmiSubMode = "free" | "specific";
type GuidedStep = "study" | "review" | "recall" | "cumulative" | "complete";
type GuidedInstructionStep = Exclude<GuidedStep, "complete">;
type GuidedAttemptKind = "study" | "recall" | "cumulative";
type GuidedReviewTarget = Exclude<GuidedAttemptKind, "study">;
type Theme = "light" | "dark";
type SidebarTab = "session" | "history";
interface AppPreferences {
  mode: Mode;
  tasmiSubMode: TasmiSubMode;
  specificRangeEnabled: boolean;
  surahNumber: number;
  fromAyah: number;
  toAyah: number;
  page: number;
  autoFollow: boolean;
  tier: TierName;
  theme: Theme;
  guidedCleanAttemptsRequired: number;
  tajweedEnabled: boolean;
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
const FIRST_RUN_STORAGE_KEY = "ratil.first-run-complete.v1";
const EMPTY_TAJWEED = new Map<string, DisplayTajweedEvent>();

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
    tasmiSubMode: "free",
    specificRangeEnabled: false,
    surahNumber: 1,
    fromAyah: 1,
    toAyah: 7,
    page: 1,
    autoFollow: false,
    tier: "lite",
    theme: "light",
    guidedCleanAttemptsRequired: 2,
    tajweedEnabled: false,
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
      tasmiSubMode:
        saved.tasmiSubMode === "free" || saved.tasmiSubMode === "specific"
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
      guidedCleanAttemptsRequired:
        typeof saved.guidedCleanAttemptsRequired === "number" &&
          [1, 2, 3].includes(saved.guidedCleanAttemptsRequired)
          ? saved.guidedCleanAttemptsRequired
          : defaults.guidedCleanAttemptsRequired,
      tajweedEnabled:
        typeof saved.tajweedEnabled === "boolean"
          ? saved.tajweedEnabled
          : defaults.tajweedEnabled,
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

function isPassageSkip(errorClass: string): boolean {
  return errorClass === "omitted_word" || errorClass === "skipped_passage";
}

export default function App() {
  const { data, index, error: dataError, loading: dataLoading } = useQuranData();
  const [initialPreferences] = useState(readAppPreferences);
  const [mode, setMode] = useState<Mode>(initialPreferences.mode);
  const [tasmiSubMode, setTasmiSubMode] = useState<TasmiSubMode>(initialPreferences.tasmiSubMode);
  const [specificRangeEnabled, setSpecificRangeEnabled] = useState(initialPreferences.specificRangeEnabled);
  const [surahNumber, setSurahNumber] = useState(initialPreferences.surahNumber);
  const [fromAyah, setFromAyah] = useState(initialPreferences.fromAyah);
  const [toAyah, setToAyah] = useState(initialPreferences.toAyah);
  const [page, setPage] = useState(initialPreferences.page);
  const [autoFollow, setAutoFollow] = useState(initialPreferences.autoFollow);
  const [tier, setTier] = useState<TierName>(initialPreferences.tier);
  const [theme, setTheme] = useState<Theme>(initialPreferences.theme);
  const [tajweedEnabled, setTajweedEnabled] = useState(initialPreferences.tajweedEnabled);
  const [tasmiReviewVisible, setTasmiReviewVisible] = useState(false);
  const [retryQueue, setRetryQueue] = useState<Passage[]>([]);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("session");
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
      "serviceWorker" in navigator &&
      navigator.serviceWorker.controller !== null,
  );
  const summaryDialogRef = useRef<HTMLDialogElement>(null);
  const guidedStepDialogRef = useRef<HTMLDialogElement>(null);
  const guidedCompletionDialogRef = useRef<HTMLDialogElement>(null);
  const loadingDialogRef = useRef<HTMLDialogElement>(null);
  const guidedShownStepsRef = useRef(new Set<GuidedInstructionStep>());
  const alertedSkipIdsRef = useRef(new Set<string>());
  const stageRef = useRef<HTMLElement>(null);
  const guidedAutoStopRef = useRef(false);
  const guidedAttemptProcessedRef = useRef(false);
  const guidedAttemptKindRef = useRef<GuidedAttemptKind>("recall");
  const historyStartDraftRef = useRef<HistoryStartDraft | null>(null);
  const guidedHistoryGroupRef = useRef<GuidedHistoryGroup | null>(null);

  const session = useTilawaSession(tier);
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

    const entry: SessionHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      completedAt: new Date().toISOString(),
      activity: draft.activity,
      surah: draft.passage?.surah ?? session.observedWord?.surah ?? null,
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
    stageRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  }, [session.phase]);

  useEffect(() => {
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
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        APP_PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          mode,
          tasmiSubMode,
          specificRangeEnabled,
          surahNumber,
          fromAyah,
          toAyah,
          page,
          autoFollow,
          tier,
          theme,
          guidedCleanAttemptsRequired,
          tajweedEnabled,
        } satisfies AppPreferences),
      );
    } catch (reason) {
      console.warn("تعذر حفظ تفضيلات الجلسة.", reason);
    }
  }, [
    autoFollow,
    fromAyah,
    guidedCleanAttemptsRequired,
    mode,
    page,
    specificRangeEnabled,
    surahNumber,
    tajweedEnabled,
    tasmiSubMode,
    theme,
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
  const selectedPassage = useMemo<Passage | null>(() => {
    if (!currentSurah || (mode === "tasmi" && tasmiSubMode === "free")) return null;
    if (mode === "tasmi" && !specificRangeEnabled) {
      return { surah: currentSurah.number, fromAyah: 1, toAyah: currentSurah.ayahs.length };
    }
    return {
      surah: currentSurah.number,
      fromAyah: Math.min(fromAyah, toAyah),
      toAyah: Math.max(fromAyah, toAyah),
    };
  }, [currentSurah, fromAyah, mode, specificRangeEnabled, tasmiSubMode, toAyah]);
  const specificPassageWordLocations = useMemo(
    () =>
      data && mode === "tasmi" && tasmiSubMode === "specific" && selectedPassage
        ? passageLocations(data, selectedPassage)
        : [],
    [data, mode, selectedPassage, tasmiSubMode],
  );
  const tajweedEnabledForMode =
    tajweedEnabled &&
    (mode === "memorization" ||
      (mode === "tasmi" && tasmiSubMode === "specific") ||
      mode === "guided");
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
  const selectionKey = `${mode}:${tasmiSubMode}:${specificRangeEnabled}:${surahNumber}:${fromAyah}:${toAyah}`;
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
    if (
      session.hasFinishedSession &&
      mode !== "guided" &&
      !hasSkippedMistake &&
      session.skipWarnings.length === 0 &&
      !skipWarning &&
      !firstRunOpen &&
      !dialog.open
    ) {
      dialog.showModal();
    }
    if (
      (!session.hasFinishedSession ||
        mode === "guided" ||
        hasSkippedMistake ||
        session.skipWarnings.length > 0 ||
        skipWarning ||
        firstRunOpen) &&
      dialog.open
    ) {
      dialog.close();
    }
  }, [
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
  const wordPage =
    index && followWord && followWordInPassage
      ? pageOfAyah(index, followWord.surah, followWord.ayah)
      : null;
  const finalAyahOnPage =
    wordPage === null ? undefined : index?.pageAyahs.get(wordPage)?.at(-1);
  const finishedPage =
    followWord &&
    finalAyahOnPage &&
    followWord.surah === finalAyahOnPage.surah.number &&
    followWord.ayah === finalAyahOnPage.ayah.number &&
    followWord.word >= finalAyahOnPage.ayah.words.length;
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

  function handleTasmiSubModeChange(nextMode: TasmiSubMode) {
    if (session.phase !== "idle") return;
    setTasmiSubMode(nextMode);
    setAutoFollow(false);
    if (nextMode === "specific" && index) {
      const nextPage = pageOfAyah(index, surahNumber, 1);
      if (nextPage) setPage(nextPage);
    }
  }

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
      tajweed: tajweedEnabled && options.mode !== "tasmi-free",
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
    if (mode === "memorization" && selectedPassage) {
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

  function goToPage(nextPage: number) {
    setPage(clampPage(nextPage));
    setAutoFollow(false);
  }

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
  const skipWarningSurah = skipWarning
    ? index?.surahByNumber.get(skipWarning.location.surah)
    : null;
  const skipWarningAyah = skipWarning
    ? skipWarningSurah?.ayahs.find((ayah) => ayah.number === skipWarning.location.ayah)
    : null;
  const skipWarningWord =
    skipWarning && skipWarningAyah
      ? skipWarningAyah.words[skipWarning.location.word - 1]
      : undefined;
  const skipWarningSourceSurah = skipWarning?.sourceLocation
    ? index?.surahByNumber.get(skipWarning.sourceLocation.surah)
    : null;
  const skipWarningSourceAyah = skipWarning?.sourceLocation
    ? skipWarningSourceSurah?.ayahs.find(
      (ayah) => ayah.number === skipWarning.sourceLocation?.ayah,
    )
    : null;
  const skipWarningSourceWord =
    skipWarning?.sourceLocation && skipWarningSourceAyah
      ? skipWarningSourceAyah.words[skipWarning.sourceLocation.word - 1]
      : undefined;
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
              : TRACKER_STATE_LABELS[session.positionState] ?? "جاهز";
  const audioDetected = session.audioLevel > -55;
  const busy =
    session.phase === "starting" ||
    session.phase === "stopping" ||
    session.phase === "pausing" ||
    session.phase === "resuming";
  return (
    <div className={`app-shell theme-${theme}`}>
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-mark"
            src={`${import.meta.env.BASE_URL}icons/icon.svg`}
            alt=""
            width={56}
            height={56}
          />
          <div className="brand-copy">
            <div className="brand-title">رَتِّيل</div>
            <div className="brand-subtitle">﴿وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا﴾</div>
          </div>
        </div>

        <div className="topbar-status">
          <span className={`tracker-chip phase-${session.phase}`}>
            <span className={`status-dot ${session.phase === "listening" ? "is-live" : ""}`} />
            {statusLabel}
          </span>
          <span className="info-chip">حفص</span>
          {offlineReady ? (
            <span className="offline-ready-badge" role="status" aria-live="polite">
              <span className="offline-ready-dot" />
              متاح دون إنترنت
            </span>
          ) : null}
          {session.modelInfo ? (
            <span className="info-chip is-model">
              {session.modelInfo.tier === "full" ? "Full" : "Lite"}
            </span>
          ) : null}
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
            aria-label={theme === "light" ? "تفعيل الوضع الليلي" : "تفعيل الوضع الورقي"}
            title={theme === "light" ? "الوضع الليلي" : "الوضع الورقي"}
          >
            {theme === "light" ? <MoonIcon size={17} /> : <SunIcon size={17} />}
          </button>
          <a
            className="feedback-link bug-report-link"
            href={FEEDBACK_FORM_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="الإبلاغ عن مشكلة"
          >
            <span className="report-wave" aria-hidden="true"><span /></span>
            الإبلاغ عن مشكلة
          </a>
        </div>
      </header>

      {dataError ? (
        <div className="global-error">
          <strong>تعذر تحميل بيانات المصحف.</strong>
          <span>{dataError}</span>
        </div>
      ) : null}
      <main className="workspace">
        <aside className="sidebar">
          <nav className="sidebar-tabs" role="tablist" aria-label="أقسام التطبيق">
            <button
              type="button"
              role="tab"
              id="session-tab"
              aria-selected={sidebarTab === "session"}
              aria-controls="session-tabpanel"
              className={sidebarTab === "session" ? "is-active" : ""}
              onClick={() => setSidebarTab("session")}
            >
              الجلسة
            </button>
            <button
              type="button"
              role="tab"
              id="history-tab"
              aria-selected={sidebarTab === "history"}
              aria-controls="history-tabpanel"
              className={sidebarTab === "history" ? "is-active" : ""}
              onClick={() => setSidebarTab("history")}
            >
              السجل
              {historyEntries.length > 0 ? (
                <span className="history-tab-count">{formatArabicDigits(historyEntries.length)}</span>
              ) : null}
            </button>
          </nav>
          {sidebarTab === "session" ? (
            <div className="sidebar-tab-content" id="session-tabpanel" role="tabpanel" aria-labelledby="session-tab">
              <ControlPanel
                data={data}
                mode={mode}
                onModeChange={handleModeChange}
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
                error={sessionErrorMessage}
                elapsedMs={session.elapsedMs}
                recitedCount={session.recitedCount}
                confirmedCount={session.confirmedCount}
                accuracyPercent={session.accuracyPercent}
                audioLevel={session.audioLevel}
                onStart={handleStart}
                onPause={() => void session.pause()}
                onResume={() => void session.resume()}
                onStop={() => void session.stop()}
                onPreload={handleModelPreload}
              />
              <MistakesPanel
                mistakes={session.mistakes}
                index={index}
                hintsUsedCount={session.hintsUsedCount}
                hintedWordsCount={session.hintedWordsCount}
              />
              {tajweedEnabledForMode ? (
                <TajweedPanel events={session.tajweedEvents} index={index} />
              ) : null}
            </div>
          ) : (
            <div className="sidebar-tab-content" id="history-tabpanel" role="tabpanel" aria-labelledby="history-tab">
              <SessionHistoryPanel
                entries={historyEntries}
                index={index}
                error={historyError}
                onClear={handleClearHistory}
              />
            </div>
          )}
        </aside>

        <section className="stage" ref={stageRef}>
          <div className="page-toolbar">
            <div className="page-nav">
              <button
                type="button"
                className="icon-button"
                onClick={() => goToPage(page - 1)}
                disabled={page <= 1}
                aria-label="الصفحة السابقة"
                title="الصفحة السابقة"
              >
                <ChevronLeftIcon size={20} />
              </button>

              <label className="page-input">
                <span>صفحة</span>
                <input
                  type="number"
                  min={1}
                  max={TOTAL_PAGES}
                  value={page}
                  onChange={(event) => goToPage(Number(event.target.value))}
                />
                <span className="page-total">/ {formatArabicDigits(TOTAL_PAGES)}</span>
              </label>

              <button
                type="button"
                className="icon-button"
                onClick={() => goToPage(page + 1)}
                disabled={page >= TOTAL_PAGES}
                aria-label="الصفحة التالية"
                title="الصفحة التالية"
              >
                <ChevronRightIcon size={20} />
              </button>
            </div>

            <div className="session-live-metrics" aria-live="polite">
              <span>
                الدقة <strong>{session.accuracyPercent === null ? "—" : `${formatArabicDigits(session.accuracyPercent)}٪`}</strong>
              </span>
              <span>
                الأخطاء <strong>{formatArabicDigits(session.confirmedCount)}</strong>
              </span>
            </div>

            <button
              type="button"
              className={`follow-toggle ${autoFollow ? "is-active" : ""}`}
              onClick={() => setAutoFollow((value) => !value)}
              aria-pressed={autoFollow}
            >
              <span className="follow-dot" />
              متابعة تلقائية للصفحة
            </button>
            {mode === "tasmi" && session.phase === "listening" ? (
              <button
                type="button"
                className="tasmi-hint-button"
                onClick={session.hintNextWord}
                disabled={!session.canHint}
                aria-label={
                  tasmiSubMode === "specific"
                    ? "كشف ثلاث كلمات تالية كتلميح"
                    : "كشف الكلمة التالية كتلميح"
                }
              >
                {tasmiSubMode === "specific" ? "كشف ٣ كلمات" : "كشف الكلمة التالية"}
              </button>
            ) : null}
            {mode === "tasmi" && session.hasFinishedSession ? (
              <button
                type="button"
                className="tasmi-review-button"
                onClick={() => setTasmiReviewVisible((visible) => !visible)}
                aria-pressed={tasmiReviewVisible}
              >
                {tasmiReviewVisible ? "إخفاء" : "إظهار النص للمراجعة"}
              </button>
            ) : null}
          </div>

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
                      : "يستمع الآن؛ أوقف عند الحاجة من لوحة التحكم."}
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}

          {mode === "tasmi" && tasmiSubMode === "free" && session.observedWord ? (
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

          {dataLoading ? (
            <div className="stage-loading">
              <LoaderIcon size={26} />
              <span>جارٍ تحميل بيانات المصحف...</span>
            </div>
          ) : (
            <MushafPage
              key={page}
              page={page}
              entries={displayedPageAyahs}
              observed={observedLoc}
              expected={expectedLoc}
              mistakes={session.mistakesByLocation}
              tajweed={tajweedEnabledForMode ? session.tajweedByLocation : EMPTY_TAJWEED}
              listening={session.phase === "listening"}
              tasmiSubMode={
                mode === "guided"
                  ? guidedTextMasked
                    ? "specific"
                    : null
                  : mode === "tasmi"
                    ? tasmiSubMode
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
              hintedWordLocations={session.hintedWordLocations}
              onRevealHintWord={session.revealHintWord}
              hintsEnabled={
                mode === "tasmi" &&
                (session.phase === "listening" || session.phase === "paused")
              }
              revealAll={tasmiReviewVisible}
            />
          )}

          <div className="stage-footer">
            <div className="stage-hint">
              <span className={`hint-pulse ${session.phase === "listening" ? "is-live" : ""}`} />
              {session.phase === "listening" ? (
                <span>
                  {session.expectedWord
                    ? `الموضع المتوقع: ${detectedSurah?.name ?? currentSurah?.name ?? ""} · الآية ${formatArabicDigits(session.expectedWord.ayah)} · الكلمة ${formatArabicDigits(session.expectedWord.word)} · ${audioDetected ? "نلتقط صوتك" : "الميكروفون جاهز؛ ابدأ القراءة بصوت واضح"}`
                    : session.observedWord
                      ? `آخر موضع: ${detectedSurah?.name ?? currentSurah?.name ?? ""} · الآية ${formatArabicDigits(session.observedWord.ayah)} · ${audioDetected ? "نلتقط صوتك" : "بانتظار صوتك"}`
                      : mode === "tasmi" && tasmiSubMode === "free"
                        ? `يستمع لتحديد موضع التلاوة؛ سيبقى النص مخفيًا حتى يثبته. ${audioDetected ? "نلتقط صوتك." : "الميكروفون جاهز؛ ابدأ القراءة بصوت واضح."}`
                        : audioDetected
                          ? "نلتقط صوتك؛ واصل تلاوة المقطع."
                          : "الميكروفون جاهز؛ ابدأ قراءة المقطع بصوت واضح."}
                </span>
              ) : (
                <span>
                  {mode === "guided"
                    ? guidedStep === "study"
                      ? "اقرأ المقطع بصوتك؛ يُحتسب كل تكرار تلقائيًا عند نهايته."
                      : guidedStep === "review"
                        ? "راجع الكلمات المكشوفة ثم أعد المحاولة."
                        : guidedStep === "cumulative"
                          ? "أعد من بداية المقطع المحفوظ."
                          : guidedStep === "complete"
                            ? "اكتمل الحفظ الجديد."
                            : "النص مخفي؛ استرجع المقطع حتى آخر كلمة."
                    : mode === "tasmi"
                      ? tasmiSubMode === "free"
                        ? "التسميع الحر يبدأ من أي موضع، بلا سورة محددة مسبقًا."
                        : "اقرأ المقطع من حفظك؛ الكلمات الصحيحة تظهر تدريجيًا."
                      : "اختر سورة وآيات للمراجعة، ثم ابدأ التلاوة."}
                </span>
              )}
            </div>
            <div className="legend" aria-label="دليل ألوان المصحف">
              <span className="legend-item">
                <span className="legend-swatch is-observed" /> متابعة
              </span>
              <span className="legend-item">
                <span className="legend-swatch is-expected" /> متوقع
              </span>
              <span className="legend-item">
                <span className="legend-swatch is-wrong" /> خطأ حفظ
              </span>
              {tajweedEnabledForMode ? (
                <span className="legend-item">
                  <span className="legend-swatch is-tajweed" /> تجويد (تجريبي)
                </span>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <span>
          محرك <a href="https://tilawa.dev" target="_blank" rel="noreferrer">Tilawa</a> — الكود MIT
          والأوزان CC BY 4.0.
        </span>
        <span>
          صُنع بواسطة{" "}
          <a href="https://abdelrhmanmuhamed978.github.io/" target="_blank" rel="noreferrer">
            Abdelrhman-Dev
          </a>
        </span>
      </footer>

      <div className="mobile-dock">
        <div className="dock-meta">
          <span className={`dock-dot ${session.phase === "listening" ? "is-live" : ""}`} />
          <span className="dock-status">{statusLabel}</span>
          <span className="dock-time">{formatDuration(session.elapsedMs)}</span>
        </div>
        <div className="dock-actions">
          <PwaInstallButton />
          <button
            type="button"
            className={`dock-button ${session.phase === "listening" ? "is-stop" : ""}`}
            disabled={
              busy ||
              (session.phase === "idle" && !data) ||
              (session.phase !== "idle" &&
                session.phase !== "listening" &&
                session.phase !== "paused")
            }
            onClick={
              session.phase === "listening"
                ? () => void session.pause()
                : session.phase === "paused"
                  ? () => void session.resume()
                  : handleStart
            }
          >
            {busy ? (
              <>
                <LoaderIcon size={16} />
                جارٍ التحضير
              </>
            ) : session.phase === "listening" ? (
              <>
                <PauseIcon size={15} />
                مؤقتًا
              </>
            ) : session.phase === "paused" ? (
              <>
                <PlayIcon size={15} />
                استئناف
              </>
            ) : (
              <>
                <MicIcon size={16} />
                {mode === "guided"
                  ? guidedStep === "study"
                    ? "ابدأ القراءة"
                    : guidedStep === "review"
                      ? "أعد المحاولة"
                      : guidedStep === "complete"
                        ? "ابدأ من جديد"
                        : "ابدأ الاسترجاع"
                  : mode === "tasmi"
                    ? "ابدأ التسميع"
                    : "ابدأ"}
              </>
            )}
          </button>
          {session.phase === "listening" || session.phase === "paused" ? (
            <button
              type="button"
              className="dock-stop-button"
              onClick={() => void session.stop()}
            >
              إنهاء
            </button>
          ) : null}
        </div>
      </div>

      <FirstRunDialog
        open={firstRunOpen}
        online={isOnline}
        tier={tier}
        onTierChange={setTier}
        modelCacheChecked={session.modelCacheChecked}
        modelCached={session.modelCached}
        preloading={session.preloading}
        loadProgress={session.loadProgress}
        error={sessionErrorMessage}
        onPreload={handleModelPreload}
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
          <LoaderIcon className="loading-dialog-spinner" size={34} />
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

      {skipWarning ? (
        <aside
          className="skip-recovery-card"
          dir="rtl"
          role="region"
          aria-labelledby="skip-warning-title"
          aria-describedby="skip-warning-description"
          style={{
            position: "fixed",
            top: "76px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 1200,
            width: "min(92vw, 560px)",
            maxHeight: "min(76vh, 640px)",
            overflowY: "auto",
            padding: "18px",
            borderRadius: "18px",
            border: "1px solid var(--border-color, rgba(100, 116, 139, 0.35))",
            background: "var(--panel-bg, var(--surface, #ffffff))",
            color: "var(--text-color, var(--text, #202124))",
            boxShadow: "0 18px 56px rgba(0, 0, 0, 0.22)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span aria-hidden="true" style={{ fontSize: "1.35rem" }}>⚠️</span>
            <div style={{ flex: 1 }}>
              <span className="summary-kicker">مساعد التلاوة</span>
              <h2 id="skip-warning-title" style={{ margin: "4px 0 0" }}>
                {skipWarning.state === "suspected"
                  ? "قد تكون تجاوزت آية"
                  : "تم رصد تجاوز في التلاوة"}
              </h2>
            </div>
            <button
              type="button"
              className="summary-secondary"
              onClick={() => setSkipWarning(null)}
              aria-label="إخفاء التنبيه دون تصحيح الخطأ"
              style={{ whiteSpace: "nowrap" }}
            >
              إخفاء
            </button>
          </div>

          <p id="skip-warning-description" className="guided-completion-description">
            سنواصل الاستماع دون إيقاف الجلسة. اختر طريقة الاستعادة، وسيتحقق النموذج من التلاوة تلقائيًا.
          </p>

          <div
            className="summary-note"
            style={{ display: "grid", gap: "10px", marginTop: "12px" }}
          >
            <div>
              <strong>الآية التي يُحتمل تجاوزها</strong>
              <p style={{ margin: "4px 0 0" }}>
                {skipWarningSurah?.name ?? `سورة ${formatArabicDigits(skipWarning.location.surah)}`}
                {" · "}الآية {formatArabicDigits(skipWarning.location.ayah)}
              </p>
              {skipWarningWord ? (
                <p style={{ margin: "3px 0 0" }}>الكلمة التالية المتوقعة: «{skipWarningWord}»</p>
              ) : null}
            </div>
            {skipWarning.sourceLocation ? (
              <div>
                <strong>الموضع الذي رصده النموذج بعد التجاوز</strong>
                <p style={{ margin: "4px 0 0" }}>
                  {skipWarningSourceSurah?.name ?? `سورة ${formatArabicDigits(skipWarning.sourceLocation.surah)}`}
                  {" · "}الآية {formatArabicDigits(skipWarning.sourceLocation.ayah)}
                  {" · "}الكلمة {formatArabicDigits(skipWarning.sourceLocation.word)}
                  {skipWarningSourceWord ? ` («${skipWarningSourceWord}»)` : ""}
                </p>
              </div>
            ) : null}
          </div>

          {activeSkipRecoveryChoice === "repeat" ? (
            <p className="guided-completion-description" style={{ marginTop: "12px" }}>
              نحن نستمع الآن. أعد الآية المحددة كاملة؛ عندما يتعرف النموذج عليها سيعتبر التجاوز مصححًا ويزيله من احتساب الأخطاء.
            </p>
          ) : activeSkipRecoveryChoice === "resume" ? (
            <p className="guided-completion-description" style={{ marginTop: "12px" }}>
              نحن نستمع الآن. ابدأ من الآية المرصودة مرة أخرى لمزامنة التتبع. ستستمر الجلسة، لكن الآية المتجاوزة ستظل مسجلة كموضع يحتاج إلى مراجعة.
            </p>
          ) : (
            <p className="guided-completion-description" style={{ marginTop: "12px" }}>
              يمكنك إعادة الآية الفائتة لتصحيحها، أو إعادة البدء من الموضع المرصود لمزامنة التتبع.
            </p>
          )}

          <div
            className="summary-actions"
            style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "14px" }}
          >
            <button
              type="button"
              className="summary-primary"
              onClick={() => {
                session.chooseSkipRecovery(skipWarning.id, "repeat");
                setSkipRecoveryChoice({ id: skipWarning.id, action: "repeat" });
              }}
            >
              {activeSkipRecoveryChoice === "repeat" ? "جارٍ انتظار إعادة الآية" : "إعادة الآية الفائتة"}
            </button>
            {skipWarning.sourceLocation ? (
              <button
                type="button"
                className="summary-secondary"
                onClick={() => {
                  session.chooseSkipRecovery(skipWarning.id, "resume");
                  setSkipRecoveryChoice({ id: skipWarning.id, action: "resume" });
                }}
              >
                {activeSkipRecoveryChoice === "resume" ? "جارٍ انتظار الاستئناف" : "الاستئناف من الموضع المرصود"}
              </button>
            ) : null}
          </div>
        </aside>
      ) : null}

      {session.skipRecoveryFeedback && !skipWarning ? (
        <aside
          className="skip-recovery-feedback"
          dir="rtl"
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            top: "76px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 1200,
            width: "min(92vw, 520px)",
            padding: "14px 18px",
            borderRadius: "16px",
            border: "1px solid var(--border-color, rgba(100, 116, 139, 0.35))",
            background: "var(--panel-bg, var(--surface, #ffffff))",
            color: "var(--text-color, var(--text, #202124))",
            boxShadow: "0 14px 42px rgba(0, 0, 0, 0.18)",
          }}
        >
          <strong>
            {session.skipRecoveryFeedback.outcome === "corrected"
              ? "أحسنت! تم تصحيح موضع التجاوز"
              : "تم استئناف التلاوة ومزامنة التتبع"}
          </strong>
          <p style={{ margin: "6px 0 0" }}>
            {session.skipRecoveryFeedback.outcome === "corrected"
              ? "تعرّف النموذج على إعادة الآية، وأُزيل هذا التجاوز من احتساب الأخطاء."
              : `استمر النموذج من الموضع المرصود. الآية ${formatArabicDigits(session.skipRecoveryFeedback.location.ayah)} ما زالت مسجلة ضمن المواضع التي تحتاج إلى مراجعة.`}
          </p>
          <button
            type="button"
            className="summary-secondary"
            onClick={session.dismissSkipRecoveryFeedback}
            style={{ marginTop: "8px" }}
          >
            حسنًا
          </button>
        </aside>
      ) : null}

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
