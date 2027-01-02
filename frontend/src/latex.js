// A table of the lab as plain LaTeX: \hline only, no extra package.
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

export function latexTable({ caption, source, columns, rows }) {
  const shown   = columns.map((column, i) => ({ ...column, i })).filter((column) => !column.pageOnly);
  const label   = (column) => column.latex ?? column.label;
  const line    = (texts) => `${texts.map(escape).join(" & ")} \\\\`;
  const comment = (row) => {
    const stored = shown.filter(({ i }) => row.cells[i]?.value != null)
      .map((column) => `${label(column)} ${[row.cells[column.i].value].flat().join(" to ")}`);
    return stored.length ? `  % ${oneLine([row.note, stored.join(", ")].filter(Boolean).join(": "))}` : "";
  };

  return [
    `% ${oneLine(source)}`,
    "\\begin{table}[h]",
    "\\centering",
    ...(shown.length > 8 ? ["\\small", "\\setlength{\\tabcolsep}{4pt}"] : []),   // a wide table still fits on the page
    `\\caption{${escape(caption)}}`,
    `\\begin{tabular}{|${shown.map((column) => column.text ? "l" : "r").join("|")}|}`,
    "\\hline",
    line(shown.map(label)),
    "\\hline",
    ...rows.filter((row) => !row.pageOnly).flatMap((row) => [
      ...(row.total ? ["\\hline"] : []),
      line(shown.map(({ i }) => cellText(row.cells[i]))) + comment(row),
    ]),
    "\\hline",
    "\\end{tabular}",
    "\\end{table}",
  ].join("\n") + "\n";
}
