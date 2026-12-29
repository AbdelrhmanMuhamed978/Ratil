#!/usr/bin/env node
/**
 * Analyzes a Ratil tajweed calibration export.
 *
 * Usage:
 *   node scripts/analyze-tajweed-calibration.mjs export.json
 *   node scripts/analyze-tajweed-calibration.mjs export.json --min-conf 0.8
 *   node scripts/analyze-tajweed-calibration.mjs export.json --include-uncertain
 *   node scripts/analyze-tajweed-calibration.mjs export.json --out report.json
 *
 * The export is produced by apps/web/calibration.html (DEV only).
 * Human verdicts are per event: tp (real error), fp (false alarm), unsure.
 * Missed errors are recorded per word and counted as false negatives.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const SCHEMA = "ratil-tajweed-calibration/v1";
const SWEEP = [0, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.99];

function fail(message) {
  console.error(`\n❌ ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    file: null,
    minConf: 0,
    includeUncertain: false,
    out: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--min-conf") {
      options.minConf = Number(argv[index + 1]);
      index += 1;
    } else if (arg === "--include-uncertain") {
      options.includeUncertain = true;
    } else if (arg === "--out") {
      options.out = argv[index + 1];
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "node scripts/analyze-tajweed-calibration.mjs <export.json> [--min-conf 0.75] [--include-uncertain] [--out report.json]",
      );
      process.exit(0);
    } else if (!arg.startsWith("--")) {
      options.file = arg;
    }
  }
  if (!options.file) fail("Pass the calibration export JSON file.");
  if (!Number.isFinite(options.minConf) || options.minConf < 0 || options.minConf > 1) {
    fail("--min-conf must be a number between 0 and 1.");
  }
  return options;
}

function percentage(value) {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function ratio(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : null;
}

function f1(precision, recall) {
  if (precision === null || recall === null) return null;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function isConfirmed(event, includeUncertain) {
  return (
    event.state === "confirmed" ||
    (includeUncertain && event.state === "uncertain")
  );
}

function eventConfidence(event) {
  return Number.isFinite(event.confidence) ? event.confidence : 0;
}

function emptyCounts() {
  return {
    tp: 0,
    fp: 0,
    fn: 0,
    unsure: 0,
    unjudged: 0,
    droppedTp: 0,
    droppedFp: 0,
    expectedEqualsObservedTp: 0,
    expectedEqualsObservedFp: 0,
  };
}

function addCounts(target, source) {
  for (const key of Object.keys(target)) target[key] += source[key] ?? 0;
}

function summarizeRun(run, options) {
  const perClass = new Map();
  const get = (errorClass) => {
    if (!perClass.has(errorClass)) perClass.set(errorClass, emptyCounts());
    return perClass.get(errorClass);
  };

  for (const event of run.events ?? []) {
    const counts = get(event.errorClass);
    if (!isConfirmed(event, options.includeUncertain)) continue;
    if (eventConfidence(event) < options.minConf) continue;

    const expectedEqualsObserved =
      Boolean(event.expected) &&
      Boolean(event.observed) &&
      event.expected === event.observed;

    if (event.verdict === "tp") {
      counts.tp += 1;
      if (expectedEqualsObserved) counts.expectedEqualsObservedTp += 1;
    } else if (event.verdict === "fp") {
      counts.fp += 1;
      if (expectedEqualsObserved) counts.expectedEqualsObservedFp += 1;
    } else if (event.verdict === "unsure") {
      counts.unsure += 1;
    } else {
      counts.unjudged += 1;
    }
  }

  for (const missed of run.missed ?? []) {
    get(missed.errorClass).fn += 1;
  }

  const total = emptyCounts();
  for (const counts of perClass.values()) addCounts(total, counts);

  return { perClass, total };
}

function printRunTable(runs, options) {
  console.log("\nRuns");
  console.log("-".repeat(104));
  console.log(
    "date                 quality   surah  ayahs       n   tp  fp  fn  unk  P       R       F1",
  );
  for (const run of runs) {
    const { total } = summarizeRun(run, options);
    const precision = ratio(total.tp, total.tp + total.fp);
    const recall = ratio(total.tp, total.tp + total.fn);
    const date = (run.createdAt ?? "").slice(0, 16).replace("T", " ");
    const range = `${run.passage?.fromAyah ?? "?"}-${run.passage?.toAyah ?? "?"}`;
    console.log(
      `${date.padEnd(20)} ${String(run.expectedQuality ?? "?").padEnd(9)} ` +
        `${String(run.passage?.surah ?? "?").padStart(5)}  ${range.padEnd(7)} ` +
        `${String(total.tp + total.fp).padStart(5)} ${String(total.tp).padStart(4)} ` +
        `${String(total.fp).padStart(3)} ${String(total.fn).padStart(3)} ` +
        `${String(total.unsure + total.unjudged).padStart(5)} ` +
        `${percentage(precision).padEnd(7)} ${percentage(recall).padEnd(7)} ${percentage(f1(precision, recall))}`,
    );
  }
}

function printClassTable(runs, options) {
  const merged = new Map();
  for (const run of runs) {
    const { perClass } = summarizeRun(run, options);
    for (const [errorClass, counts] of perClass) {
      if (!merged.has(errorClass)) merged.set(errorClass, emptyCounts());
      addCounts(merged.get(errorClass), counts);
    }
  }

  console.log(`\nPer class (min-conf ${options.minConf}, ${options.includeUncertain ? "confirmed + uncertain" : "confirmed only"})`);
  console.log("-".repeat(112));
  console.log(
    "class                        tp   fp   fn  unsure  unjudged   P       R       F1     E=O(tp/fp)",
  );

  let active = 0;
  for (const [errorClass, counts] of [...merged.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    if (
      counts.tp +
        counts.fp +
        counts.fn +
        counts.unsure +
        counts.unjudged ===
      0
    ) {
      continue;
    }
    active += 1;
    const precision = ratio(counts.tp, counts.tp + counts.fp);
    const recall = ratio(counts.tp, counts.tp + counts.fn);
    console.log(
      `${errorClass.padEnd(28)} ${String(counts.tp).padStart(3)}  ${String(counts.fp).padStart(3)}  ` +
        `${String(counts.fn).padStart(3)}  ${String(counts.unsure).padStart(6)}  ${String(counts.unjudged).padStart(8)}  ` +
        `${percentage(precision).padEnd(7)} ${percentage(recall).padEnd(7)} ` +
        `${percentage(f1(precision, recall)).padEnd(7)} ${counts.expectedEqualsObservedTp}/${counts.expectedEqualsObservedFp}`,
    );
  }
  if (active === 0) {
    console.log("(no annotated pronunciation events)");
  }
}

function sweepThresholds(runs, options) {
  console.log("\nminConf sweep (confirmed events only; missed errors always FN)");
  console.log("-".repeat(78));
  console.log("minConf      kept   tp   fp   fn    P       R       F1");

  const rows = [];
  for (const threshold of SWEEP) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let kept = 0;

    for (const run of runs) {
      for (const event of run.events ?? []) {
        if (!isConfirmed(event, false)) continue;
        const included = eventConfidence(event) >= threshold;
        if (included) kept += 1;
        if (event.verdict === "tp") {
          if (included) tp += 1;
          else fn += 1;
        } else if (event.verdict === "fp" && included) {
          fp += 1;
        }
      }
      fn += (run.missed ?? []).length;
    }

    const precision = ratio(tp, tp + fp);
    const recall = ratio(tp, tp + fn);
    const row = {
      minConf: threshold,
      kept,
      tp,
      fp,
      fn,
      precision,
      recall,
      f1: f1(precision, recall),
    };
    rows.push(row);
    console.log(
      `${threshold.toFixed(2).padStart(6)} ${String(kept).padStart(8)} ${String(tp).padStart(4)} ` +
        `${String(fp).padStart(4)} ${String(fn).padStart(4)}  ${percentage(precision).padEnd(7)} ` +
        `${percentage(recall).padEnd(7)} ${percentage(row.f1)}`,
    );
  }
  return rows;
}

function printCleanRuns(runs, options) {
  const clean = runs.filter((run) => run.expectedQuality === "clean");
  if (clean.length === 0) return;

  let fp = 0;
  let tp = 0;
  let unjudged = 0;
  let falseAlarmsWithEqualValues = 0;
  for (const run of clean) {
    for (const event of run.events ?? []) {
      if (!isConfirmed(event, false)) continue;
      if (eventConfidence(event) < options.minConf) continue;
      if (event.verdict === "fp") {
        fp += 1;
        if (event.expected && event.expected === event.observed) {
          falseAlarmsWithEqualValues += 1;
        }
      } else if (event.verdict === "tp") {
        tp += 1;
      } else {
        unjudged += 1;
      }
    }
  }

  console.log(`\nClean runs (${clean.length})`);
  console.log("-".repeat(78));
  console.log(`false alarms: ${fp}`);
  console.log(`marked tp (label inconsistency): ${tp}`);
  console.log(`unjudged/unsure: ${unjudged}`);
  console.log(`false alarms where expected === observed: ${falseAlarmsWithEqualValues}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const raw = await readFile(options.file, "utf8").catch((error) => {
    fail(`Could not read ${options.file}: ${error.message}`);
  });

  let payload;
  try {
    payload = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    fail(`Invalid JSON: ${error.message}`);
  }

  if (payload.schema !== SCHEMA || !Array.isArray(payload.runs)) {
    fail(`Unsupported schema (expected ${SCHEMA}).`);
  }
  if (payload.runs.length === 0) fail("The export contains no runs.");

  const runs = payload.runs;
  const overall = { tp: 0, fp: 0, fn: 0, unsure: 0, unjudged: 0 };
  for (const run of runs) {
    const { total } = summarizeRun(run, options);
    overall.tp += total.tp;
    overall.fp += total.fp;
    overall.fn += total.fn;
    overall.unsure += total.unsure;
    overall.unjudged += total.unjudged;
  }

  console.log("\nRatil — tajweed calibration report");
  console.log("=".repeat(78));
  console.log(`exported:  ${payload.exportedAt ?? "?"}`);
  console.log(`analyzed:  ${new Date().toISOString()}`);
  console.log(`schema:    ${payload.schema}`);
  console.log(`runs:      ${runs.length}`);
  console.log(`min-conf:  ${options.minConf}${options.includeUncertain ? " (includes uncertain)" : ""}`);
  console.log(
    `environment: ${payload.environment?.crossOriginIsolated ? "cross-origin isolated" : "single-threaded WASM"}, ` +
      `${payload.environment?.hardwareConcurrency ?? "?"} cores`,
  );

  printRunTable(runs, options);
  printClassTable(runs, options);
  const sweep = sweepThresholds(runs, options);
  printCleanRuns(runs, options);

  const precision = ratio(overall.tp, overall.tp + overall.fp);
  const recall = ratio(overall.tp, overall.tp + overall.fn);

  console.log("\nOverall");
  console.log("-".repeat(78));
  console.log(
    `tp=${overall.tp}  fp=${overall.fp}  fn=${overall.fn}  unsure=${overall.unsure}  unjudged=${overall.unjudged}`,
  );
  console.log(
    `precision=${percentage(precision)}  recall=${percentage(recall)}  f1=${percentage(
      f1(precision, recall),
    )}`,
  );

  const judged = overall.tp + overall.fp;
  const unjudgedShare = judged + overall.unjudged > 0
    ? overall.unjudged / (judged + overall.unjudged)
    : 0;
  if (unjudgedShare > 0.2) {
    console.log(
      `\n⚠ ${(unjudgedShare * 100).toFixed(0)}% of detected events are unjudged. Metrics are biased; annotate them before drawing conclusions.`,
    );
  }
  if (overall.tp + overall.fp + overall.fn < 30) {
    console.log(
      "\n⚠ Fewer than 30 judged events. Treat these numbers as a smoke test, not calibration.",
    );
  }

  if (options.out) {
    const outputPath = path.resolve(options.out);
    const report = {
      generatedAt: new Date().toISOString(),
      source: path.resolve(options.file),
      schema: payload.schema,
      environment: payload.environment ?? null,
      options,
      runs: runs.length,
      overall: {
        ...overall,
        precision,
        recall,
        f1: f1(precision, recall),
      },
      sweep,
    };
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`\nReport written to ${outputPath}`);
  }
}

main().catch((error) => fail(error.stack ?? String(error)));
