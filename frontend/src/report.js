import { strToU8, zipSync } from "fflate";
import { chartPng } from "./chartFigure";
import {
  apAllTable, apClassTable, classText, compareIntro, comparedTable, intervalTable, recallChart, runsTable,
} from "./compareTables";
import { CLASS_LABELS } from "./damageClasses";
import { cellText, escape, reportTable } from "./latex";
import { BOX_ONLY_NOTE, dateTime, modelNames, runName, testSetText } from "./labFormat";
import {
  apTable, classTable, falseAlarmTable, keyResults, kindNotes, overlapTable, provenanceFacts, runFacts, thresholdChart, tunedBandsTable,
} from "./runTables";

// The reports of the lab: a .zip with report.tex and its charts as PNG in figures/. It compiles with pdflatex.
// The tables and charts come from the same code as the page, so the report shows the numbers of the page.

const GRID_WIDTH = 480;   // a chart in a grid of two: narrower in drawing units, so its text stays readable in print

// ── Run report ─────────────────────────────────────────────────────────────

// overlap: the overlap table of the page, at its share (null for a run without COCO AP).
export async function runReport(run, overlap) {
  const measured = Boolean(run.metrics.coco_ap);
  const tables = [
    run.metrics.tuned?.bands && tunedBandsTable(run),
    run.metrics.false_alarms && falseAlarmTable([run]),
    measured && apTable(run),
    measured && classTable(run),
    measured && overlapTable(run, overlap),
  ].filter(Boolean);
  const charts = measured ? Object.keys(CLASS_LABELS).map((name) => ({ name, ...thresholdChart(run, name) })) : [];
  const pngs   = await Promise.all(charts.map(({ chart }) => chartPng(chart, GRID_WIDTH)));

  const tex = document({
    title:    `Run ${runName(run)}`,
    subtitle: testSetText(run.test_set),
    body: [
      section("What was run", [factTable(runFacts(run)), ...kindNotes(run).map((note) => paragraph({ strong: note }))]),
      section("Main results", [reportTable(keyResults(run, measured ? overlap : null))]),
      ...tables.map(tableSection),
      ...(charts.length ? [section("Precision, recall and F1 by threshold", [chartGrid(run, charts)])] : []),
      section("Where these numbers come from", [factTable(provenanceFacts(run))]),
    ],
  });
  return zip(tex, charts.map(({ file }, i) => [file, pngs[i]]));
}

// One figure with the six classes, two per row.
function chartGrid(run, charts) {
  const panels = charts.map(({ name, file, chart }) => [
    "\\begin{minipage}[t]{0.49\\linewidth}",
    "\\centering",
    `{\\small\\textbf{${escape(CLASS_LABELS[name])}} (this run from ${escape(chart.marker.x)})}\\\\[2pt]`,
    `\\includegraphics[width=\\linewidth]{figures/${file}}`,
    "\\end{minipage}",
  ].join("\n"));
  const rows = [];
  for (let i = 0; i < panels.length; i += 2) rows.push(panels.slice(i, i + 2).join("\\hfill\n"));
  return [
    "\\begin{figure}[H]",
    "\\centering",
    rows.join("\\\\[10pt]\n"),
    `\\caption{${escape(`Precision, recall and F1 of ${modelNames([run])[0]} by threshold, per class, on ${testSetText(run.test_set)}.`
      + " The dashed line is the lowest score that this run shows for the class.")}}`,
    "\\end{figure}",
  ].join("\n");
}

// ── Compare report ─────────────────────────────────────────────────────────

// result: the comparison the page shows, at its class and number of false positives.
export async function compareReport(runs, result) {
  const measured = Boolean(runs[0].metrics.coco_ap);
  const recall   = measured && recallChart(runs, result);
  const png      = recall && await chartPng(recall.chart);
  const set      = runs[0].test_set;

  const tex = document({
    title:    `Comparison of ${runs.length} runs`,
    subtitle: compareIntro(runs),
    body: [
      section("Runs", [reportTable(runsTable(runs)), paragraph(`All runs are measured on the same photos: ${testSetText(set)}, test set SHA-256 ${runs[0].test_set_sha256}.`)]),
      ...(runs[0].metrics.false_alarms ? [tableSection(falseAlarmTable(runs))] : []),
      ...(measured ? [
        section(`At the same number of false positives (${classText(result.className)}, at most ${result.maxFp})`, [
          tableBody(comparedTable(runs, result)),
          tableBody(intervalTable(runs, result)),
          figure(recall.file, recall.caption),
        ]),
        section("COCO AP", [
          tableBody(apAllTable(runs)),
          tableBody(apClassTable(runs, "bbox", "Box", "box_ap")),
          set.box_only ? paragraph({ strong: BOX_ONLY_NOTE }) : tableBody(apClassTable(runs, "segm", "Mask", "mask_ap")),
        ]),
      ] : []),
    ],
  });
  return zip(tex, recall ? [[recall.file, png]] : []);
}

// ── LaTeX ──────────────────────────────────────────────────────────────────

function document({ title, subtitle, body }) {
  return [
    "\\documentclass[11pt,a4paper]{article}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern}",
    "\\usepackage[margin=2cm]{geometry}",
    "\\usepackage{graphicx}",
    "\\usepackage{booktabs}",
    "\\usepackage{array}",
    "\\usepackage{float}",
    "\\usepackage{adjustbox}",
    "\\usepackage[font=small,labelfont=bf,skip=6pt]{caption}",
    "\\setlength{\\parindent}{0pt}",
    "\\setlength{\\parskip}{6pt}",
    "",
    "\\begin{document}",
    "",
    "\\begin{center}",
    `{\\LARGE\\bfseries ${escape(title)}}\\\\[6pt]`,
    `{\\large ${escape(subtitle)}}\\\\[4pt]`,
    `{\\small AUTOPS lab report, made on ${escape(dateTime(new Date()))}}`,
    "\\end{center}",
    "",
    ...body,
    "\\end{document}",
  ].join("\n") + "\n";
}

const section = (title, parts) => [`\\section{${escape(title)}}`, ...parts, ""].join("\n\n");

// A table of runTables.jsx or compareTables.jsx in its own section: the table, then its notes.
const tableSection = (table) => section(table.title, [tableBody(table)]);
const tableBody    = (table) => [reportTable(table), ...table.notes.filter((note) => !note.page).map(paragraph)].join("\n\n");

// A note: a text, or { strong } for bold (see runTables.jsx).
const paragraph = (note) => typeof note === "string" ? escape(note) : `\\textbf{${escape(note.strong)}}`;

function figure(file, caption) {
  return ["\\begin{figure}[H]", "\\centering", `\\includegraphics[width=0.85\\linewidth]{figures/${file}}`, `\\caption{${escape(caption)}}`, "\\end{figure}"].join("\n");
}

// [label, value] rows, with long hashes and paths allowed to break.
function factTable(facts) {
  const text = (value) => {
    const plain = cellText(value);
    if (/^[0-9a-f]{40,}(-dirty)?$/.test(plain)) return `\\texttt{${plain.match(/.{1,16}/g).join("\\allowbreak ")}}`;
    return escape(plain).replaceAll("\\textbackslash{}", "\\textbackslash{}\\allowbreak ");
  };
  return [
    "{\\small",
    "\\begin{tabular}{@{}>{\\raggedright\\arraybackslash\\bfseries}p{0.26\\linewidth}>{\\raggedright\\arraybackslash}p{0.70\\linewidth}@{}}",
    "\\toprule",
    ...facts.map(([label, value]) => `${escape(label)} & ${text(value)} \\\\`),
    "\\bottomrule",
    "\\end{tabular}",
    "}",
  ].join("\n");
}

// report.tex and figures/ in a zip. figures: [file name, PNG blob].
async function zip(tex, figures) {
  const files = { "report.tex": strToU8(tex) };
  for (const [file, png] of figures) files[`figures/${file}`] = [new Uint8Array(await png.arrayBuffer()), { level: 0 }];   // a PNG is compressed already
  return new Blob([zipSync(files)], { type: "application/zip" });
}
