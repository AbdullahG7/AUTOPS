import { Link } from "react-router-dom";
import { CLASS_LABELS } from "./damageClasses";
import { BOX_ONLY_NOTE, dateTime, modelNames, percentCell, ratioCell, sourceText, testSetText } from "./labFormat";

// What the run page shows, as data: the page draws it, and the report writes it as LaTeX.
// A table: { title, caption, source, columns, rows, notes }, see latex.js for columns, rows and cells.
// A note: a text, { strong: text } for a note in bold, or { page: text } for a note about the page only (not in a report).

export const KIND_NAMES = { tune: "Tune run", test: "Test run", split: "Split run" };

export const noteText = (note) => typeof note === "string" ? note : note.strong ?? note.page;

// The thresholds the run shows its boxes at: its settings for a test run, the tuned ones for a tune run (without the
// cascade), and for a split run the tuned ones with the tuned bands if it tested them.
export const applied = (run) => run.kind === "test" ? run.settings : {
  class_thresholds: run.metrics.tuned.class_thresholds,
  cascade_bands:    run.kind === "split" && run.settings.split.test_with_bands ? run.metrics.tuned.cascade_bands : null,
};

export const introText = (run) =>
  `${KIND_NAMES[run.kind]} on ${run.test_set.name} (${run.test_set.split}), ${run.test_set.image_count} photos, ${run.test_set.instance_count} objects.`;

// The notes in bold under the title.
export function kindNotes(run) {
  if (run.kind === "tune") return ["This is a val set. The thresholds and bands were tuned on these photos, so the numbers here are not a test result. Test them on a test set."];
  if (run.kind !== "split") return [];
  const { tune_files: tuned, seed, test_with_bands: withBands } = run.settings.split;
  return [
    `Split run: it tuned on ${tuned.length} photos (seed ${seed}) and tested on the other ${run.test_set.image_count - tuned.length}.`
    + ` All numbers below are from the test part, at the thresholds${withBands ? " and cascade bands" : ""} tuned on the tune part.`,
  ];
}

// ── Numbers ────────────────────────────────────────────────────────────────

export function tunedBandsTable(run) {
  const { classes, bands } = run.metrics.tuned;
  return {
    title:   `Tuned cascade bands (${run.kind === "split" ? "tune part of the split" : "val set"})`,
    caption: `Cascade bands tuned for ${modelNames([run])[0]} on ${run.kind === "split" ? "the tune part of " : ""}${testSetText(run.test_set)}: the band with the best F1, against the best threshold alone. Numbers from the photos it tuned on, not a test result.`,
    source:  sourceText([run]),
    columns: [
      { label: "Class", text: true }, { label: "Band", text: true }, { label: "TP" }, { label: "FP" }, { label: "FN" }, { label: "F1 with the band" },
      { label: "Best threshold alone" }, { label: "F1 with the threshold" },
    ],
    rows: Object.entries(bands).map(([name, b]) => ({
      key: name,
      cells: [CLASS_LABELS[name], `${b.band[0]} to ${b.band[1]}`, b.tp, b.fp, b.fn, ratioCell(b.f1), classes[name].threshold, ratioCell(classes[name].f1)],
    })),
    notes: [
      `Below the band a box is dropped, inside it the specialist decides (keep p ${run.settings.specialist_keep_p}), above it the box is kept.`
      + " If the threshold alone gives the same F1 or more, the cascade does not help this model on this val set.",
    ],
  };
}

// Boxes on photos without any damage, one row per run. Only for test sets that have such photos.
// The table for the page and the report.
export function falseAlarmTable(runs) {
  const names = modelNames(runs);
  const { undamaged } = runs[0].metrics.false_alarms;
  return {
    title:   "False alarms on undamaged cars",
    caption: `False alarms on the ${undamaged} undamaged cars of ${testSetText(runs[0].test_set)}, at the thresholds of each run. The class columns count photos.`,
    source:  sourceText(runs),
    columns: [
      { label: "Run", latex: "Model", text: true }, { label: "Photos with a box" }, { label: "% of photos" }, { label: "Boxes" },
      ...Object.values(CLASS_LABELS).map((label) => ({ label })),
    ],
    rows: runs.map((run, i) => {
      const { photos, boxes, classes } = run.metrics.false_alarms;
      return {
        key: run.id, note: `run ${run.id}`,
        cells: [
          { text: names[i], node: <Link to={`/lab/runs/${run.id}/errors?kind=fp`}>{names[i]}</Link> },
          photos, percentCell(photos / undamaged), boxes, ...Object.keys(CLASS_LABELS).map((name) => classes[name].photos),
        ],
      };
    }),
    notes: [
      `There is no damage on these ${undamaged} photos, so every box is a mistake. Lower is better.`
      + " The class columns count photos. One photo can be in more than one class.",
    ],
  };
}

const AP_COLUMNS = { AP: "AP", AP50: "AP50", AP75: "AP75", AP_S: "Small", AP_M: "Medium", AP_L: "Large" };

const classList = (mean) => mean.classes.map((name) => CLASS_LABELS[name]).join(", ") || "no class, because none has labels";

export function apTable(run) {
  const { bbox, segm, class_agnostic: agnostic } = run.metrics.coco_ap;
  const means = [
    ["Box, 4-class mean", bbox.means["4_classes"]], ["Box, 3-class mean", bbox.means["3_classes"]], ["Box, class-agnostic", agnostic],
  ];
  return {
    title:   `COCO AP on the ${{ tune: "val set (used for tuning, not a test result)", test: "test set", split: "test part of the split" }[run.kind]}`,
    caption: `COCO AP of ${modelNames([run])[0]} on ${testSetText(run.test_set)}, in percent. Small is under 128² pixels, large is over 256² pixels.`,
    source:  sourceText([run]),
    columns: [{ label: "", text: true }, ...Object.values(AP_COLUMNS).map((label) => ({ label }))],
    rows: [["Box", bbox], ["Mask", segm], ...means].map(([label, ap]) => ({
      key: label, cells: [label, ...Object.keys(AP_COLUMNS).map((key) => percentCell(ap?.[key]))],
    })),
    notes: [
      ...(run.test_set.box_only ? [{ strong: BOX_ONLY_NOTE }] : []),
      `Box and Mask are means over all classes that have labels here.`
      + ` The 4-class mean is over ${classList(bbox.means["4_classes"])}. The 3-class mean is over ${classList(bbox.means["3_classes"])}.`
      + " Class-agnostic: all labels and boxes count as one class, so a wrong class name costs nothing.",
      "From pycocotools, in percent. Small is under 128² pixels, large is over 256² pixels (CarDD sizes). Do not compare with the numbers of an Ultralytics training log.",
    ],
  };
}

export function classTable(run) {
  const { coco_ap: ap, operating_point: point } = run.metrics;
  const { class_thresholds: thresholds, cascade_bands: bands } = applied(run);
  const link   = (text, name, kind) => ({ text: String(text), node: <Link to={`/lab/runs/${run.id}/errors?kind=${kind}&class_name=${name}`}>{text}</Link> });
  const counts = (row, name) => [
    row.tp, link(row.fp, name, "fp"), link(row.fn, name, "fn"), ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1),
  ];
  return {
    title:   "Per class",
    caption: `Results of ${modelNames([run])[0]} per class on ${testSetText(run.test_set)}. AP is COCO AP in percent. A box is correct from box IoU ${run.settings.match_iou}.`,
    source:  sourceText([run]),
    columns: [
      { label: "Class", text: true }, { label: "Box AP" }, { label: "Mask AP" }, { label: run.kind === "test" ? "Threshold" : "Tuned threshold" },
      { label: "TP" }, { label: "FP" }, { label: "FN" }, { label: "Precision" }, { label: "Recall" }, { label: "F1" },
    ],
    rows: [
      ...Object.keys(CLASS_LABELS).map((name) => ({
        key: name,
        cells: [
          link(CLASS_LABELS[name], name, "fp"), percentCell(ap.bbox.classes[name]), percentCell(ap.segm?.classes[name]),
          bands?.[name] ? `${bands[name][0]} to ${bands[name][1]} (cascade)` : thresholds[name],
          ...counts(point.classes[name], name),
        ],
      })),
      { key: "all", total: true, cells: ["All", percentCell(run.box_ap), percentCell(run.mask_ap), "", ...counts(point.all, "all")] },
    ],
    notes: [
      `TP, FP and FN are counted at the thresholds of this run, with box IoU ${run.settings.match_iou} or more.`
      + (bands ? " In a cascade band, the specialist decides. Above it, every box counts." : "")
      + {
        tune:  " Each tuned threshold gives the highest F1 of its class on this val set. The cascade bands, if tuned, are in their own table.",
        test:  " Nothing was tuned on this test set.",
        split: " The thresholds were tuned on the tune part of the split. These counts are from the test part only.",
      }[run.kind],
      { page: "Click a class, an FP or an FN to see the photos." },
    ],
  };
}

// The overlap rule: found damage that COCO matching calls FP and FN because the boxes are split differently.
// overlap: the answer of /overlap for this share.
export const OVERLAP_TITLE = "By overlap instead of one-to-one matching";

export function overlapTable(run, overlap) {
  const { share } = overlap;
  const link  = (count, name, kind) => ({ text: String(count), node: <Link to={`/lab/runs/${run.id}/errors?rule=overlap&share=${share}&kind=${kind}&class_name=${name}`}>{count}</Link> });
  const cells = (row, name) => [
    row.right, link(row.wrong + row.duplicate, name, "fp"), row.duplicate, row.found, link(row.missed, name, "fn"),
    ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1),
  ];
  return {
    title:   OVERLAP_TITLE,
    caption: `Results of ${modelNames([run])[0]} per class on ${testSetText(run.test_set)} by the overlap rule (share ${share}), at the same thresholds as the table above.`,
    source:  sourceText([run]),
    columns: [
      { label: "Class", text: true }, { label: "Right boxes" }, { label: "Wrong boxes (with duplicates)" }, { label: "Of them duplicates" },
      { label: "Found labels" }, { label: "Missed labels" }, { label: "Precision" }, { label: "Recall" }, { label: "F1" },
    ],
    rows: [
      ...Object.keys(CLASS_LABELS).map((name) => ({ key: name, cells: [CLASS_LABELS[name], ...cells(overlap.classes[name], name)] })),
      { key: "all", total: true, cells: ["All", ...cells(overlap.all, "all")] },
    ],
    notes: overlapNotes(run, share),
  };
}

export const overlapNotes = (run, share) => [
  `The table above pairs one box with one label (box IoU ${run.settings.match_iou}, the COCO rule). When the model draws one box`
  + " over several small labels, or several boxes inside one big label, that counts found damage as FP and FN."
  + ` Here a box is right if at least ${share} of it lies on labels of its class, and a label is found if at least ${share} of it`
  + " lies under boxes of its class. A box that lies mostly under a higher-scored box of its class is a duplicate and counts as wrong."
  + (run.test_set.box_only ? " This is a box-only test set, so boxes are compared." : " Masks are compared."),
  "The overlap rule shows how much of the error is only box style."
  + " COCO AP and the table above stay the numbers to compare with other work.",
  { page: "Click a count to see those errors by this rule." },
];

// ── For the report ─────────────────────────────────────────────────────────

const bandText = (bands, keepP) => Object.entries(bands).map(([name, [low, high]]) => `${CLASS_LABELS[name]} ${low} to ${high}`).join(", ")
  + `, specialist keep p ${keepP}`;

// What was run, in words: [label, text].
export function runFacts(run) {
  const { settings, test_set: set } = run;
  const bands = applied(run).cascade_bands;
  const thresholds = {
    tune:  "tuned on this val set, one per class (best F1)",
    test:  run.settings_from_run_id ? `tuned in run #${run.settings_from_run_id}` : "typed in",
    split: settings.split && `tuned on ${settings.split.tune_files.length} photos of this dataset (seed ${settings.split.seed}); the numbers are from the other ${set.image_count - settings.split.tune_files.length}`,
  }[run.kind];
  return [
    ["Kind", KIND_NAMES[run.kind]],
    ["Model", modelNames([run])[0]],
    ["Dataset", `${set.name} (${set.split} set): ${set.image_count} photos, ${set.instance_count} objects${set.box_only ? ", box-only" : ""}`],
    ["Thresholds", thresholds],
    ["Cascade", bands ? bandText(bands, settings.specialist_keep_p) : "none"],
    ["Detection", `image size ${settings.imgsz}, NMS IoU ${settings.iou}, max ${settings.max_det} boxes per photo, TTA ${settings.augment ? "on" : "off"}, fp16 ${settings.half ? "on" : "off"}`],
    ["Matching", `a box is correct from box IoU ${settings.match_iou}`],
  ];
}

// The main numbers of the run in one table. overlap: the overlap table of the report, or null.
export function keyResults(run, overlap) {
  const { coco_ap: ap, operating_point: point, false_alarms: alarms } = run.metrics;
  const rows = [
    ...(ap ? [
      ["Box AP (%)", percentCell(run.box_ap)],
      ...(run.mask_ap == null ? [] : [["Mask AP (%)", percentCell(run.mask_ap)]]),
      ["Precision", ratioCell(point.all.precision)],
      ["Recall", ratioCell(point.all.recall)],
      ["F1", ratioCell(point.all.f1)],
    ] : []),
    ...(overlap ? [[`F1 by the overlap rule (share ${overlap.share})`, ratioCell(overlap.all.f1)]] : []),
    ...(alarms ? [[`False alarms (% of ${alarms.undamaged} undamaged photos)`, percentCell(alarms.photos / alarms.undamaged)]] : []),
  ];
  return {
    title:   "Main results",
    caption: `Main results of ${modelNames([run])[0]} on ${testSetText(run.test_set)}. Precision, recall and F1 are for all classes, at the thresholds of this run.`,
    source:  sourceText([run]),
    columns: [{ label: "Measure", text: true }, { label: "Value" }],
    rows:    rows.map(([label, cell]) => ({ key: label, cells: [label, cell] })),
    notes:   [],
  };
}

// ── Chart ──────────────────────────────────────────────────────────────────

// Precision, recall and F1 of one class over all thresholds, for LineChart (chart) and its table (rows).
export function thresholdChart(run, name) {
  const { thresholds, classes } = run.metrics.sweep;
  const { tp, fp, objects } = classes[name];
  const { class_thresholds: runThresholds, cascade_bands: bands } = applied(run);
  const start = bands?.[name]?.[0] ?? runThresholds[name];

  const precision = tp.map((t, i) => t + fp[i] ? t / (t + fp[i]) : null);
  const recall    = tp.map((t) => objects ? t / objects : null);
  const f1        = tp.map((t, i) => t + fp[i] + objects ? 2 * t / (t + fp[i] + objects) : null);
  return {
    chart: {
      x: thresholds, xLabel: "Threshold", formatX: (v) => v.toFixed(2), marker: { x: start, label: "this run" },
      series: [
        { name: "Precision", color: "var(--series-1)", values: precision },
        { name: "Recall",    color: "var(--series-2)", values: recall },
        { name: "F1",        color: "var(--series-3)", values: f1 },
      ],
    },
    file:    `thresholds_${name}_run_${run.id}.png`,
    caption: `Precision, recall and F1 of ${modelNames([run])[0]} for ${CLASS_LABELS[name]} by threshold, on ${testSetText(run.test_set)}. The dashed line is the lowest score that this run shows (${start}).`,
    rows:    thresholds.map((t, i) => ({ t, tp: tp[i], fp: fp[i], fn: objects - tp[i], precision: precision[i], recall: recall[i], f1: f1[i] })),
  };
}

// ── Where the numbers come from ────────────────────────────────────────────

// [label, value]: a value is a text, or { text, node } for a link on the page. Empty values are left out.
export function provenanceFacts(run) {
  const { settings } = run;
  const time  = (value) => value && dateTime(value);
  const facts = [
    ["Model file SHA-256", run.weights_sha256],
    ...Object.entries(run.specialists_sha256 ?? {}).map(([c, hash]) => [`${CLASS_LABELS[c]} specialist SHA-256`, hash]),
    ["Test set SHA-256", run.test_set_sha256],
    ["Photos", run.test_set.images_dir],
    ["Labels", run.test_set.labels_path],
    ["Thresholds from", run.settings_from_run_id && { text: `run #${run.settings_from_run_id}`, node: <Link to={`/lab/runs/${run.settings_from_run_id}`}>run #{run.settings_from_run_id}</Link> }],
    ["Split", settings.split && `tuned on ${settings.split.tune_files.length} photos (${100 * settings.split.tune_share}%, seed ${settings.split.seed}), tested on the rest`],
    ["Settings", `image size ${settings.imgsz ?? "same as training"}, NMS IoU ${settings.iou}, lowest score ${settings.conf}, batch ${settings.batch}, `
               + `max ${settings.max_det} boxes per photo, TTA ${settings.augment ? "on" : "off"}, fp16 ${settings.half ? "on" : "off"}, `
               + `match IoU ${settings.match_iou}${settings.cascade_bands || settings.tune_bands ? `, specialist keep p ${settings.specialist_keep_p}` : ""}`],
    ["Ultralytics", run.ultralytics_version],
    ["AUTOPS commit", run.git_commit],
    ["Raw predictions", run.predictions_path],
    ["Predictions SHA-256", run.predictions_sha256],
    ["Started", time(run.started_at)],
    ["Finished", time(run.finished_at)],
  ];
  return facts.filter(([, value]) => value);
}
