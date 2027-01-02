import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  deleteRun, deleteTestSet, getLabOptions, getModels, getRuns, getTestSets, registerTestSet, startRun, updateTestSet,
} from "../services/api";
import PathPicker from "../components/PathPicker";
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
      <p className="lab-note">Tune a model on a val set, test it on a test set (or split one set for both), and compare runs measured on the same photos.</p>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {lab && (
        <>
          <RunList runs={lab.runs} testSets={lab.testSets} selected={selected} onSelect={setSelected}
            onDeleted={(id) => {
              setLab((now) => ({ ...now, runs: now.runs.filter((run) => run.id !== id) }));
              setSelected((now) => now.filter((s) => s !== id));
            }} />
          <Models models={lab.models} />
          <NewRun testSets={lab.testSets} runs={lab.runs} options={lab.options}
            onStarted={(run) => setLab((now) => ({ ...now, runs: [run, ...now.runs] }))} />
          <TestSets testSets={lab.testSets}
            onRegistered={(testSet) => setLab((now) => ({ ...now, testSets: [...now.testSets, testSet] }))}
            onChanged={(testSet) => setLab((now) => ({ ...now, testSets: now.testSets.map((t) => t.id === testSet.id ? testSet : t) }))}
            onDeleted={(id) => setLab((now) => ({ ...now, testSets: now.testSets.filter((t) => t.id !== id) }))} />
        </>
      )}
    </main>
  );
}

// ── Runs ───────────────────────────────────────────────────────────────────

function RunList({ runs, testSets, selected, onSelect, onDeleted }) {
  const [error, setError] = useState("");
  const names     = Object.fromEntries(testSets.map((t) => [t.id, `${testSetName(t)} (${t.split})`]));
  const testSetId = runs.find((run) => run.id === selected[0])?.test_set_id;   // only test runs on one test set can be compared
  const canSelect = (run) => selected.includes(run.id) || (run.kind !== "tune" && run.status === "done" &&
    selected.length < MAX_COMPARED && (!selected.length || run.test_set_id === testSetId));
  const toggle    = (id) => onSelect(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const remove = async (run) => {
    if (!window.confirm(`Delete run ${runName(run)}? Its metrics and raw predictions are deleted. This cannot be undone.`)) return;
    setError("");
    try {
      await deleteRun(run.id);
      onDeleted(run.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <section className="lab-card">
      <h2>Runs</h2>
      {runs.length === 0 ? <p className="lab-note">No runs yet. Register a dataset, then start a run.</p> : (
        <>
          <div className="lab-scroll">
            <table className="lab-table">
              <thead>
                <tr><th></th><th className="text">Run</th><th className="text">Kind</th><th className="text">Dataset</th><th>Box AP</th><th>Mask AP</th><th className="text">Status</th><th className="text">Started</th><th></th></tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td><input type="checkbox" aria-label={`Compare run ${run.id}`} checked={selected.includes(run.id)}
                      disabled={!canSelect(run)} onChange={() => toggle(run.id)} /></td>
                    <td className="text"><Link to={`/lab/runs/${run.id}`}>{runName(run)}</Link></td>
                    <td className="text">{run.kind}</td>
                    <td className="text">{names[run.test_set_id]}</td>
                    <td>{percent(run.box_ap)}</td>
                    <td>{percent(run.mask_ap)}</td>
                    <td className="text">{run.progress ? `${run.progress.step} ${Math.round(100 * run.progress.fraction)}%` : run.status}</td>
                    <td className="text">{new Date(run.created_at).toLocaleString()}</td>
                    <td><button className="lab-button quiet danger" disabled={run.status === "queued" || run.status === "running"}
                      onClick={() => remove(run)}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
          <p className="lab-note" style={{ margin: "0.8rem 0" }}>
            Tick 2 to {MAX_COMPARED} finished test or split runs measured on the same photos. The first one you tick is the reference.
            Tune runs are not compared: their numbers come from the photos they were tuned on.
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

// A val set tunes: the run finds the thresholds (and bands). A test set tests: thresholds are typed or come from a tune run.
// A split run works on any dataset: it tunes on one part and tests on the rest, in one run.
function NewRun({ testSets, runs, options, onStarted }) {
  const [testSetId,  setTestSetId]  = useState("");
  const [version,    setVersion]    = useState("");
  const [imgsz,      setImgsz]      = useState("");
  const [iou,        setIou]        = useState(options.iou);
  const [maxDet,     setMaxDet]     = useState(options.max_det);
  const [augment,    setAugment]    = useState(false);
  const [half,       setHalf]       = useState(false);
  const [matchIou,   setMatchIou]   = useState(options.match_iou);
  const [keepP,      setKeepP]      = useState(options.specialist_keep_p);
  const [tuneBands,  setTuneBands]  = useState(false);
  const [splitting,  setSplitting]  = useState(false);   // a split run instead of a tune or test run
  const [tuneShare,  setTuneShare]  = useState(50);      // percent of the photos it tunes on
  const [seed,       setSeed]       = useState(0);
  const [sourceId,   setSourceId]   = useState("");    // test run: "" for typed thresholds, or a tune run id
  const [useCascade, setUseCascade] = useState(false);
  const [thresholds, setThresholds] = useState(Object.fromEntries(Object.keys(CLASS_LABELS).map((name) => [name, ""])));
  const [bands,      setBands]      = useState({ glass_shatter: ["", ""], lamp_broken: ["", ""] });
  const [sending,    setSending]    = useState(false);
  const [error,      setError]      = useState("");

  const testSet   = testSets.find((t) => String(t.id) === String(testSetId));
  const tuning    = testSet?.split === "val" && !splitting;
  const testing   = testSet?.split === "test" && !splitting;
  const tunes     = tuning || splitting;   // the run finds thresholds itself
  const tuneRuns  = runs.filter((run) => (run.kind === "tune" || run.kind === "split") && run.status === "done" && run.model_version === version);
  const source    = tuneRuns.find((run) => String(run.id) === String(sourceId));
  const fromRun   = testing && Boolean(source);
  const s         = source?.settings;   // a test run with the settings of a tune run uses its detection settings too
  const shown     = fromRun
    ? { imgsz: s.imgsz, iou: s.iou, maxDet: s.max_det, augment: s.augment, half: s.half, matchIou: s.match_iou, keepP: s.specialist_keep_p }
    : { imgsz, iou, maxDet, augment, half, matchIou, keepP };
  const cascadeOn = tunes ? tuneBands : useCascade;

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError("");
    const common = {
      test_set_id: testSetId, model_version: version, imgsz: shown.imgsz || null, iou: shown.iou, max_det: shown.maxDet,
      augment: shown.augment, half: shown.half, match_iou: shown.matchIou, specialist_keep_p: shown.keepP,
    };
    const kind = splitting ? { tune_bands: tuneBands, use_cascade: tuneBands && useCascade, split: { tune_share: tuneShare / 100, seed } }
      : tuning ? { tune_bands: tuneBands }
      : fromRun ? { settings_from_run_id: source.id, use_cascade: useCascade }
      : { class_thresholds: thresholds, cascade_bands: useCascade ? bands : null };
    try {
      onStarted(await startRun({ ...common, ...kind }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  const number = (value, onChange, disabled = false) => (
    <input className="lab-input" type="number" min="0" max="1" step="0.01" required disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} />
  );

  return (
    <section className="lab-card">
      <h2>New run</h2>
      <form className="lab-form" onSubmit={submit}>
        <label>Dataset
          <select className="lab-input" required value={testSetId} onChange={(e) => { setTestSetId(e.target.value); setSourceId(""); }}>
            <option value="">Choose…</option>
            {testSets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.split === "val" ? "val, for tuning" : "test"})</option>)}
          </select>
        </label>
        <label>Model
          <select className="lab-input" required value={version} onChange={(e) => { setVersion(e.target.value); setSourceId(""); }}>
            <option value="">Choose…</option>
            {options.versions.map((v) => <option key={v} value={v}>{shortVersion(v)}</option>)}
          </select>
        </label>

        {testSet && (
          <label>Kind of run
            <select className="lab-input" value={splitting ? "split" : "single"} onChange={(e) => { setSplitting(e.target.value === "split"); setSourceId(""); setUseCascade(false); }}>
              <option value="single">{testSet.split === "val" ? "Tune on this val set" : "Test on this test set"}</option>
              <option value="split">Split: tune on a part, test on the rest</option>
            </select>
          </label>
        )}
        {splitting && (
          <>
            <label>Photos to tune on (%)
              <input className="lab-input" type="number" min="10" max="90" step="5" required value={tuneShare} onChange={(e) => setTuneShare(e.target.value)} />
            </label>
            <label>Seed of the split
              <input className="lab-input" type="number" min="0" step="1" required value={seed} onChange={(e) => setSeed(e.target.value)} />
            </label>
          </>
        )}
        {testSet && (
          <p className="lab-note wide">
            {splitting
              ? `Split run: the photos are split before anything is tuned. It tunes on ${tuneShare}% of them and reports numbers only for the other ${100 - tuneShare}%. Later runs can't test its settings on the photos it tuned on.`
              : tuning
              ? "Tune run: it finds the threshold with the best F1 for each class on this val set, and with the box below also the best cascade bands. Its numbers are not a test result."
              : "Test run: it tests thresholds you type, or the tuned settings of a tune or split run. Nothing is tuned on a test set."}
          </p>
        )}
        {testing && (
          <label className="wide">Thresholds
            <select className="lab-input" value={sourceId} onChange={(e) => { setSourceId(e.target.value); setUseCascade(false); }}>
              <option value="">Typed below</option>
              {tuneRuns.map((run) => <option key={run.id} value={run.id}>From {run.kind} run {runName(run)}</option>)}
            </select>
            {version && tuneRuns.length === 0 && <span className="lab-note">No finished tune or split run of {shortVersion(version)} yet.</span>}
          </label>
        )}

        <label>Image size
          <input className="lab-input" type="number" min="32" max="2048" step="32" placeholder="Same as training" disabled={fromRun}
            value={shown.imgsz ?? ""} onChange={(e) => setImgsz(e.target.value)} />
        </label>
        <label>NMS IoU{number(shown.iou, setIou, fromRun)}</label>
        <label>Max boxes per photo
          <input className="lab-input" type="number" min="1" max="1000" step="1" required disabled={fromRun} value={shown.maxDet} onChange={(e) => setMaxDet(e.target.value)} />
        </label>
        <label title="A box with this IoU or more with a label counts as found. COCO AP does not use it.">Match IoU (TP/FP/F1){number(shown.matchIou, setMatchIou, fromRun)}</label>
        <label className="check"><input type="checkbox" disabled={fromRun} checked={shown.augment} onChange={(e) => setAugment(e.target.checked)} />Test-time augmentation (slower)</label>
        <label className="check"><input type="checkbox" disabled={fromRun} checked={shown.half} onChange={(e) => setHalf(e.target.checked)} />Half precision (fp16)</label>
        {fromRun && <p className="lab-note wide">These settings come from {source.kind} run #{source.id}: its thresholds hold only with them.</p>}

        {testing && !fromRun && (
          <details className="wide">
            <summary>Class thresholds</summary>
            <p className="lab-note" style={{ marginBottom: "0.6rem" }}>They decide the TP, FP and FN counts. AP does not use them.</p>
            <div className="lab-form">
              {Object.entries(thresholds).map(([name, value]) => (
                <label key={name}>{CLASS_LABELS[name]}{number(value, (v) => setThresholds({ ...thresholds, [name]: v }))}</label>
              ))}
            </div>
          </details>
        )}

        {tunes && (
          <label className="check wide">
            <input type="checkbox" checked={tuneBands} onChange={(e) => { setTuneBands(e.target.checked); setUseCascade(false); }} />
            Also tune the cascade bands for glass and lamp (the specialists check every glass and lamp box from score 0.05)
          </label>
        )}
        {splitting && tuneBands && (
          <label className="check wide">
            <input type="checkbox" checked={useCascade} onChange={(e) => setUseCascade(e.target.checked)} />
            Test with the tuned cascade bands (without it, the test part uses the tuned thresholds alone)
          </label>
        )}
        {testing && (
          <label className="check wide">
            <input type="checkbox" checked={useCascade} disabled={fromRun && !source.settings.tune_bands} onChange={(e) => setUseCascade(e.target.checked)} />
            {fromRun ? (source.settings.tune_bands ? `Use the cascade bands tuned in run #${source.id}` : `Run #${source.id} did not tune cascade bands`) : "Use the cascade"}
          </label>
        )}
        {cascadeOn && <label>Specialist keep p{number(shown.keepP, setKeepP, fromRun)}</label>}
        {testing && !fromRun && useCascade && Object.entries(bands).map(([name, [low, high]]) => (
          <div key={name} className="lab-form wide">
            <label>{CLASS_LABELS[name]} band from{number(low, (v) => setBands({ ...bands, [name]: [v, high] }))}</label>
            <label>{CLASS_LABELS[name]} band to{number(high, (v) => setBands({ ...bands, [name]: [low, v] }))}</label>
          </div>
        ))}

        <div className="wide">
          <button className="lab-button" disabled={sending || !testSet}>{sending ? "Starting…" : splitting ? "Start split run" : tuning ? "Start tune run" : "Start test run"}</button>
          {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
        </div>
      </form>
    </section>
  );
}

// ── Test sets ──────────────────────────────────────────────────────────────

const EMPTY_TEST_SET = { name: "", split: "test", images_dir: "", labels_path: "" };

function TestSets({ testSets, onRegistered, onChanged, onDeleted }) {
  const [form,      setForm]      = useState(EMPTY_TEST_SET);
  const [listError, setListError] = useState("");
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
      <h2>Datasets</h2>
      {testSets.length > 0 && (
        <div className="lab-scroll">
          <table className="lab-table">
            <thead>
              <tr><th className="text">Name</th><th className="text">Role</th><th>Photos</th><th>Objects</th>{Object.keys(CLASS_LABELS).map((c) => <th key={c}>{CLASS_LABELS[c]}</th>)}<th></th></tr>
            </thead>
            <tbody>
              {testSets.map((t) => (
                <TestSetRow key={t.id} testSet={t} onChanged={onChanged} onDeleted={onDeleted} onError={setListError} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {listError && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{listError}</p>}
      <details open={testSets.length === 0}>
        <summary>Register a dataset</summary>
        <p className="lab-note" style={{ marginBottom: "0.6rem" }}>
          The folder stays where it is. Labels are a COCO .json file, or the .yaml file of a YOLO-seg dataset.
          A val set is for tuning thresholds and bands. A test set is only for testing: nothing is ever tuned on it.
        </p>
        <form className="lab-form" onSubmit={submit}>
          <label>Name<input {...field("name")} /></label>
          <label>Role<select {...field("split")}><option value="test">test, for testing</option><option value="val">val, for tuning</option></select></label>
          <PathPicker kind="folder" label="Photo folder" value={form.images_dir} start={form.images_dir || null} onChange={(images_dir) => setForm({ ...form, images_dir })} />
          <PathPicker kind="labels" label="Labels: COCO .json, or the .yaml of a YOLO-seg dataset" value={form.labels_path}
            start={form.images_dir || null} onChange={(labels_path) => setForm({ ...form, labels_path })} />
          <div className="wide">
            <button className="lab-button" disabled={sending || !form.images_dir || !form.labels_path}>{sending ? "Checking every photo…" : "Register"}</button>
            {error && <p role="alert" className="lab-error" style={{ marginTop: "0.5rem" }}>{error}</p>}
          </div>
        </form>
      </details>
    </section>
  );
}

function TestSetRow({ testSet: t, onChanged, onDeleted, onError }) {
  const [draft, setDraft] = useState(null);   // { name, split } while editing

  const save = async () => {
    const changes = Object.fromEntries(Object.entries({ ...draft, name: draft.name.trim() }).filter(([key, value]) => value !== t[key]));
    onError("");
    try {
      if (Object.keys(changes).length) onChanged(await updateTestSet(t.id, changes));
      setDraft(null);
    } catch (e) {
      onError(errorText(e));
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete dataset "${t.name}"? The lab's copy of its labels and links is deleted. Your original photos and label file stay. This cannot be undone.`)) return;
    onError("");
    try {
      await deleteTestSet(t.id);
      onDeleted(t.id);
    } catch (e) {
      onError(errorText(e));
    }
  };

  return (
    <tr>
      {draft ? (
        <>
          <td className="text"><input className="lab-input" aria-label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></td>
          <td className="text">
            <select className="lab-input" aria-label="Role" value={draft.split} onChange={(e) => setDraft({ ...draft, split: e.target.value })}>
              <option value="test">test, for testing</option><option value="val">val, for tuning</option>
            </select>
          </td>
        </>
      ) : (
        <><td className="text" title={t.images_dir}>{testSetName(t)}</td><td className="text">{t.split === "val" ? "val, for tuning" : "test"}</td></>
      )}
      <td>{t.image_count}</td><td>{t.instance_count}</td>
      {Object.keys(CLASS_LABELS).map((c) => <td key={c}>{t.class_counts[c]}</td>)}
      <td className="lab-actions">
        {draft ? (
          <>
            <button className="lab-button quiet" disabled={!draft.name.trim()} onClick={save}>Save</button>
            <button className="lab-button quiet" onClick={() => setDraft(null)}>Cancel</button>
          </>
        ) : (
          <>
            <button className="lab-button quiet" onClick={() => setDraft({ name: t.name, split: t.split })}>Edit</button>
            <button className="lab-button quiet danger" onClick={remove}>Delete</button>
          </>
        )}
      </td>
    </tr>
  );
}
