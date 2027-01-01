import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import FalseAlarmTable from "../components/FalseAlarmTable";
import LineChart from "../components/LineChart";
import { compareRuns, getRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { BOX_ONLY_NOTE, errorText, interval, modelNames, percentCell, ratio, ratioCell, runName, signed, sourceText, testSetText } from "../labFormat";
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

  const hasDamage = runs?.[0].metrics.coco_ap;   // a test set with only undamaged cars has nothing to find
  const waiting = result && (result.className !== className || result.maxFp !== maxFp);

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      <h1>Compare runs</h1>
      {runs && <p className="lab-note">{runs[0].test_set.name} ({runs[0].test_set.split}), {runs[0].test_set.image_count} photos</p>}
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
        <p className="lab-note" style={{ marginTop: "0.6rem" }}>
          Every run gets its own threshold, so that all runs make the same number of mistakes. Then their recall and F1 can be compared fairly.
        </p>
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

const classText = (className) => className === "all" ? "all classes" : CLASS_LABELS[className];

// The name of a run, with its color and a link on the page.
function nameCells(runs) {
  return modelNames(runs).map((text, i) => ({
    text,
    node: <><i className="chart-key" style={{ background: COLORS[i] }} /><Link to={`/lab/runs/${runs[i].id}`}>{runName(runs[i])}</Link></>,
  }));
}

function ComparedTables({ runs, result }) {
  const { rows, className, maxFp } = result;
  const names   = nameCells(runs);
  const source  = sourceText(runs);
  const where   = `${classText(className)} on ${testSetText(runs[0].test_set)}`;
  const first   = modelNames(runs)[0];
  const verdict = ([low, high]) => low > 0 ? "better" : high < 0 ? "worse" : "too close to tell";
  const range   = (value, format) => ({ value, format: (v) => interval(v, format) });
  return (
    <section className="lab-card">
      <h2>At the same number of false positives</h2>
      <DataTable
        caption={`Comparison at no more than ${maxFp} false positives, for ${where}.`}
        source={source}
        columns={[
          { label: "Run", latex: "Model", text: true }, { label: "Threshold" }, { label: "TP" }, { label: "FP" }, { label: "FN" },
          { label: "Precision" }, { label: "Recall" }, { label: "F1" },
        ]}
        rows={rows.map((row, i) => ({
          key: row.run_id, note: `run ${row.run_id}`,
          cells: [names[i], ratioCell(row.threshold), row.tp, row.fp, row.fn, ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1)],
        }))} />

      <h2 style={{ marginTop: "1.2rem" }}>How sure this is (95% intervals)</h2>
      <DataTable
        caption={`95% intervals at no more than ${maxFp} false positives, for ${where}. The difference is to ${first}. They come from drawing the photos again 1000 times.`}
        source={source}
        columns={[
          { label: "Run", latex: "Model", text: true }, { label: "Recall" }, { label: "F1" }, { label: "F1 difference" }, { label: "Interval of the difference" }, { label: "Verdict", text: true },
        ]}
        rows={rows.map((row, i) => ({
          key: row.run_id, note: `run ${row.run_id}`,
          cells: [
            names[i], range(row.recall_interval, ratio), range(row.f1_interval, ratio),
            ...(i === 0 ? ["–", "–", "reference"] : [{ value: row.f1_difference, format: signed }, range(row.f1_difference_interval, signed), verdict(row.f1_difference_interval)]),
          ],
        }))} />
      <p className="lab-note">
        The intervals come from drawing the photos again 1000 times. When the interval of the difference contains 0,
        this test set is too small to tell the two runs apart.
      </p>
    </section>
  );
}

// ── AP, which does not depend on the filters ───────────────────────────────

function ApTables({ runs }) {
  const names  = nameCells(runs);
  const source = sourceText(runs);
  const where  = testSetText(runs[0].test_set);
  const perClass = (type, label, total) => (
    <>
      <h2 style={{ marginTop: "1.2rem" }}>{label} AP per class</h2>
      <DataTable
        caption={`${label} AP per class on ${where}. This is COCO AP in percent.`}
        source={source}
        columns={[{ label: "Class", text: true }, ...names.map((name) => ({ label: name.text }))]}
        rows={[
          ...Object.keys(CLASS_LABELS).map((c) => ({ key: c, cells: [CLASS_LABELS[c], ...runs.map((run) => percentCell(run.metrics.coco_ap[type].classes[c]))] })),
          { key: "all", total: true, cells: ["All", ...runs.map((run) => percentCell(run[total]))] },
        ]} />
    </>
  );
  return (
    <section className="lab-card">
      <h2>COCO AP, all classes</h2>
      <DataTable
        caption={`COCO AP on ${where}, in percent. Higher is better.`}
        source={source}
        columns={[{ label: "Run", latex: "Model", text: true }, { label: "Box AP" }, { label: "Mask AP" }]}
        rows={runs.map((run, i) => ({ key: run.id, note: `run ${run.id}`, cells: [names[i], percentCell(run.box_ap), percentCell(run.mask_ap)] }))} />
      {perClass("bbox", "Box", "box_ap")}
      {runs[0].test_set.box_only ? <p className="lab-note"><strong>{BOX_ONLY_NOTE}</strong></p> : perClass("segm", "Mask", "mask_ap")}
    </section>
  );
}

function RecallChart({ runs, result }) {
  const { rows, className, maxFp } = result;
  const names  = modelNames(runs);
  const end    = Math.min(Math.max(2 * maxFp, 20), MAX_FP);   // keeps the chosen point near the middle
  const x      = Array.from({ length: end + 1 }, (_, i) => i);
  const series = rows.map((row, i) => ({ name: names[i], color: COLORS[i], values: row.recall_by_fp }));
  return (
    <section className="lab-card">
      <h2>Recall by false positives</h2>
      <LineChart x={x} xLabel="False positives" formatX={String} marker={{ x: maxFp, label: "chosen" }} series={series}
        file={`recall_${className}_runs_${runs.map((run) => run.id).join("_")}.png`}
        caption={`Recall by number of false positives, for ${classText(className)} on ${testSetText(runs[0].test_set)}. The dashed line is at ${maxFp} false positives.`} />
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
