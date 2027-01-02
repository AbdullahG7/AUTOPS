import { Link } from "react-router-dom";
import { CLASS_LABELS } from "./damageClasses";
import { interval, modelNames, percentCell, ratio, ratioCell, runName, signed, sourceText, testSetText } from "./labFormat";
import { KIND_NAMES, applied } from "./runTables";

// What the compare page shows, as data: the page draws it, and the report writes it as LaTeX. See runTables.jsx.
// result: the answer of /compare and its question, { rows, className, maxFp }.

export const MAX_FP = 300;   // the backend's recall curve ends here

// A color belongs to a run, by its place in the address, and never changes with the filters.
export const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

export const classText = (className) => className === "all" ? "all classes" : CLASS_LABELS[className];

export const compareIntro = (runs) => `${runs[0].test_set.name} (${runs[0].test_set.split}), ${runs[0].test_set.image_count} photos`;

export const SAME_FP_NOTE = "Every run gets its own threshold, so that all runs make the same number of mistakes. Then their recall and F1 can be compared fairly.";

// The name of a run, with its color and a link on the page.
function nameCells(runs) {
  return modelNames(runs).map((text, i) => ({
    text,
    node: <><i className="chart-key" style={{ background: COLORS[i] }} /><Link to={`/lab/runs/${runs[i].id}`}>{runName(runs[i])}</Link></>,
  }));
}

const where = (runs, className) => `${classText(className)} on ${testSetText(runs[0].test_set)}`;

export function comparedTable(runs, { rows, className, maxFp }) {
  const names = nameCells(runs);
  return {
    title:   "At the same number of false positives",
    caption: `Comparison at no more than ${maxFp} false positives, for ${where(runs, className)}.`,
    source:  sourceText(runs),
    columns: [
      { label: "Run", latex: "Model", text: true }, { label: "Threshold" }, { label: "TP" }, { label: "FP" }, { label: "FN" },
      { label: "Precision" }, { label: "Recall" }, { label: "F1" },
    ],
    rows: rows.map((row, i) => ({
      key: row.run_id, note: `run ${row.run_id}`,
      cells: [names[i], ratioCell(row.threshold), row.tp, row.fp, row.fn, ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1)],
    })),
    notes: [SAME_FP_NOTE],
  };
}

export function intervalTable(runs, { rows, className, maxFp }) {
  const names   = nameCells(runs);
  const first   = modelNames(runs)[0];
  const verdict = ([low, high]) => low > 0 ? "better" : high < 0 ? "worse" : "too close to tell";
  const range   = (value, format) => ({ value, format: (v) => interval(v, format) });
  return {
    title:   "How sure this is (95% intervals)",
    caption: `95% intervals at no more than ${maxFp} false positives, for ${where(runs, className)}. The difference is to ${first}. They come from drawing the photos again 1000 times.`,
    source:  sourceText(runs),
    columns: [
      { label: "Run", latex: "Model", text: true }, { label: "Recall" }, { label: "F1" }, { label: "F1 difference" }, { label: "Interval of the difference" }, { label: "Verdict", text: true },
    ],
    rows: rows.map((row, i) => ({
      key: row.run_id, note: `run ${row.run_id}`,
      cells: [
        names[i], range(row.recall_interval, ratio), range(row.f1_interval, ratio),
        ...(i === 0 ? ["–", "–", "reference"] : [{ value: row.f1_difference, format: signed }, range(row.f1_difference_interval, signed), verdict(row.f1_difference_interval)]),
      ],
    })),
    notes: [
      "The intervals come from drawing the photos again 1000 times. When the interval of the difference contains 0,"
      + " this test set is too small to tell the two runs apart.",
    ],
  };
}

// ── AP, which does not depend on the filters ───────────────────────────────

export function apAllTable(runs) {
  const names = nameCells(runs);
  return {
    title:   "COCO AP, all classes",
    caption: `COCO AP on ${testSetText(runs[0].test_set)}, in percent. Higher is better.`,
    source:  sourceText(runs),
    columns: [{ label: "Run", latex: "Model", text: true }, { label: "Box AP" }, { label: "Mask AP" }],
    rows:    runs.map((run, i) => ({ key: run.id, note: `run ${run.id}`, cells: [names[i], percentCell(run.box_ap), percentCell(run.mask_ap)] })),
    notes:   [],
  };
}

// type: "bbox" or "segm". total: the field of the run with the AP over all classes.
export function apClassTable(runs, type, label, total) {
  const names = nameCells(runs);
  return {
    title:   `${label} AP per class`,
    caption: `${label} AP per class on ${testSetText(runs[0].test_set)}. This is COCO AP in percent.`,
    source:  sourceText(runs),
    columns: [{ label: "Class", text: true }, ...names.map((name) => ({ label: name.text }))],
    rows: [
      ...Object.keys(CLASS_LABELS).map((c) => ({ key: c, cells: [CLASS_LABELS[c], ...runs.map((run) => percentCell(run.metrics.coco_ap[type].classes[c]))] })),
      { key: "all", total: true, cells: ["All", ...runs.map((run) => percentCell(run[total]))] },
    ],
    notes: [],
  };
}

// ── Chart ──────────────────────────────────────────────────────────────────

export function recallChart(runs, { rows, className, maxFp }) {
  const names = modelNames(runs);
  const end   = Math.min(Math.max(2 * maxFp, 20), MAX_FP);   // keeps the chosen point near the middle
  const x     = Array.from({ length: end + 1 }, (_, i) => i);
  return {
    chart: {
      x, xLabel: "False positives", formatX: String, marker: { x: maxFp, label: "chosen" },
      series: rows.map((row, i) => ({ name: names[i], color: COLORS[i], values: row.recall_by_fp })),
    },
    file:    `recall_${className}_runs_${runs.map((run) => run.id).join("_")}.png`,
    caption: `Recall by number of false positives, for ${classText(className)} on ${testSetText(runs[0].test_set)}. The dashed line is at ${maxFp} false positives.`,
  };
}

// ── For the report ─────────────────────────────────────────────────────────

// The runs and their settings, one row per run.
export function runsTable(runs) {
  const names = nameCells(runs);
  const thresholds = (run) => ({
    tune: "tuned (val set)", split: "tuned (split)", test: run.settings_from_run_id ? `from run #${run.settings_from_run_id}` : "typed in",
  }[run.kind]);
  return {
    title:   "Runs",
    caption: `The compared runs on ${testSetText(runs[0].test_set)} and their settings.`,
    source:  sourceText(runs),
    columns: [
      { label: "Run", latex: "Model", text: true }, { label: "Lab run" }, { label: "Kind", text: true }, { label: "Thresholds", text: true },
      { label: "Image size" }, { label: "NMS IoU" }, { label: "TTA", text: true }, { label: "fp16", text: true }, { label: "Cascade", text: true },
    ],
    rows: runs.map((run, i) => ({
      key: run.id,
      cells: [
        names[i], `#${run.id}`, KIND_NAMES[run.kind], thresholds(run), run.settings.imgsz, run.settings.iou,
        run.settings.augment ? "on" : "off", run.settings.half ? "on" : "off", applied(run).cascade_bands ? "yes" : "no",
      ],
    })),
    notes: [],
  };
}
