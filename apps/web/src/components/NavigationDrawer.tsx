import { useEffect, useMemo, useRef, useState } from "react";
import type { QuranData, QuranIndex } from "../lib/quran";
import {
  clampPage,
  formatArabicDigits,
  normalizeArabicForSearch,
  pageOfAyah,
  searchQuran,
  TOTAL_PAGES,
} from "../lib/quran";
import type { LastReadingPosition, QuranBookmark } from "../lib/bookmarks";
import type { ProgressTrack } from "../lib/surahProgress";
import {
  BookmarkFilledIcon,
  BookmarkIcon,
  BookOpenIcon,
  CloseIcon,
  CompassIcon,
  ListIcon,
  MapPinIcon,
  SearchIcon,
  TrashIcon,
} from "./Icons";

export type NavigationTab = "surahs" | "juz" | "search" | "bookmarks";

interface NavigationDrawerProps {
  open: boolean;
  initialTab: NavigationTab;
  onClose: () => void;
  data: QuranData | null;
  index: QuranIndex | null;
  currentPage: number;
  currentSurahNumber: number;
  currentPageBookmarked: boolean;
  bookmarks: QuranBookmark[];
  lastPosition: LastReadingPosition | null;
  progressTrack: ProgressTrack;
  surahProgress: Record<number, number>;
  onResetSurahProgress: () => void;
  onJumpToPage: (page: number) => void;
  onJumpToAyah: (surah: number, ayah: number) => void;
  onToggleCurrentPageBookmark: () => void;
  onRemoveBookmark: (id: string) => void;
}

export function NavigationDrawer({
  open,
  initialTab,
  onClose,
  data,
  index,
  currentPage,
  currentSurahNumber,
  currentPageBookmarked,
  bookmarks,
  lastPosition,
  progressTrack,
  surahProgress,
  onResetSurahProgress,
  onJumpToPage,
  onJumpToAyah,
  onToggleCurrentPageBookmark,
  onRemoveBookmark,
}: NavigationDrawerProps) {
  const [tab, setTab] = useState<NavigationTab>(initialTab);
  const [surahFilter, setSurahFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [jumpPageInput, setJumpPageInput] = useState(String(currentPage));
  const [jumpSurah, setJumpSurah] = useState(currentSurahNumber);
  const [jumpAyah, setJumpAyah] = useState("1");
  const [confirmResetProgress, setConfirmResetProgress] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setJumpPageInput(String(currentPage));
      setJumpSurah(currentSurahNumber);
      setConfirmResetProgress(false);
    }
  }, [open, initialTab, currentPage, currentSurahNumber]);

  useEffect(() => {
    if (open && tab === "search") {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [open, tab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const filteredSurahs = useMemo(() => {
    if (!data) return [];
    const q = normalizeArabicForSearch(surahFilter);
    if (!q) return data.surahs;
    return data.surahs.filter(
      (surah) =>
        normalizeArabicForSearch(surah.name).includes(q) ||
        surah.englishName.toLowerCase().includes(q) ||
        String(surah.number) === surahFilter.trim(),
    );
  }, [data, surahFilter]);

  const searchHits = useMemo(() => {
    if (!data || !index || !searchQuery.trim()) return [];
    return searchQuran(data, index, searchQuery, 40);
  }, [data, index, searchQuery]);

  const selectedJumpSurahObj = useMemo(
    () => data?.surahs.find((s) => s.number === jumpSurah) ?? data?.surahs[0] ?? null,
    [data, jumpSurah],
  );

  if (!open) return null;

  function handlePageJumpSubmit(event: React.FormEvent) {
    event.preventDefault();
    const num = clampPage(Number(jumpPageInput));
    onJumpToPage(num);
    onClose();
  }

  function handleAyahJumpSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedJumpSurahObj) return;
    const max = selectedJumpSurahObj.ayahs.length;
    const num = Math.max(1, Math.min(max, Math.trunc(Number(jumpAyah) || 1)));
    onJumpToAyah(selectedJumpSurahObj.number, num);
    onClose();
  }

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="drawer-sheet is-nav-drawer"
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label="التنقل في المصحف الشريف"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="drawer-header">
          <div className="drawer-title">
            <BookOpenIcon size={19} />
            <h2>فهرس المصحف والتنقل</h2>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            aria-label="إغلاق نافذة التنقل"
            title="إغلاق"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <nav className="drawer-tabs" role="tablist" aria-label="أقسام التنقل">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "surahs"}
            className={tab === "surahs" ? "is-active" : ""}
            onClick={() => setTab("surahs")}
          >
            <ListIcon size={15} />
            <span>السور</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "juz"}
            className={tab === "juz" ? "is-active" : ""}
            onClick={() => setTab("juz")}
          >
            <CompassIcon size={15} />
            <span>الأجزاء والانتقال</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "search"}
            className={tab === "search" ? "is-active" : ""}
            onClick={() => setTab("search")}
          >
            <SearchIcon size={15} />
            <span>بحث</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "bookmarks"}
            className={tab === "bookmarks" ? "is-active" : ""}
            onClick={() => setTab("bookmarks")}
          >
            <BookmarkIcon size={15} />
            <span>العلامات</span>
            {bookmarks.length > 0 ? (
              <span className="drawer-badge">{formatArabicDigits(bookmarks.length)}</span>
            ) : null}
          </button>
        </nav>

        <div className="drawer-body">
          {tab === "surahs" ? (
            <div className="nav-section">
              <div className="nav-search-box">
                <SearchIcon size={16} />
                <input
                  type="search"
                  value={surahFilter}
                  onChange={(event) => setSurahFilter(event.target.value)}
                  placeholder="تصفية السور بالاسم أو الرقم..."
                  aria-label="تصفية السور"
                />
              </div>

              <ul className="surah-list" role="list">
                {filteredSurahs.map((surah) => {
                  const firstPage = index?.surahFirstPage.get(surah.number) ?? 1;
                  const isCurrent = surah.number === currentSurahNumber;
                  const revLabel =
                    surah.revelationType === "Meccan" || surah.revelationType === "مكية"
                      ? "مكية"
                      : surah.revelationType
                        ? "مدنية"
                        : null;
                  const reachedAyah = Math.min(
                    surah.ayahs.length,
                    surahProgress[surah.number] ?? 0,
                  );
                  const progressFraction =
                    reachedAyah > 0 && surah.ayahs.length > 0
                      ? Math.min(1, reachedAyah / surah.ayahs.length)
                      : 0;
                  const progressTitle =
                    reachedAyah > 0
                      ? `${progressTrack === "reading" ? "التلاوة والمراجعة" : "التسميع والحفظ"}: حتى الآية ${formatArabicDigits(reachedAyah)} من ${formatArabicDigits(surah.ayahs.length)}`
                      : undefined;
                  return (
                    <li key={surah.number}>
                      <button
                        type="button"
                        className={`surah-row ${isCurrent ? "is-current" : ""} ${
                          reachedAyah > 0 ? "has-progress" : ""
                        }`}
                        title={progressTitle}
                        onClick={() => {
                          onJumpToAyah(surah.number, 1);
                          onClose();
                        }}
                      >
                        <span className="surah-num-badge">
                          {formatArabicDigits(surah.number)}
                        </span>
                        <span className="surah-row-info">
                          <strong>{surah.name}</strong>
                          <small>
                            {formatArabicDigits(surah.ayahs.length)} آية
                            {revLabel ? ` · ${revLabel}` : ""}
                          </small>
                        </span>
                        <span className="surah-row-page">
                          ص {formatArabicDigits(firstPage)}
                        </span>
                        {reachedAyah > 0 ? (
                          <span
                            className="surah-progress-track"
                            role="progressbar"
                            aria-label={progressTitle}
                            aria-valuemin={0}
                            aria-valuemax={surah.ayahs.length}
                            aria-valuenow={reachedAyah}
                          >
                            <span
                              className={`surah-progress-fill is-${progressTrack}`}
                              style={{ width: `${Math.max(4, Math.round(progressFraction * 100))}%` }}
                            />
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>

              {Object.keys(surahProgress).length > 0 ? (
                <div className="surah-progress-reset-wrap">
                  {confirmResetProgress ? (
                    <div
                      className="surah-progress-reset-confirm"
                      role="group"
                      aria-label="تأكيد تصفير تقدم السور"
                    >
                      <span>
                        تصفير تقدم {progressTrack === "reading" ? "التلاوة والمراجعة" : "التسميع والحفظ"}؟
                      </span>
                      <div className="surah-progress-reset-actions">
                        <button
                          type="button"
                          className="is-danger"
                          onClick={() => {
                            onResetSurahProgress();
                            setConfirmResetProgress(false);
                          }}
                        >
                          نعم، صفّر
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetProgress(false)}
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="surah-progress-reset-btn"
                      onClick={() => setConfirmResetProgress(true)}
                    >
                      <TrashIcon size={13} />
                      <span>
                        تصفير تقدم {progressTrack === "reading" ? "التلاوة والمراجعة" : "التسميع والحفظ"}
                      </span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "juz" ? (
            <div className="nav-section">
              <div className="nav-quick-jumps">
                <form className="quick-jump-card" onSubmit={handlePageJumpSubmit}>
                  <label htmlFor="nav-page-jump">الانتقال إلى صفحة</label>
                  <div className="quick-jump-row">
                    <input
                      id="nav-page-jump"
                      type="number"
                      min={1}
                      max={TOTAL_PAGES}
                      value={jumpPageInput}
                      onChange={(event) => setJumpPageInput(event.target.value)}
                    />
                    <span className="quick-jump-max">/ {formatArabicDigits(TOTAL_PAGES)}</span>
                    <button type="submit" className="btn-emerald-sm">
                      انتقال
                    </button>
                  </div>
                </form>

                <form className="quick-jump-card" onSubmit={handleAyahJumpSubmit}>
                  <label htmlFor="nav-surah-jump">الانتقال إلى آية محددة</label>
                  <div className="quick-jump-verse-row">
                    <select
                      id="nav-surah-jump"
                      value={jumpSurah}
                      onChange={(event) => {
                        setJumpSurah(Number(event.target.value));
                        setJumpAyah("1");
                      }}
                    >
                      {data?.surahs.map((s) => (
                        <option key={s.number} value={s.number}>
                          {formatArabicDigits(s.number)}. {s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={selectedJumpSurahObj?.ayahs.length ?? 7}
                      value={jumpAyah}
                      onChange={(event) => setJumpAyah(event.target.value)}
                      aria-label="رقم الآية"
                      placeholder="الآية"
                    />
                    <button type="submit" className="btn-emerald-sm">
                      انتقال
                    </button>
                  </div>
                </form>
              </div>

              <h3 className="nav-subheading">الأجزاء الثلاثون</h3>
              <ul className="juz-grid" role="list">
                {index?.juzList.map((juz) => {
                  const isCurrent =
                    currentPage >= juz.startPage && currentPage <= juz.endPage;
                  return (
                    <li key={juz.number}>
                      <button
                        type="button"
                        className={`juz-card ${isCurrent ? "is-current" : ""}`}
                        onClick={() => {
                          onJumpToPage(juz.startPage);
                          onClose();
                        }}
                      >
                        <div className="juz-card-head">
                          <strong>الجزء {formatArabicDigits(juz.number)}</strong>
                          <span>ص {formatArabicDigits(juz.startPage)}</span>
                        </div>
                        <small>
                          {juz.firstSurah.name} · آية {formatArabicDigits(juz.firstAyah)}
                        </small>
                        <span className="juz-hizb-tag">
                          الحزبان {formatArabicDigits(juz.startHizb)}–{formatArabicDigits(juz.endHizb)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {tab === "search" ? (
            <div className="nav-section">
              <div className="nav-search-box">
                <SearchIcon size={16} />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="ابحث عن سورة أو كلمة في آية، أو اكتب 2:255..."
                  aria-label="البحث في القرآن الكريم"
                />
              </div>

              {!searchQuery.trim() ? (
                <div className="nav-empty-hint">
                  <SearchIcon size={24} />
                  <p>ابحث في السور والآيات بدون الحاجة إلى التشكيل.</p>
                  <small>مثال: «الله لا اله الا هو» أو «يس» أو «2:255»</small>
                </div>
              ) : searchHits.length === 0 ? (
                <div className="nav-empty-hint">
                  <p>لم يُعثر على نتائج مطابقة لـ «{searchQuery}».</p>
                </div>
              ) : (
                <ul className="search-results" role="list">
                  {searchHits.map((hit) => (
                    <li key={`${hit.kind}:${hit.surah.number}:${hit.ayahNumber}`}>
                      <button
                        type="button"
                        className="search-hit-card"
                        onClick={() => {
                          onJumpToAyah(hit.surah.number, hit.ayahNumber);
                          onClose();
                        }}
                      >
                        <div className="search-hit-meta">
                          <span className="search-hit-surah">
                            {hit.surah.name}
                            {hit.kind === "ayah"
                              ? ` · الآية ${formatArabicDigits(hit.ayahNumber)}`
                              : ""}
                          </span>
                          <span className="search-hit-page">
                            صفحة {formatArabicDigits(hit.page)}
                          </span>
                        </div>
                        <p className={hit.kind === "ayah" ? "search-hit-quran" : "search-hit-sub"}>
                          {hit.text}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === "bookmarks" ? (
            <div className="nav-section">
              {lastPosition ? (
                <div className="last-position-card">
                  <div className="last-position-meta">
                    <MapPinIcon size={17} />
                    <div>
                      <span className="last-position-label">آخر موضع للقراءة</span>
                      <strong>
                        {lastPosition.surahName} · الآية {formatArabicDigits(lastPosition.ayah)} · صفحة{" "}
                        {formatArabicDigits(lastPosition.page)}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-emerald-sm"
                    onClick={() => {
                      onJumpToAyah(lastPosition.surah, lastPosition.ayah);
                      onClose();
                    }}
                  >
                    المتابعة
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                className={`bookmark-current-btn ${currentPageBookmarked ? "is-saved" : ""}`}
                onClick={onToggleCurrentPageBookmark}
              >
                {currentPageBookmarked ? (
                  <BookmarkFilledIcon size={16} />
                ) : (
                  <BookmarkIcon size={16} />
                )}
                <span>
                  {currentPageBookmarked
                    ? `إزالة علامة الصفحة ${formatArabicDigits(currentPage)}`
                    : `حفظ علامة للصفحة الحالية (${formatArabicDigits(currentPage)})`}
                </span>
              </button>

              <p className="bookmarks-tip">
                يمكنك أيضًا النقر على رمز رقم أي آية داخل المصحف لحفظ علامة مرجعية لها.
              </p>

              {bookmarks.length === 0 ? (
                <div className="nav-empty-hint">
                  <BookmarkIcon size={24} />
                  <p>لا توجد علامات محفوظة بعد.</p>
                  <small>احفظ الصفحة الحالية أو انقر على رقم آية للعودة إليها سريعًا.</small>
                </div>
              ) : (
                <ul className="bookmarks-list" role="list">
                  {bookmarks.map((bm) => (
                    <li key={bm.id} className="bookmark-item">
                      <button
                        type="button"
                        className="bookmark-jump"
                        onClick={() => {
                          if (bm.ayah !== null) {
                            onJumpToAyah(bm.surah, bm.ayah);
                          } else {
                            onJumpToPage(bm.page);
                          }
                          onClose();
                        }}
                      >
                        <BookmarkFilledIcon size={15} className="bookmark-gold-icon" />
                        <span className="bookmark-info">
                          <strong>
                            {bm.surahName}
                            {bm.ayah !== null
                              ? ` · الآية ${formatArabicDigits(bm.ayah)}`
                              : ""}
                          </strong>
                          <small>
                            صفحة {formatArabicDigits(bm.page)}
                            {pageOfAyah(index, bm.surah, bm.ayah ?? 1) ? "" : ""}
                          </small>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="bookmark-remove-btn"
                        onClick={() => onRemoveBookmark(bm.id)}
                        aria-label="حذف العلامة"
                        title="حذف العلامة"
                      >
                        <TrashIcon size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
