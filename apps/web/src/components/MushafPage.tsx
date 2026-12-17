import { Fragment } from "react";
import type { CSSProperties } from "react";
import type { PageAyah } from "../lib/quran";
import { formatArabicDigits, wordLocation } from "../lib/quran";
import type {
  DisplayMistake,
  DisplayTajweedEvent,
  Passage,
} from "../hooks/useTilawaSession";
import { PRONUNCIATION_LABELS, tajweedTone } from "../lib/tajweed";

interface MushafPageProps {
  page: number;
  entries: PageAyah[];
  observed: string | null;
  expected: string | null;
  mistakes: Map<string, DisplayMistake>;
  tajweed: Map<string, DisplayTajweedEvent>;
  listening: boolean;
  tasmiSubMode: "free" | "specific" | null;
  passage: Passage | null;
  revealedWordLocations: Set<string>;
  hintedWordLocations: Set<string>;
  onRevealHintWord: (location: string) => void;
  hintsEnabled: boolean;
  revealAll: boolean;
}

function wordClass(
  location: string,
  observed: string | null,
  expected: string | null,
  mistakes: Map<string, DisplayMistake>,
  tajweed: DisplayTajweedEvent | undefined,
  hintedWordLocations: Set<string>,
  masked: boolean,
): string {
  const classes = ["q-word"];
  if (location === observed) classes.push("is-observed");
  if (location === expected) classes.push("is-expected");
  const mistake = mistakes.get(location);
  if (mistake) {
    classes.push(mistake.state === "confirmed" ? "is-wrong" : "is-due");
  }
  if (tajweed) {
    classes.push("is-tajweed", `tajweed-${tajweedTone(tajweed.errorClass)}`);
  }
  if (hintedWordLocations.has(location)) classes.push("is-hinted");
  if (masked) classes.push("is-masked");
  return classes.join(" ");
}

export function MushafPage({
  page,
  entries,
  observed,
  expected,
  mistakes,
  tajweed,
  listening,
  tasmiSubMode,
  passage,
  revealedWordLocations,
  hintedWordLocations,
  onRevealHintWord,
  hintsEnabled,
  revealAll,
}: MushafPageProps) {
  const first = entries[0];
  const last = entries[entries.length - 1];
  const surahNames = [...new Set(entries.map((entry) => entry.surah.name))];

  // Short pages get a larger hand-writing scale, dense pages a smaller one, so
  // every page fills roughly the same frame without a line-by-line layout file.
  const charCount = entries.reduce(
    (total, entry) =>
      total + entry.ayah.words.reduce((sum, word) => sum + word.length, 0),
    0,
  );
  const pageScale = Math.min(1.15, Math.max(0.8, Math.sqrt(430 / Math.max(140, charCount))));
  const pageStyle = { "--page-scale": pageScale.toFixed(3) } as CSSProperties;

  return (
    <section
      className={`mushaf-page ${listening ? "is-live" : ""}`}
      aria-label={`صفحة ${page}`}
      style={pageStyle}
    >
      <div className="mushaf-page-inner">
        <header className="page-meta">
          <span className="page-meta-juz">
            {first ? `الجزء ${formatArabicDigits(first.ayah.juz)}` : "المصحف الشريف"}
          </span>
          <span className="page-meta-surah">
            {surahNames.length === 1
              ? surahNames[0]
              : surahNames.length > 1
                ? `${surahNames[0]} — ${surahNames[surahNames.length - 1]}`
                : "اختر صفحة"}
          </span>
        </header>

        <div className="mushaf-text">
          {entries.length === 0 ? (
            <div className="mushaf-empty">لا توجد بيانات لهذه الصفحة.</div>
          ) : (
            entries.map((entry, index) => {
              const previous = entries[index - 1];
              const isSurahStart = !previous || previous.surah.number !== entry.surah.number;
              const isFirstAyah = entry.ayah.number === 1;
              const showFullHeader = isSurahStart && isFirstAyah;
              const showContinuation = isSurahStart && !isFirstAyah;

              return (
                <Fragment key={`${entry.surah.number}:${entry.ayah.number}`}>
                  {showFullHeader ? (
                    <div className="surah-band">
                      <span className="surah-band-line" />
                      <span className="surah-band-name">{entry.surah.name}</span>
                      <span className="surah-band-line" />
                    </div>
                  ) : null}

                  {showContinuation ? (
                    <div className="surah-continuation">تكملة {entry.surah.name}</div>
                  ) : null}

                  {showFullHeader && entry.surah.number !== 1 && entry.surah.number !== 9 ? (
                    <div className="bismillah">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>
                  ) : null}

                  <span className="ayah">
                    {entry.ayah.words.map((word, wordIndex) => {
                      const location = wordLocation({
                        surah: entry.surah.number,
                        ayah: entry.ayah.number,
                        word: wordIndex + 1,
                      });
                      const inTasmiPassage =
                        passage?.surah === entry.surah.number &&
                        entry.ayah.number >= passage.fromAyah &&
                        entry.ayah.number <= passage.toAyah;
                      const masked =
                        !revealAll &&
                        ((tasmiSubMode === "specific" &&
                            inTasmiPassage &&
                            !revealedWordLocations.has(location)) ||
                          (tasmiSubMode === "free" &&
                            !revealedWordLocations.has(location)));
                      // Never leak a tajweed marker through a masked word.
                      const tajweedEvent = masked ? undefined : tajweed.get(location);
                      const tajweedNote = tajweedEvent
                        ? ` · تنبيه تجويد: ${PRONUNCIATION_LABELS[tajweedEvent.errorClass]}`
                        : "";
                      return (
                        <span
                          key={location}
                          className={wordClass(
                            location,
                            observed,
                            expected,
                            mistakes,
                            tajweedEvent,
                            hintedWordLocations,
                            masked,
                          )}
                          data-loc={location}
                          title={
                            masked && hintsEnabled
                              ? "انقر لكشف هذه الكلمة كتلميح"
                              : `${entry.surah.name} · ${formatArabicDigits(entry.ayah.number)} · كلمة ${formatArabicDigits(wordIndex + 1)}${tajweedNote}`
                          }
                          role={masked && hintsEnabled ? "button" : undefined}
                          tabIndex={masked && hintsEnabled ? 0 : undefined}
                          aria-label={
                            masked && hintsEnabled
                              ? `كلمة مخفية من ${entry.surah.name}، الآية ${formatArabicDigits(entry.ayah.number)}. انقر لكشفها كتلميح.`
                              : undefined
                          }
                          aria-hidden={masked && !hintsEnabled}
                          onClick={
                            masked && hintsEnabled ? () => onRevealHintWord(location) : undefined
                          }
                          onKeyDown={
                            masked && hintsEnabled
                              ? (event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    onRevealHintWord(location);
                                  }
                                }
                              : undefined
                          }
                        >
                          {word}{" "}
                        </span>
                      );
                    })}
                    <span className="ayah-number">
                      ﴿{formatArabicDigits(entry.ayah.number)}﴾
                    </span>{" "}
                  </span>
                </Fragment>
              );
            })
          )}
        </div>

        <footer className="page-footer">
          <span>{last ? last.surah.name : ""}</span>
          <span className="page-number">﴿{formatArabicDigits(page)}﴾</span>
          <span>{first ? `الجزء ${formatArabicDigits(first.ayah.juz)}` : ""}</span>
        </footer>
      </div>
    </section>
  );
}
