import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getLabOptions, getModels, getRuns, getTestSets, registerTestSet, startRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { errorText, percent, runName, shortVersion, testSetName } from "../labFormat";
import "../lab.css";

const MAX_COMPARED = 4;

export default function Lab() {
  const [lab,      setLab]      = useState(null);   // { testSets, options, runs, models }
  const [selected, setSelected] = useState([]);     // run ids to compare, the first one is the reference
  const [error,    setError]    = useState("");

  useEffect(() => {
    Promise.all([getTestSets(), getLabOptions(), getRuns(), getModels()])
      .then(([testSets, options, runs, models]) => setLab({ testSets, options, runs, models }))
      .catch((e) => setError(errorText(e)));
  }, []);

  const working = lab?.runs.some((run) => run.status === "queued" || run.status === "running");
  useEffect(() => {
    if (!working || error) return;
    const timer = setInterval(() => {
      getRuns().then((runs) => setLab((now) => ({ ...now, runs }))).catch((e) => setError(errorText(e)));
    }, 3000);
    return () => clearInterval(timer);
  }, [working, error]);

  return (
    <main className="lab-page">
      <h1>Lab</h1>
      <p className="lab-note">Test a model on a labelled set of photos, and compare runs on the same set.</p>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {lab && (
        <>
          <RunList runs={lab.runs} testSets={lab.testSets} selected={selected} onSelect={setSelected} />
          <Models models={lab.models} />
          <NewRun testSets={lab.testSets} options={lab.options}
            onStarted={(run) => setLab((now) => ({ ...now, runs: [run, ...now.runs] }))} />
          <TestSets testSets={lab.testSets}
            onRegistered={(testSet) => setLab((now) => ({ ...now, testSets: [...now.testSets, testSet] }))} />
        </>
      )}
    </main>
  );
}

// ── Runs ───────────────────────────────────────────────────────────────────

function RunList({ runs, testSets, selected, onSelect }) {
  const names     = Object.fromEntries(testSets.map((t) => [t.id, `${testSetName(t)} (${t.split})`]));
  const testSetId = runs.find((run) => run.id === selected[0])?.test_set_id;   // only runs on one test set can be compared
  const canSelect = (run) => selected.includes(run.id) ||
    (run.status === "done" && selected.length < MAX_COMPARED && (!selected.length || run.test_set_id === testSetId));
  const toggle    = (id) => onSelect(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  return (
    <section className="lab-card">
      <h2>Runs</h2>
      {runs.length === 0 ? <p className="lab-note">No runs yet. Register a test set, then start a run.</p> : (
        <>
          <div className="lab-scroll">
            <table className="lab-table">
              <thead>
                <tr><th></th><th className="text">Run</th><th className="text">Test set</th><th>Box AP</th><th>Mask AP</th><th className="text">Status</th><th className="text">Started</th></tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td><input type="checkbox" aria-label={`Compare run ${run.id}`} checked={selected.includes(run.id)}
                      disabled={!canSelect(run)} onChange={() => toggle(run.id)} /></td>
                    <td className="text"><Link to={`/lab/runs/${run.id}`}>{runName(run)}</Link></td>
                    <td className="text">{names[run.test_set_id]}</td>
                    <td>{percent(run.box_ap)}</td>
                    <td>{percent(run.mask_ap)}</td>
                    <td className="text">{run.progress ? `${run.progress.step} ${Math.round(100 * run.progress.fraction)}%` : run.status}</td>
                    <td className="text">{new Date(run.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lab-note" style={{ margin: "0.8rem 0" }}>
            Tick 2 to {MAX_COMPARED} finished runs on the same test set. The first one you tick is the reference.
          </p>
          {selected.length >= 2
            ? <Link className="lab-button" style={{ color: "#fff", textDecoration: "none" }} to={`/lab/compare?${selected.map((id) => `run=${id}`).join("&")}`}>Compare {selected.length} runs</Link>
            : <button className="lab-button" disabled>Compare</button>}
        </>
      )}
    </section>
  );
}

// ── Models ─────────────────────────────────────────────────────────────────

function Models({ models }) {
  return (
    <section className="lab-card">
      <h2>Models</h2>
      <div className="lab-filters">
        {models.map(({ version, downloaded }) => downloaded
          ? <Link key={version} to={`/lab/models/${shortVersion(version)}`}>{shortVersion(version)}</Link>
          : <span key={version} className="lab-note">{shortVersion(version)} (not downloaded)</span>)}
      </div>
      <p className="lab-note" style={{ marginTop: "0.6rem" }}>Training settings, curves, runs and notes of each model. Download models in the Admin Dashboard.</p>
    </section>
  );
}

// ── New run ────────────────────────────────────────────────────────────────

function NewRun({ testSets, options, onStarted }) {
  const [testSetId,  setTestSetId]  = useState("");
  const [version,    setVersion]    = useState("");
  const [imgsz,      setImgsz]      = useState("");
  const [iou,        setIou]        = useState(options.iou);
  const [thresholds, setThresholds] = useState(options.class_thresholds);
  const [cascade,    setCascade]    = useState(false);
  const [bands,      setBands]      = useState(options.cascade_bands);
  const [sending,    setSending]    = useState(false);
  const [error,      setError]      = useState("");

  const canCascade = version === options.cascade_version;
  const useCascade = cascade && canCascade;

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      onStarted(await startRun({
        test_set_id: testSetId, model_version: version, imgsz: imgsz || null, iou,
        class_thresholds: thresholds, cascade_bands: useCascade ? bands : null,
      }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  const number = (value, onChange) => (
    <input className="lab-input" type="number" min="0" max="1" step="0.01" required value={value} onChange={(e) => onChange(e.target.value)} />
  );

  return (
    <section className="lab-card">
      <h2>New run</h2>
      <form className="lab-form" onSubmit={submit}>
        <label>Test set
          <select className="lab-input" required value={testSetId} onChange={(e) => setTestSetId(e.target.value)}>
            <option value="">Choose…</option>
            {testSets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.split})</option>)}
          </select>
        </label>
        <label>Model
          <select className="lab-input" required value={version} onChange={(e) => setVersion(e.target.value)}>
            <option value="">Choose…</option>
            {options.versions.map((v) => <option key={v} value={v}>{shortVersion(v)}</option>)}
          </select>
        </label>
        <label>Image size
          <input className="lab-input" type="number" min="32" max="2048" step="32" placeholder="Same as training" value={imgsz} onChange={(e) => setImgsz(e.target.value)} />
        </label>
        <label>NMS IoU{number(iou, setIou)}</label>

        <details className="wide">
          <summary>Class thresholds</summary>
          <p className="lab-note" style={{ marginBottom: "0.6rem" }}>They decide the TP, FP and FN counts. AP does not use them.</p>
          <div className="lab-form">
            {Object.entries(thresholds).map(([name, value]) => (
              <label key={name}>{CLASS_LABELS[name]}{number(value, (v) => setThresholds({ ...thresholds, [name]: v }))}</label>
            ))}
          </div>
        </details>

        <label className="check wide">
          <input type="checkbox" checked={useCascade} disabled={!canCascade} onChange={(e) => setCascade(e.target.checked)} />
          Use the cascade (only {shortVersion(options.cascade_version)})
        </label>
        {useCascade && Object.entries(bands).map(([name, [low, high]]) => (
          <div key={name} className="lab-form wide">
            <label>{CLASS_LABELS[name]} band from{number(low, (v) => setBands({ ...bands, [name]: [v, high] }))}</label>
            <label>{CLASS_LABELS[name]} band to{number(high, (v) => setBands({ ...bands, [name]: [low, v] }))}</label>
          </div>
        ))}

        <div className="wide">
          <button className="lab-button" disabled={sending}>{sending ? "Starting…" : "Start run"}</button>
          {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
        </div>
      </form>
    </section>
  );
}

// ── Test sets ──────────────────────────────────────────────────────────────

const EMPTY_TEST_SET = { name: "", split: "test", images_dir: "", labels_path: "" };

function TestSets({ testSets, onRegistered }) {
  const [form,    setForm]    = useState(EMPTY_TEST_SET);
  const [sending, setSending] = useState(false);
  const [error,   setError]   = useState("");

  const field = (name) => ({
    className: "lab-input", required: true, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      onRegistered(await registerTestSet(form));
      setForm(EMPTY_TEST_SET);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="lab-card">
      <h2>Test sets</h2>
      {testSets.length > 0 && (
        <div className="lab-scroll">
          <table className="lab-table">
            <thead>
              <tr><th className="text">Name</th><th className="text">Split</th><th>Photos</th><th>Objects</th>{Object.keys(CLASS_LABELS).map((c) => <th key={c}>{CLASS_LABELS[c]}</th>)}</tr>
            </thead>
            <tbody>
              {testSets.map((t) => (
                <tr key={t.id}>
                  <td className="text" title={t.images_dir}>{testSetName(t)}</td><td className="text">{t.split}</td><td>{t.image_count}</td><td>{t.instance_count}</td>
                  {Object.keys(CLASS_LABELS).map((c) => <td key={c}>{t.class_counts[c]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details open={testSets.length === 0}>
        <summary>Register a test set</summary>
        <p className="lab-note" style={{ marginBottom: "0.6rem" }}>
          The folder stays where it is. Labels are a COCO .json file, or the .yaml file of a YOLO-seg dataset.
          Choose “val” only for photos you may tune thresholds on.
        </p>
        <form className="lab-form" onSubmit={submit}>
          <label>Name<input {...field("name")} /></label>
          <label>Split<select {...field("split")}><option>test</option><option>val</option></select></label>
          <label className="wide">Photo folder on this computer<input {...field("images_dir")} /></label>
          <label className="wide">Labels: .json or .yaml file<input {...field("labels_path")} /></label>
          <div className="wide">
            <button className="lab-button" disabled={sending}>{sending ? "Checking every photo…" : "Register"}</button>
            {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
          </div>
        </form>
      </details>
    </section>
  );
}
