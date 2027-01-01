import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import LineChart from "../components/LineChart";
import { compareRuns, getRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { errorText, interval, percent, ratio, runName, signed } from "../labFormat";
import "../lab.css";

const MAX_FP = 300;   // the backend's recall curve ends here

// A color belongs to a run, by its place in the address, and never changes with the filters.
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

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

  const waiting = result && (result.className !== className || result.maxFp !== maxFp);

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      <h1>Compare runs</h1>
      {runs && <p className="lab-note">{runs[0].test_set.name} ({runs[0].test_set.split}), {runs[0].test_set.image_count} photos</p>}
      {error && <p role="alert" className="lab-error">{error}</p>}

      <section className="lab-card">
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
        <p className="lab-note" style={{ marginTop: "0.6rem" }}>
          Every run gets its own threshold, so that all runs make the same number of mistakes. Then their recall and F1 can be compared fairly.
        </p>
      </section>

      {runs && result && (
        <div style={{ opacity: waiting ? 0.5 : 1 }}>
          <ComparedTable runs={runs} rows={result.rows} />
          <RecallChart runs={runs} rows={result.rows} maxFp={result.maxFp} />
        </div>
      )}
    </main>
  );
}

function ComparedTable({ runs, rows }) {
  const verdict = ([low, high]) => low > 0 ? "better" : high < 0 ? "worse" : "too close to tell";
  return (
    <section className="lab-card">
      <h2>At the same number of false positives</h2>
      <div className="lab-scroll">
        <table className="lab-table">
          <thead>
            <tr>
              <th className="text">Run</th><th>Threshold</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th>
              <th>Recall</th><th>95% interval</th><th>F1</th><th>95% interval</th><th>F1 to the first run</th><th>95% interval</th><th className="text"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.run_id}>
                <td className="text"><i className="chart-key" style={{ background: COLORS[i] }} /><Link to={`/lab/runs/${row.run_id}`}>{runName(runs[i])}</Link></td>
                <td>{ratio(row.threshold)}</td><td>{row.tp}</td><td>{row.fp}</td><td>{row.fn}</td><td>{ratio(row.precision)}</td>
                <td>{ratio(row.recall)}</td><td>{interval(row.recall_interval)}</td>
                <td>{ratio(row.f1)}</td><td>{interval(row.f1_interval)}</td>
                {i === 0 ? <><td>–</td><td>–</td><td className="text">reference</td></> : (
                  <><td>{signed(row.f1_difference)}</td><td>{interval(row.f1_difference_interval, signed)}</td><td className="text">{verdict(row.f1_difference_interval)}</td></>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="lab-note" style={{ marginTop: "0.6rem" }}>
        The intervals come from drawing the photos again 1000 times. When the interval of the difference contains 0,
        this test set is too small to tell the two runs apart.
      </p>

      <h2 style={{ marginTop: "1.2rem" }}>COCO AP, all classes</h2>
      <div className="lab-scroll">
        <table className="lab-table">
          <thead><tr><th className="text">Run</th><th>Box AP</th><th>Mask AP</th></tr></thead>
          <tbody>{runs.map((run) => <tr key={run.id}><td className="text">{runName(run)}</td><td>{percent(run.box_ap)}</td><td>{percent(run.mask_ap)}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function RecallChart({ runs, rows, maxFp }) {
  const end    = Math.min(Math.max(2 * maxFp, 20), MAX_FP);   // keeps the chosen point near the middle
  const x      = Array.from({ length: end + 1 }, (_, i) => i);
  const series = rows.map((row, i) => ({ name: runName(runs[i]), color: COLORS[i], values: row.recall_by_fp }));
  return (
    <section className="lab-card">
      <h2>Recall by false positives</h2>
      <LineChart x={x} xLabel="False positives" formatX={String} marker={{ x: maxFp, label: "chosen" }} series={series} />
      <details>
        <summary>Show as a table</summary>
        <div className="lab-scroll" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="lab-table">
            <thead><tr><th>False positives</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>{x.map((fp) => <tr key={fp}><td>{fp}</td>{series.map((s) => <td key={s.name}>{ratio(s.values[fp])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
