import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import LineChart from "../components/LineChart";
import { getRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { errorText, percent, ratio, runName, shortVersion } from "../labFormat";
import "../lab.css";

export default function RunPage() {
  const { runId } = useParams();
  const [run,   setRun]   = useState(null);
  const [error, setError] = useState("");

  const finished = run?.status === "done" || run?.status === "failed";
  useEffect(() => {
    if (finished || error) return;
    const load  = () => getRun(runId).then(setRun).catch((e) => setError(errorText(e)));
    const timer = setInterval(load, 3000);
    load();
    return () => clearInterval(timer);
  }, [runId, finished, error]);

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {run && (
        <>
          <h1>{runName(run)}</h1>
          <p className="lab-note">{run.test_set.name} ({run.test_set.split}), {run.test_set.image_count} photos, {run.test_set.instance_count} objects. <Link to={`/lab/models/${shortVersion(run.model_version)}`}>About this model</Link></p>
          {run.status === "failed" && <p role="alert" className="lab-error">This run failed. {run.error}</p>}
          {!finished && <p role="status" className="lab-note">{run.progress ? `${run.progress.step} ${Math.round(100 * run.progress.fraction)}%` : "Waiting for the runs before it"}</p>}
          {run.metrics && (
            <>
              <ApTable ap={run.metrics.coco_ap} split={run.test_set.split} />
              <ClassTable run={run} />
              <ThresholdChart run={run} />
            </>
          )}
          <Provenance run={run} />
        </>
      )}
    </main>
  );
}

// ── Numbers ────────────────────────────────────────────────────────────────

const AP_COLUMNS = { AP: "AP", AP50: "AP50", AP75: "AP75", AP_S: "Small", AP_M: "Medium", AP_L: "Large" };

function ApTable({ ap, split }) {
  return (
    <section className="lab-card">
      <h2>COCO AP on the {split} set</h2>
      <div className="lab-scroll">
        <table className="lab-table">
          <thead><tr><th className="text"></th>{Object.values(AP_COLUMNS).map((label) => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>
            {[["Box", ap.bbox], ["Mask", ap.segm]].map(([label, row]) => (
              <tr key={label}><td className="text">{label}</td>{Object.keys(AP_COLUMNS).map((key) => <td key={key}>{percent(row[key])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="lab-note" style={{ marginTop: "0.6rem" }}>
        From pycocotools, in percent. Small is under 128² pixels, large is over 256² pixels (CarDD sizes).
        Do not compare with the numbers of an Ultralytics training log.
      </p>
    </section>
  );
}

function ClassTable({ run }) {
  const { coco_ap: ap, operating_point: point, best_thresholds: best } = run.metrics;
  const { class_thresholds: thresholds, cascade_bands: bands } = run.settings;
  const errors = (name, kind) => `/lab/runs/${run.id}/errors?kind=${kind}&class_name=${name}`;
  const counts = (row, name) => (
    <><td>{row.tp}</td><td><Link to={errors(name, "fp")}>{row.fp}</Link></td><td><Link to={errors(name, "fn")}>{row.fn}</Link></td><td>{ratio(row.precision)}</td><td>{ratio(row.recall)}</td><td>{ratio(row.f1)}</td></>
  );

  return (
    <section className="lab-card">
      <h2>Per class</h2>
      <div className="lab-scroll">
        <table className="lab-table">
          <thead>
            <tr>
              <th className="text">Class</th><th>Box AP</th><th>Mask AP</th><th>Threshold</th>
              <th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th><th>F1</th>{best && <th>Best threshold</th>}
            </tr>
          </thead>
          <tbody>
            {Object.keys(CLASS_LABELS).map((name) => (
              <tr key={name}>
                <td className="text"><Link to={errors(name, "fp")}>{CLASS_LABELS[name]}</Link></td>
                <td>{percent(ap.bbox.classes[name])}</td>
                <td>{percent(ap.segm.classes[name])}</td>
                <td>{bands?.[name] ? `${bands[name][0]} to ${bands[name][1]} asks the specialist` : thresholds[name]}</td>
                {counts(point.classes[name], name)}
                {best && <td>{best[name] ? `${best[name].threshold.toFixed(2)} (F1 ${ratio(best[name].f1)})` : "–"}</td>}
              </tr>
            ))}
            <tr className="total"><td className="text">All</td><td>{percent(run.box_ap)}</td><td>{percent(run.mask_ap)}</td><td></td>{counts(point.all, "all")}{best && <td></td>}</tr>
          </tbody>
        </table>
      </div>
      <p className="lab-note" style={{ marginTop: "0.6rem" }}>
        TP, FP and FN are counted at the thresholds of this run, with box IoU 0.5 or more.
        Click a class, an FP or an FN to see the photos.
        {best
          ? " The best threshold gives the highest F1 on this val set."
          : " There is no best threshold here, because thresholds are never tuned on a test set."}
      </p>
    </section>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────

function ThresholdChart({ run }) {
  const [name, setName] = useState("dent");
  const { thresholds, classes } = run.metrics.sweep;
  const { tp, fp, objects } = classes[name];
  const start = run.settings.cascade_bands?.[name]?.[0] ?? run.settings.class_thresholds[name];

  const precision = tp.map((t, i) => t + fp[i] ? t / (t + fp[i]) : null);
  const recall    = tp.map((t) => objects ? t / objects : null);
  const f1        = tp.map((t, i) => t + fp[i] + objects ? 2 * t / (t + fp[i] + objects) : null);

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
      <LineChart x={thresholds} xLabel="Threshold" formatX={(v) => v.toFixed(2)} marker={{ x: start, label: "this run" }}
        series={[
          { name: "Precision", color: "var(--series-1)", values: precision },
          { name: "Recall",    color: "var(--series-2)", values: recall },
          { name: "F1",        color: "var(--series-3)", values: f1 },
        ]} />
      <details>
        <summary>Show as a table</summary>
        <div className="lab-scroll" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="lab-table">
            <thead><tr><th>Threshold</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead>
            <tbody>
              {thresholds.map((t, i) => (
                <tr key={t}><td>{t.toFixed(2)}</td><td>{tp[i]}</td><td>{fp[i]}</td><td>{objects - tp[i]}</td><td>{ratio(precision[i])}</td><td>{ratio(recall[i])}</td><td>{ratio(f1[i])}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// ── Where the numbers come from ────────────────────────────────────────────

function Provenance({ run }) {
  const { settings } = run;
  const time  = (value) => value && new Date(value).toLocaleString();
  const facts = {
    "Model file SHA-256":  run.weights_sha256,
    ...Object.fromEntries(Object.entries(run.specialists_sha256 ?? {}).map(([c, hash]) => [`${CLASS_LABELS[c]} specialist SHA-256`, hash])),
    "Test set SHA-256":    run.test_set_sha256,
    "Photos":              run.test_set.images_dir,
    "Labels":              run.test_set.labels_path,
    "Settings":            `image size ${settings.imgsz ?? "same as training"}, NMS IoU ${settings.iou}, lowest score ${settings.conf}, batch ${settings.batch}`,
    "Ultralytics":         run.ultralytics_version,
    "AUTOPS commit":       run.git_commit,
    "Raw predictions":     run.predictions_path,
    "Predictions SHA-256": run.predictions_sha256,
    "Started":             time(run.started_at),
    "Finished":            time(run.finished_at),
  };
  return (
    <section className="lab-card">
      <h2>Where these numbers come from</h2>
      <dl className="lab-facts">
        {Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}
