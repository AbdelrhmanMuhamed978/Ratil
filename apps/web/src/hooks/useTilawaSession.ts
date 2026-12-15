import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MicrophoneError,
  ModelBudgetError,
  ModelIntegrityError,
  SessionEndedError,
  TilawaLoadError,
  MODEL_REGISTRY,
  withBase,
  type CheckerEvent,
  type CheckerState,
  type EngineEvent,
  type ErrorClass,
  type TilawaSession,
  type TrackerState,
  type WordRef,
} from "@tilawa/core";
import {
  createTilawa,
  cacheStorage,
  loadWebModel,
  prepareMicrophone,
  type LoadProgress,
  type Microphone,
  type PreparedMicrophone,
  type Tilawa,
  type TilawaModelInfo,
} from "@tilawa/core/web";
import reference from "@tilawa/core/assets/ref-v3.json";
import { wordLocation } from "../lib/quran";
import { isHifzError } from "../lib/format";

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

export function useTilawaSession(tier: TierName) {
  const [phase, setPhase] = useState<SessionPhase>("idle");
  const [loadProgress, setLoadProgress] = useState<LoadProgress | null>(null);
  const [modelInfo, setModelInfo] = useState<TilawaModelInfo | null>(null);
  const [cachedModelTiers, setCachedModelTiers] = useState<Set<TierName>>(new Set());
  const [modelCacheChecked, setModelCacheChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [positionState, setPositionState] = useState<TrackerState | "idle">("idle");
  const [observedWord, setObservedWord] = useState<WordRef | null>(null);
  const [expectedWord, setExpectedWord] = useState<WordRef | null>(null);
  const [checkers, setCheckers] = useState<Map<string, CheckerEvent>>(new Map());
  const [positionMistakes, setPositionMistakes] = useState<Map<string, DisplayMistake>>(new Map());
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
  const passageWordLocationsRef = useRef<string[]>([]);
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
      const id = `position-skip:${location}:${sourceLocation}`;
      setPositionMistakes((previous) => {
        if (previous.has(id)) return previous;
        const next = new Map(previous);
        next.set(id, {
          id,
          state: "confirmed",
          errorClass: "skipped_passage",
          location: expected,
          sourceLocation: observed,
          timeMs,
          confidence,
          message: "قفز موضع التلاوة إلى الأمام؛ أعد المقطع من بدايته.",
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
        setExpectedWord(event.expected);
        if (event.observed[0]) {
          const word = event.observed[0].word;
          setObservedWord((previous) =>
            previous &&
            previous.surah === word.surah &&
            previous.ayah === word.ayah &&
            previous.word === word.word
              ? previous
              : word,
          );
          const location = wordLocation(word);
          const outsideSpecificPassage =
            (sessionModeRef.current === "tasmi-specific" ||
              sessionModeRef.current === "guided-study" ||
              sessionModeRef.current === "guided-recall") &&
            !passageWordLocationsRef.current.includes(location);
          const guidedRecallCorrect =
            sessionModeRef.current !== "guided-recall" ||
            (event.expected && wordLocation(event.expected) === location);
          if (
            !outsideSpecificPassage &&
            event.expected &&
            passageWordLocationsRef.current.length > 0
          ) {
            const expectedIndex = passageWordLocationsRef.current.indexOf(
              wordLocation(event.expected),
            );
            const observedIndex = passageWordLocationsRef.current.indexOf(location);
            if (expectedIndex >= 0 && observedIndex - expectedIndex >= 3) {
              reportSkippedPosition(
                event.expected,
                word,
                event.timeMs,
                event.observed[0].confidence,
              );
            }
          }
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
          } else if (guidedRecallCorrect) {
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
    setCheckers((previous) => {
      const next = new Map(previous);
      next.set(event.id, event);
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
    revealForRecitation,
  ]);

  const resetTasmiState = useCallback(() => {
    const revealed = new Set<string>();
    const hinted = new Set<string>();
    const observed = new Set<string>();
    setPositionMistakes(new Map());
    revealedWordLocationsRef.current = revealed;
    hintedWordLocationsRef.current = hinted;
    observedWordLocationsRef.current = observed;
    setRevealedWordLocations(revealed);
    setHintedWordLocations(hinted);
    setObservedWordLocations(observed);
    setHintsUsedCount(0);
    setHasFinishedSession(false);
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
      const nextHinted = new Set(hintedWordLocationsRef.current);
      nextHinted.add(location);
      hintedWordLocationsRef.current = nextHinted;
      setHintedWordLocations(nextHinted);
      setHintsUsedCount((count) => count + 1);
    },
    [addRevealedLocations],
  );

  const hintNextWord = useCallback(() => {
    if (!sessionModeRef.current.startsWith("tasmi-")) return;
    const wordLocations = passageWordLocationsRef.current;
    const expectedLocation = expectedWord ? wordLocation(expectedWord) : null;
    if (sessionModeRef.current === "tasmi-free") {
      if (expectedLocation) revealHintWord(expectedLocation);
      return;
    }

    const expectedIndex = expectedLocation ? wordLocations.indexOf(expectedLocation) : 0;
    const startIndex = expectedIndex >= 0 ? expectedIndex : 0;
    const nextLocation = wordLocations
      .slice(startIndex)
      .find((location) => !revealedWordLocationsRef.current.has(location));
    if (nextLocation) revealHintWord(nextLocation);
  }, [expectedWord, revealHintWord]);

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

    const localRegistry = withBase(
      {
        ...MODEL_REGISTRY,
        tiers: MODEL_REGISTRY.tiers.map((modelTier) => ({
          ...modelTier,
          base: `${modelTier.id}@${modelTier.version}/`,
        })),
      },
      `${import.meta.env.BASE_URL}tilawa/models/`,
    );

    const promise = (async () => {
      const model = await loadWebModel({
        tier,
        registry: localRegistry,
        onProgress: (loaded, total) =>
          setLoadProgress({
            stage: "model",
            loaded,
            total,
            fraction: total > 0 ? loaded / total : 0,
            fromCache: false,
          }),
      });

      const engine = await createTilawa({
        model,
        reference,
        telemetry: false,
      });

      engineRef.current = engine;
      engineTierRef.current = tier;
      setModelInfo(engine.model);
      setCachedModelTiers((previous) => new Set(previous).add(tier));
      setLoadProgress(null);
      return engine;
    })().catch((reason: unknown) => {
      enginePromiseRef.current = null;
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
      setPhase("starting");
      setCheckers(new Map());
      setRecitedAyahs(new Set());
      resetTasmiState();
      sessionModeRef.current = options.mode;
      passageWordLocationsRef.current = options.passageWordLocations ?? [];
      setElapsedMs(0);
      setObservedWord(null);
      setExpectedWord(null);
      setPositionState("idle");
      setAudioLevel(-100);
      observedWordLocationsRef.current = new Set();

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
          session = engine.startMemorization(options.passage, { confirm: { after: "next-word" } });
        } else {
          session = engine.startFreeRecitation();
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
      const sessionMistakes = session
        .mistakes()
        .filter((mistake) => isHifzError(mistake.errorClass));
      const finalMistakes = sessionMistakes;
      if (
        sessionModeRef.current.startsWith("tasmi-") ||
        sessionModeRef.current === "guided-recall"
      ) {
        for (const mistake of finalMistakes) {
          if (mistake.state !== "confirmed") continue;
          const location = wordLocation(mistake.location);
          const inPassage =
            sessionModeRef.current === "tasmi-free" ||
            passageWordLocationsRef.current.includes(location);
          if (inPassage && !revealedWordLocationsRef.current.has(location)) {
            addRevealedLocations([location]);
          }
        }
      }
      setCheckers((previous) => {
        const next = new Map(previous);
        for (const mistake of finalMistakes) next.set(mistake.id, mistake);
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
      [...positionMistakes.values()].map((mistake) => wordLocation(mistake.location)),
    );
    for (const event of checkers.values()) {
      if (event.state !== "confirmed") continue;
      if (positionErrorLocations.has(wordLocation(event.location))) continue;
      list.push({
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
    list.push(...positionMistakes.values());
    return list.sort((left, right) => right.timeMs - left.timeMs);
  }, [checkers, positionMistakes]);

  const skipWarnings = useMemo(() => {
    const warnings: DisplayMistake[] = [];
    for (const event of checkers.values()) {
      if (
        (event.errorClass !== "omitted_word" && event.errorClass !== "skipped_passage") ||
        (event.state !== "confirmed" && !(event.state === "suspected" && event.due))
      ) {
        continue;
      }
      warnings.push({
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
      if (mistake.errorClass === "omitted_word" || mistake.errorClass === "skipped_passage") {
        warnings.push(mistake);
      }
    }
    return warnings.sort((left, right) => left.timeMs - right.timeMs);
  }, [checkers, positionMistakes]);

  const confirmedCount = mistakes.length;

  const mistakesByLocation = useMemo(() => {
    const map = new Map<string, DisplayMistake>();
    for (const event of checkers.values()) {
      if (event.state !== "confirmed" && event.state !== "suspected") continue;
      const key = wordLocation(event.location);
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
      map.set(wordLocation(mistake.location), mistake);
    }
    return map;
  }, [checkers, positionMistakes]);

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
    positionState,
    observedWord,
    expectedWord,
    mistakes,
    skipWarnings,
    mistakesByLocation,
    confirmedCount,
    recitedCount: recitedAyahs.size,
    recitedAyahLocations: recitedAyahs,
    revealedWordLocations,
    hintedWordLocations,
    observedWordLocations,
    hintsUsedCount,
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
