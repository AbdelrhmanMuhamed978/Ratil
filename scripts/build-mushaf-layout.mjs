import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "apps", "web", "public");
const fontsDir = path.join(outDir, "fonts");
const outFile = path.join(outDir, "mushaf-layout.json");
const hafsFontOut = path.join(fontsDir, "UthmanicHafs1Ver18.woff2");

const API_BASE = "https://api.quran.com/api/v4/verses/by_page";
const FONT_BASE_URL = "fonts/qcf-v2";
const HAFS_FONT_URL =
  "https://verses.quran.foundation/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2";
const TOTAL_PAGES = 604;
const CONCURRENCY = 8;

const webRequire = createRequire(path.join(root, "apps", "web", "package.json"));
const referenceFile = webRequire.resolve("@tilawa/core/assets/ref-v3.json");
const reference = JSON.parse(fs.readFileSync(referenceFile, "utf8"));

const refByAyah = new Map();
for (const entry of Object.values(reference.ayahs)) {
  refByAyah.set(`${entry.s}:${entry.a}`, entry.w.map((w) => String(w).replace(/^\uFEFF/, "").trim()));
}

function skeleton(text) {
  return String(text)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u06DF-\u06E8\u06EA-\u06ED\u200C\u200D]/g, "")
    .replace(/[أإآٱٲٳ]/g, "ا")
    .replace(/[ىئ]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/\s+/g, "")
    .trim();
}

/**
 * Align QCF V2 word tokens to Tilawa ref-v3 words for a single ayah.
 * Guarantees every Tilawa word index (1..M) is assigned to >=1 QCF token,
 * and every QCF non-end token receives >=1 Tilawa word location.
 */
function alignAyahWords(surah, ayah, qcfWords, tilawaWords) {
  const N = qcfWords.length;
  const M = tilawaWords.length;
  const result = Array.from({ length: N }, () => []);

  if (N === 0 || M === 0) return result;

  if (N === M) {
    for (let i = 0; i < N; i++) {
      result[i].push(`${surah}:${ayah}:${i + 1}`);
    }
    return result;
  }

  // Character-position monotonic alignment using consonant skeletons
  const qSkels = qcfWords.map((w) => skeleton(w.text_uthmani));
  const tSkels = tilawaWords.map((w) => skeleton(w));

  const qEnds = [];
  let qAcc = 0;
  for (const s of qSkels) {
    qAcc += Math.max(1, s.length);
    qEnds.push(qAcc);
  }

  const tEnds = [];
  let tAcc = 0;
  for (const s of tSkels) {
    tAcc += Math.max(1, s.length);
    tEnds.push(tAcc);
  }

  const qTotal = qAcc || 1;
  const tTotal = tAcc || 1;

  // Map each Tilawa word to its closest QCF word by normalized midpoint
  const tAssignedQ = [];
  let lastQ = 0;
  for (let j = 0; j < M; j++) {
    const tStart = j === 0 ? 0 : tEnds[j - 1];
    const tMid = (tStart + tEnds[j]) / 2 / tTotal;
    let bestI = lastQ;
    let bestDist = Infinity;
    for (let i = lastQ; i < N; i++) {
      const qStart = i === 0 ? 0 : qEnds[i - 1];
      const qMid = (qStart + qEnds[i]) / 2 / qTotal;
      const dist = Math.abs(qMid - tMid);
      if (dist < bestDist) {
        bestDist = dist;
        bestI = i;
      }
    }
    tAssignedQ.push(bestI);
    result[bestI].push(`${surah}:${ayah}:${j + 1}`);
    lastQ = bestI;
  }

  // Ensure any QCF word that received 0 Tilawa locs inherits its nearest neighbor
  for (let i = 0; i < N; i++) {
    if (result[i].length === 0) {
      let fallback = null;
      for (let left = i - 1; left >= 0; left--) {
        if (result[left].length > 0) {
          fallback = result[left][result[left].length - 1];
          break;
        }
      }
      if (!fallback) {
        for (let right = i + 1; right < N; right++) {
          if (result[right].length > 0) {
            fallback = result[right][0];
            break;
          }
        }
      }
      if (fallback) result[i].push(fallback);
    }
  }

  return result;
}

async function fetchJsonWithRetry(url, retries = 4) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastErr;
}

async function fetchPageVerses(pageNum) {
  const verses = [];
  let apiPage = 1;
  while (true) {
    const url =
      `${API_BASE}/${pageNum}?words=true` +
      `&word_fields=code_v2,v2_page,line_number,text_uthmani,char_type_name` +
      `&per_page=50&page=${apiPage}`;
    const data = await fetchJsonWithRetry(url);
    if (Array.isArray(data.verses)) {
      verses.push(...data.verses);
    }
    if (!data.pagination?.next_page) break;
    apiPage = data.pagination.next_page;
  }
  return verses;
}

async function downloadHafsFallbackFont() {
  fs.mkdirSync(fontsDir, { recursive: true });
  if (fs.existsSync(hafsFontOut) && fs.statSync(hafsFontOut).size > 20000) {
    console.log(
      `Using existing ${path.relative(root, hafsFontOut)} (${fs.statSync(hafsFontOut).size} bytes)`,
    );
    return;
  }
  const res = await fetch(HAFS_FONT_URL);
  if (!res.ok) throw new Error(`Failed to download KFGQPC Hafs font: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(hafsFontOut, buf);
  console.log(`Downloaded ${path.relative(root, hafsFontOut)} (${buf.length} bytes)`);
}

async function main() {
  console.log("Downloading KFGQPC Uthmanic Hafs fallback font...");
  await downloadHafsFallbackFont();

  console.log(`Fetching all ${TOTAL_PAGES} Madinah Mushaf pages from Quran.com API v4...`);
  const pageVersesList = new Array(TOTAL_PAGES);
  let nextPage = 1;
  let completed = 0;

  async function worker() {
    while (true) {
      const p = nextPage++;
      if (p > TOTAL_PAGES) return;
      pageVersesList[p - 1] = await fetchPageVerses(p);
      completed += 1;
      if (completed % 60 === 0 || completed === TOTAL_PAGES) {
        console.log(`  fetched ${completed}/${TOTAL_PAGES} pages...`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  // Build global ayah-token collection first so ayahs split across two pages
  // are aligned cleanly as a single whole ayah against Tilawa ref-v3!
  const ayahTokensMap = new Map(); // "s:a" -> { words: [], allTokens: [] }
  const ayahFirstPos = new Map();  // "s:a" -> { page, line }
  const pageMeta = Array.from({ length: TOTAL_PAGES }, (_, idx) => ({
    p: idx + 1,
    j: 0,
    h: 0,
    r: 0,
    sSet: new Set(),
    lineMap: new Map(), // lineNumber -> MushafLineLayout
  }));

  let totalRawTokens = 0;
  for (let pIdx = 0; pIdx < TOTAL_PAGES; pIdx++) {
    const pNum = pIdx + 1;
    const verses = pageVersesList[pIdx];

    for (const verse of verses) {
      const [sNum, aNum] = verse.verse_key.split(":").map(Number);
      const ayahKey = `${sNum}:${aNum}`;

      if (!ayahTokensMap.has(ayahKey)) {
        ayahTokensMap.set(ayahKey, { surah: sNum, ayah: aNum, wordTokens: [], allTokens: [] });
      }
      const bucket = ayahTokensMap.get(ayahKey);

      for (const word of verse.words) {
        totalRawTokens += 1;
        const targetPage = word.v2_page ?? word.page_number ?? pNum;
        const meta = pageMeta[targetPage - 1];
        meta.sSet.add(sNum);
        if (meta.j === 0) {
          meta.j = verse.juz_number;
          meta.h = verse.hizb_number;
          meta.r = verse.rub_el_hizb_number;
        }
        const isEnd = word.char_type_name === "end";
        const tokenObj = {
          page: targetPage,
          line: word.line_number,
          k: word.code_v2,
          u: word.text_uthmani,
          s: sNum,
          a: aNum,
          i: word.position,
          ...(isEnd ? { e: 1 } : {}),
        };
        if (!ayahFirstPos.has(ayahKey)) {
          ayahFirstPos.set(ayahKey, { page: targetPage, line: word.line_number });
        }
        bucket.allTokens.push(tokenObj);
        if (!isEnd) bucket.wordTokens.push(tokenObj);
      }
    }
  }

  // Align every ayah's word tokens with Tilawa ref-v3
  let mismatchedAyahCounts = 0;
  const mappedTilawaLocs = new Set();

  for (const [ayahKey, bucket] of ayahTokensMap.entries()) {
    const tilawaWords = refByAyah.get(ayahKey);
    if (!tilawaWords) {
      throw new Error(`Missing Tilawa reference for ayah ${ayahKey}`);
    }
    if (bucket.wordTokens.length !== tilawaWords.length) {
      mismatchedAyahCounts += 1;
    }
    const aligned = alignAyahWords(
      bucket.surah,
      bucket.ayah,
      bucket.wordTokens.map((t) => ({ text_uthmani: t.u })),
      tilawaWords,
    );
    bucket.wordTokens.forEach((tok, idx) => {
      tok.l = aligned[idx];
      for (const loc of aligned[idx]) mappedTilawaLocs.add(loc);
    });
  }

  // Place all verse tokens into their exact (page, line)
  for (const bucket of ayahTokensMap.values()) {
    for (const tok of bucket.allTokens) {
      const meta = pageMeta[tok.page - 1];
      let lineEntry = meta.lineMap.get(tok.line);
      if (!lineEntry) {
        lineEntry = { n: tok.line, t: "ayah", w: [] };
        meta.lineMap.set(tok.line, lineEntry);
      }
      const compactTok = {
        k: tok.k,
        u: tok.u,
        s: tok.s,
        a: tok.a,
        i: tok.i,
      };
      if (tok.e) compactTok.e = 1;
      if (tok.l && tok.l.length > 0) compactTok.l = tok.l;
      lineEntry.w.push(compactTok);
    }
  }

  // Place Surah headers and Bismillah lines onto their exact unoccupied Madinah Mushaf lines
  const headerCollisions = [];
  for (let sNum = 1; sNum <= 114; sNum++) {
    const firstPos = ayahFirstPos.get(`${sNum}:1`);
    if (!firstPos) throw new Error(`Missing first ayah position for surah ${sNum}`);
    const { page: p, line: l } = firstPos;

    const placeLine = (targetPage, targetLine, entry) => {
      const meta = pageMeta[targetPage - 1];
      if (meta.lineMap.has(targetLine)) {
        headerCollisions.push(
          `Collision placing ${entry.t} for surah ${sNum} at p${targetPage}:L${targetLine}`,
        );
      } else {
        meta.lineMap.set(targetLine, entry);
        meta.sSet.add(sNum);
      }
    };

    if (sNum === 1 || sNum === 9) {
      // Al-Fatihah (1:1 is Bismillah) and At-Tawbah (no Bismillah): header only
      if (l >= 2) {
        placeLine(p, l - 1, { n: l - 1, t: "surah", s: sNum });
      } else {
        placeLine(p - 1, 15, { n: 15, t: "surah", s: sNum });
      }
    } else {
      // Standard surah: Surah header + Bismillah immediately before ayah 1
      if (l >= 3) {
        placeLine(p, l - 2, { n: l - 2, t: "surah", s: sNum });
        placeLine(p, l - 1, { n: l - 1, t: "bismillah", s: sNum });
      } else if (l === 2) {
        placeLine(p - 1, 15, { n: 15, t: "surah", s: sNum });
        placeLine(p, 1, { n: 1, t: "bismillah", s: sNum });
      } else {
        placeLine(p - 1, 14, { n: 14, t: "surah", s: sNum });
        placeLine(p - 1, 15, { n: 15, t: "bismillah", s: sNum });
      }
    }
  }

  // Assemble final pages array with lines sorted 1..15
  const pages = pageMeta.map((meta) => {
    const sortedLines = [...meta.lineMap.values()].sort((a, b) => a.n - b.n);
    // Mark opening pages (1 & 2) and lines that end a short surah (< 6 tokens) as centered
    for (let idx = 0; idx < sortedLines.length; idx++) {
      const line = sortedLines[idx];
      if (line.t !== "ayah") continue;
      if (meta.p <= 2) {
        line.c = true;
      } else {
        const nextLine = sortedLines[idx + 1];
        const isBeforeSurahHeader = nextLine && nextLine.t === "surah";
        const isLastLineOnFinalPage = meta.p === 604 && idx === sortedLines.length - 1;
        if ((isBeforeSurahHeader || isLastLineOnFinalPage) && line.w.length <= 6) {
          line.c = true;
        }
      }
    }

    return {
      p: meta.p,
      j: meta.j,
      h: meta.h,
      r: meta.r,
      s: [...meta.sSet].sort((a, b) => a - b),
      lines: sortedLines,
    };
  });

  // Verify 100% Tilawa word coverage
  let expectedTilawaWords = 0;
  const missingTilawaLocs = [];
  for (const [ayahKey, words] of refByAyah.entries()) {
    for (let idx = 0; idx < words.length; idx++) {
      expectedTilawaWords += 1;
      const loc = `${ayahKey}:${idx + 1}`;
      if (!mappedTilawaLocs.has(loc)) missingTilawaLocs.push(loc);
    }
  }

  const output = {
    version: "kfgqpc-v2-1421h",
    source: "KFGQPC Madinah Mushaf (1421H, 15 lines/page, 604 pages) via Quran.com API v4",
    fontBaseUrl: FONT_BASE_URL,
    pages,
  };

  const json = JSON.stringify(output);
  fs.writeFileSync(outFile, json, "utf8");

  console.log("\n=== Madinah Mushaf Build Summary ===");
  console.log(`Pages built:            ${pages.length}`);
  console.log(`Ayahs processed:        ${ayahTokensMap.size}`);
  console.log(`Raw QCF V2 tokens:      ${totalRawTokens}`);
  console.log(`Tilawa ref words:       ${expectedTilawaWords}`);
  console.log(`Mapped Tilawa locs:     ${mappedTilawaLocs.size}`);
  console.log(`Missing Tilawa locs:    ${missingTilawaLocs.length}`);
  console.log(`Cross-orthog ayahs:     ${mismatchedAyahCounts} (aligned seamlessly)`);
  console.log(`Header line collisions: ${headerCollisions.length}`);
  console.log(`Output file:            ${path.relative(root, outFile)} (${(Buffer.byteLength(json) / 1024 / 1024).toFixed(2)} MB)`);

  if (headerCollisions.length > 0) {
    console.warn("Header collisions:\n" + headerCollisions.join("\n"));
  }
  if (missingTilawaLocs.length > 0) {
    console.error("Missing Tilawa locs:", missingTilawaLocs.slice(0, 20));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
