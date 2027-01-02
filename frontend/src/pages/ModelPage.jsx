import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import LineChart from "../components/LineChart";
import { getModel, saveModelNotes } from "../services/api";
import { errorText, modelNames, percentCell, ratio, testSetName, usesCascade } from "../labFormat";
import "../lab.css";

export default function ModelPage() {
  const { name } = useParams();
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => { getModel(name).then(setModel).catch((e) => setError(errorText(e))); }, [name]);

  return (
    <main className="lab-page">
      <Link to="/lab" className="lab-note">← Lab</Link>
      <h1>{name}</h1>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {!model && !error && <p className="lab-note">Reading the model file…</p>}
      {model && (
        <>
          <p className="lab-note"><a href={model.hub_url} target="_blank" rel="noreferrer">Open on Hugging Face</a></p>
          <About model={model} />
          <Training model={model} />
          <Curves name={name} model={model} />
          <ModelRuns name={name} runs={model.runs} sha256={model.sha256} />
          <Notes name={name} saved={model.notes} />
        </>
      )}
    </main>
  );
}

function Facts({ facts }) {
  return (
    <dl className="lab-facts">
      {Object.entries(facts).map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

// ── The model file ─────────────────────────────────────────────────────────

const TASKS = { segment: "Boxes and masks", detect: "Boxes only" };

function About({ model }) {
  const millions = (count) => `${(count / 1e6).toFixed(1)}M`;
  return (
    <section className="lab-card">
      <h2>Architecture</h2>
      <Facts facts={{
        "Name":         model.architecture ?? "Not written in the model file",
        "Finds":        TASKS[model.task],
        "Parameters":   `${millions(model.params_in_use)} in use, ${millions(model.params_in_file)} in the file (some layers are only for training)`,
        "Classes":      model.classes.join(", "),
        "File SHA-256": model.sha256,
      }} />
    </section>
  );
}

// ── Training ───────────────────────────────────────────────────────────────

function Training({ model }) {
  const args      = model.train_args;
  const continued = /(last|best)\.pt$/.test(args.model);   // the name Ultralytics gives to the result of a training
  const show      = (value) => value === null ? "none" : Array.isArray(value) ? value.join(", ") : String(value);
  return (
    <section className="lab-card">
      <h2>Training settings</h2>
      {continued && <p className="lab-note" style={{ marginBottom: "0.6rem" }}>
        <strong>This training continued from an earlier one.</strong> Its {model.curves.epoch.length} epochs are not the whole training, so be careful when you compare it with other architectures.
      </p>}
      <Facts facts={{
        "Started from":    args.model,
        "Image size":      args.imgsz,
        "Epochs":          `${args.epochs} planned, stops early after ${args.patience} without progress`,
        "Batch":           args.batch,
        "Optimizer":       `${args.optimizer}, first learning rate ${args.lr0}`,
        "Augmentation":    `mosaic ${args.mosaic}${args.mosaic ? ` (off for the last ${args.close_mosaic} epochs)` : ""}, mixup ${args.mixup}, copy-paste ${args.copy_paste}, rotation ${args.degrees}°, flip ${args.fliplr}`,
        "Dataset file":    args.data,
        "Ultralytics":     model.ultralytics_version,
        "Trained":         new Date(model.trained_at).toLocaleString(),
      }} />
      <details>
        <summary>All {Object.keys(args).length} settings</summary>
        <Facts facts={Object.fromEntries(Object.entries(args).sort().map(([key, value]) => [key, show(value)]))} />
      </details>
    </section>
  );
}

// A color belongs to a metric. A model without masks has no mask line.
const CURVES = {
  box_map50_95:  ["Box mAP50-95",  "var(--series-1)"],
  mask_map50_95: ["Mask mAP50-95", "var(--series-2)"],
  precision:     ["Box precision", "var(--series-3)"],
  recall:        ["Box recall",    "var(--series-4)"],
};
const SAVED = { box_map50: "Box mAP50", box_map50_95: "Box mAP50-95", mask_map50: "Mask mAP50", mask_map50_95: "Mask mAP50-95", precision: "Box precision", recall: "Box recall" };

function Curves({ name, model }) {
  const { curves, saved_metrics: saved } = model;
  const columns = Object.keys(SAVED).filter((key) => key in saved);
  const series  = Object.entries(CURVES).filter(([key]) => key in curves).map(([key, [label, color]]) => ({ name: label, color, values: curves[key] }));
  return (
    <section className="lab-card">
      <h2>Training result on the val set (Ultralytics mAP)</h2>
      <DataTable
        caption={`Training result of ${name} on the val set of the training, in percent. This is Ultralytics mAP, not COCO AP.`}
        source={`AUTOPS lab, model file ${model.version}, SHA-256 ${model.sha256}`}
        columns={[{ label: "Saved epoch" }, ...columns.map((key) => ({ label: SAVED[key] }))]}
        rows={[{ key: "saved", cells: [model.saved_epoch, ...columns.map((key) => percentCell(saved[key]))] }]} />
      <p className="lab-note" style={{ marginBottom: "1rem" }}>
        In percent, from the val set of the training. This is another metric than the COCO AP of a lab run, so never compare the two.
      </p>
      <LineChart x={curves.epoch} xLabel="Epoch" formatX={String} marker={{ x: model.saved_epoch, label: "saved" }} series={series}
        file={`training_${name}.png`}
        caption={`Training curves of ${name} on the val set of the training (Ultralytics). The dashed line is the epoch in the model file (${model.saved_epoch}).`} />
      <details>
        <summary>Show as a table</summary>
        <div className="lab-scroll" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="lab-table">
            <thead><tr><th>Epoch</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>{curves.epoch.map((epoch, i) => <tr key={epoch}><td>{epoch}</td>{series.map((s) => <td key={s.name}>{ratio(s.values[i])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// ── Lab runs ───────────────────────────────────────────────────────────────

function ModelRuns({ name, runs, sha256 }) {
  const names = modelNames(runs);
  return (
    <section className="lab-card">
      <h2>Lab runs (COCO AP)</h2>
      {runs.length === 0 ? <p className="lab-note">No runs yet. Start one in the lab.</p> : (
        <DataTable
          caption={`COCO AP of ${name} in percent, per test set.`}
          source={`AUTOPS lab, model file ${name}/best.pt, SHA-256 ${sha256}`}
          columns={[
            { label: "Run", latex: "Model", text: true }, { label: "Test set", text: true }, { label: "Split", text: true },
            { label: "Box AP" }, { label: "Mask AP" }, { label: "Status", text: true, pageOnly: true }, { label: "Started", text: true, pageOnly: true },
          ]}
          rows={runs.map((run, i) => ({
            key: run.id, note: `run ${run.id}`, pageOnly: run.status !== "done",
            cells: [
              { text: names[i], node: <Link to={`/lab/runs/${run.id}`}>#{run.id}{usesCascade(run) && " + cascade"}</Link> },
              testSetName(run.test_set), run.test_set.split,
              percentCell(run.box_ap), percentCell(run.mask_ap),
              run.status + (run.weights_sha256 && run.weights_sha256 !== sha256 ? ", with another model file" : ""),
              new Date(run.created_at).toLocaleString(),
            ],
          }))} />
      )}
    </section>
  );
}

// ── Notes ──────────────────────────────────────────────────────────────────

function Notes({ name, saved }) {
  const [stored,  setStored]  = useState(saved);   // what the database has
  const [text,    setText]    = useState(saved.notes);
  const [sending, setSending] = useState(false);
  const [error,   setError]   = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      setStored(await saveModelNotes(name, text));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  const changed = text !== stored.notes;
  return (
    <section className="lab-card">
      <h2>Notes</h2>
      <form onSubmit={submit}>
        <textarea className="lab-input model-notes" aria-label="Notes" rows="6" maxLength="20000" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="lab-filters" style={{ alignItems: "center", marginTop: "0.6rem" }}>
          <button className="lab-button" disabled={sending || !changed}>{sending ? "Saving…" : "Save notes"}</button>
          <span className="lab-note" role="status">{changed ? "Not saved yet" : stored.updated_at && `Saved ${new Date(stored.updated_at).toLocaleString()}`}</span>
        </div>
        {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
      </form>
    </section>
  );
}
