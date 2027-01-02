import { strToU8, zipSync } from "fflate";
import { chartPng } from "./chartFigure";
import { CLASS_LABELS } from "./damageClasses";
import { cellText, escape, latexTable } from "./latex";
import { runName } from "./labFormat";
import {
  apTable, classTable, falseAlarmTable, introText, kindNotes, noteText, overlapTable, provenanceFacts, thresholdChart, tunedBandsTable,
} from "./runTables";

// The full report of one finished run, as a zip: report.tex with every table, note, chart and fact of the run page,
// and the charts as PNG in figures/. It compiles with graphicx only.
// overlap: the overlap table the page shows, at the share of the page (null for a run without COCO AP).
export async function runReport(run, overlap) {
  const measured = Boolean(run.metrics.coco_ap);
  const tables = [
    run.metrics.tuned?.bands && tunedBandsTable(run),
    run.metrics.false_alarms && falseAlarmTable([run]),
    measured && apTable(run),
    measured && classTable(run),
    measured && overlapTable(run, overlap),
  ].filter(Boolean);
  const charts = measured ? Object.keys(CLASS_LABELS).map((name) => thresholdChart(run, name)) : [];
  const pngs   = await Promise.all(charts.map(({ chart }) => chartPng(chart)));

  const files = { "report.tex": strToU8(reportTex(run, tables, charts)) };
  for (const [i, { file }] of charts.entries()) {
    files[`figures/${file}`] = [new Uint8Array(await pngs[i].arrayBuffer()), { level: 0 }];   // a PNG is compressed already
  }
  return new Blob([zipSync(files)], { type: "application/zip" });
}

const paragraph = (note) => typeof note === "string" ? escape(note) : `\\textbf{${escape(noteText(note))}}`;

function reportTex(run, tables, charts) {
  const hash = (value) => /^[0-9a-f]{40,}$/.test(value);
  return [
    "\\documentclass[11pt]{article}",
    "\\usepackage{graphicx}",
    "\\begin{document}",
    "",
    `\\section*{Run ${escape(runName(run))}}`,
    escape(`${introText(run)} Report made on ${new Date().toLocaleString()} from the AUTOPS lab.`),
    "",
    ...kindNotes(run).flatMap((note) => [paragraph({ strong: note }), ""]),
    ...tables.flatMap(({ title, notes, ...table }) => [
      `\\subsection*{${escape(title)}}`,
      latexTable(table),
      ...notes.flatMap((note) => [paragraph(note), ""]),
    ]),
    ...(charts.length ? [
      "\\clearpage",
      "\\subsection*{Precision, recall and F1 by threshold}",
      ...charts.flatMap(({ file, caption }) => [
        "\\begin{figure}[h]",
        "\\centering",
        `\\includegraphics[width=\\textwidth]{figures/${file}}`,
        `\\caption{${escape(caption)}}`,
        "\\end{figure}",
        "",
      ]),
      "\\clearpage",
    ] : []),
    "\\subsection*{Where these numbers come from}",
    "{\\small",
    "\\begin{description}",
    ...provenanceFacts(run).map(([label, value]) => {
      const text = cellText(value);
      return `\\item[${escape(label)}] ${hash(text) ? `\\texttt{${text}}` : escape(text)}`;
    }),
    "\\end{description}",
    "}",
    "",
    "\\end{document}",
  ].join("\n") + "\n";
}
