import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const generatedFile = path.join(root, "apps", "web", "public", "quran-data.json");
const webRequire = createRequire(path.join(root, "apps", "web", "package.json"));
const referenceFile = webRequire.resolve("@tilawa/core/assets/ref-v3.json");

const generated = JSON.parse(fs.readFileSync(generatedFile, "utf8"));
const reference = JSON.parse(fs.readFileSync(referenceFile, "utf8"));
const refByLocation = new Map(
  Object.values(reference.ayahs).map((ayah) => [`${ayah.s}:${ayah.a}`, ayah]),
);

const problems = [];
let ayahs = 0;
let words = 0;
const wordLocations = new Set();

for (const surah of generated.surahs) {
  for (const ayah of surah.ayahs) {
    ayahs += 1;
    const ref = refByLocation.get(`${surah.number}:${ayah.number}`);
    if (!ref) {
      problems.push(`missing ref ${surah.number}:${ayah.number}`);
      continue;
    }
    if (ayah.words.length !== ref.w.length) {
      problems.push(
        `word count ${surah.number}:${ayah.number} generated=${ayah.words.length} ref=${ref.w.length}`,
      );
      continue;
    }
    ayah.words.forEach((word, index) => {
      words += 1;
      if (word !== ref.w[index]) {
        problems.push(`word text ${surah.number}:${ayah.number}:${index + 1}`);
      }
      wordLocations.add(`${surah.number}:${ayah.number}:${index + 1}`);
    });
    if (ayah.page < 1 || ayah.page > 604) {
      problems.push(`bad page ${surah.number}:${ayah.number}=${ayah.page}`);
    }
  }
}

console.log(
  [
    `surahs: ${generated.surahs.length}`,
    `ayahs: ${ayahs}`,
    `words: ${words}`,
    `unique word locations: ${wordLocations.size}`,
    `ref ayahs: ${refByLocation.size}`,
    `problems: ${problems.length}`,
  ].join("\n"),
);

if (problems.length) {
  console.error(problems.slice(0, 20).join("\n"));
  process.exitCode = 1;
}
