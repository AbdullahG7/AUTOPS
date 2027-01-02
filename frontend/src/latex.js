// Tables of the lab as LaTeX: latexTable for a thesis (\hline only, no extra package), reportTable for a run report.
//
// column: { label, latex, text, pageOnly }    latex: another label in LaTeX. text: align left.
// row:    { key, cells, note, total, pageOnly }
// cell:   a text or a number that is shown as it is,
//         { value, format }   a stored number, rounded once. LaTeX also gets the full value as a comment,
//         { text, node }      a text with its own look on the page (a link).

const SPECIAL = {
  "\\": "\\textbackslash{}", "{": "\\{", "}": "\\}", "#": "\\#", "$": "\\$", "%": "\\%", "&": "\\&", "_": "\\_",
  "~": "\\textasciitilde{}", "^": "\\textasciicircum{}", "<": "$<$", ">": "$>$",
  "–": "--", "−": "$-$", "²": "$^2$",
};

const oneLine = (text) => String(text).replace(/\s+/g, " ");
export const escape = (text) => oneLine(text).replace(/[\\{}#$%&_~^<>–−²]/g, (c) => SPECIAL[c]);

export function cellText(cell) {
  if (typeof cell !== "object") return String(cell);
  return cell.text ?? cell.format(cell.value);
}

// The tabular of a table. rules: the LaTeX lines above the header, under it, above a total row and at the end.
// head: the LaTeX of a column label.
function tabular({ columns, rows }, spec, rules, head = (text) => escape(text)) {
  const shown   = columns.map((column, i) => ({ ...column, i })).filter((column) => !column.pageOnly);
  const label   = (column) => column.latex ?? column.label;
  const line    = (texts) => `${texts.map(escape).join(" & ")} \\\\`;
  const comment = (row) => {
    const stored = shown.filter(({ i }) => row.cells[i]?.value != null)
      .map((column) => `${label(column)} ${[row.cells[column.i].value].flat().join(" to ")}`);
    return stored.length ? `  % ${oneLine([row.note, stored.join(", ")].filter(Boolean).join(": "))}` : "";
  };
  return {
    wide:  shown.length > 8,
    lines: [
      `\\begin{tabular}{${spec(shown.map((column) => column.text ? "l" : "r"))}}`,
      rules.top,
      `${shown.map((column) => head(label(column), column)).join(" & ")} \\\\`,
      rules.header,
      ...rows.filter((row) => !row.pageOnly).flatMap((row) => [
        ...(row.total ? [rules.total] : []),
        line(shown.map(({ i }) => cellText(row.cells[i]))) + comment(row),
      ]),
      rules.bottom,
      "\\end{tabular}",
    ],
  };
}

// For a thesis: \hline only, no extra package.
export function latexTable({ caption, source, ...table }) {
  const { wide, lines } = tabular(table, (aligns) => `|${aligns.join("|")}|`, { top: "\\hline", header: "\\hline", total: "\\hline", bottom: "\\hline" });
  return [
    `% ${oneLine(source)}`,
    "\\begin{table}[h]",
    "\\centering",
    ...(wide ? ["\\small", "\\setlength{\\tabcolsep}{4pt}"] : []),   // a wide table still fits on the page
    `\\caption{${escape(caption)}}`,
    ...lines,
    "\\end{table}",
  ].join("\n") + "\n";
}

// A long column label on two lines, so that it does not make its column wide.
function twoLines(text, column) {
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index);
  if (text.length <= 12 || !spaces.length) return escape(text);
  const cut = spaces.reduce((best, i) => Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2) ? i : best);
  return `\\begin{tabular}[b]{@{}${column.text ? "l" : "r"}@{}}${escape(text.slice(0, cut))}\\\\${escape(text.slice(cut + 1))}\\end{tabular}`;
}

// For a report: booktabs rules, the table stays where it is written (float [H]), and a table wider than the page
// is made smaller to fit (adjustbox).
export function reportTable({ caption, source, ...table }) {
  const { lines } = tabular(table, (aligns) => aligns.join(""), { top: "\\toprule", header: "\\midrule", total: "\\midrule", bottom: "\\bottomrule" }, twoLines);
  return [
    `% ${oneLine(source)}`,
    "\\begin{table}[H]",
    "\\centering",
    `\\caption{${escape(caption)}}`,
    "\\begin{adjustbox}{max width=\\linewidth}",
    ...lines,
    "\\end{adjustbox}",
    "\\end{table}",
  ].join("\n") + "\n";
}
