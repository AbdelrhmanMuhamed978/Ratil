import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { WordRef } from "@tilawa/core";
import type { Surah } from "../lib/quran";
import { ayahLocation, formatArabicDigits } from "../lib/quran";
import Loader from "./kokonutui/loader";
import type { MushafPageLayout } from "../lib/mushafLayout";
import {
  isQcfPageFontLoaded,
  loadQcfPageFont,
  preloadAdjacentQcfFonts,
  qcfPageFontFamily,
} from "../lib/qcfFontLoader";
import { resolveTokenVisualState } from "../lib/wordMapping";
import type {
  DisplayMistake,
  DisplayTajweedEvent,
  Passage,
} from "../hooks/useTilawaSession";
import { errorLabel } from "../lib/format";
import { PRONUNCIATION_LABELS } from "../lib/tajweed";

/** Canonical printed Madinah Mushaf leaf dimensions (locked ratio 1 : 1.486). */
const CANONICAL_PAGE_WIDTH = 560;
const CANONICAL_PAGE_HEIGHT = 832;

export interface MushafPageProps {
  page: number;
  pageLayout: MushafPageLayout | null;
  fontBaseUrl?: string;
  surahByNumber: Map<number, Surah> | null;
  observed: string | null;
  expected: string | null;
  observedWordLocations: Set<string>;
  mistakes: Map<string, DisplayMistake>;
  tajweed: Map<string, DisplayTajweedEvent>;
  listening: boolean;
  positionUncertain?: boolean;
  focusedAyah?: string | null;
  selectedMistakeLoc?: string | null;
  bookmarkedAyahs?: Set<string>;
  tasmiSubMode: "free" | "specific" | null;
  passage: Passage | null;
  /** Optional active guided-hifz chunk: dims verses outside the chunk while preserving exact 15-line geometry */
  guidedFocusPassage?: Passage | null;
  revealedWordLocations: Set<string>;
  /** Monotonic high-water mark: reveals all words at or before this position across the Mushaf */
  revealUpToWord?: WordRef | null;
  hintedWordLocations: Set<string>;
  onRevealHintWord: (location: string) => void;
  onSelectMistake?: (mistake: DisplayMistake) => void;
  onSelectAyah?: (surah: number, ayah: number) => void;
  hintsEnabled: boolean;
  revealAll: boolean;
}

function SurahWingOrnament({
  side,
  label,
}: {
  side: "right" | "left";
  label?: string;
}) {
  return (
    <div className={`surah-wing is-${side}`}>
      <svg
        className="surah-wing-svg"
        viewBox="0 0 120 44"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2 5H104C111 5 116 12 116 22C116 32 111 39 104 39H2"
          stroke="currentColor"
          strokeWidth="1.2"
          opacity="0.72"
        />
        <path
          d="M6 9H96C104 9 109 14 109 22C109 30 104 35 96 35H6"
          stroke="currentColor"
          strokeWidth="0.9"
          opacity="0.45"
        />
        <path
          d="M12 22L19 14L26 22L19 30L12 22Z"
          stroke="currentColor"
          strokeWidth="1.15"
          fill="currentColor"
          fillOpacity="0.1"
        />
        <circle cx="19" cy="22" r="2" fill="currentColor" opacity="0.85" />
        <path
          d="M110 22L118 17.5L118 26.5L110 22Z"
          fill="currentColor"
          opacity="0.55"
        />
      </svg>
      {label ? <span className="surah-wing-label">{label}</span> : null}
    </div>
  );
}

function FallbackAyahMarker({ ayahNumber }: { ayahNumber: number }) {
  return (
    <span className={`ayah-marker ${ayahNumber >= 100 ? "is-three-digit" : ""}`}>
      <svg className="ayah-marker-svg" viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path
          d="M20 2.5C22.4 5.4 25.4 6.2 29.5 6.8C30.4 10.6 31.6 13.4 35.2 15.8C34.4 18.6 34.4 21.4 35.2 24.2C31.6 26.6 30.4 29.4 29.5 33.2C25.4 33.8 22.4 34.6 20 37.5C17.6 34.6 14.6 33.8 10.5 33.2C9.6 29.4 8.4 26.6 4.8 24.2C5.6 21.4 5.6 18.6 4.8 15.8C8.4 13.4 9.6 10.6 10.5 6.8C14.6 6.2 17.6 5.4 20 2.5Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="20" r="12.2" stroke="currentColor" strokeWidth="1.05" opacity="0.55" />
      </svg>
      <span className="ayah-marker-num">{formatArabicDigits(ayahNumber)}</span>
    </span>
  );
}

export const MushafPage = memo(function MushafPage({
  page,
  pageLayout,
  fontBaseUrl,
  surahByNumber,
  observed,
  expected,
  observedWordLocations,
  mistakes,
  tajweed,
  listening,
  positionUncertain = false,
  focusedAyah = null,
  selectedMistakeLoc = null,
  bookmarkedAyahs,
  tasmiSubMode,
  passage,
  guidedFocusPassage = null,
  revealedWordLocations,
  revealUpToWord = null,
  hintedWordLocations,
  onRevealHintWord,
  onSelectMistake,
  onSelectAyah,
  hintsEnabled,
  revealAll,
}: MushafPageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [qcfLoaded, setQcfLoaded] = useState(() => isQcfPageFontLoaded(page));

  // Guard against any dense line ever clipping horizontally (especially during
  // offline fallback) without ever moving words to another line.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !pageLayout) return;
    const basePx = qcfLoaded
      ? page <= 2
        ? 24.5
        : 22.8
      : page <= 2
        ? 23
        : 20.5;
    const lines = grid.querySelectorAll<HTMLElement>(".mushaf-line.is-ayah-line");
    for (const lineEl of lines) {
      lineEl.style.fontSize = `${basePx}px`;
      if (lineEl.scrollWidth > lineEl.clientWidth + 1 && lineEl.clientWidth > 0) {
        const ratio = (lineEl.clientWidth - 2) / lineEl.scrollWidth;
        lineEl.style.fontSize = `${Math.max(14, basePx * ratio).toFixed(2)}px`;
      }
    }
  }, [page, pageLayout, qcfLoaded]);

  // Load official KFGQPC QCF V2 page font and silently warm page ± 1
  useEffect(() => {
    let active = true;
    setQcfLoaded(isQcfPageFontLoaded(page));
    void loadQcfPageFont(page, fontBaseUrl).then((ok) => {
      if (active) setQcfLoaded(ok);
    });
    preloadAdjacentQcfFonts(page, fontBaseUrl);
    return () => {
      active = false;
    };
  }, [fontBaseUrl, page]);

  // Proportionally scale the fixed 560×832 Madinah Mushaf leaf to fit any
  // viewport width without ever reflowing words across lines.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const updateScale = () => {
      const availableWidth = host.clientWidth;
      if (availableWidth <= 0) return;
      const maxScale = window.innerWidth >= 1200 ? 1.2 : 1.12;
      const nextScale = Math.min(maxScale, availableWidth / CANONICAL_PAGE_WIDTH);
      setScale(nextScale);
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(host);
    window.addEventListener("resize", updateScale);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateScale);
    };
  }, []);

  const isOpeningPage = page === 1 || page === 2;
  const surahNames = pageLayout
    ? pageLayout.s
        .map((num) => surahByNumber?.get(num)?.name)
        .filter((name): name is string => Boolean(name))
    : [];

  const qcfFamily = qcfPageFontFamily(page);
  const lineFontStyle: CSSProperties = qcfLoaded
    ? { fontFamily: `"${qcfFamily}", "KFGQPC Uthmanic Hafs", "Amiri Quran", serif` }
    : { fontFamily: `"KFGQPC Uthmanic Hafs", "Amiri Quran", serif` };

  const scaledHeight = Math.round(CANONICAL_PAGE_HEIGHT * scale);

  return (
    <div
      ref={hostRef}
      className="mushaf-scale-host"
      style={{ height: `${scaledHeight}px` }}
    >
      <section
        className={`mushaf-page ${listening ? "is-live" : ""} ${
          positionUncertain ? "is-uncertain-tracking" : ""
        } ${isOpeningPage ? "is-opening-page" : ""} ${
          qcfLoaded ? "is-qcf-v2" : "is-hafs-fallback"
        }`}
        aria-label={`صفحة ${formatArabicDigits(page)} من مصحف المدينة النبوية`}
        style={{
          width: `${CANONICAL_PAGE_WIDTH}px`,
          height: `${CANONICAL_PAGE_HEIGHT}px`,
          transform: `scale(${scale.toFixed(4)})`,
        }}
      >
        <div className="mushaf-page-inner">
          <header className="page-meta">
            <div className="page-meta-group">
              <span className="page-meta-juz">
                {pageLayout ? `الجزء ${formatArabicDigits(pageLayout.j)}` : "المصحف الشريف"}
              </span>
              {pageLayout ? (
                <>
                  <span className="page-meta-sep" aria-hidden="true">•</span>
                  <span className="page-meta-hizb">
                    الحزب {formatArabicDigits(pageLayout.h)}
                  </span>
                </>
              ) : null}
            </div>
            <span className="page-meta-surah">
              {surahNames.length === 1
                ? surahNames[0]
                : surahNames.length > 1
                  ? `${surahNames[0]} — ${surahNames[surahNames.length - 1]}`
                  : "المصحف الشريف"}
            </span>
          </header>

          <div
            ref={gridRef}
            className={`mushaf-lines-grid ${isOpeningPage ? "is-opening-grid" : ""}`}
            data-page={page}
          >
            {!pageLayout || pageLayout.lines.length === 0 ? (
              <div className="mushaf-empty">
                <Loader
                  size="sm"
                  title="جارٍ تحميل تخطيط مصحف المدينة..."
                  subtitle=""
                />
              </div>
            ) : (
              pageLayout.lines.map((line) => {
                if (line.t === "surah") {
                  const surahObj = surahByNumber?.get(line.s);
                  const revLabel = surahObj?.revelationType
                    ? surahObj.revelationType === "Meccan" ||
                      surahObj.revelationType === "مكية"
                      ? "مكية"
                      : "مدنية"
                    : `سورة ${formatArabicDigits(line.s)}`;
                  return (
                    <div
                      key={`L${line.n}:surah:${line.s}`}
                      className="mushaf-line is-surah-line"
                      data-line={line.n}
                      role="heading"
                      aria-level={2}
                    >
                      <div className="surah-banner">
                        <SurahWingOrnament side="right" label={revLabel} />
                        <div className="surah-cartouche">
                          <span className="surah-cartouche-pin is-top" aria-hidden="true" />
                          <span className="surah-header-name">
                            {surahObj?.name ?? `سورة ${formatArabicDigits(line.s)}`}
                          </span>
                          <span className="surah-cartouche-pin is-bottom" aria-hidden="true" />
                        </div>
                        <SurahWingOrnament
                          side="left"
                          label={
                            surahObj
                              ? `${formatArabicDigits(surahObj.ayahs.length)} آية`
                              : undefined
                          }
                        />
                      </div>
                    </div>
                  );
                }

                if (line.t === "bismillah") {
                  return (
                    <div
                      key={`L${line.n}:bismillah:${line.s}`}
                      className="mushaf-line is-bismillah-line"
                      data-line={line.n}
                      aria-label="بسم الله الرحمن الرحيم"
                    >
                      <span className="bismillah-line-text">
                        بِسْــــــــــمِ ٱللَّهِ ٱلرَّحْمَــــــٰنِ ٱلرَّحِــــــــــيمِ
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={`L${line.n}:ayah`}
                    className={`mushaf-line is-ayah-line ${
                      line.c ? "is-centered-line" : "is-justified-line"
                    }`}
                    data-line={line.n}
                    style={lineFontStyle}
                  >
                    {line.w.map((token, idx) => {
                      const currentAyahKey = ayahLocation(token.s, token.a);
                      const isFocusedAyah = focusedAyah === currentAyahKey;
                      const isBookmarked = bookmarkedAyahs?.has(currentAyahKey) ?? false;
                      const isOutsideGuided =
                        Boolean(guidedFocusPassage) &&
                        !(
                          token.s === guidedFocusPassage!.surah &&
                          token.a >= guidedFocusPassage!.fromAyah &&
                          token.a <= guidedFocusPassage!.toAyah
                        );

                      if (token.e === 1) {
                        const surahName =
                          surahByNumber?.get(token.s)?.name ??
                          `سورة ${formatArabicDigits(token.s)}`;
                        return (
                          <span
                            key={`${token.s}:${token.a}:end:${idx}`}
                            className={`mushaf-end-token ${
                              isFocusedAyah ? "is-focused-ayah-tok" : ""
                            } ${isBookmarked ? "is-bookmarked" : ""} ${
                              isOutsideGuided ? "is-outside-guided" : ""
                            }`}
                            data-ayah={currentAyahKey}
                            role={onSelectAyah ? "button" : undefined}
                            tabIndex={onSelectAyah ? 0 : undefined}
                            title={`${surahName} · الآية ${formatArabicDigits(token.a)} (انقر لحفظ علامة مرجعية)`}
                            aria-label={`نهاية الآية ${formatArabicDigits(token.a)} من ${surahName}`}
                            onClick={
                              onSelectAyah
                                ? () => onSelectAyah(token.s, token.a)
                                : undefined
                            }
                            onKeyDown={
                              onSelectAyah
                                ? (event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      onSelectAyah(token.s, token.a);
                                    }
                                  }
                                : undefined
                            }
                          >
                            {qcfLoaded ? token.k : <FallbackAyahMarker ayahNumber={token.a} />}
                          </span>
                        );
                      }

                      const resolved = resolveTokenVisualState(token, {
                        observed,
                        expected,
                        observedWordLocations,
                        mistakes,
                        tajweed,
                        tasmiSubMode,
                        passage,
                        revealedWordLocations,
                        revealUpToWord,
                        hintedWordLocations,
                        selectedMistakeLoc,
                        revealAll,
                      });

                      const clickableHint = resolved.masked && hintsEnabled;
                      const clickableMistake = Boolean(
                        resolved.mistake &&
                          resolved.mistake.state === "confirmed" &&
                          onSelectMistake,
                      );
                      const interactive = clickableHint || clickableMistake;
                      const surahName =
                        surahByNumber?.get(token.s)?.name ??
                        `سورة ${formatArabicDigits(token.s)}`;
                      const mistakeNote = resolved.mistake
                        ? ` · ${errorLabel(resolved.mistake.errorClass)}`
                        : "";
                      const tajweedNote = resolved.tajweed
                        ? ` · تجويد: ${PRONUNCIATION_LABELS[resolved.tajweed.errorClass]}`
                        : "";

                      return (
                        <span
                          key={`${token.s}:${token.a}:${token.i}:${idx}`}
                          className={`${resolved.className} ${
                            isFocusedAyah ? "is-focused-ayah-tok" : ""
                          } ${isOutsideGuided ? "is-outside-guided" : ""}`}
                          data-loc={resolved.primaryLoc}
                          data-ayah={currentAyahKey}
                          data-line={line.n}
                          data-page={page}
                          data-state={resolved.state}
                          title={
                            clickableHint
                              ? "انقر لكشف هذه الكلمة كتلميح"
                              : clickableMistake
                                ? `${errorLabel(resolved.mistake!.errorClass)} — انقر لعرض التفاصيل`
                                : `${surahName} · الآية ${formatArabicDigits(token.a)} · ${token.u}${mistakeNote}${tajweedNote}`
                          }
                          role={interactive ? "button" : undefined}
                          tabIndex={interactive ? 0 : undefined}
                          aria-label={
                            clickableHint
                              ? `كلمة مخفية من ${surahName}، الآية ${formatArabicDigits(token.a)}. انقر لكشفها.`
                              : `${token.u}${mistakeNote}`
                          }
                          aria-hidden={resolved.masked && !hintsEnabled}
                          onClick={
                            clickableHint
                              ? () => onRevealHintWord(resolved.primaryLoc)
                              : clickableMistake
                                ? () => onSelectMistake?.(resolved.mistake!)
                                : undefined
                          }
                          onKeyDown={
                            interactive
                              ? (event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    if (clickableHint) onRevealHintWord(resolved.primaryLoc);
                                    else if (clickableMistake && resolved.mistake) {
                                      onSelectMistake?.(resolved.mistake);
                                    }
                                  }
                                }
                              : undefined
                          }
                        >
                          {qcfLoaded ? token.k : token.u}
                        </span>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>

          <footer className="page-footer">
            <span className="page-footer-side">
              {surahNames[surahNames.length - 1] ?? ""}
            </span>
            <span className="page-number" aria-label={`صفحة ${formatArabicDigits(page)}`}>
              {formatArabicDigits(page)}
            </span>
            <span className="page-footer-side">
              {pageLayout ? `الجزء ${formatArabicDigits(pageLayout.j)}` : ""}
            </span>
          </footer>
        </div>
      </section>
    </div>
  );
});
