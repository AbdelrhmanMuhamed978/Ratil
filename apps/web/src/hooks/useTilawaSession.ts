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

const SPECIFIC_HINT_WORDS = 3;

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

export interface StartOptions {
  mode: "memorization" | "tasmi-free" | "tasmi-specific" | "guided-study" | "guided-recall";
  passage?: Passage;
  passageWordLocations?: string[];
  /** Experimental Pronunciation Mode. Ignored for free tasmi. */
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

export function useTilawaSession(tier: TierName) {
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
  const [hintedWordLocations, setHintedWordLocations] = useState<Set<string>>(new Set());
  const [observedWordLocations, setObservedWordLocations] = useState<Set<string>>(new Set());
  const [hintsUsedCount, setHintsUsedCount] = useState(0);
  const [hasFinishedSession, setHasFinishedSession] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [audioLevel, setAudioLevel] = useState(-100);
  const [preloading, setPreloading] = useState(false);

  const engineRef = useRef<Tilawa | null>(null);
  const engineTierRef = useRef<TierName | null>(null);
  const enginePromiseRef = useRef<Promise<Tilawa> | null>(null);
  const sessionRef = useRef<TilawaSession | null>(null);
  const micRef = useRef<Microphone | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const sessionModeRef = useRef<StartOptions["mode"]>("memorization");
  const tajweedEnabledRef = useRef(false);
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

  const revealForRecitation = useCallback(
    (word: WordRef) => {
      const location = wordLocation(word);
      if (
        sessionModeRef.current === "tasmi-specific" ||
        sessionModeRef.current === "guided-recall"
      ) {
        const index = passageWordLocationsRef.current.indexOf(location);
        if (index >= 0) addRevealedLocations(passageWordLocationsRef.current.slice(0, index + 1));
      } else if (sessionModeRef.current === "tasmi-free") {
        addRevealedLocations([location]);
      }
    },
    [addRevealedLocations],
  );

  const handleEvent = useCallback((event: EngineEvent) => {
    if (event.type === "position") {
      setPositionState(event.state);
      if (event.state === "locked") {
        if (event.observed[0]) {
          const word = event.observed[0].word;
          const location = wordLocation(word);
          const observedIndex = passageWordLocationsRef.current.indexOf(location);
          const replayedSkippedPosition = resolveSkipRecovery(word, event.timeMs);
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
              event.timeMs,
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
          const nextExpectedIndex = nextExpectedPassageIndexRef.current;
          const passageExpected =
            nextExpectedIndex === null
              ? null
              : wordRefAt(passageWordLocationsRef.current, nextExpectedIndex);
          if (
            sessionModeRef.current === "tasmi-specific" &&
            passageExpected &&
            word.surah === passageExpected.surah &&
            word.ayah !== passageExpected.ayah &&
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
              event.timeMs,
              event.observed[0].confidence,
            );
            return;
          }

          if (
            sessionModeRef.current === "tasmi-specific" &&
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
          const skippedExpected =
            sessionModeRef.current === "tasmi-specific" ? passageExpected : event.expected;
          const skippedExpectedIndex =
            sessionModeRef.current === "tasmi-specific" ? nextExpectedIndex : expectedIndex;
          if (
            skippedExpected &&
            skippedExpectedIndex !== null &&
            skippedExpectedIndex >= 0 &&
            observedIndex - skippedExpectedIndex >= 3
          ) {
            reportSkippedPosition(
              skippedExpected,
              word,
              event.timeMs,
              event.observed[0].confidence,
            );
          }

          const guidedRecallCorrect =
            sessionModeRef.current !== "guided-recall" ||
            replayedSkippedPosition ||
            (event.expected && wordLocation(event.expected) === location);
          if (guidedRecallCorrect) {
            if (observedIndex >= 0) {
              nextExpectedPassageIndexRef.current = observedIndex + 1;
            }
            addObservedLocation(location);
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
          }
        }
      } else {
        // Ambiguous candidates can point anywhere in the Quran; never move the page on them.
        setExpectedWord(null);
      }
      return;
    }

    if (event.type === "checker" && isPronunciationClass(event.errorClass)) {
      if (!tajweedEnabledRef.current || event.state === "suspected") return;
      const location = wordLocation(event.location);
      if (
        passageWordLocationsRef.current.length > 0 &&
        !passageWordLocationsRef.current.includes(location)
      ) {
        return;
      }
      const errorClass = event.errorClass;
      setTajweedEvents((previous) => {
        const next = new Map(previous);
        next.set(event.id, {
          id: event.id,
          state: event.state,
          errorClass,
          location: event.location,
          timeMs: event.timeMs,
          confidence: event.confidence,
          expected: event.expected,
          observed: event.observed,
        });
        return next;
      });
      return;
    }

    if (event.type !== "checker" || !isHifzError(event.errorClass)) return;
    const checkerLocation = wordLocation(event.location);
    if (
      (sessionModeRef.current === "tasmi-specific" ||
        sessionModeRef.current === "guided-study" ||
        sessionModeRef.current === "guided-recall") &&
      !passageWordLocationsRef.current.includes(checkerLocation)
    ) {
      if (event.state === "confirmed" || event.due) {
        reportOutOfPassage(event.location, event.timeMs, event.confidence);
      }
      return;
    }
    const skipAyahKey = `${event.location.surah}:${event.location.ayah}`;
    const resolvedSkipTime =
      event.errorClass === "omitted_word" || event.errorClass === "skipped_passage"
        ? resolvedSkipAyahsRef.current.get(skipAyahKey)
        : undefined;
    const eventWasAlreadyResolved =
      resolvedSkipTime !== undefined && event.timeMs <= resolvedSkipTime;
    const isPendingSkipChecker =
      !eventWasAlreadyResolved &&
      !skipRecoveryOutcomesRef.current.has(skipAyahKey) &&
      (event.errorClass === "omitted_word" || event.errorClass === "skipped_passage") &&
      (event.state === "confirmed" || (event.state === "suspected" && event.due));
    if (isPendingSkipChecker) {
      pendingSkippedCheckersRef.current.set(event.id, event);
      setSkipRecoveryFeedback(null);
    } else {
      pendingSkippedCheckersRef.current.delete(event.id);
    }
    const storedEvent = eventWasAlreadyResolved
      ? { ...event, state: "resolved" as const }
      : event;
    setCheckers((previous) => {
      const next = new Map(previous);
      next.set(event.id, storedEvent);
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
        passageWordLocationsRef.current.includes(location);
      if (inPassage && !revealedWordLocationsRef.current.has(location)) {
        addRevealedLocations([location]);
      }
    }
  }, [
    addObservedLocation,
    addRevealedLocations,
    reportOutOfPassage,
    reportSkippedPosition,
    reportWrongPosition,
    resolveSkipRecovery,
    resolveWrongPositionAyah,
    revealForRecitation,
  ]);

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
    hintedWordLocationsRef.current = hinted;
    observedWordLocationsRef.current = observed;
    setRevealedWordLocations(revealed);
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

  const revealHintWord = useCallback(
    (location: string) => {
      if (!sessionModeRef.current.startsWith("tasmi-")) return;
      if (hintedWordLocationsRef.current.has(location)) return;
      const inPassage =
        sessionModeRef.current === "tasmi-free" ||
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
      setPhase("starting");
      setCheckers(new Map());
      setRecitedAyahs(new Set());
      resetTasmiState();
      sessionModeRef.current = options.mode;
      tajweedEnabledRef.current =
        Boolean(options.tajweed) && options.mode !== "tasmi-free";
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

        if (options.mode !== "tasmi-free") {
          if (!options.passage) throw new Error("لم يتم تحديد المقطع المطلوب.");
          session = engine.startMemorization(options.passage, {
            confirm: { after: "next-word" },
            countSelfCorrections: options.mode.startsWith("tasmi-"),
            pronunciation: tajweedEnabledRef.current ? true : undefined,
          });
        } else {
          session = engine.startFreeRecitation({ countSelfCorrections: true });
        }

        sessionRef.current = session;
        unsubscribeRef.current = session.subscribe(handleEvent);

        const mic = await engine.listen(session, {
          prepared: prepared ?? undefined,
          onLevel: (level) => setAudioLevel(level),
          onError: (reason) => setError(describeError(reason)),
        });

        prepared = null;
        micRef.current = mic;
        setPhase("listening");
      } catch (reason) {
        prepared?.release();
        microphoneContextRef.current = null;
        microphoneStreamRef.current = null;
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        session?.dispose();
        sessionRef.current = null;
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

    const mic = micRef.current;
    micRef.current = null;
    const session = sessionRef.current;

    try {
      if (mic) await mic.stop();
      else await session?.end();
    } catch (reason) {
      setError(describeError(reason));
    }

    unsubscribeRef.current?.();
    unsubscribeRef.current = null;

    if (session) {
      const allFinalMistakes = session.mistakes();
      const finalMistakes = allFinalMistakes.filter((mistake) =>
        isHifzError(mistake.errorClass),
      );
      const finalTajweed = allFinalMistakes.filter((mistake) =>
        isPronunciationClass(mistake.errorClass),
      );
      if (
        sessionModeRef.current.startsWith("tasmi-") ||
        sessionModeRef.current === "guided-recall"
      ) {
        for (const mistake of finalMistakes) {
          if (mistake.state !== "confirmed" && mistake.state !== "resolved") continue;
          const location = wordLocation(mistake.location);
          const inPassage =
            sessionModeRef.current === "tasmi-free" ||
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
            next.set(event.id, {
              id: event.id,
              state: event.state,
              errorClass: event.errorClass,
              location: event.location,
              timeMs: event.timeMs,
              confidence: event.confidence,
              expected: event.expected,
              observed: event.observed,
            });
          }
          return next;
        });
      }
      setCheckers((previous) => {
        const next = new Map(previous);
        for (const mistake of finalMistakes) {
          const skipAyahKey = `${mistake.location.surah}:${mistake.location.ayah}`;
          const resolvedSkipTime =
            mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage"
              ? resolvedSkipAyahsRef.current.get(skipAyahKey)
              : undefined;
          const storedMistake =
            resolvedSkipTime !== undefined && mistake.timeMs <= resolvedSkipTime
              ? { ...mistake, state: "resolved" as const }
              : mistake;
          next.set(mistake.id, storedMistake);
        }
        return next;
      });
      setElapsedMs(session.now());
      session.dispose();
      sessionRef.current = null;
      setHasFinishedSession(true);
    }

    microphoneContextRef.current = null;
    microphoneStreamRef.current = null;
    setPhase("idle");
    setPositionState("idle");
    setAudioLevel(-100);
  }, [addRevealedLocations, phase]);

  const reset = useCallback(() => {
    if (phase !== "idle") return;
    setCheckers(new Map());
    setRecitedAyahs(new Set());
    setElapsedMs(0);
    setError(null);
    setPositionState("idle");
    setObservedWord(null);
    setExpectedWord(null);
    resetTasmiState();
  }, [phase, resetTasmiState]);

  useEffect(() => {
    if (phase !== "listening") return;
    const timer = window.setInterval(() => {
      const session = sessionRef.current;
      if (session) setElapsedMs(session.now());
    }, 500);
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
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      const session = sessionRef.current;
      sessionRef.current = null;
      const mic = micRef.current;
      micRef.current = null;
      const engine = engineRef.current;
      engineRef.current = null;
      engineTierRef.current = null;
      void (async () => {
        try {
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
      : sessionModeRef.current === "tasmi-specific" &&
      passageWordLocationsRef.current
        .slice(expectedIndex >= 0 ? expectedIndex : 0)
        .some(
          (location) => !revealedWordLocations.has(location),
        );
  const mistakeLocations = new Set(mistakes.map((mistake) => wordLocation(mistake.location)));
  const observedMistakeCount = [...mistakeLocations].filter((location) =>
    observedWordLocations.has(location),
  ).length;
  const unobservedMistakeCount = [...mistakeLocations].filter(
    (location) => !observedWordLocations.has(location),
  ).length;
  const accuracyTotal = observedWordLocations.size + unobservedMistakeCount;
  const accuracyPercent =
    accuracyTotal > 0
      ? Math.round(
        (Math.max(0, observedWordLocations.size - observedMistakeCount) / accuracyTotal) * 100,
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
    revealedWordLocations,
    hintedWordLocations,
    observedWordLocations,
    hintsUsedCount,
    hintedWordsCount: hintedWordLocations.size,
    hasFinishedSession,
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
    preload,
  };
}
