import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const layoutFile = path.join(root, "apps", "web", "public", "mushaf-layout.json");
const hafsFontFile = path.join(root, "apps", "web", "public", "fonts", "UthmanicHafs1Ver18.woff2");

const webRequire = createRequire(path.join(root, "apps", "web", "package.json"));
const referenceFile = webRequire.resolve("@tilawa/core/assets/ref-v3.json");

const layout = JSON.parse(fs.readFileSync(layoutFile, "utf8"));
const reference = JSON.parse(fs.readFileSync(referenceFile, "utf8"));

const problems = [];

if (!fs.existsSync(hafsFontFile) || fs.statSync(hafsFontFile).size < 20000) {
  problems.push("Missing or invalid KFGQPC UthmanicHafs1Ver18.woff2 fallback font");
}

if (layout.pages.length !== 604) {
  problems.push(`Expected 604 pages, got ${layout.pages.length}`);
}

const mappedLocs = new Set();
const seenAyahs = new Set();
const seenSurahs = new Set();
let pagesWith15Lines = 0;
let pagesOtherLineCounts = [];
let totalTokens = 0;
let totalEndMarkers = 0;

for (const page of layout.pages) {
  if (page.p >= 3 && page.p <= 604) {
    if (page.lines.length === 15) {
      pagesWith15Lines += 1;
    } else {
      pagesOtherLineCounts.push({ page: page.p, lines: page.lines.length });
    }
  }

  let prevLineNum = 0;
  for (const line of page.lines) {
    if (line.n <= prevLineNum || line.n < 1 || line.n > 15) {
      problems.push(`Invalid line order/number on page ${page.p}: line ${line.n}`);
    }
    prevLineNum = line.n;

    if (line.t === "surah") {
      seenSurahs.add(line.s);
      continue;
    }
    if (line.t === "bismillah") continue;

    if (!Array.isArray(line.w) || line.w.length === 0) {
      problems.push(`Empty ayah line on page ${page.p}, line ${line.n}`);
      continue;
    }
    for (const tok of line.w) {
      totalTokens += 1;
      seenAyahs.add(`${tok.s}:${tok.a}`);
      if (!tok.k || !tok.u) {
        problems.push(`Missing glyph/text at p${page.p}:L${line.n} (${tok.s}:${tok.a}:${tok.i})`);
      }
      if (tok.e) {
        totalEndMarkers += 1;
      } else {
        if (!Array.isArray(tok.l) || tok.l.length === 0) {
          problems.push(`Unmapped word token at p${page.p}:L${line.n} (${tok.s}:${tok.a}:${tok.i})`);
        } else {
          for (const loc of tok.l) mappedLocs.add(loc);
        }
      }
    }
  }
}

let expectedTilawaWords = 0;
for (const entry of Object.values(reference.ayahs)) {
  for (let i = 0; i < entry.w.length; i++) {
    expectedTilawaWords += 1;
    const loc = `${entry.s}:${entry.a}:${i + 1}`;
    if (!mappedLocs.has(loc)) {
      problems.push(`Tilawa word not mapped in Mushaf layout: ${loc}`);
    }
  }
}

// Print detailed spot-check for diverse Madinah Mushaf pages
const samplePages = [1, 2, 3, 50, 126, 128, 187, 293, 604];
console.log("=== Madinah Mushaf Exact 15-Line Validation ===");
console.log(`Total pages:            ${layout.pages.length}`);
console.log(`Standard 15-line pages: ${pagesWith15Lines}/602 (pages 3–604)`);
if (pagesOtherLineCounts.length > 0) {
  console.log(`Pages != 15 lines:      ${JSON.stringify(pagesOtherLineCounts.slice(0, 15))}`);
}
console.log(`Surah headers placed:   ${seenSurahs.size}/114`);
console.log(`Ayahs covered:          ${seenAyahs.size}/6236`);
console.log(`Ayah end markers:       ${totalEndMarkers}/6236`);
console.log(`Total QCF V2 tokens:    ${totalTokens}`);
console.log(`Tilawa words mapped:    ${mappedLocs.size}/${expectedTilawaWords}`);
console.log(`Problems:               ${problems.length}`);

console.log("\n=== Spot-Check Pages ===");
for (const pNum of samplePages) {
  const p = layout.pages[pNum - 1];
  console.log(`\nPage ${p.p} (Juz ${p.j}, Hizb ${p.h}, Lines: ${p.lines.length}):`);
  for (const line of p.lines) {
    if (line.t === "surah") {
      console.log(`  L${String(line.n).padStart(2, "0")}: [SURAH HEADER #${line.s}]`);
    } else if (line.t === "bismillah") {
      console.log(`  L${String(line.n).padStart(2, "0")}: [BISMILLAH #${line.s}]`);
    } else {
      const first = line.w[0];
      const last = line.w[line.w.length - 1];
      console.log(
        `  L${String(line.n).padStart(2, "0")}: (${line.w.length} tok${line.c ? ", centered" : ""}) ${first.u} ... ${last.u} [${first.s}:${first.a}..${last.s}:${last.a}]`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error("\nERRORS:\n" + problems.slice(0, 30).join("\n"));
  process.exitCode = 1;
}
