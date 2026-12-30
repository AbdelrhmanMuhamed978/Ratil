import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MicrophoneError,
  ModelBudgetError,
  ModelIntegrityError,
  SessionEndedError,
  TilawaLoadError,
  MODEL_REGISTRY,
  type CheckerEvent,
  type CheckerState,
  type EngineEvent,
  type ErrorClass,
  type PronunciationErrorClass,
  type TilawaSession,
  type TrackerState,
  type WordRef,
} from "@tilawa/core";
import {
  cacheStorage,
  prepareMicrophone,
  type LoadProgress,
  type Microphone,
  type PreparedMicrophone,
  type Tilawa,
  type TilawaModelInfo,
} from "@tilawa/core/web";
import { wordLocation } from "../lib/quran";
import { isHifzError } from "../lib/format";
import { isPronunciationClass } from "../lib/tajweed";
import { loadLocalEngine } from "../lib/tilawaLocal";
import { startLiveMicBridge, type LiveMicBridge } from "../lib/liveMic";

const SPECIFIC_HINT_WORDS = 3;
const INACTIVITY_TIMEOUT_MS = 20_000;

export type TierName = "lite" | "full";
export type SessionPhase =
  | "idle"
  | "starting"
  | "listening"
  | "pausing"
  | "paused"
  | "resuming"
  | "stopping";

export interface Passage {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface AutoSurahInfo {
  passage: Passage;
  wordLocations: string[];
  lastAyahWordCount: number;
}

export type AutoPhase = "discovering" | "locked";

export interface PendingSurahSwitch {
  surah: number;
  ayah: number;
  word: WordRef;
}

export interface UseTilawaSessionOptions {
  promptOnReadingSurahSwitch?: boolean;
}

export interface StartOptions {
  mode:
    | "memorization"
    | "reading-free"
    | "reading-auto"
    | "tasmi-free"
    | "tasmi-specific"
    | "tasmi-auto"
    | "guided-study"
    | "guided-recall";
  passage?: Passage;
  passageWordLocations?: string[];
  /** Builds the locked Surah passage (from detected ayah to end of surah) for reading-auto / tasmi-auto */
  resolveAutoSurah?: (surah: number, fromAyah: number) => AutoSurahInfo | null;
  /** Experimental Pronunciation Mode. Active whenever locked onto a passage. */
  tajweed?: boolean;
}

export interface DisplayMistake {
  id: string;
  state: CheckerState;
  errorClass: ErrorClass | "out_of_passage";
  location: WordRef;
  sourceLocation?: WordRef;
  timeMs: number;
  confidence: number;
  expected?: string;
  observed?: string;
  due?: boolean;
  message?: string;
}

export type SkipRecoveryAction = "repeat" | "resume";
export type SkipRecoveryOutcome = "corrected" | "resumed";

export interface SkipRecoveryFeedback {
  id: string;
  outcome: SkipRecoveryOutcome;
  location: WordRef;
  sourceLocation?: WordRef;
}

export interface DisplayTajweedEvent {
  id: string;
  state: CheckerState;
  errorClass: PronunciationErrorClass;
  location: WordRef;
  timeMs: number;
  confidence: number;
  expected?: string;
  observed?: string;
}

function describeError(error: unknown): string {
  if (error instanceof MicrophoneError) {
    if (error.reason === "denied") {
      return "تم رفض إذن الميكروفون. اسمح بالوصول إلى الميكروفون من إعدادات المتصفح ثم أعد المحاولة.";
    }
    if (error.reason === "insecure-context") {
      return "الميكروفون يحتاج إلى اتصال آمن: استخدم localhost أو HTTPS.";
    }
    return "لم نجد ميكروفونًا متاحًا. تحقق من توصيله ثم أعد المحاولة.";
  }
  if (error instanceof TilawaLoadError) {
    if (error.stage === "model") return "تعذر تحميل النموذج. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.";
    if (error.stage === "reference") return "تعذر تحميل مرجع القرآن. تحقق من الاتصال ثم أعد المحاولة.";
    return "تعذر تهيئة المحرك على هذا الجهاز.";
  }
  if (error instanceof ModelIntegrityError) {
    return "ملف النموذج تالف أو ناقص. أعد تحميل الصفحة لمحاولة التحميل مرة أخرى.";
  }
  if (error instanceof ModelBudgetError) {
    return "لا توجد مساحة كافية لتخزين النموذج على هذا الجهاز.";
  }
  if (error instanceof SessionEndedError) {
    return "انتهت الجلسة. ابدأ جلسة جديدة للمتابعة.";
  }
  if (error instanceof Error && error.name === "AbortError") {
    return "تم إلغاء التحميل.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "حدث خطأ غير متوقع. أعد المحاولة.";
}

function wordRefAt(locations: string[], index: number): WordRef | null {
  const location = locations[index];
  if (!location) return null;
  const [surah, ayah, word] = location.split(":").map(Number);
  if (![surah, ayah, word].every(Number.isInteger)) return null;
  return { surah, ayah, word };
}

function isWordAfter(candidate: WordRef, baseline: WordRef): boolean {
  if (candidate.surah !== baseline.surah) return candidate.surah > baseline.surah;
  if (candidate.ayah !== baseline.ayah) return candidate.ayah > baseline.ayah;
  return candidate.word > baseline.word;
}

export function useTilawaSession(
  tier: TierName,
  options?: UseTilawaSessionOptions,
) {
  const promptOnReadingSurahSwitch = options?.promptOnReadingSurahSwitch ?? true;
  const [phase, setPhase] = useState<SessionPhase>("idle");
  const [loadProgress, setLoadProgress] = useState<LoadProgress | null>(null);
  const [modelInfo, setModelInfo] = useState<TilawaModelInfo | null>(null);
  const [cachedModelTiers, setCachedModelTiers] = useState<Set<TierName>>(new Set());
  const [modelCacheChecked, setModelCacheChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineSetupRequired, setOfflineSetupRequired] = useState(false);
  const [positionState, setPositionState] = useState<TrackerState | "idle">("idle");
  const [observedWord, setObservedWord] = useState<WordRef | null>(null);
  const [expectedWord, setExpectedWord] = useState<WordRef | null>(null);
  const [checkers, setCheckers] = useState<Map<string, CheckerEvent>>(new Map());
  const [tajweedEvents, setTajweedEvents] = useState<Map<string, DisplayTajweedEvent>>(
    new Map(),
  );
  const [positionMistakes, setPositionMistakes] = useState<Map<string, DisplayMistake>>(new Map());
  const [skipRecoveryOutcomes, setSkipRecoveryOutcomes] = useState<Map<string, SkipRecoveryOutcome>>(new Map());
  const [skipRecoveryFeedback, setSkipRecoveryFeedback] = useState<SkipRecoveryFeedback | null>(null);
  const [recitedAyahs, setRecitedAyahs] = useState<Set<string>>(new Set());
  const [revealedWordLocations, setRevealedWordLocations] = useState<Set<string>>(new Set());
  const [furthestRecitedWord, setFurthestRecitedWord] = useState<WordRef | null>(null);
  const [hintedWordLocations, setHintedWordLocations] = useState<Set<string>>(new Set());
  const [observedWordLocations, setObservedWordLocations] = useState<Set<string>>(new Set());
  const [hintsUsedCount, setHintsUsedCount] = useState(0);
  const [hasFinishedSession, setHasFinishedSession] = useState(false);
  const [endedByInactivity, setEndedByInactivity] = useState(false);
  const [autoPhase, setAutoPhase] = useState<AutoPhase | null>(null);
  const [autoLockedSurah, setAutoLockedSurah] = useState<number | null>(null);
  const [pendingSurahSwitch, setPendingSurahSwitch] = useState<PendingSurahSwitch | null>(null);
  const [recitedSurahs, setRecitedSurahs] = useState<number[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [audioLevel, setAudioLevel] = useState(-100);
  const [preloading, setPreloading] = useState(false);

  const engineRef = useRef<Tilawa | null>(null);
  const engineTierRef = useRef<TierName | null>(null);
  const enginePromiseRef = useRef<Promise<Tilawa> | null>(null);
  const sessionRef = useRef<TilawaSession | null>(null);
  const micRef = useRef<Microphone | null>(null);
  const liveMicRef = useRef<LiveMicBridge | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const sessionModeRef = useRef<StartOptions["mode"]>("memorization");
  const tajweedEnabledRef = useRef(false);
  const resolveAutoSurahRef = useRef<StartOptions["resolveAutoSurah"]>(undefined);
  const autoPhaseRef = useRef<AutoPhase | null>(null);
  const autoLockedSurahRef = useRef<number | null>(null);
  const promptOnReadingSurahSwitchRef = useRef<boolean>(promptOnReadingSurahSwitch);
  promptOnReadingSurahSwitchRef.current = promptOnReadingSurahSwitch;
  const pendingSurahSwitchRef = useRef<PendingSurahSwitch | null>(null);
  const otherSurahCandidateRef = useRef<{
    surah: number;
    firstAyah: number;
    lastLoc: string;
    latestWord: WordRef;
    count: number;
  } | null>(null);
  const dismissedSwitchSurahRef = useRef<number | null>(null);
  const tasmiLockedSurahRef = useRef<number | null>(null);
  const lastAcceptedTasmiWordRef = useRef<WordRef | null>(null);
  const autoEndAyahRef = useRef<number>(0);
  const autoEndWordCountRef = useRef<number>(0);
  const autoDiscoveryRef = useRef<{
    surah: number;
    firstAyah: number;
    lastLoc: string;
    count: number;
  } | null>(null);
  const justCompletedSurahRef = useRef<{ surah: number; lastAyah: number } | null>(null);
  const autoEndTimerRef = useRef<number | null>(null);
  const autoSegmentIdRef = useRef<number>(0);
  const accumulatedElapsedMsRef = useRef<number>(0);
  const lastRecognizedAtRef = useRef<number>(0);
  const lastRecognizedLocRef = useRef<string | null>(null);
  const stopRef = useRef<(() => Promise<void>) | null>(null);
  const handleEventRef = useRef<((event: EngineEvent) => void) | null>(null);
  const passageWordLocationsRef = useRef<string[]>([]);
  const nextExpectedPassageIndexRef = useRef<number | null>(null);
  const ignoredWrongPositionRef = useRef<string | null>(null);
  // A skip can be recovered by replaying its missed ayah, or handled by
  // resuming from the position the model detected. These outcomes are
  // deliberately different so the accuracy score remains honest.
  const pendingSkippedPositionsRef = useRef(new Map<string, DisplayMistake>());
  const pendingSkippedCheckersRef = useRef(new Map<string, CheckerEvent>());
  const skipRecoveryActionsRef = useRef(new Map<string, SkipRecoveryAction>());
  const skipRecoveryOutcomesRef = useRef(new Map<string, SkipRecoveryOutcome>());
  const resolvedSkipAyahsRef = useRef(new Map<string, number>());
  const revealedWordLocationsRef = useRef(new Set<string>());
  const furthestRecitedWordRef = useRef<WordRef | null>(null);
  const hintedWordLocationsRef = useRef(new Set<string>());
  const observedWordLocationsRef = useRef(new Set<string>());
  const microphoneContextRef = useRef<AudioContext | null>(null);
  const microphoneStreamRef = useRef<Promise<MediaStream> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const storedKeys = await cacheStorage().keys();
        const cachedTiers = MODEL_REGISTRY.tiers
          .filter((modelTier) =>
            storedKeys.includes(
              `${modelTier.id}@${modelTier.version}/${modelTier.manifest.file}`,
            ),
          )
          .map((modelTier) => modelTier.tier);
        if (!cancelled) {
          setCachedModelTiers(new Set(cachedTiers));
        }
      } catch (reason) {
        if (!cancelled) {
          setError(`تعذر التحقق من النموذج المحفوظ: ${describeError(reason)}`);
        }
      } finally {
        if (!cancelled) setModelCacheChecked(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const reportOutOfPassage = useCallback(
    (word: WordRef, timeMs: number, confidence: number, expected?: WordRef | null) => {
      const expectedLocation = expected ? wordLocation(expected) : null;
      const errorWord =
        expected &&
          expectedLocation &&
          passageWordLocationsRef.current.includes(expectedLocation)
          ? expected
          : word;
      const location = wordLocation(errorWord);
      setPositionMistakes((previous) => {
        if (previous.has(location)) return previous;
        const next = new Map(previous);
        next.set(location, {
          id: `out-of-passage:${location}`,
          state: "confirmed",
          errorClass: "out_of_passage",
          location: errorWord,
          sourceLocation: word,
          timeMs,
          confidence,
          message: "خرجت التلاوة عن المقطع المحدد؛ احتُسب الموضع كخطأ في التسميع.",
        });
        return next;
      });
    },
    [],
  );

  const reportSkippedPosition = useCallback(
    (expected: WordRef, observed: WordRef, timeMs: number, confidence: number) => {
      const location = wordLocation(expected);
      const sourceLocation = wordLocation(observed);
      const ayahKey = `${expected.surah}:${expected.ayah}`;
      const id = `position-skip:${location}:${sourceLocation}`;
      if (pendingSkippedPositionsRef.current.has(id)) return;

      // A later skip in the same ayah is a new incident, not the old recovery.
      if (skipRecoveryOutcomesRef.current.has(ayahKey)) {
        const outcomes = new Map(skipRecoveryOutcomesRef.current);
        outcomes.delete(ayahKey);
        skipRecoveryOutcomesRef.current = outcomes;
        setSkipRecoveryOutcomes(outcomes);
      }

      const mistake: DisplayMistake = {
        id,
        state: "confirmed",
        errorClass: "skipped_passage",
        location: expected,
        sourceLocation: observed,
        timeMs,
        confidence,
        message: "قفز موضع التلاوة إلى الأمام؛ يمكنك إعادة الآية أو الاستئناف من موضع الرصد.",
      };
      pendingSkippedPositionsRef.current.set(id, mistake);

      setPositionMistakes((previous) => {
        const next = new Map(previous);
        next.set(id, mistake);
        return next;
      });
      setSkipRecoveryFeedback(null);
    },
    [],
  );

  const chooseSkipRecovery = useCallback(
    (id: string, action: SkipRecoveryAction) => {
      if (
        !pendingSkippedPositionsRef.current.has(id) &&
        !pendingSkippedCheckersRef.current.has(id)
      ) {
        return;
      }
      skipRecoveryActionsRef.current.set(id, action);
    },
    [],
  );

  const resolveSkipRecovery = useCallback(
    (word: WordRef, timeMs: number): boolean => {
      const matchedAyahs = new Map<
        string,
        { outcome: SkipRecoveryOutcome; location: WordRef; sourceLocation?: WordRef; id: string }
      >();
      const matchedCheckerIds = new Set<string>();

      for (const [id, mistake] of pendingSkippedPositionsRef.current) {
        if (timeMs <= mistake.timeMs) continue;

        const targetAyahReplay =
          word.surah === mistake.location.surah &&
          word.ayah === mistake.location.ayah;
        const detectedPositionReplay =
          Boolean(mistake.sourceLocation) &&
          word.surah === mistake.sourceLocation?.surah &&
          word.ayah === mistake.sourceLocation?.ayah &&
          word.word <= (mistake.sourceLocation?.word ?? Number.MAX_SAFE_INTEGER);
        const selectedAction = skipRecoveryActionsRef.current.get(id);

        let outcome: SkipRecoveryOutcome | null = null;
        if (targetAyahReplay && selectedAction !== "resume") {
          outcome = "corrected";
        } else if (detectedPositionReplay && selectedAction !== "repeat") {
          outcome = "resumed";
        }
        if (!outcome) continue;

        const ayahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
        matchedAyahs.set(ayahKey, {
          outcome,
          location: mistake.location,
          sourceLocation: mistake.sourceLocation,
          id,
        });
        pendingSkippedPositionsRef.current.delete(id);
        skipRecoveryActionsRef.current.delete(id);
      }

      // SDK checker warnings do not always include the detected continuation
      // position, so they can be automatically resolved by replaying the target ayah.
      for (const [id, event] of pendingSkippedCheckersRef.current) {
        if (timeMs <= event.timeMs) continue;
        const targetAyahReplay =
          word.surah === event.location.surah &&
          word.ayah === event.location.ayah;
        const selectedAction = skipRecoveryActionsRef.current.get(id);
        if (!targetAyahReplay || selectedAction === "resume") continue;

        const ayahKey = `${event.location.surah}:${event.location.ayah}`;
        if (!matchedAyahs.has(ayahKey)) {
          matchedAyahs.set(ayahKey, {
            outcome: "corrected",
            location: event.location,
            id,
          });
        }
        matchedCheckerIds.add(id);
        pendingSkippedCheckersRef.current.delete(id);
        skipRecoveryActionsRef.current.delete(id);
      }

      if (matchedAyahs.size === 0) return false;

      // A position-based resume also handles an SDK warning for the same missed ayah,
      // but it does not erase that omission from the score.
      for (const [id, event] of pendingSkippedCheckersRef.current) {
        const ayahKey = `${event.location.surah}:${event.location.ayah}`;
        if (!matchedAyahs.has(ayahKey) || timeMs <= event.timeMs) continue;
        const matched = matchedAyahs.get(ayahKey)!;
        if (matched.outcome === "corrected") matchedCheckerIds.add(id);
        pendingSkippedCheckersRef.current.delete(id);
        skipRecoveryActionsRef.current.delete(id);
      }

      const outcomes = new Map(skipRecoveryOutcomesRef.current);
      for (const [ayahKey, match] of matchedAyahs) {
        outcomes.set(ayahKey, match.outcome);
        if (match.outcome === "corrected") {
          resolvedSkipAyahsRef.current.set(ayahKey, timeMs);
        }
      }
      skipRecoveryOutcomesRef.current = outcomes;
      setSkipRecoveryOutcomes(outcomes);

      // Corrected ayahs are removed from active errors. Resumed ayahs remain
      // confirmed mistakes, but their repeated warning is suppressed.
      setPositionMistakes((previous) => {
        let next: Map<string, DisplayMistake> | null = null;
        for (const [id, mistake] of previous) {
          if (
            (mistake.errorClass !== "omitted_word" && mistake.errorClass !== "skipped_passage") ||
            outcomes.get(`${mistake.location.surah}:${mistake.location.ayah}`) !== "corrected" ||
            mistake.state === "resolved"
          ) {
            continue;
          }
          next ??= new Map(previous);
          next.set(id, {
            ...mistake,
            state: "resolved",
            message: "تم تصحيح موضع التجاوز بإعادة تلاوة الآية.",
          });
        }
        return next ?? previous;
      });

      if (matchedCheckerIds.size > 0) {
        setCheckers((previous) => {
          let next: Map<string, CheckerEvent> | null = null;
          for (const [id, event] of previous) {
            if (
              !matchedCheckerIds.has(id) &&
              outcomes.get(`${event.location.surah}:${event.location.ayah}`) !== "corrected"
            ) {
              continue;
            }
            if (
              event.errorClass !== "omitted_word" &&
              event.errorClass !== "skipped_passage"
            ) {
              continue;
            }
            if (event.state === "resolved") continue;
            next ??= new Map(previous);
            next.set(id, { ...event, state: "resolved" });
          }
          return next ?? previous;
        });
      }

      const firstMatch = matchedAyahs.values().next().value;
      if (firstMatch) {
        setSkipRecoveryFeedback({
          id: firstMatch.id,
          outcome: firstMatch.outcome,
          location: firstMatch.location,
          sourceLocation: firstMatch.sourceLocation,
        });
      }
      return true;
    },
    [],
  );

  const dismissSkipRecoveryFeedback = useCallback(() => {
    setSkipRecoveryFeedback(null);
  }, []);

  const resolveWrongPositionAyah = useCallback((word: WordRef) => {
    setPositionMistakes((previous) => {
      let next: Map<string, DisplayMistake> | null = null;
      for (const [id, mistake] of previous) {
        if (
          mistake.errorClass !== "wrong_word" ||
          mistake.state !== "confirmed" ||
          mistake.location.surah !== word.surah ||
          mistake.location.ayah !== word.ayah
        ) {
          continue;
        }
        next ??= new Map(previous);
        next.set(id, { ...mistake, state: "resolved" });
      }
      return next ?? previous;
    });
  }, []);

  const reportWrongPosition = useCallback(
    (expected: WordRef, observed: WordRef, timeMs: number, confidence: number) => {
      const location = wordLocation(expected);
      const id = `wrong-position:${location}:${wordLocation(observed)}`;
      setPositionMistakes((previous) => {
        if (previous.get(id)?.state === "confirmed") return previous;
        const next = new Map(previous);
        next.set(id, {
          id,
          state: "confirmed",
          errorClass: "wrong_word",
          location: expected,
          sourceLocation: observed,
          timeMs,
          confidence,
          message: "طابق موضع التلاوة كلمةً مشابهة في آية أخرى؛ راجع الموضع المعلّم.",
        });
        return next;
      });
    },
    [],
  );

  const addRevealedLocations = useCallback((locations: Iterable<string>) => {
    const next = new Set(revealedWordLocationsRef.current);
    for (const location of locations) next.add(location);
    revealedWordLocationsRef.current = next;
    setRevealedWordLocations(next);
  }, []);

  const addObservedLocation = useCallback((location: string) => {
    const next = new Set(observedWordLocationsRef.current);
    next.add(location);
    observedWordLocationsRef.current = next;
    setObservedWordLocations(next);
  }, []);

  const advanceFurthestRecitedWord = useCallback((word: WordRef) => {
    if (!sessionModeRef.current.startsWith("tasmi-")) return;
    const current = furthestRecitedWordRef.current;
    if (!current || isWordAfter(word, current)) {
      furthestRecitedWordRef.current = word;
      setFurthestRecitedWord(word);
    }
  }, []);

  const revealForRecitation = useCallback(
    (word: WordRef) => {
      const location = wordLocation(word);
      if (
        sessionModeRef.current === "tasmi-specific" ||
        sessionModeRef.current === "guided-recall"
      ) {
        const index = passageWordLocationsRef.current.indexOf(location);
        if (index >= 0) addRevealedLocations(passageWordLocationsRef.current.slice(0, index + 1));
      } else if (
        sessionModeRef.current === "tasmi-free" ||
        sessionModeRef.current === "tasmi-auto"
      ) {
        addRevealedLocations([location]);
      }
    },
    [addRevealedLocations],
  );

  const drainSegmentMistakes = useCallback((closingSession: TilawaSession, segmentId: number) => {
    const allFinalMistakes = closingSession.mistakes();
    const finalMistakes = allFinalMistakes.filter((mistake) =>
      isHifzError(mistake.errorClass),
    );
    const finalTajweed = allFinalMistakes.filter((mistake) =>
      isPronunciationClass(mistake.errorClass),
    );
    const idPrefix = segmentId > 0 ? `s${segmentId}:` : "";
    const timeOffset = accumulatedElapsedMsRef.current;

    if (
      sessionModeRef.current.startsWith("tasmi-") ||
      sessionModeRef.current === "guided-recall"
    ) {
      for (const mistake of finalMistakes) {
        if (mistake.state !== "confirmed" && mistake.state !== "resolved") continue;
        const location = wordLocation(mistake.location);
        const inPassage =
          sessionModeRef.current === "tasmi-free" ||
          sessionModeRef.current === "tasmi-auto" ||
          passageWordLocationsRef.current.includes(location);
        if (inPassage && !revealedWordLocationsRef.current.has(location)) {
          addRevealedLocations([location]);
        }
      }
    }

    if (tajweedEnabledRef.current && finalTajweed.length > 0) {
      setTajweedEvents((previous) => {
        const next = new Map(previous);
        for (const event of finalTajweed) {
          if (!isPronunciationClass(event.errorClass)) continue;
          if (event.state === "suspected") continue;
          const location = wordLocation(event.location);
          if (
            passageWordLocationsRef.current.length > 0 &&
            !passageWordLocationsRef.current.includes(location)
          ) {
            continue;
          }
          next.set(`${idPrefix}${event.id}`, {
            id: `${idPrefix}${event.id}`,
            state: event.state,
            errorClass: event.errorClass,
            location: event.location,
            timeMs: event.timeMs + timeOffset,
            confidence: event.confidence,
            expected: event.expected,
            observed: event.observed,
          });
        }
        return next;
      });
    }

    if (finalMistakes.length > 0) {
      setCheckers((previous) => {
        const next = new Map(previous);
        for (const mistake of finalMistakes) {
          const skipAyahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
          const resolvedSkipTime =
            mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage"
              ? resolvedSkipAyahsRef.current.get(skipAyahKey)
              : undefined;
          const storedMistake =
            resolvedSkipTime !== undefined && mistake.timeMs + timeOffset <= resolvedSkipTime
              ? { ...mistake, id: `${idPrefix}${mistake.id}`, timeMs: mistake.timeMs + timeOffset, state: "resolved" as const }
              : { ...mistake, id: `${idPrefix}${mistake.id}`, timeMs: mistake.timeMs + timeOffset };
          next.set(storedMistake.id, storedMistake);
        }
        return next;
      });
    }
  }, [addRevealedLocations]);

  const swapActiveSession = useCallback(
    (nextSession: TilawaSession, drainOldMistakes: boolean) => {
      const oldSession = sessionRef.current;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;

      if (oldSession) {
        if (drainOldMistakes) {
          drainSegmentMistakes(oldSession, autoSegmentIdRef.current);
        }
        accumulatedElapsedMsRef.current += oldSession.now();
        oldSession.dispose();
      }

      autoSegmentIdRef.current += 1;
      sessionRef.current = nextSession;
      unsubscribeRef.current = nextSession.subscribe((ev) => handleEventRef.current?.(ev));
    },
    [drainSegmentMistakes],
  );

  const unlockAutoSurah = useCallback(
    (completedSurah?: number, completedLastAyah?: number) => {
      const mode = sessionModeRef.current;
      if (mode !== "reading-auto" && mode !== "tasmi-auto") return;
      const engine = engineRef.current;
      if (!engine || !sessionRef.current) return;

      if (autoEndTimerRef.current !== null) {
        window.clearTimeout(autoEndTimerRef.current);
        autoEndTimerRef.current = null;
      }

      justCompletedSurahRef.current =
        completedSurah !== undefined && completedLastAyah !== undefined
          ? { surah: completedSurah, lastAyah: completedLastAyah }
          : null;
      autoDiscoveryRef.current = null;
      otherSurahCandidateRef.current = null;
      dismissedSwitchSurahRef.current = null;
      pendingSurahSwitchRef.current = null;
      setPendingSurahSwitch(null);
      autoPhaseRef.current = "discovering";
      autoLockedSurahRef.current = null;
      tasmiLockedSurahRef.current = null;
      lastAcceptedTasmiWordRef.current = null;
      autoEndAyahRef.current = 0;
      autoEndWordCountRef.current = 0;
      passageWordLocationsRef.current = [];
      nextExpectedPassageIndexRef.current = null;
      ignoredWrongPositionRef.current = null;
      setAutoPhase("discovering");
      setAutoLockedSurah(null);
      setExpectedWord(null);
      lastRecognizedAtRef.current = Date.now();
      lastRecognizedLocRef.current = null;

      const freeSession = engine.startFreeRecitation({
        countSelfCorrections: mode === "tasmi-auto",
      });
      swapActiveSession(freeSession, true);
    },
    [swapActiveSession],
  );

  const lockAutoSurah = useCallback(
    (surah: number, fromAyah: number, currentWord: WordRef) => {
      const mode = sessionModeRef.current;
      if (mode !== "reading-auto" && mode !== "tasmi-auto") return;
      const engine = engineRef.current;
      const info = resolveAutoSurahRef.current?.(surah, fromAyah);
      if (!engine || !info) return;

      // In Tasmi Auto, jumping backward to an earlier Surah or earlier ayah
      // re-hides upcoming words from memory so only words up to the current
      // spoken word are revealed.
      if (
        mode === "tasmi-auto" &&
        furthestRecitedWordRef.current &&
        isWordAfter(furthestRecitedWordRef.current, currentWord)
      ) {
        furthestRecitedWordRef.current = currentWord;
        setFurthestRecitedWord(currentWord);
        const filtered = new Set<string>();
        for (const loc of revealedWordLocationsRef.current) {
          const [s, a, w] = loc.split(":").map(Number);
          if (
            s !== surah ||
            a < currentWord.ayah ||
            (a === currentWord.ayah && w <= currentWord.word)
          ) {
            filtered.add(loc);
          }
        }
        filtered.add(wordLocation(currentWord));
        revealedWordLocationsRef.current = filtered;
        setRevealedWordLocations(filtered);
      }

      const wasLocked = autoPhaseRef.current === "locked";
      const memSession = engine.startMemorization(info.passage, {
        confirm: { after: "next-word" },
        countSelfCorrections: mode === "tasmi-auto",
        pronunciation: tajweedEnabledRef.current ? true : undefined,
      });

      justCompletedSurahRef.current = null;
      autoDiscoveryRef.current = null;
      otherSurahCandidateRef.current = null;
      dismissedSwitchSurahRef.current = null;
      pendingSurahSwitchRef.current = null;
      setPendingSurahSwitch(null);
      autoPhaseRef.current = "locked";
      autoLockedSurahRef.current = surah;
      if (mode === "tasmi-auto") {
        tasmiLockedSurahRef.current = surah;
        lastAcceptedTasmiWordRef.current = currentWord;
      }
      autoEndAyahRef.current = info.passage.toAyah;
      autoEndWordCountRef.current = info.lastAyahWordCount;
      passageWordLocationsRef.current = info.wordLocations;
      const currentIdx = info.wordLocations.indexOf(wordLocation(currentWord));
      nextExpectedPassageIndexRef.current = currentIdx >= 0 ? currentIdx + 1 : 0;
      ignoredWrongPositionRef.current = null;
      setAutoPhase("locked");
      setAutoLockedSurah(surah);
      setRecitedSurahs((previous) =>
        previous.includes(surah) ? previous : [...previous, surah],
      );

      swapActiveSession(memSession, wasLocked);
    },
    [swapActiveSession],
  );

  const confirmSurahSwitch = useCallback(() => {
    const pending = pendingSurahSwitchRef.current;
    if (!pending) return;
    if (sessionModeRef.current !== "reading-auto") return;

    if (autoEndTimerRef.current !== null) {
      window.clearTimeout(autoEndTimerRef.current);
      autoEndTimerRef.current = null;
    }

    const loc = wordLocation(pending.word);
    lastRecognizedAtRef.current = Date.now();
    lastRecognizedLocRef.current = loc;
    setObservedWord(pending.word);
    setExpectedWord(null);
    addObservedLocation(loc);
    setRecitedAyahs((previous) => {
      const key = `${pending.word.surah}:${pending.word.ayah}`;
      if (previous.has(key)) return previous;
      const next = new Set(previous);
      next.add(key);
      return next;
    });
    lockAutoSurah(pending.surah, pending.ayah, pending.word);
  }, [addObservedLocation, lockAutoSurah]);

  const dismissSurahSwitch = useCallback(() => {
    const pending = pendingSurahSwitchRef.current;
    if (!pending) return;
    dismissedSwitchSurahRef.current = pending.surah;
    otherSurahCandidateRef.current = null;
    pendingSurahSwitchRef.current = null;
    setPendingSurahSwitch(null);
  }, []);

  useEffect(() => {
    if (!promptOnReadingSurahSwitch && pendingSurahSwitchRef.current !== null) {
      pendingSurahSwitchRef.current = null;
      otherSurahCandidateRef.current = null;
      dismissedSwitchSurahRef.current = null;
      setPendingSurahSwitch(null);
    }
  }, [promptOnReadingSurahSwitch]);

  const handleEvent = useCallback((event: EngineEvent) => {
    const isAutoMode =
      sessionModeRef.current === "reading-auto" || sessionModeRef.current === "tasmi-auto";
    const isAutoLocked = isAutoMode && autoPhaseRef.current === "locked";
    const timeOffset = accumulatedElapsedMsRef.current;
    const idPrefix = autoSegmentIdRef.current > 0 ? `s${autoSegmentIdRef.current}:` : "";

    if (event.type === "position") {
      setPositionState(event.state);
      if (event.state === "locked") {
        if (event.observed[0]) {
          const word = event.observed[0].word;
          const location = wordLocation(word);

          // Ignore lingering tail audio frames from the Surah we just finished
          if (
            isAutoMode &&
            autoPhaseRef.current === "discovering" &&
            justCompletedSurahRef.current &&
            word.surah === justCompletedSurahRef.current.surah &&
            word.ayah >= justCompletedSurahRef.current.lastAyah
          ) {
            return;
          }

          // While locked onto a Surah during Tasmi, ignore detections from any
          // other Surah until the current Surah finishes or the session ends.
          if (
            tasmiLockedSurahRef.current !== null &&
            word.surah !== tasmiLockedSurahRef.current
          ) {
            return;
          }

          // While locked onto a Surah in Reading Auto mode:
          // - If mid-Surah switch prompt is disabled, stay strictly voice-locked
          //   on the current Surah until it finishes or the session ends.
          // - If enabled, require 2 distinct words in another Surah before showing
          //   a top confirmation banner, keeping the current page/highlight intact.
          if (
            sessionModeRef.current === "reading-auto" &&
            isAutoLocked &&
            autoLockedSurahRef.current !== null
          ) {
            if (word.surah !== autoLockedSurahRef.current) {
              if (!promptOnReadingSurahSwitchRef.current) {
                return;
              }
              lastRecognizedAtRef.current = Date.now();
              if (dismissedSwitchSurahRef.current === word.surah) {
                return;
              }
              if (
                dismissedSwitchSurahRef.current !== null &&
                word.surah !== dismissedSwitchSurahRef.current
              ) {
                dismissedSwitchSurahRef.current = null;
              }
              const candidate = otherSurahCandidateRef.current;
              if (candidate && candidate.surah === word.surah) {
                if (candidate.lastLoc !== location) {
                  candidate.lastLoc = location;
                  candidate.latestWord = word;
                  candidate.count += 1;
                }
                if (candidate.count >= 2) {
                  const nextPending: PendingSurahSwitch = {
                    surah: word.surah,
                    ayah: candidate.firstAyah,
                    word,
                  };
                  pendingSurahSwitchRef.current = nextPending;
                  setPendingSurahSwitch((prev) =>
                    prev &&
                      prev.surah === nextPending.surah &&
                      prev.ayah === nextPending.ayah &&
                      prev.word.ayah === nextPending.word.ayah &&
                      prev.word.word === nextPending.word.word
                      ? prev
                      : nextPending,
                  );
                }
              } else {
                otherSurahCandidateRef.current = {
                  surah: word.surah,
                  firstAyah: word.ayah,
                  lastLoc: location,
                  latestWord: word,
                  count: 1,
                };
              }
              return;
            }

            // Reciter is on (or returned to) the current locked Surah: clear any
            // pending switch prompt or dismissal for another Surah.
            if (otherSurahCandidateRef.current !== null) {
              otherSurahCandidateRef.current = null;
            }
            if (dismissedSwitchSurahRef.current !== null) {
              dismissedSwitchSurahRef.current = null;
            }
            if (pendingSurahSwitchRef.current !== null) {
              pendingSurahSwitchRef.current = null;
              setPendingSurahSwitch(null);
            }
          }

          const isTasmi = sessionModeRef.current.startsWith("tasmi-");
          const enforcePassageCursor =
            sessionModeRef.current === "tasmi-specific" ||
            (sessionModeRef.current === "tasmi-auto" && isAutoLocked);
          const nextExpectedIndex = nextExpectedPassageIndexRef.current;
          const passageExpected =
            nextExpectedIndex === null
              ? null
              : wordRefAt(passageWordLocationsRef.current, nextExpectedIndex);
          const tasmiAnchor =
            isTasmi && (!isAutoMode || isAutoLocked)
              ? lastAcceptedTasmiWordRef.current ??
                (enforcePassageCursor ? passageExpected : null)
              : null;

          // During Tasmi, silently ignore forward jumps beyond the immediate
          // next ayah (N+2 and further), and early jumps into N+1 while still
          // far from the end of ayah N.
          if (tasmiAnchor && word.surah === tasmiAnchor.surah) {
            if (word.ayah > tasmiAnchor.ayah + 1) {
              return;
            }
            const candidateIndex = passageWordLocationsRef.current.indexOf(location);
            if (
              enforcePassageCursor &&
              passageExpected &&
              word.ayah === tasmiAnchor.ayah + 1 &&
              passageExpected.ayah === tasmiAnchor.ayah &&
              nextExpectedIndex !== null &&
              candidateIndex >= 0 &&
              candidateIndex - nextExpectedIndex >= 3
            ) {
              return;
            }
          }

          if (location !== lastRecognizedLocRef.current) {
            lastRecognizedLocRef.current = location;
            lastRecognizedAtRef.current = Date.now();
          }

          const observedIndex = passageWordLocationsRef.current.indexOf(location);
          const replayedSkippedPosition = resolveSkipRecovery(word, event.timeMs + timeOffset);
          if (replayedSkippedPosition && observedIndex >= 0) {
            // Re-anchor the passage cursor at either accepted restart point.
            nextExpectedPassageIndexRef.current = observedIndex;
            ignoredWrongPositionRef.current = null;
          }
          if (ignoredWrongPositionRef.current) {
            if (ignoredWrongPositionRef.current === location) {
              const nextExpectedIndex = nextExpectedPassageIndexRef.current;
              setExpectedWord(
                nextExpectedIndex === null
                  ? null
                  : wordRefAt(passageWordLocationsRef.current, nextExpectedIndex),
              );
              return;
            }
            ignoredWrongPositionRef.current = null;
          }
          setExpectedWord(replayedSkippedPosition ? word : event.expected);
          const outsideSpecificPassage =
            (sessionModeRef.current === "tasmi-specific" ||
              sessionModeRef.current === "guided-study" ||
              sessionModeRef.current === "guided-recall") &&
            !passageWordLocationsRef.current.includes(location);
          const expectedIndex = event.expected
            ? passageWordLocationsRef.current.indexOf(wordLocation(event.expected))
            : -1;
          if (outsideSpecificPassage) {
            reportOutOfPassage(
              word,
              event.timeMs + timeOffset,
              event.observed[0].confidence,
              event.expected,
            );
            if (
              sessionModeRef.current === "guided-recall" &&
              event.expected &&
              passageWordLocationsRef.current.includes(wordLocation(event.expected))
            ) {
              addRevealedLocations([wordLocation(event.expected)]);
            }
            return;
          }

          // A locked SDK candidate can appear as both expected and observed; keep our own passage cursor.
          if (
            enforcePassageCursor &&
            passageExpected &&
            word.surah === passageExpected.surah &&
            word.ayah < passageExpected.ayah &&
            nextExpectedIndex !== null &&
            observedIndex >= 0 &&
            Math.abs(observedIndex - nextExpectedIndex) >= 3
          ) {
            ignoredWrongPositionRef.current = location;
            setExpectedWord(passageExpected);
            addRevealedLocations([wordLocation(passageExpected)]);
            reportWrongPosition(
              passageExpected,
              word,
              event.timeMs + timeOffset,
              event.observed[0].confidence,
            );
            return;
          }

          if (
            enforcePassageCursor &&
            nextExpectedIndex !== null &&
            observedIndex === nextExpectedIndex
          ) {
            resolveWrongPositionAyah(word);
          }

          setObservedWord((previous) =>
            previous &&
              previous.surah === word.surah &&
              previous.ayah === word.ayah &&
              previous.word === word.word
              ? previous
              : word,
          );
          const skippedExpected = enforcePassageCursor ? passageExpected : event.expected;
          const skippedExpectedIndex = enforcePassageCursor ? nextExpectedIndex : expectedIndex;
          if (
            skippedExpected &&
            skippedExpectedIndex !== null &&
            skippedExpectedIndex >= 0 &&
            observedIndex - skippedExpectedIndex >= 3
          ) {
            reportSkippedPosition(
              skippedExpected,
              word,
              event.timeMs + timeOffset,
              event.observed[0].confidence,
            );
          }

          const guidedRecallCorrect =
            sessionModeRef.current !== "guided-recall" ||
            replayedSkippedPosition ||
            (event.expected && wordLocation(event.expected) === location);
          if (guidedRecallCorrect) {
            if (isTasmi) {
              lastAcceptedTasmiWordRef.current = word;
            }
            if (observedIndex >= 0) {
              nextExpectedPassageIndexRef.current = observedIndex + 1;
            }
            addObservedLocation(location);
            advanceFurthestRecitedWord(word);
            if (!revealedWordLocationsRef.current.has(location)) {
              const revealWord =
                sessionModeRef.current === "guided-recall" ? event.expected : word;
              if (revealWord) revealForRecitation(revealWord);
            }
            setRecitedAyahs((previous) => {
              const key = `${word.surah}:${word.ayah}`;
              if (previous.has(key)) return previous;
              const next = new Set(previous);
              next.add(key);
              return next;
            });
            setRecitedSurahs((previous) =>
              previous.includes(word.surah) ? previous : [...previous, word.surah],
            );
          }

          // Auto mode stage transitions
          if (isAutoMode && autoPhaseRef.current === "discovering") {
            const candidate = autoDiscoveryRef.current;
            if (candidate && candidate.surah === word.surah) {
              if (candidate.lastLoc !== location) {
                candidate.lastLoc = location;
                candidate.count += 1;
              }
              if (candidate.count >= 2) {
                lockAutoSurah(word.surah, candidate.firstAyah, word);
              }
            } else {
              autoDiscoveryRef.current = {
                surah: word.surah,
                firstAyah: word.ayah,
                lastLoc: location,
                count: 1,
              };
            }
          } else if (
            isAutoLocked &&
            autoLockedSurahRef.current !== null &&
            word.surah === autoLockedSurahRef.current &&
            word.ayah === autoEndAyahRef.current &&
            word.word >= autoEndWordCountRef.current &&
            autoEndTimerRef.current === null
          ) {
            const finishedSurah = autoLockedSurahRef.current;
            const finishedLastAyah = autoEndAyahRef.current;
            autoEndTimerRef.current = window.setTimeout(() => {
              autoEndTimerRef.current = null;
              if (finishedSurah === 114) {
                // End of Surah An-Nas (114): complete the session cleanly.
                void stopRef.current?.();
              } else {
                // Any earlier Surah: return seamlessly to Free Discovery.
                unlockAutoSurah(finishedSurah, finishedLastAyah);
              }
            }, 450);
          }
        }
      } else {
        // Ambiguous candidates can point anywhere in the Quran; never move the page on them.
        setExpectedWord(null);
      }
      return;
    }

    if (event.type === "checker" && isPronunciationClass(event.errorClass)) {
      if (
        tasmiLockedSurahRef.current !== null &&
        event.location.surah !== tasmiLockedSurahRef.current
      ) {
        return;
      }
      if (
        sessionModeRef.current === "reading-auto" &&
        isAutoLocked &&
        autoLockedSurahRef.current !== null &&
        event.location.surah !== autoLockedSurahRef.current
      ) {
        return;
      }
      const tasmiCheckerAnchor =
        sessionModeRef.current.startsWith("tasmi-") && (!isAutoMode || isAutoLocked)
          ? lastAcceptedTasmiWordRef.current
          : null;
      if (
        tasmiCheckerAnchor &&
        event.location.surah === tasmiCheckerAnchor.surah &&
        event.location.ayah > tasmiCheckerAnchor.ayah + 1
      ) {
        return;
      }
      if (!tajweedEnabledRef.current || event.state === "suspected") return;
      const location = wordLocation(event.location);
      if (
        passageWordLocationsRef.current.length > 0 &&
        !passageWordLocationsRef.current.includes(location)
      ) {
        return;
      }
      const errorClass = event.errorClass;
      const scopedId = `${idPrefix}${event.id}`;
      setTajweedEvents((previous) => {
        const next = new Map(previous);
        next.set(scopedId, {
          id: scopedId,
          state: event.state,
          errorClass,
          location: event.location,
          timeMs: event.timeMs + timeOffset,
          confidence: event.confidence,
          expected: event.expected,
          observed: event.observed,
        });
        return next;
      });
      return;
    }

    if (event.type !== "checker" || !isHifzError(event.errorClass)) return;
    if (
      tasmiLockedSurahRef.current !== null &&
      event.location.surah !== tasmiLockedSurahRef.current
    ) {
      return;
    }
    if (
      sessionModeRef.current === "reading-auto" &&
      isAutoLocked &&
      autoLockedSurahRef.current !== null &&
      event.location.surah !== autoLockedSurahRef.current
    ) {
      return;
    }
    const tasmiCheckerAnchor =
      sessionModeRef.current.startsWith("tasmi-") && (!isAutoMode || isAutoLocked)
        ? lastAcceptedTasmiWordRef.current
        : null;
    if (
      tasmiCheckerAnchor &&
      event.location.surah === tasmiCheckerAnchor.surah &&
      event.location.ayah > tasmiCheckerAnchor.ayah + 1
    ) {
      return;
    }
    const checkerLocation = wordLocation(event.location);
    if (
      (sessionModeRef.current === "tasmi-specific" ||
        sessionModeRef.current === "guided-study" ||
        sessionModeRef.current === "guided-recall") &&
      !passageWordLocationsRef.current.includes(checkerLocation)
    ) {
      if (event.state === "confirmed" || event.due) {
        reportOutOfPassage(event.location, event.timeMs + timeOffset, event.confidence);
      }
      return;
    }
    const scopedId = `${idPrefix}${event.id}`;
    const adjustedTime = event.timeMs + timeOffset;
    const skipAyahKey = `${event.location.surah}:${event.location.ayah}`;
    const resolvedSkipTime =
      event.errorClass === "omitted_word" || event.errorClass === "skipped_passage"
        ? resolvedSkipAyahsRef.current.get(skipAyahKey)
        : undefined;
    const eventWasAlreadyResolved =
      resolvedSkipTime !== undefined && adjustedTime <= resolvedSkipTime;
    const isPendingSkipChecker =
      !eventWasAlreadyResolved &&
      !skipRecoveryOutcomesRef.current.has(skipAyahKey) &&
      (event.errorClass === "omitted_word" || event.errorClass === "skipped_passage") &&
      (event.state === "confirmed" || (event.state === "suspected" && event.due));
    const scopedEvent: CheckerEvent = {
      ...event,
      id: scopedId,
      timeMs: adjustedTime,
    };
    if (isPendingSkipChecker) {
      pendingSkippedCheckersRef.current.set(scopedId, scopedEvent);
      setSkipRecoveryFeedback(null);
    } else {
      pendingSkippedCheckersRef.current.delete(scopedId);
    }
    const storedEvent = eventWasAlreadyResolved
      ? { ...scopedEvent, state: "resolved" as const }
      : scopedEvent;
    setCheckers((previous) => {
      const next = new Map(previous);
      next.set(scopedId, storedEvent);
      return next;
    });
    if (
      event.state === "confirmed" &&
      (sessionModeRef.current.startsWith("tasmi-") ||
        sessionModeRef.current === "guided-recall" ||
        sessionModeRef.current === "guided-study")
    ) {
      const location = checkerLocation;
      const inPassage =
        sessionModeRef.current === "tasmi-free" ||
        sessionModeRef.current === "tasmi-auto" ||
        passageWordLocationsRef.current.includes(location);
      if (inPassage && !revealedWordLocationsRef.current.has(location)) {
        addRevealedLocations([location]);
      }
    }
  }, [
    addObservedLocation,
    addRevealedLocations,
    advanceFurthestRecitedWord,
    lockAutoSurah,
    reportOutOfPassage,
    reportSkippedPosition,
    reportWrongPosition,
    resolveSkipRecovery,
    resolveWrongPositionAyah,
    revealForRecitation,
    unlockAutoSurah,
  ]);
  handleEventRef.current = handleEvent;

  const resetTasmiState = useCallback(() => {
    const revealed = new Set<string>();
    const hinted = new Set<string>();
    const observed = new Set<string>();
    setPositionMistakes(new Map());
    pendingSkippedPositionsRef.current.clear();
    pendingSkippedCheckersRef.current.clear();
    skipRecoveryActionsRef.current.clear();
    skipRecoveryOutcomesRef.current.clear();
    resolvedSkipAyahsRef.current.clear();
    setSkipRecoveryOutcomes(new Map());
    setSkipRecoveryFeedback(null);
    revealedWordLocationsRef.current = revealed;
    furthestRecitedWordRef.current = null;
    hintedWordLocationsRef.current = hinted;
    observedWordLocationsRef.current = observed;
    setRevealedWordLocations(revealed);
    setFurthestRecitedWord(null);
    setHintedWordLocations(hinted);
    setObservedWordLocations(observed);
    setTajweedEvents(new Map());
    tajweedEnabledRef.current = false;
    setHintsUsedCount(0);
    setHasFinishedSession(false);
  }, []);

  const addHintedLocations = useCallback((locations: Iterable<string>) => {
    const next = new Set(hintedWordLocationsRef.current);
    for (const location of locations) next.add(location);
    hintedWordLocationsRef.current = next;
    setHintedWordLocations(next);
  }, []);

  const revealHintLocations = useCallback(
    (locations: string[]) => {
      const fresh = locations.filter(
        (location) => !revealedWordLocationsRef.current.has(location),
      );
      if (fresh.length === 0) return;
      addRevealedLocations(fresh);
      addHintedLocations(fresh);
      setHintsUsedCount((count) => count + 1);
    },
    [addHintedLocations, addRevealedLocations],
  );

  const revealHintWord = useCallback(
    (location: string) => {
      if (!sessionModeRef.current.startsWith("tasmi-")) return;
      if (hintedWordLocationsRef.current.has(location)) return;
      const inPassage =
        sessionModeRef.current === "tasmi-free" ||
        sessionModeRef.current === "tasmi-auto" ||
        passageWordLocationsRef.current.includes(location);
      if (!inPassage) return;

      addRevealedLocations([location]);
      addHintedLocations([location]);
      // Clicking a single masked word is one hint action.
      setHintsUsedCount((count) => count + 1);
    },
    [addHintedLocations, addRevealedLocations],
  );

  const hintNextWord = useCallback(() => {
    if (!sessionModeRef.current.startsWith("tasmi-")) return;
    const wordLocations = passageWordLocationsRef.current;
    const expectedLocation = expectedWord ? wordLocation(expectedWord) : null;

    if (sessionModeRef.current === "tasmi-free") {
      if (!expectedLocation) return;
      if (revealedWordLocationsRef.current.has(expectedLocation)) return;
      addRevealedLocations([expectedLocation]);
      addHintedLocations([expectedLocation]);
      // Free tasmi reveals one word per hint action.
      setHintsUsedCount((count) => count + 1);
      return;
    }

    if (sessionModeRef.current === "tasmi-auto") {
      if (expectedLocation && !revealedWordLocationsRef.current.has(expectedLocation)) {
        addRevealedLocations([expectedLocation]);
        addHintedLocations([expectedLocation]);
        setHintsUsedCount((count) => count + 1);
        return;
      }
      if (wordLocations.length === 0) return;
      const expectedIndex = expectedLocation
        ? wordLocations.indexOf(expectedLocation)
        : nextExpectedPassageIndexRef.current ?? 0;
      const startIndex = expectedIndex >= 0 ? expectedIndex : 0;
      const nextWord = wordLocations
        .slice(startIndex)
        .find((location) => !revealedWordLocationsRef.current.has(location));
      if (!nextWord) return;
      addRevealedLocations([nextWord]);
      addHintedLocations([nextWord]);
      setHintsUsedCount((count) => count + 1);
      return;
    }

    // Specific tasmi reveals the next three unrevealed words, but one button
    // press still counts as a single hint.
    const expectedIndex = expectedLocation ? wordLocations.indexOf(expectedLocation) : 0;
    const startIndex = expectedIndex >= 0 ? expectedIndex : 0;
    const upcoming = wordLocations
      .slice(startIndex)
      .filter((location) => !revealedWordLocationsRef.current.has(location))
      .slice(0, SPECIFIC_HINT_WORDS);
    if (upcoming.length === 0) return;

    addRevealedLocations(upcoming);
    addHintedLocations(upcoming);
    setHintsUsedCount((count) => count + 1);
  }, [addHintedLocations, addRevealedLocations, expectedWord]);

  const ensureEngine = useCallback(async (): Promise<Tilawa> => {
    if (engineRef.current && engineTierRef.current === tier) return engineRef.current;
    if (enginePromiseRef.current) return enginePromiseRef.current;

    if (engineRef.current && engineTierRef.current !== tier) {
      const oldEngine = engineRef.current;
      engineRef.current = null;
      engineTierRef.current = null;
      setModelInfo(null);
      await oldEngine.dispose();
    }

    const promise = (async () => {
      const engine = await loadLocalEngine(tier, (progress) =>
        setLoadProgress({
          stage: "model",
          ...progress,
          fromCache: false,
        }),
      );

      engineRef.current = engine;
      engineTierRef.current = tier;
      setModelInfo(engine.model);
      setCachedModelTiers((previous) => new Set(previous).add(tier));
      setOfflineSetupRequired(false);
      setLoadProgress(null);
      return engine;
    })().catch((reason: unknown) => {
      enginePromiseRef.current = null;
      setOfflineSetupRequired(true);
      setLoadProgress(null);
      throw reason;
    });

    enginePromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      enginePromiseRef.current = null;
    }
  }, [tier]);

  const preload = useCallback(async () => {
    if (phase !== "idle" || preloading) return;
    setError(null);
    setOfflineSetupRequired(false);
    setPreloading(true);
    try {
      await ensureEngine();
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      setPreloading(false);
    }
  }, [ensureEngine, phase, preloading]);

  const start = useCallback(
    async (options: StartOptions) => {
      if (phase !== "idle") return;

      setError(null);
      setOfflineSetupRequired(false);
      setEndedByInactivity(false);
      setPhase("starting");
      setCheckers(new Map());
      setRecitedAyahs(new Set());
      setRecitedSurahs([]);
      resetTasmiState();
      sessionModeRef.current = options.mode;
      resolveAutoSurahRef.current = options.resolveAutoSurah;
      const isAuto =
        options.mode === "reading-auto" || options.mode === "tasmi-auto";
      autoPhaseRef.current = isAuto ? "discovering" : null;
      autoLockedSurahRef.current = null;
      tasmiLockedSurahRef.current =
        options.mode === "tasmi-specific" && options.passage
          ? options.passage.surah
          : null;
      lastAcceptedTasmiWordRef.current = null;
      autoEndAyahRef.current = 0;
      autoEndWordCountRef.current = 0;
      autoDiscoveryRef.current = null;
      otherSurahCandidateRef.current = null;
      dismissedSwitchSurahRef.current = null;
      pendingSurahSwitchRef.current = null;
      setPendingSurahSwitch(null);
      justCompletedSurahRef.current = null;
      autoSegmentIdRef.current = 0;
      accumulatedElapsedMsRef.current = 0;
      if (autoEndTimerRef.current !== null) {
        window.clearTimeout(autoEndTimerRef.current);
        autoEndTimerRef.current = null;
      }
      setAutoPhase(isAuto ? "discovering" : null);
      setAutoLockedSurah(null);
      tajweedEnabledRef.current =
        Boolean(options.tajweed) &&
        options.mode !== "tasmi-free" &&
        options.mode !== "reading-free";
      setTajweedEvents(new Map());
      passageWordLocationsRef.current = options.passageWordLocations ?? [];
      nextExpectedPassageIndexRef.current =
        passageWordLocationsRef.current.length > 0 ? 0 : null;
      setElapsedMs(0);
      setObservedWord(null);
      setExpectedWord(null);
      setPositionState("idle");
      setAudioLevel(-100);
      observedWordLocationsRef.current = new Set();
      ignoredWrongPositionRef.current = null;

      let prepared: PreparedMicrophone | null = null;
      try {
        prepared = prepareMicrophone();
        microphoneContextRef.current = prepared.context;
        microphoneStreamRef.current = prepared.stream;
      } catch (reason) {
        setError(describeError(reason));
        setPhase("idle");
        return;
      }

      let session: TilawaSession | null = null;
      try {
        const engine = await ensureEngine();

        if (
          options.mode === "tasmi-free" ||
          options.mode === "reading-free" ||
          options.mode === "reading-auto" ||
          options.mode === "tasmi-auto"
        ) {
          session = engine.startFreeRecitation({
            countSelfCorrections: options.mode.startsWith("tasmi-"),
          });
        } else {
          if (!options.passage) throw new Error("لم يتم تحديد المقطع المطلوب.");
          session = engine.startMemorization(options.passage, {
            confirm: { after: "next-word" },
            countSelfCorrections: options.mode.startsWith("tasmi-"),
            pronunciation: tajweedEnabledRef.current ? true : undefined,
          });
        }

        sessionRef.current = session;
        unsubscribeRef.current = session.subscribe((ev) => handleEventRef.current?.(ev));

        if (isAuto) {
          const bridge = await startLiveMicBridge({
            prepared,
            onLevel: (level) => setAudioLevel(level),
            onAudio: (samples, sampleRate) => {
              const activeSession = sessionRef.current;
              if (!activeSession || activeSession.state !== "active") return;
              void activeSession.pushAudio(samples, sampleRate).catch((reason) => {
                if (!(reason instanceof SessionEndedError)) {
                  setError(describeError(reason));
                }
              });
            },
          });
          prepared = null;
          liveMicRef.current = bridge;
        } else {
          const mic = await engine.listen(session, {
            prepared: prepared ?? undefined,
            onLevel: (level) => setAudioLevel(level),
            onError: (reason) => setError(describeError(reason)),
          });
          prepared = null;
          micRef.current = mic;
        }

        setPhase("listening");
      } catch (reason) {
        prepared?.release();
        microphoneContextRef.current = null;
        microphoneStreamRef.current = null;
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        session?.dispose();
        sessionRef.current = null;
        autoPhaseRef.current = null;
        tasmiLockedSurahRef.current = null;
        lastAcceptedTasmiWordRef.current = null;
        setAutoPhase(null);
        setAutoLockedSurah(null);
        setError(describeError(reason));
        setPhase("idle");
      }
    },
    [ensureEngine, handleEvent, phase, resetTasmiState],
  );

  const pause = useCallback(async () => {
    if (phase !== "listening") return;
    const context = microphoneContextRef.current;
    const streamPromise = microphoneStreamRef.current;
    if (!context || !streamPromise) {
      setError("تعذر إيقاف الميكروفون مؤقتًا. أوقف الجلسة وابدأ من جديد.");
      return;
    }

    setPhase("pausing");
    try {
      const stream = await streamPromise;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      await context.suspend();
      setPhase("paused");
    } catch (reason) {
      setError(describeError(reason));
      setPhase("listening");
    }
  }, [phase]);

  const resume = useCallback(async () => {
    if (phase !== "paused") return;
    const context = microphoneContextRef.current;
    const streamPromise = microphoneStreamRef.current;
    if (!context || !streamPromise) {
      setError("تعذر استئناف الميكروفون. أوقف الجلسة وابدأ من جديد.");
      return;
    }

    setPhase("resuming");
    try {
      const stream = await streamPromise;
      await context.resume();
      stream.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
      setPhase("listening");
    } catch (reason) {
      setError(describeError(reason));
      setPhase("paused");
    }
  }, [phase]);

  const stop = useCallback(async () => {
    if (phase !== "listening" && phase !== "paused") return;
    setPhase("stopping");

    if (autoEndTimerRef.current !== null) {
      window.clearTimeout(autoEndTimerRef.current);
      autoEndTimerRef.current = null;
    }

    const mic = micRef.current;
    micRef.current = null;
    const bridge = liveMicRef.current;
    liveMicRef.current = null;
    const session = sessionRef.current;

    try {
      if (bridge) {
        await bridge.stop();
        await session?.end();
      } else if (mic) {
        await mic.stop();
      } else {
        await session?.end();
      }
    } catch (reason) {
      setError(describeError(reason));
    }

    unsubscribeRef.current?.();
    unsubscribeRef.current = null;

    if (session) {
      drainSegmentMistakes(session, autoSegmentIdRef.current);
      setElapsedMs(accumulatedElapsedMsRef.current + session.now());
      session.dispose();
      sessionRef.current = null;
      setHasFinishedSession(true);
    }

    autoPhaseRef.current = null;
    autoLockedSurahRef.current = null;
    tasmiLockedSurahRef.current = null;
    lastAcceptedTasmiWordRef.current = null;
    autoDiscoveryRef.current = null;
    otherSurahCandidateRef.current = null;
    dismissedSwitchSurahRef.current = null;
    pendingSurahSwitchRef.current = null;
    setPendingSurahSwitch(null);
    justCompletedSurahRef.current = null;
    setAutoPhase(null);
    setAutoLockedSurah(null);
    microphoneContextRef.current = null;
    microphoneStreamRef.current = null;
    setPhase("idle");
    setPositionState("idle");
    setAudioLevel(-100);
  }, [drainSegmentMistakes, phase]);
  stopRef.current = stop;

  const reset = useCallback(() => {
    if (phase !== "idle") return;
    setCheckers(new Map());
    setRecitedAyahs(new Set());
    setRecitedSurahs([]);
    setElapsedMs(0);
    setError(null);
    setPositionState("idle");
    setObservedWord(null);
    setExpectedWord(null);
    setAutoPhase(null);
    setAutoLockedSurah(null);
    otherSurahCandidateRef.current = null;
    dismissedSwitchSurahRef.current = null;
    pendingSurahSwitchRef.current = null;
    setPendingSurahSwitch(null);
    tasmiLockedSurahRef.current = null;
    lastAcceptedTasmiWordRef.current = null;
    setEndedByInactivity(false);
    accumulatedElapsedMsRef.current = 0;
    lastRecognizedAtRef.current = 0;
    lastRecognizedLocRef.current = null;
    resetTasmiState();
  }, [phase, resetTasmiState]);

  useEffect(() => {
    if (phase !== "listening") return;
    lastRecognizedAtRef.current = Date.now();
    lastRecognizedLocRef.current = null;
    const timer = window.setInterval(() => {
      const session = sessionRef.current;
      if (session) setElapsedMs(accumulatedElapsedMsRef.current + session.now());
      if (
        lastRecognizedAtRef.current > 0 &&
        Date.now() - lastRecognizedAtRef.current >= INACTIVITY_TIMEOUT_MS
      ) {
        lastRecognizedAtRef.current = 0;
        setEndedByInactivity(true);
        void stopRef.current?.();
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== "idle" || !engineRef.current || engineTierRef.current === tier) return;
    const engine = engineRef.current;
    engineRef.current = null;
    engineTierRef.current = null;
    setModelInfo(null);
    void engine.dispose();
  }, [phase, tier]);

  useEffect(() => {
    return () => {
      if (autoEndTimerRef.current !== null) {
        window.clearTimeout(autoEndTimerRef.current);
      }
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      const session = sessionRef.current;
      sessionRef.current = null;
      const mic = micRef.current;
      micRef.current = null;
      const bridge = liveMicRef.current;
      liveMicRef.current = null;
      const engine = engineRef.current;
      engineRef.current = null;
      engineTierRef.current = null;
      void (async () => {
        try {
          if (bridge) await bridge.stop();
          if (mic) await mic.stop();
        } catch {
          // The session may already have ended.
        }
        session?.dispose();
        await engine?.dispose();
      })();
    };
  }, []);

  const mistakes = useMemo(() => {
    const list: DisplayMistake[] = [];
    const positionErrorLocations = new Set(
      [...positionMistakes.values()]
        .filter((mistake) => mistake.state !== "resolved")
        .map((mistake) => wordLocation(mistake.location)),
    );
    for (const event of checkers.values()) {
      if (event.state !== "confirmed" && event.state !== "resolved") continue;
      const isSkip =
        event.errorClass === "omitted_word" || event.errorClass === "skipped_passage";
      const ayahKey = `${event.location.surah}:${event.location.ayah}`;
      if (isSkip && skipRecoveryOutcomes.get(ayahKey) === "corrected") continue;
      if (event.state === "resolved" && isSkip) continue;
      if (positionErrorLocations.has(wordLocation(event.location))) continue;
      list.push({
        id: event.id,
        state: event.state === "resolved" ? "confirmed" : event.state,
        errorClass: event.errorClass,
        location: event.location,
        timeMs: event.timeMs,
        confidence: event.confidence,
        expected: event.expected,
        observed: event.observed,
        due: event.due,
      });
    }
    for (const mistake of positionMistakes.values()) {
      if (mistake.state === "resolved") continue;
      const isSkip =
        mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage";
      const ayahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
      if (isSkip && skipRecoveryOutcomes.get(ayahKey) === "corrected") continue;
      list.push(mistake);
    }
    return list.sort((left, right) => right.timeMs - left.timeMs);
  }, [checkers, positionMistakes, skipRecoveryOutcomes]);

  const skipWarnings = useMemo(() => {
    // Group SDK and position warnings by ayah. Prefer the position warning
    // when it contains a detected continuation point, so the UI can offer
    // both recovery paths instead of showing a less informative duplicate.
    const warningsByAyah = new Map<string, DisplayMistake>();
    for (const event of checkers.values()) {
      const isSkip =
        event.errorClass === "omitted_word" || event.errorClass === "skipped_passage";
      const ayahKey = `${event.location.surah}:${event.location.ayah}`;
      if (
        !isSkip ||
        skipRecoveryOutcomes.has(ayahKey) ||
        (event.state !== "confirmed" && !(event.state === "suspected" && event.due))
      ) {
        continue;
      }
      warningsByAyah.set(ayahKey, {
        id: event.id,
        state: event.state,
        errorClass: event.errorClass,
        location: event.location,
        timeMs: event.timeMs,
        confidence: event.confidence,
        expected: event.expected,
        observed: event.observed,
        due: event.due,
      });
    }
    for (const mistake of positionMistakes.values()) {
      const isSkip =
        mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage";
      const ayahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
      if (
        mistake.state === "resolved" ||
        !isSkip ||
        skipRecoveryOutcomes.has(ayahKey)
      ) {
        continue;
      }
      const previous = warningsByAyah.get(ayahKey);
      if (!previous || (!previous.sourceLocation && mistake.sourceLocation)) {
        warningsByAyah.set(ayahKey, mistake);
      }
    }
    return [...warningsByAyah.values()].sort((left, right) => left.timeMs - right.timeMs);
  }, [checkers, positionMistakes, skipRecoveryOutcomes]);

  const confirmedCount = mistakes.length;

  const mistakesByLocation = useMemo(() => {
    const map = new Map<string, DisplayMistake>();
    const positionErrorLocations = new Set(
      [...positionMistakes.values()]
        .filter((mistake) => mistake.state !== "resolved")
        .map((mistake) => wordLocation(mistake.location)),
    );
    for (const event of checkers.values()) {
      if (
        event.state !== "confirmed" &&
        event.state !== "suspected"
      ) {
        continue;
      }
      const key = wordLocation(event.location);
      const ayahKey = `${event.location.surah}:${event.location.ayah}`;
      if (
        positionErrorLocations.has(key) ||
        ((event.errorClass === "omitted_word" || event.errorClass === "skipped_passage") &&
          skipRecoveryOutcomes.get(ayahKey) === "corrected")
      ) {
        continue;
      }
      const previous = map.get(key);
      if (!previous || (previous.state !== "confirmed" && event.state === "confirmed")) {
        map.set(key, {
          id: event.id,
          state: event.state,
          errorClass: event.errorClass,
          location: event.location,
          timeMs: event.timeMs,
          confidence: event.confidence,
          expected: event.expected,
          observed: event.observed,
          due: event.due,
        });
      }
    }
    for (const mistake of positionMistakes.values()) {
      const ayahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
      const isCorrectedSkip =
        (mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage") &&
        skipRecoveryOutcomes.get(ayahKey) === "corrected";
      if (mistake.state !== "resolved" && !isCorrectedSkip) {
        map.set(wordLocation(mistake.location), mistake);
      }
    }
    return map;
  }, [checkers, positionMistakes, skipRecoveryOutcomes]);

  const tajweedList = useMemo(
    () => [...tajweedEvents.values()].sort((left, right) => left.timeMs - right.timeMs),
    [tajweedEvents],
  );
  const tajweedByLocation = useMemo(() => {
    const map = new Map<string, DisplayTajweedEvent>();
    for (const event of tajweedEvents.values()) {
      if (event.state !== "confirmed" && event.state !== "uncertain") continue;
      const key = wordLocation(event.location);
      const previous = map.get(key);
      if (!previous || (previous.state !== "confirmed" && event.state === "confirmed")) {
        map.set(key, event);
      }
    }
    return map;
  }, [tajweedEvents]);
  const tajweedConfirmedCount = tajweedList.filter(
    (event) => event.state === "confirmed",
  ).length;

  const expectedLocation = expectedWord ? wordLocation(expectedWord) : null;
  const expectedIndex = expectedLocation
    ? passageWordLocationsRef.current.indexOf(expectedLocation)
    : 0;
  const canHint =
    sessionModeRef.current === "tasmi-free"
      ? Boolean(
        expectedLocation &&
        !revealedWordLocations.has(expectedLocation),
      )
      : sessionModeRef.current === "tasmi-auto"
        ? Boolean(
          (expectedLocation && !revealedWordLocations.has(expectedLocation)) ||
          (autoPhase === "locked" &&
            passageWordLocationsRef.current
              .slice(
                expectedIndex >= 0
                  ? expectedIndex
                  : nextExpectedPassageIndexRef.current ?? 0,
              )
              .some((location) => !revealedWordLocations.has(location))),
        )
        : sessionModeRef.current === "tasmi-specific" &&
        passageWordLocationsRef.current
          .slice(expectedIndex >= 0 ? expectedIndex : 0)
          .some(
            (location) => !revealedWordLocations.has(location),
          );
  const mistakeLocations = new Set(mistakes.map((mistake) => wordLocation(mistake.location)));
  const penalizedLocations = new Set(mistakeLocations);
  if (sessionModeRef.current.startsWith("tasmi-")) {
    for (const loc of hintedWordLocations) {
      penalizedLocations.add(loc);
    }
  }
  const hasRecitationEvidence =
    observedWordLocations.size > 0 ||
    mistakeLocations.size > 0 ||
    (hasFinishedSession && penalizedLocations.size > 0);
  const observedPenalizedCount = [...penalizedLocations].filter((location) =>
    observedWordLocations.has(location),
  ).length;
  const unobservedPenalizedCount = [...penalizedLocations].filter(
    (location) => !observedWordLocations.has(location),
  ).length;
  const accuracyTotal = observedWordLocations.size + unobservedPenalizedCount;
  const accuracyPercent =
    hasRecitationEvidence && accuracyTotal > 0
      ? Math.round(
        (Math.max(0, observedWordLocations.size - observedPenalizedCount) / accuracyTotal) * 100,
      )
      : null;

  return {
    phase,
    loadProgress,
    modelInfo,
    modelCacheChecked,
    modelCached: cachedModelTiers.has(tier),
    error,
    offlineSetupRequired,
    positionState,
    observedWord,
    expectedWord,
    mistakes,
    skipWarnings,
    skipRecoveryFeedback,
    dismissSkipRecoveryFeedback,
    chooseSkipRecovery,
    mistakesByLocation,
    tajweedEvents: tajweedList,
    tajweedByLocation,
    tajweedConfirmedCount,
    confirmedCount,
    recitedCount: recitedAyahs.size,
    recitedAyahLocations: recitedAyahs,
    recitedSurahs,
    autoPhase,
    autoLockedSurah,
    pendingSurahSwitch,
    confirmSurahSwitch,
    dismissSurahSwitch,
    unlockAutoSurah,
    revealedWordLocations,
    furthestRecitedWord,
    hintedWordLocations,
    observedWordLocations,
    hintsUsedCount,
    hintedWordsCount: hintedWordLocations.size,
    hasFinishedSession,
    endedByInactivity,
    canHint,
    accuracyPercent,
    elapsedMs,
    audioLevel,
    preloading,
    start,
    pause,
    resume,
    stop,
    reset,
    resetTasmiState,
    hintNextWord,
    revealHintWord,
    revealHintLocations,
    preload,
  };
}
