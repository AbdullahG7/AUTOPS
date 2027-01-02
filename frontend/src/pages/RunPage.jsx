import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import FalseAlarmTable from "../components/FalseAlarmTable";
import LineChart from "../components/LineChart";
import { getAppSettings, getOverlap, getRun, useInApp } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { downloadBlob } from "../figure";
import { errorText, ratio, runName, shortVersion } from "../labFormat";
import { runReport } from "../runReport";
import {
  OVERLAP_TITLE, apTable, applied, classTable, introText, kindNotes, noteText, overlapNotes, overlapTable, provenanceFacts, thresholdChart,
  tunedBandsTable,
} from "../runTables";
import "../lab.css";

export default function RunPage() {
  const { runId } = useParams();
  const [run,   setRun]   = useState(null);
  const [error, setError] = useState("");
  const [share,        setShare]        = useState(0.5);    // of the overlap table, also used by the report
  const [overlap,      setOverlap]      = useState(null);
  const [overlapError, setOverlapError] = useState("");

  const finished = run?.status === "done" || run?.status === "failed";
  useEffect(() => {
    if (finished || error) return;
    const load  = () => getRun(runId).then(setRun).catch((e) => setError(errorText(e)));
    const timer = setInterval(load, 3000);
    load();
    return () => clearInterval(timer);
  }, [runId, finished, error]);

  const measured = Boolean(run?.status === "done" && run.metrics?.coco_ap);   // it has an overlap table
  useEffect(() => {
    if (!measured || !(share > 0 && share < 1)) return;
    getOverlap(runId, share).then((found) => { setOverlap(found); setOverlapError(""); }).catch((e) => setOverlapError(errorText(e)));
  }, [runId, measured, share]);
  const shownOverlap = overlap?.share === Number(share.toFixed(2)) ? overlap : null;

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {run && (
        <>
          <h1>{runName(run)}</h1>
          <p className="lab-note">{introText(run)} <Link to={`/lab/models/${shortVersion(run.model_version)}`}>About this model</Link></p>
          {kindNotes(run).map((note) => <p key={note} className="lab-note"><strong>{note}</strong></p>)}
          {run.status === "done" && <ReportButton run={run} overlap={shownOverlap} />}
          {run.status === "failed" && <p role="alert" className="lab-error">This run failed. {run.error}</p>}
          {!finished && <p role="status" className="lab-note">{run.progress ? `${run.progress.step} ${Math.round(100 * run.progress.fraction)}%` : "Waiting for the runs before it"}</p>}
          {run.metrics && (
            <>
              {run.metrics.tuned?.bands && <TableCard table={tunedBandsTable(run)} />}
              {run.metrics.false_alarms && <FalseAlarmTable runs={[run]} />}
              {run.metrics.coco_ap && (
                <>
                  <TableCard table={apTable(run)} />
                  <TableCard table={classTable(run)} />
                  {measured && <OverlapTable run={run} share={share} onShare={setShare} overlap={shownOverlap} error={overlapError} />}
                  <ThresholdChart run={run} />
                </>
              )}
            </>
          )}
          {run.status === "done" && <InApp run={run} />}
          <Provenance run={run} />
        </>
      )}
    </main>
  );
}

// The full run report: report.tex and the charts, with the same tables as this page (overlap at the page's share).
function ReportButton({ run, overlap }) {
  const [making, setMaking] = useState(false);
  const [error,  setError]  = useState("");
  const ready = !run.metrics.coco_ap || overlap;

  const make = () => {
    setMaking(true);
    setError("");
    runReport(run, overlap)
      .then((zip) => downloadBlob(zip, `run_${run.id}_report.zip`))
      .catch((e) => setError(e.message))
      .finally(() => setMaking(false));
  };
  return (
    <div className="export-row">
      <button type="button" className="lab-button" disabled={!ready || making} onClick={make}>{making ? "Making the report…" : "Generate report"}</button>
      {!ready && <span className="lab-note">Waiting for the overlap table…</span>}
      {error && <span role="alert" className="lab-error">{error}</span>}
    </div>
  );
}

const Note = ({ note }) => <p className="lab-note">{typeof note === "string" ? note : <strong>{noteText(note)}</strong>}</p>;

// A table of runTables.jsx with its title and notes.
function TableCard({ table }) {
  const { title, notes, ...rest } = table;
  return (
    <section className="lab-card">
      <h2>{title}</h2>
      <DataTable {...rest} />
      {notes.map((note) => <Note key={noteText(note)} note={note} />)}
    </section>
  );
}

// The overlap rule. The share is a setting of the page, so the report uses the same one.
function OverlapTable({ run, share, onShare, overlap, error }) {
  const table = overlap && overlapTable(run, overlap);
  return (
    <section className="lab-card">
      <h2>{OVERLAP_TITLE}</h2>
      <div className="lab-filters" style={{ marginBottom: "0.8rem" }}>
        <label>Overlap share
          <input className="lab-input" type="number" min="0.05" max="0.95" step="0.05" value={share} onChange={(e) => onShare(Number(e.target.value))} />
        </label>
      </div>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {table ? <DataTable caption={table.caption} source={table.source} columns={table.columns} rows={table.rows} />
        : !error && <p className="lab-note">Comparing the masks…</p>}
      {overlapNotes(run, share).map((note) => <Note key={note} note={note} />)}
    </section>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────

function ThresholdChart({ run }) {
  const [name, setName] = useState("dent");
  const { chart, file, caption, rows } = thresholdChart(run, name);
  return (
    <section className="lab-card">
      <h2>Precision, recall and F1 by threshold</h2>
      <div className="lab-filters" style={{ marginBottom: "0.8rem" }}>
        <label>Class
          <select className="lab-input" value={name} onChange={(e) => setName(e.target.value)}>
            {Object.entries(CLASS_LABELS).map(([c, label]) => <option key={c} value={c}>{label}</option>)}
          </select>
        </label>
      </div>
      <LineChart {...chart} file={file} caption={caption} />
      <details>
        <summary>Show as a table</summary>
        <div className="lab-scroll" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="lab-table">
            <thead><tr><th>Threshold</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.t}><td>{row.t.toFixed(2)}</td><td>{row.tp}</td><td>{row.fp}</td><td>{row.fn}</td><td>{ratio(row.precision)}</td><td>{ratio(row.recall)}</td><td>{ratio(row.f1)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// ── Where the numbers come from ────────────────────────────────────────────

// "Use in app": the app and the playground run this model with the thresholds this run measured at, and its detection settings.
function InApp({ run }) {
  const [current, setCurrent] = useState(undefined);   // the app settings of this model, null without them
  const [sending, setSending] = useState(false);
  const [error,   setError]   = useState("");

  useEffect(() => {
    getAppSettings()
      .then((all) => setCurrent(all.find((s) => s.model_version === run.model_version) ?? null))
      .catch((e) => setError(errorText(e)));
  }, [run.model_version]);

  const use = () => {
    setSending(true);
    setError("");
    useInApp(run.id).then(setCurrent).catch((e) => setError(errorText(e))).finally(() => setSending(false));
  };

  const model   = shortVersion(run.model_version);
  const bands   = applied(run).cascade_bands;
  const inUse   = current?.source_run_id === run.id;
  const s       = run.settings;
  return (
    <section className="lab-card">
      <h2>In the app</h2>
      {current === undefined && !error && <p className="lab-note">Loading…</p>}
      {current === null && <p className="lab-note">The app has no settings for {model} yet, so it does not run {model}.</p>}
      {current && (
        <p className="lab-note">
          {inUse ? `The app runs ${model} with the settings of this run.` : <>The app runs {model} with the settings of <Link to={`/lab/runs/${current.source_run_id}`}>run #{current.source_run_id}</Link>.</>}
        </p>
      )}
      {!inUse && current !== undefined && (
        <>
          <p className="lab-note">
            Use in app copies the thresholds this run measured its numbers at{bands ? ", its cascade bands (keep p " + s.specialist_keep_p + ")" : ", with no cascade"},
            and its detection settings: image size {s.imgsz}, NMS IoU {s.iou}, max {s.max_det} boxes, TTA {s.augment ? "on" : "off"}, fp16 {s.half ? "on" : "off"}.
            The app and the playground then run {model} with them.
          </p>
          <button className="lab-button" disabled={sending} onClick={use}>{sending ? "Saving…" : "Use in app"}</button>
        </>
      )}
      {error && <p role="alert" className="lab-error">{error}</p>}
    </section>
  );
}

function Provenance({ run }) {
  return (
    <section className="lab-card">
      <h2>Where these numbers come from</h2>
      <dl className="lab-facts">
        {provenanceFacts(run).map(([label, value]) => (
          <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{typeof value === "object" ? value.node : value}</dd></div>
        ))}
      </dl>
    </section>
  );
}
