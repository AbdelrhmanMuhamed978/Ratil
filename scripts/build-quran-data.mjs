import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "..", "data", "quran_uthmani.json");
const outDir = path.join(root, "apps", "web", "public");
const outFile = path.join(outDir, "quran-data.json");

const webRequire = createRequire(path.join(root, "apps", "web", "package.json"));
const referenceFile = webRequire.resolve("@tilawa/core/assets/ref-v3.json");

const payload = JSON.parse(fs.readFileSync(source, "utf8"));
const rawSurahs = payload?.data?.surahs ?? payload?.surahs;
const reference = JSON.parse(fs.readFileSync(referenceFile, "utf8"));

if (!Array.isArray(rawSurahs) || rawSurahs.length !== 114) {
  throw new Error(`Unexpected Quran source: expected 114 surahs, got ${rawSurahs?.length}`);
}

const refByLocation = new Map();
for (const ayah of Object.values(reference.ayahs)) {
  refByLocation.set(`${ayah.s}:${ayah.a}`, ayah);
}

let ayahCount = 0;
let wordCount = 0;
const pages = new Set();
let lastPage = 0;
let pageOrderOk = true;

const surahs = rawSurahs.map((surah) => ({
  number: surah.number,
  name: surah.name,
  englishName: surah.englishName,
  revelationType: surah.revelationType,
  ayahs: surah.ayahs.map((ayah) => {
    const ref = refByLocation.get(`${surah.number}:${ayah.numberInSurah}`);
    if (!ref || !Array.isArray(ref.w) || ref.w.length === 0) {
      throw new Error(`Missing Tilawa reference words for ${surah.number}:${ayah.numberInSurah}`);
    }

    ayahCount += 1;
    wordCount += ref.w.length;
    pages.add(ayah.page);
    if (ayah.page < lastPage) pageOrderOk = false;
    lastPage = ayah.page;

    return {
      number: ayah.numberInSurah,
      words: ref.w.map((word) => String(word).replace(/^\uFEFF/, "").trim()),
      page: ayah.page,
      juz: ayah.juz,
    };
  }),
}));

fs.mkdirSync(outDir, { recursive: true });
const json = JSON.stringify({ reference: reference.version, surahs });
fs.writeFileSync(outFile, json, "utf8");

console.log(
  [
    `surahs: ${surahs.length}`,
    `ayahs: ${ayahCount}`,
    `words: ${wordCount}`,
    `pages: ${pages.size}`,
    `page order: ${pageOrderOk ? "ascending" : "NOT ascending"}`,
    `reference: ${reference.version}`,
    `bytes: ${Buffer.byteLength(json)}`,
    `out: ${path.relative(root, outFile)}`,
  ].join("\n"),
);
