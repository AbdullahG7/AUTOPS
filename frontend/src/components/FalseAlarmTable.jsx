import DataTable from "./DataTable";
import { falseAlarmTable } from "../runTables";

// Boxes on photos without any damage, one row per run. Only for test sets that have such photos.
export default function FalseAlarmTable({ runs }) {
  const { title, notes, ...table } = falseAlarmTable(runs);
  return (
    <section className="lab-card">
      <h2>{title}</h2>
      <DataTable {...table} />
      {notes.map((note) => <p key={note} className="lab-note">{note}</p>)}
    </section>
  );
}
