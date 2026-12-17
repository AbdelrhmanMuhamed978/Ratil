import { useEffect, useMemo, useRef, useState } from "react";
import type { EngineEvent, Tilawa } from "@tilawa/core";
import { loadQuranData, type QuranData } from "../lib/quran";
import { loadLocalEngine } from "../lib/tilawaLocal";
import { DownloadIcon, LoaderIcon, PlayIcon } from "../components/Icons";
import { ResultsEditor } from "./ResultsEditor";
import {
  CALIBRATION_SCHEMA,
  PERMISSIVE_POLICY,
  PRONUNCIATION_CLASSES,
  PRONUNCIATION_GROUPS,
  PRONUNCIATION_LABELS,
  buildPronunciationConfig,
  buildWordLookup,
  downmixAudio,
  environmentInfo,
  expectedQualityLabel,
  formatDate,
  groupCheckerEvents,
  makeId,
  mergeAudioChunks,
  passageAyahWords,
  passageWordCount,
  resolvePolicy,
  silence,
  summarizeRun,
  validateExport,
  type CalibrationExport,
  type CalibrationPolicy,
  type EngineInfo,
  type ExpectedQuality,
  type PolicyMode,
  type PronunciationClass,
  type SavedRun,
  type SourceInfo,
  type SourceKind,
  type WordLookup,
} from "./lib";

const STORAGE_KEY = "ratil.tajweedCalibration.v1";
const MAX_REFERENCE_AYAHS = 20;

const RECITERS = [
  { id: "Alafasy_128kbps", name: "مشاري العفاسي" },
  { id: "Husary_128kbps", name: "محمود خليل الحصري" },
  { id: "Minshawy_Murattal_128kbps", name: "محمد صديق المنشاوي (مرتل)" },
  { id: "Abdurrahmaan_As-Sudais_192kbps", name: "عبد الرحمن السديس" },
];

const PRESETS = [
  { label: "الفاتحة", surah: 1, from: 1, to: 7 },
  { label: "الكوثر", surah: 108, from: 1, to: 3 },
  { label: "الإخلاص", surah: 112, from: 1, to: 4 },
  { label: "الملك ١–٥", surah: 67, from: 1, to: 5 },
];

const POLICY_LABELS: Record<PolicyMode, string> = {
  permissive: "التقاط متساهل",
  default: "إعدادات المحرك الافتراضية",
  custom: "إعدادات مخصصة",
};

const POLICY_HINTS: Record<PolicyMode, string> = {
  permissive:
    "يفتح كل الفئات ويخفض كل الحدود، لالتقاط أكبر عدد من التنبيهات ثم وسمها بشريًا. النتائج ليست ما سيراه المستخدم النهائي.",
  default:
    "القيم التي يعمل بها المحرك افتراضيًا (minConf 0.75، slipNeed 5، …). قد لا يُصدر أي تنبيه على تلاوة سليمة.",
  custom:
    "اضبط الحدود يدويًا لتجربة أثرها. إعادة تشغيل نفس الصوت بعد كل تغيير هي الطريقة الوحيدة لقياس أثر الحدود غير minConf.",
};

interface PreparedClip {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  source: SourceInfo;
}

function readStoredRuns(): SavedRun[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = validateExport(JSON.parse(raw));
    return parsed?.runs ?? [];
  } catch {
    return [];
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function buildEngineInfo(engine: Tilawa, tier: string): EngineInfo {
  return {
    id: engine.model.id,
    backend: engine.model.backend,
    tier: engine.model.tier ?? tier,
    crossOriginIsolated: self.crossOriginIsolated,
    hardwareConcurrency: navigator.hardwareConcurrency,
    userAgent: navigator.userAgent,
  };
}

function downloadJson(payload: CalibrationExport, fileName: string) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function useStickyToast() {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  return { toast, setToast };
}

export function CalibrationApp() {
  const [data, setData] = useState<QuranData | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);

  const [tier, setTier] = useState<"lite" | "full">("lite");
  const [engineState, setEngineState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [engineError, setEngineError] = useState<string | null>(null);
  const [loadFraction, setLoadFraction] = useState(0);
  const [engineInfo, setEngineInfo] = useState<EngineInfo | null>(null);

  const [surahNumber, setSurahNumber] = useState(1);
  const [fromAyah, setFromAyah] = useState(1);
  const [toAyah, setToAyah] = useState(7);

  const [sourceKind, setSourceKind] = useState<SourceKind>("reference");
  const [reciter, setReciter] = useState(RECITERS[0].id);
  const [silenceMs, setSilenceMs] = useState(350);
  const [preparing, setPreparing] = useState(false);
  const [prepStatus, setPrepStatus] = useState<string | null>(null);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [clip, setClip] = useState<PreparedClip | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [policyMode, setPolicyMode] = useState<PolicyMode>("permissive");
  const [customPolicy, setCustomPolicy] = useState<CalibrationPolicy>(PERMISSIVE_POLICY);
  const [classes, setClasses] = useState<Set<PronunciationClass>>(
    () => new Set(PRONUNCIATION_CLASSES),
  );

  const [expectedQuality, setExpectedQuality] = useState<ExpectedQuality>("unknown");
  const [reciterLabel, setReciterLabel] = useState("");
  const [notes, setNotes] = useState("");

  const [running, setRunning] = useState(false);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [draft, setDraft] = useState<SavedRun | null>(null);

  const [savedRuns, setSavedRuns] = useState<SavedRun[]>(readStoredRuns);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const { toast, setToast } = useStickyToast();

  const engineRef = useRef<Tilawa | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const environment = useMemo(() => environmentInfo(), []);
  const lookup: WordLookup | null = useMemo(
    () => (data ? buildWordLookup(data) : null),
    [data],
  );

  const surah = useMemo(
    () => data?.surahs.find((item) => item.number === surahNumber) ?? null,
    [data, surahNumber],
  );
  const maxAyah = surah?.ayahs.length ?? 1;
  const rangeValid = !data || (fromAyah >= 1 && toAyah >= fromAyah && toAyah <= maxAyah);
  const passage = useMemo(
    () => ({ surah: surahNumber, fromAyah, toAyah }),
    [surahNumber, fromAyah, toAyah],
  );
  const wordCount = useMemo(
    () => (data ? passageWordCount(data, passage) : 0),
    [data, passage],
  );
  const draftSurahName = useMemo(() => {
    if (!data || !draft) return "";
    return (
      data.surahs.find((item) => item.number === draft.passage.surah)?.name ?? ""
    );
  }, [data, draft]);
  const draftAyahs = useMemo(
    () => (data && draft ? passageAyahWords(data, draft.passage) : []),
    [data, draft],
  );
  const savedIds = useMemo(() => new Set(savedRuns.map((run) => run.id)), [savedRuns]);
  const policy = useMemo(
    () => resolvePolicy(policyMode, customPolicy),
    [policyMode, customPolicy],
  );

  useEffect(() => {
    document.title = "معايرة التجويد — رَتِيل";
    void loadQuranData()
      .then(setData)
      .catch((error: unknown) =>
        setDataError(`تعذر تحميل بيانات المصحف: ${describeError(error)}`),
      );
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          schema: CALIBRATION_SCHEMA,
          exportedAt: new Date().toISOString(),
          environment,
          runs: savedRuns,
        } satisfies CalibrationExport),
      );
      setStorageWarning(null);
    } catch {
      setStorageWarning(
        "تعذر حفظ المجموعة محليًا (مساحة التخزين ممتلئة). صدّر JSON قبل إغلاق الصفحة.",
      );
    }
  }, [savedRuns, environment]);

  useEffect(() => {
    return () => {
      void audioContextRef.current?.close();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function getAudioContext(): AudioContext {
    if (!audioContextRef.current || audioContextRef.current.state === "closed") {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }

  function invalidateClip() {
    setClip(null);
    setPrepError(null);
    setPrepStatus(null);
    setPreviewUrl(null);
  }

  async function ensureEngine() {
    if (engineRef.current) return engineRef.current;
    setEngineState("loading");
    setEngineError(null);
    setLoadFraction(0);
    try {
      const engine = await loadLocalEngine(tier, (progress) =>
        setLoadFraction(progress.fraction),
      );
      engineRef.current = engine;
      setEngineInfo(buildEngineInfo(engine, tier));
      setEngineState("ready");
      return engine;
    } catch (error) {
      setEngineState("error");
      setEngineError(describeError(error));
      throw error;
    }
  }

  async function handleTierChange(nextTier: "lite" | "full") {
    if (running) return;
    setTier(nextTier);
    setEngineInfo(null);
    setEngineState("idle");
    setEngineError(null);
    setLoadFraction(0);
    const old = engineRef.current;
    engineRef.current = null;
    if (old) await old.dispose();
  }

  function resetPassageStates(nextSurah: number, nextFrom: number, nextTo: number) {
    setSurahNumber(nextSurah);
    setFromAyah(nextFrom);
    setToAyah(nextTo);
    invalidateClip();
  }

  function handleSurahChange(value: number) {
    const nextSurah = data?.surahs.find((item) => item.number === value);
    const last = nextSurah?.ayahs.at(-1)?.number ?? 1;
    resetPassageStates(value, 1, Math.min(7, last));
  }

  function handlePreset(preset: (typeof PRESETS)[number]) {
    resetPassageStates(preset.surah, preset.from, preset.to);
  }

  async function handleReference() {
    if (!rangeValid) return;
    const count = toAyah - fromAyah + 1;
    if (count > MAX_REFERENCE_AYAHS) {
      setPrepError(
        `الحد الأقصى ${MAX_REFERENCE_AYAHS} آية للجلب المرجعي. للمقاطع الأطول ارفع ملفًا صوتيًا.`,
      );
      return;
    }

    setPreparing(true);
    setPrepError(null);
    setClip(null);
    setPreviewUrl(null);
    try {
      const context = getAudioContext();
      const chunks: Float32Array[] = [];
      let sampleRate = context.sampleRate;
      let durationSec = 0;
      const reciterName = RECITERS.find((item) => item.id === reciter)?.name ?? reciter;

      for (let ayah = fromAyah; ayah <= toAyah; ayah += 1) {
        setPrepStatus(`تنزيل الآية ${ayah - fromAyah + 1} من ${count}…`);
        const name = `${String(surahNumber).padStart(3, "0")}${String(ayah).padStart(3, "0")}`;
        const url = `https://everyayah.com/data/${reciter}/${name}.mp3`;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`تعذر تنزيل ${name}.mp3 (${response.status}).`);
        }
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        const samples = downmixAudio(buffer);
        sampleRate = buffer.sampleRate;
        chunks.push(samples);
        durationSec += buffer.duration;

        if (ayah < toAyah && silenceMs > 0) {
          const gap = silence(silenceMs / 1000, sampleRate);
          chunks.push(gap);
          durationSec += gap.length / sampleRate;
        }
      }

      setPrepStatus("دمج المقاطع…");
      const samples = mergeAudioChunks(chunks);
      setClip({
        samples,
        sampleRate,
        durationSec: samples.length / sampleRate,
        source: {
          kind: "reference",
          label: reciterName,
          url: `https://everyayah.com/data/${reciter}/`,
          durationSec: samples.length / sampleRate,
          sampleRate,
          silenceMs,
          ayahCount: count,
        },
      });
      setExpectedQuality("clean");
      setReciterLabel(reciterName);
      setNotes(`مرجع صوتي: ${reciterName} — ${surah?.name ?? ""} ${fromAyah}–${toAyah}`);
      setPrepStatus(null);
    } catch (error) {
      setPrepError(
        `${describeError(error)} تحقق من الشبكة، أو ارفع ملفًا صوتيًا بدلًا من الجلب المرجعي.`,
      );
      setPrepStatus(null);
    } finally {
      setPreparing(false);
    }
  }

  async function handleUpload(file: File) {
    setPreparing(true);
    setPrepError(null);
    setClip(null);
    setPreviewUrl(null);
    setPrepStatus("فك ترميز الملف…");
    try {
      const context = getAudioContext();
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      const samples = downmixAudio(buffer);
      const durationSec = samples.length / buffer.sampleRate;
      setClip({
        samples,
        sampleRate: buffer.sampleRate,
        durationSec,
        source: {
          kind: "upload",
          label: file.name,
          fileName: file.name,
          durationSec,
          sampleRate: buffer.sampleRate,
          silenceMs: 0,
        },
      });
      setReciterLabel(file.name.replace(/\.[^.]+$/, ""));
      setExpectedQuality("unknown");
      setNotes("");
      setPreviewUrl(URL.createObjectURL(file));
      setPrepStatus(null);
    } catch (error) {
      setPrepError(
        `تعذر فك ترميز الملف: ${describeError(error)}. جرّب WAV أو MP3 أو M4A.`,
      );
      setPrepStatus(null);
    } finally {
      setPreparing(false);
    }
  }

  async function handleRun() {
    const engine = engineRef.current;
    const currentClip = clip;
    if (!currentClip || !engine || !lookup || !rangeValid) return;
    if (classes.size === 0) {
      setRunError("اختر فئة تجويد واحدة على الأقل.");
      return;
    }

    setRunning(true);
    setRunError(null);
    setRunStatus("تهيئة الجلسة…");
    await new Promise((resolve) => window.setTimeout(resolve, 60));

    const config = buildPronunciationConfig(policy, [...classes]);
    const startedAt = performance.now();
    let unsubscribe: (() => void) | null = null;
    let session: ReturnType<Tilawa["startMemorization"]> | null = null;

    try {
      session = engine.startMemorization(
        { surah: surahNumber, fromAyah, toAyah },
        {
          confirm: { after: "next-word" },
          countSelfCorrections: false,
          pronunciation: config,
        },
      );

      const captured: EngineEvent[] = [];
      unsubscribe = session.subscribe((event) => captured.push(event));

      setRunStatus(
        `تحليل ${currentClip.durationSec.toFixed(1)} ث من الصوت عبر النموذج ${tier}…`,
      );
      await new Promise((resolve) => window.setTimeout(resolve, 60));

      await session.pushAudio(currentClip.samples, currentClip.sampleRate);
      setRunStatus("إنهاء الجلسة وتثبيت الأحكام…");
      const endEvents = await session.end();
      const processingMs = performance.now() - startedAt;

      const grouped = groupCheckerEvents([...captured, ...endEvents], lookup);
      const lockedWords = captured.flatMap((event) =>
        event.type === "position" && event.state === "locked" && event.observed[0]
          ? [event.observed[0].word]
          : [],
      );
      const firstLocked = lockedWords[0] ?? null;
      const lastLocked = lockedWords.at(-1) ?? null;

      const run: SavedRun = {
        id: makeId("run"),
        createdAt: new Date().toISOString(),
        passage: { surah: surahNumber, fromAyah, toAyah },
        tier: engine.model.tier ?? tier,
        policyMode,
        policy,
        classes: [...classes],
        source: currentClip.source,
        engine: engineInfo ?? buildEngineInfo(engine, tier),
        expectedQuality,
        reciterLabel: reciterLabel.trim() || currentClip.source.label,
        notes: notes.trim(),
        metrics: {
          audioSec: currentClip.durationSec,
          processingMs,
          rtf:
            currentClip.durationSec > 0
              ? processingMs / 1000 / currentClip.durationSec
              : 0,
          checkerEvents: grouped.pronunciation.length + grouped.hifz.length,
          pronunciationEvents: grouped.pronunciation.length,
          hifzEvents: grouped.hifz.length,
          positionsLocked: lockedWords.length,
        },
        positions: {
          locked: lockedWords.length,
          first: firstLocked,
          last: lastLocked,
        },
        // Deliberately no automatic verdict: every event needs a human judgment,
        // even on a reference recitation. Use the bulk buttons in the results panel.
        events: grouped.pronunciation.map((event) => ({ ...event, verdict: null })),
        hifzEvents: grouped.hifz,
        missed: [],
      };

      setDraft(run);
      setRunStatus(
        `اكتمل الفحص: ${grouped.pronunciation.length} تنبيه تجويد، ${grouped.hifz.length} حدث حفظ.`,
      );
      window.setTimeout(() => {
        document
          .getElementById("calibration-results")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    } catch (error) {
      setRunError(describeError(error));
      setRunStatus(null);
    } finally {
      unsubscribe?.();
      session?.dispose();
      setRunning(false);
    }
  }

  function saveDraft() {
    if (!draft) return;
    setSavedRuns((previous) => {
      const exists = previous.some((run) => run.id === draft.id);
      if (exists) {
        return previous.map((run) => (run.id === draft.id ? draft : run));
      }
      return [draft, ...previous];
    });
    setToast(
      savedIds.has(draft.id)
        ? "تم تحديث الجلسة المحفوظة."
        : "تم حفظ الجلسة في المجموعة.",
    );
  }

  function loadSavedRun(run: SavedRun) {
    setDraft(structuredClone(run));
    setToast("تم تحميل الجلسة للتعديل. لا تنسَ الحفظ بعد التغييرات.");
    window.setTimeout(() => {
      document
        .getElementById("calibration-results")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function deleteSavedRun(run: SavedRun) {
    const ok = window.confirm(
      `حذف جلسة ${formatDate(run.createdAt)}؟ لا يمكن التراجع.`,
    );
    if (!ok) return;
    setSavedRuns((previous) => previous.filter((item) => item.id !== run.id));
    if (draft?.id === run.id) setDraft(null);
    setToast("تم حذف الجلسة.");
  }

  function exportRuns() {
    if (savedRuns.length === 0) return;
    downloadJson(
      {
        schema: CALIBRATION_SCHEMA,
        exportedAt: new Date().toISOString(),
        environment,
        runs: savedRuns,
      },
      `ratil-tajweed-calibration-${new Date()
        .toISOString()
        .slice(0, 16)
        .replace(/[:T]/g, "-")}.json`,
    );
    setToast(`تم تصدير ${savedRuns.length} جلسة.`);
  }

  async function importRuns(file: File) {
    try {
      const parsed = validateExport(JSON.parse(await file.text()));
      if (!parsed) {
        throw new Error("الملف ليس تصدير معايرة متوافقًا (schema غير معروف).");
      }
      setSavedRuns((previous) => {
        const merged = [...previous];
        for (const run of parsed.runs) {
          const index = merged.findIndex((item) => item.id === run.id);
          if (index >= 0) merged[index] = run;
          else merged.unshift(run);
        }
        return merged;
      });
      setToast(`تم استيراد ${parsed.runs.length} جلسة من ${file.name}.`);
    } catch (error) {
      setToast(`تعذر الاستيراد: ${describeError(error)}`);
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  function toggleClass(item: PronunciationClass) {
    setClasses((previous) => {
      const next = new Set(previous);
      if (next.has(item)) next.delete(item);
      else next.add(item);
      return next;
    });
  }

  function updateCustomPolicy<K extends keyof CalibrationPolicy>(
    key: K,
    value: number,
  ) {
    setCustomPolicy((previous) => ({ ...previous, [key]: value }));
  }

  const canRun =
    Boolean(clip) &&
    engineState === "ready" &&
    rangeValid &&
    classes.size > 0 &&
    !running &&
    !preparing;

  return (
    <div className="cal-shell" dir="rtl">
      <header className="cal-header">
        <div className="brand-block">
          <div className="brand-mark">رَتِيل</div>
          <div>
            <p className="eyebrow">أداة تطوير داخلية</p>
            <h1>معايرة فحص التجويد</h1>
          </div>
          <span className="dev-tag">DEV</span>
        </div>
        <nav className="header-links">
          <a href="/">التطبيق الرئيسي</a>
          <a href="/calibration.html" aria-current="page">
            المعايرة
          </a>
        </nav>
      </header>

      <div className="warning-banner">
        <strong>ليست واجهة المستخدم النهائي.</strong> الغرض منها تشغيل صوت معروف
        ووسم كل تنبيه تجويد يدويًا، ثم تصدير النتائج لحساب الدقة والاستدعاء. لا
        تعتمد على أرقام المحرك قبل جمع عينات كافية من قرّاء حقيقيين.
      </div>

      {dataError ? <div className="error-banner">{dataError}</div> : null}
      {storageWarning ? <div className="error-banner">{storageWarning}</div> : null}

      <section className="cal-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">١ · المحرك</p>
            <h2>تحميل نموذج Tilawa</h2>
            <p className="panel-hint">
              النموذج يُخدَّم محليًا من <code>public/tilawa/models</code>. يُفضّل
              البدء بـ lite؛ استخدم full لاحقًا لمقارنة الأثر على الجودة والزمن.
            </p>
          </div>
          <span className={`engine-pill engine-${engineState}`}>
            {engineState === "ready"
              ? "جاهز"
              : engineState === "loading"
                ? "يحمّل"
                : engineState === "error"
                  ? "خطأ"
                  : "غير محمّل"}
          </span>
        </div>

        <div className="engine-controls">
          <label>
            الطبقة
            <select
              value={tier}
              disabled={running || engineState === "loading"}
              onChange={(event) =>
                void handleTierChange(event.target.value as "lite" | "full")
              }
            >
              <option value="lite">lite — ٢٤٫٩ م.ب</option>
              <option value="full">full — ٦٨٫١ م.ب</option>
            </select>
          </label>
          <button
            type="button"
            className="primary-button"
            disabled={engineState === "loading" || running}
            onClick={() => void ensureEngine()}
          >
            {engineState === "loading" ? (
              <LoaderIcon size={18} className="spin" />
            ) : (
              <DownloadIcon size={18} />
            )}
            {engineState === "ready" ? "المحرك جاهز" : "تحميل النموذج"}
          </button>
          {engineState === "loading" ? (
            <div className="load-progress" aria-label="تقدم تحميل النموذج">
              <span style={{ width: `${Math.round(loadFraction * 100)}%` }} />
              <b>{Math.round(loadFraction * 100)}%</b>
            </div>
          ) : null}
        </div>

        {engineError ? <div className="error-banner">{engineError}</div> : null}

        {engineInfo ? (
          <div className="engine-info">
            <span>
              <b>النموذج:</b> {engineInfo.id}
            </span>
            <span>
              <b>الخلفية:</b> {engineInfo.backend}
            </span>
            <span>
              <b>خيوط WASM:</b>{" "}
              {environment.crossOriginIsolated ? "متاحة (SharedArrayBuffer)" : "أحادية — لا COOP/COEP"}
            </span>
            <span>
              <b>النوى:</b> {engineInfo.hardwareConcurrency}
            </span>
          </div>
        ) : (
          <p className="panel-hint">
            ملاحظة: قائمة <code>capabilities.supported</code> في هذا الإصدار لا
            تذكر <code>tafkheem</code> و<code>ghunna</code> و<code>qalqalah</code>،
            لكنها تصدر فعليًا عند تمرير <code>pronunciation</code>. الأداة لا تعتمد
            على قائمة القدرات.
          </p>
        )}
      </section>

      <section className="cal-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">٢ · المقطع والصوت</p>
            <h2>حدّد ما ستُقيّمه</h2>
            <p className="panel-hint">
              المقطع يحدد نطاق التتبع والكلمات المتوقعة. أي تغيير في السورة أو
              الآيات يُبطل الصوت المُجهَّز، لأن مواضع الكلمات ستتغير.
            </p>
          </div>
        </div>

        <div className="preset-row">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="mini-button"
              onClick={() => handlePreset(preset)}
            >
              {preset.label}
            </button>
          ))}
          <span className="preset-meta">
            {wordCount > 0 ? `${wordCount} كلمة في النطاق` : ""}
          </span>
        </div>

        <div className="field-grid">
          <label>
            السورة
            <select
              value={surahNumber}
              disabled={!data}
              onChange={(event) => handleSurahChange(Number(event.target.value))}
            >
              {data?.surahs.map((item) => (
                <option key={item.number} value={item.number}>
                  {item.number}. {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            من الآية
            <input
              type="number"
              min={1}
              max={maxAyah}
              value={fromAyah}
              disabled={!data}
              onChange={(event) => {
                setFromAyah(Number(event.target.value));
                invalidateClip();
              }}
            />
          </label>
          <label>
            إلى الآية
            <input
              type="number"
              min={1}
              max={maxAyah}
              value={toAyah}
              disabled={!data}
              onChange={(event) => {
                setToAyah(Number(event.target.value));
                invalidateClip();
              }}
            />
          </label>
          <label>
            الجودة المتوقعة
            <select
              value={expectedQuality}
              onChange={(event) =>
                setExpectedQuality(event.target.value as ExpectedQuality)
              }
            >
              <option value="clean">تلاوة سليمة</option>
              <option value="errors">تحتوي أخطاء</option>
              <option value="unknown">غير محدّد</option>
            </select>
          </label>
          <label>
            القارئ / المصدر
            <input
              type="text"
              value={reciterLabel}
              placeholder="اسم القارئ أو وصف التسجيل"
              onChange={(event) => setReciterLabel(event.target.value)}
            />
          </label>
          <label className="field-wide">
            ملاحظات الجلسة
            <input
              type="text"
              value={notes}
              placeholder="مثال: خطأ مدّ متعمد في «الرحمن»، تسجيل من هاتف، ضوضاء خلفية…"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </div>

        {!rangeValid ? (
          <div className="error-banner">
            النطاق غير صالح: «إلى الآية» يجب أن يكون بين {fromAyah} و{maxAyah}.
          </div>
        ) : null}

        <div className="source-tabs" role="tablist" aria-label="مصدر الصوت">
          <button
            type="button"
            role="tab"
            aria-selected={sourceKind === "reference"}
            className={sourceKind === "reference" ? "is-active" : ""}
            onClick={() => {
              setSourceKind("reference");
              invalidateClip();
            }}
          >
            جلب مرجعي
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceKind === "upload"}
            className={sourceKind === "upload" ? "is-active" : ""}
            onClick={() => {
              setSourceKind("upload");
              invalidateClip();
            }}
          >
            رفع ملف صوتي
          </button>
        </div>

        {sourceKind === "reference" ? (
          <div className="source-body">
            <div className="field-grid">
              <label>
                القارئ المرجعي
                <select
                  value={reciter}
                  onChange={(event) => {
                    setReciter(event.target.value);
                    invalidateClip();
                  }}
                >
                  {RECITERS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                صمت بين الآيات (مللي ثانية)
                <input
                  type="number"
                  min={0}
                  max={2000}
                  step={50}
                  value={silenceMs}
                  onChange={(event) => setSilenceMs(Number(event.target.value))}
                />
              </label>
              <div className="source-action">
                <button
                  type="button"
                  className="ghost-button"
                  disabled={!rangeValid || preparing || running}
                  onClick={() => void handleReference()}
                >
                  {preparing ? <LoaderIcon size={18} className="spin" /> : <DownloadIcon size={18} />}
                  تجهيز المقطع المرجعي
                </button>
              </div>
            </div>
            <p className="panel-hint">
              يُجلب من everyayah.com بحد أقصى {MAX_REFERENCE_AYAHS} آية. التلاوة
              المرجعية سليمة عادةً، فهي مناسبة لقياس الإنذارات الخاطئة، وليست بديلًا
              عن تسجيلات المتعلمين.
            </p>
          </div>
        ) : (
          <div className="source-body">
            <div className="upload-zone">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.opus,.webm"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleUpload(file);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                className="ghost-button"
                disabled={preparing || running}
                onClick={() => fileInputRef.current?.click()}
              >
                {preparing ? <LoaderIcon size={18} className="spin" /> : <PlayIcon size={18} />}
                اختيار ملف صوتي
              </button>
              <span>WAV أو MP3 أو M4A أو OGG — ملف واحد لكل جلسة.</span>
            </div>
            {previewUrl ? (
              <audio className="audio-preview" controls src={previewUrl}>
                متصفحك لا يدعم تشغيل الصوت.
              </audio>
            ) : null}
          </div>
        )}

        {prepStatus ? <p className="status-line">{prepStatus}</p> : null}
        {prepError ? <div className="error-banner">{prepError}</div> : null}

        {clip ? (
          <div className="clip-info">
            <span className="ok-dot" />
            <b>الصوت جاهز:</b> {clip.durationSec.toFixed(1)} ث ·{" "}
            {clip.sampleRate.toLocaleString("ar-EG")} هرتز ·{" "}
            {clip.source.kind === "reference"
              ? `${clip.source.ayahCount} آية مرجعية`
              : clip.source.fileName}
          </div>
        ) : (
          <p className="panel-hint">لم يُجهَّز صوت بعد.</p>
        )}
      </section>

      <section className="cal-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">٣ · الإعدادات</p>
            <h2>حدود فحص التجويد</h2>
            <p className="panel-hint">
              للالتقاط استخدم «متساهل»؛ ثم وسّم كل تنبيه. القيم الافتراضية مخصصة
              للعرض النهائي وقد تخفي أخطاء حقيقية.
            </p>
          </div>
          <span className="policy-pill">{POLICY_LABELS[policyMode]}</span>
        </div>

        <div className="policy-grid">
          {(Object.keys(POLICY_LABELS) as PolicyMode[]).map((mode) => (
            <label
              key={mode}
              className={`policy-card ${policyMode === mode ? "is-active" : ""}`}
            >
              <input
                type="radio"
                name="policy"
                value={mode}
                checked={policyMode === mode}
                onChange={() => setPolicyMode(mode)}
              />
              <strong>{POLICY_LABELS[mode]}</strong>
              <span>{POLICY_HINTS[mode]}</span>
            </label>
          ))}
        </div>

        {policyMode === "custom" ? (
          <div className="field-grid policy-fields">
            <label>
              minConf
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={customPolicy.minConf}
                onChange={(event) =>
                  updateCustomPolicy("minConf", Number(event.target.value))
                }
              />
            </label>
            <label>
              slipNeed
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={customPolicy.slipNeed}
                onChange={(event) =>
                  updateCustomPolicy("slipNeed", Number(event.target.value))
                }
              />
            </label>
            <label>
              gemProbBelow
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={customPolicy.gemProbBelow}
                onChange={(event) =>
                  updateCustomPolicy("gemProbBelow", Number(event.target.value))
                }
              />
            </label>
            <label>
              gemRatioBelow
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={customPolicy.gemRatioBelow}
                onChange={(event) =>
                  updateCustomPolicy("gemRatioBelow", Number(event.target.value))
                }
              />
            </label>
            <label>
              articulatoryBelow
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={customPolicy.articulatoryBelow}
                onChange={(event) =>
                  updateCustomPolicy("articulatoryBelow", Number(event.target.value))
                }
              />
            </label>
            <label>
              maddShort
              <input
                type="number"
                min={0}
                max={4}
                step={0.1}
                value={customPolicy.maddShort}
                onChange={(event) =>
                  updateCustomPolicy("maddShort", Number(event.target.value))
                }
              />
            </label>
            <label>
              alpha
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={customPolicy.alpha}
                onChange={(event) =>
                  updateCustomPolicy("alpha", Number(event.target.value))
                }
              />
            </label>
            <label>
              agreeShare
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={customPolicy.agreeShare}
                onChange={(event) =>
                  updateCustomPolicy("agreeShare", Number(event.target.value))
                }
              />
            </label>
          </div>
        ) : null}

        <div className="classes-head">
          <div>
            <h3>الفئات المفحوصة</h3>
            <p className="panel-hint">
              {classes.size} من {PRONUNCIATION_CLASSES.length} فئة. إلغاء فئة يمنع
              المحرك من فحصها، وليس مجرد إخفاء نتائجها.
            </p>
          </div>
          <div className="classes-actions">
            <button
              type="button"
              className="mini-button"
              onClick={() => setClasses(new Set(PRONUNCIATION_CLASSES))}
            >
              تحديد الكل
            </button>
            <button
              type="button"
              className="mini-button"
              onClick={() => setClasses(new Set())}
            >
              تفريغ
            </button>
          </div>
        </div>

        <div className="classes-grid">
          {PRONUNCIATION_GROUPS.map((group) => (
            <div className="class-group" key={group.title}>
              <h4>{group.title}</h4>
              {group.classes.map((item) => (
                <label className="class-check" key={item}>
                  <input
                    type="checkbox"
                    checked={classes.has(item)}
                    onChange={() => toggleClass(item)}
                  />
                  <span>{PRONUNCIATION_LABELS[item]}</span>
                </label>
              ))}
            </div>
          ))}
        </div>

        <div className="run-bar">
          <button
            type="button"
            className="primary-button run-button"
            disabled={!canRun}
            onClick={() => void handleRun()}
          >
            {running ? <LoaderIcon size={20} className="spin" /> : <PlayIcon size={20} />}
            {running ? "جارٍ التحليل…" : "تشغيل الفحص على الصوت"}
          </button>
          <div className="run-summary">
            <span>
              <b>المقطع:</b> {surah?.name ?? "—"} {fromAyah}–{toAyah}
            </span>
            <span>
              <b>السياسة:</b> {POLICY_LABELS[policyMode]}
            </span>
            <span>
              <b>الفئات:</b> {classes.size}
            </span>
            <span>
              <b>الصوت:</b> {clip ? `${clip.durationSec.toFixed(1)} ث` : "غير جاهز"}
            </span>
          </div>
        </div>
        {runStatus ? <p className="status-line">{runStatus}</p> : null}
        {runError ? <div className="error-banner">{runError}</div> : null}
        <p className="panel-hint">
          المعالجة على الجهاز. الملف لا يُرفع إلى أي خادم. قد يستغرق التحليل زمنًا
          قريبًا من مدة الصوت (WASM أحادي الخيط). <b>أبقِ هذا التبويب مرئيًا أثناء
          التشغيل:</b> المتصفح يبطئ التبويبات الخلفية بشدة، وقد يضاعف RTF.
        </p>
      </section>

      {draft && lookup ? (
        <ResultsEditor
          run={draft}
          surahName={draftSurahName}
          ayahs={draftAyahs}
          isSaved={savedIds.has(draft.id)}
          onChange={setDraft}
          onSave={saveDraft}
          onDiscard={() => {
            setDraft(null);
            setToast("تم تجاهل النتيجة غير المحفوظة.");
          }}
        />
      ) : null}

      <section className="cal-panel saved-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">٤ · المجموعة</p>
            <h2>الجلسات المحفوظة</h2>
            <p className="panel-hint">
              تُحفظ تلقائيًا في <code>localStorage</code>. صدّر JSON بعد كل جلسة
              مهمة، ثم شغّل سكربت التحليل لحساب الدقة والاستدعاء لكل فئة.
            </p>
          </div>
          <span className="count-pill">{savedRuns.length} جلسة</span>
        </div>

        <div className="dataset-actions">
          <button
            type="button"
            className="primary-button"
            disabled={savedRuns.length === 0}
            onClick={exportRuns}
          >
            <DownloadIcon size={18} />
            تصدير JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importRuns(file);
            }}
          />
          <button
            type="button"
            className="ghost-button"
            onClick={() => importInputRef.current?.click()}
          >
            استيراد JSON
          </button>
          <button
            type="button"
            className="ghost-button danger-button"
            disabled={savedRuns.length === 0}
            onClick={() => {
              if (!window.confirm("مسح كل الجلسات المحفوظة؟ صدّرها أولًا إن لم تكن متأكدًا.")) {
                return;
              }
              setSavedRuns([]);
              setDraft(null);
              setToast("تم مسح المجموعة المحلية.");
            }}
          >
            مسح المجموعة
          </button>
        </div>

        {savedRuns.length === 0 ? (
          <div className="empty-state">
            لا توجد جلسات محفوظة. جهّز صوتًا، شغّل الفحص، ثم احفظ النتيجة.
          </div>
        ) : (
          <div className="saved-list">
            {savedRuns.map((run) => {
              const summary = summarizeRun(run);
              return (
                <article className="saved-card" key={run.id}>
                  <div className="saved-main">
                    <div className="saved-title">
                      <strong>{formatDate(run.createdAt)}</strong>
                      <span className={`quality-tag quality-${run.expectedQuality}`}>
                        {expectedQualityLabel(run.expectedQuality)}
                      </span>
                      <span className="saved-tier">{run.tier}</span>
                    </div>
                    <p>
                      سورة {run.passage.surah} · الآيات {run.passage.fromAyah}–
                      {run.passage.toAyah} · {run.reciterLabel || run.source.label} ·{" "}
                      {run.source.durationSec.toFixed(1)} ث
                    </p>
                    <p className="saved-counts">
                      <span className="count-ok">{summary.tp} حقيقي</span>
                      <span className="count-bad">{summary.fp} خاطئ</span>
                      <span className="count-missed">{summary.fn} فائت</span>
                      <span>{summary.unsure + summary.unjudged} بانتظار الحكم</span>
                      <span>RTF {run.metrics.rtf.toFixed(2)}</span>
                    </p>
                  </div>
                  <div className="saved-actions">
                    <button
                      type="button"
                      className="mini-button"
                      onClick={() => loadSavedRun(run)}
                    >
                      تعديل الوسم
                    </button>
                    <button
                      type="button"
                      className="mini-button danger-button"
                      onClick={() => deleteSavedRun(run)}
                    >
                      حذف
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <details className="protocol">
          <summary>بروتوكول المعايرة المختصر</summary>
          <ol>
            <li>
              ابدأ بتلاوات مرجعية سليمة (٣ قراء × ٣ سور على الأقل) وسجّل كل إنذار
              خاطئ.
            </li>
            <li>
              أضف تسجيلات لأخطاء معروفة: مدّ مقصود، شدة ناقصة، مخرج مبدّل، غنة
              ناقصة، قلقلة خاطئة. سجّل الموضع البشري الدقيق.
            </li>
            <li>
              استخدم «التقاط متساهل» لزيادة الاستدعاء، ثم احكم بشريًا على كل تنبيه
              وأضف ما فات المحرك.
            </li>
            <li>
              صدّر JSON وشغّل{" "}
              <code>node scripts/analyze-tajweed-calibration.mjs export.json</code>.
            </li>
            <li>
              كرّر على الأقل ٢٠–٣٠ عينة لكل فئة قبل اعتماد أي حد أو عرض الفئة
              للمستخدم.
            </li>
            <li>
              أعد قياس الأداء على هاتف أندرويد حقيقي؛ أرقام سطح المكتب لا تكفي.
            </li>
          </ol>
        </details>
      </section>

      <footer className="cal-footer">
        <span>
          رَتِيل V2 · أداة معايرة التجويد · Tilawa 2.4.0 · {environment.userAgent}
        </span>
        <span>
          COOP/COEP: {environment.crossOriginIsolated ? "مفعّل" : "غير مفعّل"} ·
          الذاكرة المشتركة:{" "}
          {typeof SharedArrayBuffer === "undefined" ? "غير متاحة" : "متاحة"}
        </span>
      </footer>

      {toast ? <div className="cal-toast">{toast}</div> : null}
    </div>
  );
}
