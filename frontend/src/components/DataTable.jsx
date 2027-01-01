import CopyButton from "./CopyButton";
import { cellText, latexTable } from "../latex";

// One table for the page and for LaTeX, from the same cells. See latex.js for columns, rows and cells.
export default function DataTable({ caption, source, columns, rows }) {
  const align = (i) => columns[i].text ? "text" : undefined;
  return (
    <>
      <div className="lab-scroll">
        <table className="lab-table">
          <thead><tr>{columns.map((column, i) => <th key={i} className={align(i)}>{column.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.total ? "total" : undefined}>
                {row.cells.map((cell, i) => <td key={i} className={align(i)}>{cell.node ?? cellText(cell)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="export-row"><CopyButton label="Copy LaTeX" text={latexTable({ caption, source, columns, rows })} /></div>
    </>
  );
}
