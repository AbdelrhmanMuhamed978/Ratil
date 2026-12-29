#!/usr/bin/env node
/**
 * Downloads all 604 KFGQPC QCF V2 per-page WOFF2 fonts locally into
 * `apps/web/public/fonts/qcf-v2/p{1..604}.woff2` so Furqan works 100% offline
 * from the very first launch without any external CDN dependency.
 */

import fs from "node:fs";
import path from "node:path";

const REMOTE_BASE = "https://verses.quran.foundation/fonts/quran/hafs/v2/woff2";
const OUT_DIR = path.resolve("apps/web/public/fonts/qcf-v2");
const TOTAL_PAGES = 604;
const CONCURRENCY = 16;

fs.mkdirSync(OUT_DIR, { recursive: true });

function isValidWoff2(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size < 1000) return false;
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    return header.toString("ascii") === "wOF2";
  } catch {
    return false;
  }
}

const missing = [];
for (let p = 1; p <= TOTAL_PAGES; p += 1) {
  const dest = path.join(OUT_DIR, `p${p}.woff2`);
  if (!isValidWoff2(dest)) {
    missing.push(p);
  }
}

console.log(
  `QCF V2 fonts: ${TOTAL_PAGES - missing.length}/${TOTAL_PAGES} already valid locally; downloading ${missing.length}...`,
);

if (missing.length === 0) {
  process.exit(0);
}

let cursor = 0;
let done = TOTAL_PAGES - missing.length;
let failed = [];

async function worker() {
  while (cursor < missing.length) {
    const page = missing[cursor++];
    const url = `${REMOTE_BASE}/p${page}.woff2`;
    const dest = path.join(OUT_DIR, `p${page}.woff2`);
    let ok = false;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000 || buf.subarray(0, 4).toString("ascii") !== "wOF2") {
          throw new Error("Invalid WOFF2 payload");
        }
        fs.writeFileSync(dest, buf);
        ok = true;
        break;
      } catch (err) {
        if (attempt === 3) {
          failed.push({ page, error: String(err) });
        } else {
          await new Promise((r) => setTimeout(r, 300 * attempt));
        }
      }
    }

    if (ok) {
      done += 1;
      if (done % 50 === 0 || done === TOTAL_PAGES) {
        console.log(`Progress: ${done}/${TOTAL_PAGES}`);
      }
    }
  }
}

await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker()),
);

let totalBytes = 0;
let validCount = 0;
for (let p = 1; p <= TOTAL_PAGES; p += 1) {
  const dest = path.join(OUT_DIR, `p${p}.woff2`);
  if (isValidWoff2(dest)) {
    validCount += 1;
    totalBytes += fs.statSync(dest).size;
  }
}

console.log(
  `Verified: ${validCount}/${TOTAL_PAGES} valid WOFF2 fonts (${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`,
);

if (failed.length > 0 || validCount !== TOTAL_PAGES) {
  console.error("Failed pages:", failed);
  process.exit(1);
}
