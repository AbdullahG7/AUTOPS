import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import FalseAlarmTable from "../components/FalseAlarmTable";
import LineChart from "../components/LineChart";
import ReportButton from "../components/ReportButton";
import { compareRuns, getRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { BOX_ONLY_NOTE, errorText, ratio } from "../labFormat";
import { compareReport } from "../report";
import {
  MAX_FP, SAME_FP_NOTE, apAllTable, apClassTable, compareIntro, comparedTable, intervalTable, recallChart,
} from "../compareTables";
import "../lab.css";

export default function ComparePage() {
  const runIds = useSearchParams()[0].getAll("run").join(",");
  const [runs,      setRuns]      = useState(null);
  const [className, setClassName] = useState("all");
  const [maxFp,     setMaxFp]     = useState(50);
  const [result,    setResult]    = useState(null);   // { rows, className, maxFp }: the answer and its question
  const [error,     setError]     = useState("");

  useEffect(() => {
    Promise.all(runIds.split(",").map(getRun)).then(setRuns).catch((e) => setError(errorText(e)));
  }, [runIds]);

  // Ask the backend when the slider rests. An answer to an older question is ignored.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      compareRuns(runIds.split(","), className, maxFp)
        .then((rows) => { if (current) { setResult({ rows, className, maxFp }); setError(""); } })
        .catch((e) => { if (current) setError(errorText(e)); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [runIds, className, maxFp]);

  const hasDamage = runs?.[0].metrics.coco_ap;   // a test set with only undamaged cars has nothing to find
  const waiting = result && (result.className !== className || result.maxFp !== maxFp);

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      <h1>Compare runs</h1>
      {runs && <p className="lab-note">{compareIntro(runs)}</p>}
      {runs && (
        <ReportButton make={() => compareReport(runs, result)} file={`compare_runs_${runs.map((run) => run.id).join("_")}_report.zip`}
          waiting={hasDamage && (!result || waiting) ? "Waiting for the comparison…" : null} />
      )}
      {error && <p role="alert" className="lab-error">{error}</p>}

      {runs?.[0].metrics.false_alarms && <FalseAlarmTable runs={runs} />}
      {hasDamage && <section className="lab-card">
        <div className="lab-filters">
          <label>Class
            <select className="lab-input" value={className} onChange={(e) => setClassName(e.target.value)}>
              <option value="all">All classes</option>
              {Object.entries(CLASS_LABELS).map(([c, label]) => <option key={c} value={c}>{label}</option>)}
            </select>
          </label>
          <label style={{ flex: "1 1 240px" }}>False positives allowed: {maxFp}
            <input type="range" min="0" max={MAX_FP} value={maxFp} onChange={(e) => setMaxFp(Number(e.target.value))} />
          </label>
        </div>
        <p className="lab-note" style={{ marginTop: "0.6rem" }}>{SAME_FP_NOTE}</p>
      </section>}

      {hasDamage && result && (
        <>
          <div style={{ opacity: waiting ? 0.5 : 1 }}>
            <ComparedTables runs={runs} result={result} />
            <RecallChart runs={runs} result={result} />
          </div>
          <ApTables runs={runs} />
        </>
      )}
    </main>
  );
}

// A table of compareTables.jsx with its title (and its notes, where they say more than the page around it).
function Table({ table, first, notes = true }) {
  const { title, notes: texts, ...rest } = table;
  return (
    <>
      <h2 style={first ? undefined : { marginTop: "1.2rem" }}>{title}</h2>
      <DataTable {...rest} />
      {notes && texts.map((note) => <p key={note} className="lab-note">{note}</p>)}
    </>
  );
}

function ComparedTables({ runs, result }) {
  return (
    <section className="lab-card">
      <Table table={comparedTable(runs, result)} first notes={false} />
      <Table table={intervalTable(runs, result)} />
    </section>
  );
}

// ── AP, which does not depend on the filters ───────────────────────────────

function ApTables({ runs }) {
  return (
    <section className="lab-card">
      <Table table={apAllTable(runs)} first />
      <Table table={apClassTable(runs, "bbox", "Box", "box_ap")} />
      {runs[0].test_set.box_only ? <p className="lab-note"><strong>{BOX_ONLY_NOTE}</strong></p> : <Table table={apClassTable(runs, "segm", "Mask", "mask_ap")} />}
    </section>
  );
}

function RecallChart({ runs, result }) {
  const { chart, file, caption } = recallChart(runs, result);
  return (
    <section className="lab-card">
      <h2>Recall by false positives</h2>
      <LineChart {...chart} file={file} caption={caption} />
      <details>
        <summary>Show as a table</summary>
        <div className="lab-scroll" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="lab-table">
            <thead><tr><th>False positives</th>{chart.series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>{chart.x.map((fp) => <tr key={fp}><td>{fp}</td>{chart.series.map((s) => <td key={s.name}>{ratio(s.values[fp])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
