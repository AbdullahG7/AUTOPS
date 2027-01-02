import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import FalseAlarmTable from "../components/FalseAlarmTable";
import LineChart from "../components/LineChart";
import { getAppSettings, getOverlap, getRun, useInApp } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { BOX_ONLY_NOTE, errorText, modelNames, percentCell, ratio, ratioCell, runName, shortVersion, sourceText, testSetText } from "../labFormat";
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
          <p className="lab-note">{KIND_NAMES[run.kind]} on {run.test_set.name} ({run.test_set.split}), {run.test_set.image_count} photos, {run.test_set.instance_count} objects. <Link to={`/lab/models/${shortVersion(run.model_version)}`}>About this model</Link></p>
          {run.kind === "tune" && <p className="lab-note"><strong>This is a val set. The thresholds and bands were tuned on these photos, so the numbers here are not a test result. Test them on a test set.</strong></p>}
          {run.kind === "split" && (
            <p className="lab-note"><strong>
              Split run: it tuned on {run.settings.split.tune_files.length} photos (seed {run.settings.split.seed}) and tested on the
              other {run.test_set.image_count - run.settings.split.tune_files.length}. All numbers below are from the test part,
              at the thresholds{run.settings.split.test_with_bands ? " and cascade bands" : ""} tuned on the tune part.
            </strong></p>
          )}
          {run.status === "failed" && <p role="alert" className="lab-error">This run failed. {run.error}</p>}
          {!finished && <p role="status" className="lab-note">{run.progress ? `${run.progress.step} ${Math.round(100 * run.progress.fraction)}%` : "Waiting for the runs before it"}</p>}
          {run.metrics && (
            <>
              {run.metrics.tuned && <TunedBands run={run} />}
              {run.metrics.false_alarms && <FalseAlarmTable runs={[run]} />}
              {run.metrics.coco_ap && (
                <>
                  <ApTable run={run} />
                  <ClassTable run={run} />
                  {run.status === "done" && <OverlapTable run={run} />}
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

const KIND_NAMES = { tune: "Tune run", test: "Test run", split: "Split run" };

// The thresholds the run shows its boxes at: its settings for a test run, the tuned ones for a tune run (without the
// cascade), and for a split run the tuned ones with the tuned bands if it tested them.
const applied = (run) => run.kind === "test" ? run.settings : {
  class_thresholds: run.metrics.tuned.class_thresholds,
  cascade_bands:    run.kind === "split" && run.settings.split.test_with_bands ? run.metrics.tuned.cascade_bands : null,
};

// ── Numbers ────────────────────────────────────────────────────────────────

function TunedBands({ run }) {
  const { classes, bands } = run.metrics.tuned;
  if (!bands) return null;
  return (
    <section className="lab-card">
      <h2>Tuned cascade bands ({run.kind === "split" ? "tune part of the split" : "val set"})</h2>
      <DataTable
        caption={`Cascade bands tuned for ${modelNames([run])[0]} on ${run.kind === "split" ? "the tune part of " : ""}${testSetText(run.test_set)}: the band with the best F1, against the best threshold alone. Numbers from the photos it tuned on, not a test result.`}
        source={sourceText([run])}
        columns={[
          { label: "Class", text: true }, { label: "Band", text: true }, { label: "TP" }, { label: "FP" }, { label: "FN" }, { label: "F1 with the band" },
          { label: "Best threshold alone" }, { label: "F1 with the threshold" },
        ]}
        rows={Object.entries(bands).map(([name, b]) => ({
          key: name,
          cells: [CLASS_LABELS[name], `${b.band[0]} to ${b.band[1]}`, b.tp, b.fp, b.fn, ratioCell(b.f1), classes[name].threshold, ratioCell(classes[name].f1)],
        }))} />
      <p className="lab-note">
        Below the band a box is dropped, inside it the specialist decides (keep p {run.settings.specialist_keep_p}), above it the box is kept.
        If the threshold alone gives the same F1 or more, the cascade does not help this model on this val set.
      </p>
    </section>
  );
}

const AP_COLUMNS = { AP: "AP", AP50: "AP50", AP75: "AP75", AP_S: "Small", AP_M: "Medium", AP_L: "Large" };

const classList = (mean) => mean.classes.map((name) => CLASS_LABELS[name]).join(", ") || "no class, because none has labels";

function ApTable({ run }) {
  const { bbox, segm, class_agnostic: agnostic } = run.metrics.coco_ap;
  const means = [
    ["Box, 4-class mean", bbox.means["4_classes"]], ["Box, 3-class mean", bbox.means["3_classes"]], ["Box, class-agnostic", agnostic],
  ];
  return (
    <section className="lab-card">
      <h2>COCO AP on the {{ tune: "val set (used for tuning, not a test result)", test: "test set", split: "test part of the split" }[run.kind]}</h2>
      <DataTable
        caption={`COCO AP of ${modelNames([run])[0]} on ${testSetText(run.test_set)}, in percent. Small is under 128² pixels, large is over 256² pixels.`}
        source={sourceText([run])}
        columns={[{ label: "", text: true }, ...Object.values(AP_COLUMNS).map((label) => ({ label }))]}
        rows={[["Box", bbox], ["Mask", segm], ...means].map(([label, ap]) => ({
          key: label, cells: [label, ...Object.keys(AP_COLUMNS).map((key) => percentCell(ap?.[key]))],
        }))} />
      {run.test_set.box_only && <p className="lab-note"><strong>{BOX_ONLY_NOTE}</strong></p>}
      <p className="lab-note">
        Box and Mask are means over all classes that have labels here.
        The 4-class mean is over {classList(bbox.means["4_classes"])}. The 3-class mean is over {classList(bbox.means["3_classes"])}.
        Class-agnostic: all labels and boxes count as one class, so a wrong class name costs nothing.
      </p>
      <p className="lab-note">
        From pycocotools, in percent. Small is under 128² pixels, large is over 256² pixels (CarDD sizes).
        Do not compare with the numbers of an Ultralytics training log.
      </p>
    </section>
  );
}

function ClassTable({ run }) {
  const { coco_ap: ap, operating_point: point } = run.metrics;
  const { class_thresholds: thresholds, cascade_bands: bands } = applied(run);
  const link   = (text, name, kind) => ({ text: String(text), node: <Link to={`/lab/runs/${run.id}/errors?kind=${kind}&class_name=${name}`}>{text}</Link> });
  const counts = (row, name) => [
    row.tp, link(row.fp, name, "fp"), link(row.fn, name, "fn"), ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1),
  ];

  return (
    <section className="lab-card">
      <h2>Per class</h2>
      <DataTable
        caption={`Results of ${modelNames([run])[0]} per class on ${testSetText(run.test_set)}. AP is COCO AP in percent. A box is correct from box IoU ${run.settings.match_iou}.`}
        source={sourceText([run])}
        columns={[
          { label: "Class", text: true }, { label: "Box AP" }, { label: "Mask AP" }, { label: run.kind === "test" ? "Threshold" : "Tuned threshold" },
          { label: "TP" }, { label: "FP" }, { label: "FN" }, { label: "Precision" }, { label: "Recall" }, { label: "F1" },
        ]}
        rows={[
          ...Object.keys(CLASS_LABELS).map((name) => ({
            key: name,
            cells: [
              link(CLASS_LABELS[name], name, "fp"), percentCell(ap.bbox.classes[name]), percentCell(ap.segm?.classes[name]),
              bands?.[name] ? `${bands[name][0]} to ${bands[name][1]} (cascade)` : thresholds[name],
              ...counts(point.classes[name], name),
            ],
          })),
          { key: "all", total: true, cells: ["All", percentCell(run.box_ap), percentCell(run.mask_ap), "", ...counts(point.all, "all")] },
        ]} />
      <p className="lab-note">
        TP, FP and FN are counted at the thresholds of this run, with box IoU {run.settings.match_iou} or more.
        Click a class, an FP or an FN to see the photos.
        {bands && " In a cascade band, the specialist decides. Above it, every box counts."}
        {{
          tune:  " Each tuned threshold gives the highest F1 of its class on this val set. The cascade bands, if tuned, are in their own table.",
          test:  " Nothing was tuned on this test set.",
          split: " The thresholds were tuned on the tune part of the split. These counts are from the test part only.",
        }[run.kind]}
      </p>
    </section>
  );
}

// The overlap rule: found damage that COCO matching calls FP and FN because the boxes are split differently.
function OverlapTable({ run }) {
  const [share,   setShare]   = useState(0.5);
  const [overlap, setOverlap] = useState(null);
  const [error,   setError]   = useState("");

  useEffect(() => {
    if (!(share > 0 && share < 1)) return;
    getOverlap(run.id, share).then((found) => { setOverlap(found); setError(""); }).catch((e) => setError(errorText(e)));
  }, [run.id, share]);

  const link  = (count, name, kind) => ({ text: String(count), node: <Link to={`/lab/runs/${run.id}/errors?rule=overlap&share=${share}&kind=${kind}&class_name=${name}`}>{count}</Link> });
  const cells = (row, name) => [
    row.right, link(row.wrong + row.duplicate, name, "fp"), row.duplicate, row.found, link(row.missed, name, "fn"),
    ratioCell(row.precision), ratioCell(row.recall), ratioCell(row.f1),
  ];
  return (
    <section className="lab-card">
      <h2>By overlap instead of one-to-one matching</h2>
      <div className="lab-filters" style={{ marginBottom: "0.8rem" }}>
        <label>Overlap share
          <input className="lab-input" type="number" min="0.05" max="0.95" step="0.05" value={share} onChange={(e) => setShare(Number(e.target.value))} />
        </label>
      </div>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {overlap && overlap.share === Number(share.toFixed(2)) ? (
        <DataTable
          caption={`Results of ${modelNames([run])[0]} per class on ${testSetText(run.test_set)} by the overlap rule (share ${overlap.share}), at the same thresholds as the table above.`}
          source={sourceText([run])}
          columns={[
            { label: "Class", text: true }, { label: "Right boxes" }, { label: "Wrong boxes (with duplicates)" }, { label: "Of them duplicates" },
            { label: "Found labels" }, { label: "Missed labels" }, { label: "Precision" }, { label: "Recall" }, { label: "F1" },
          ]}
          rows={[
            ...Object.keys(CLASS_LABELS).map((name) => ({ key: name, cells: [CLASS_LABELS[name], ...cells(overlap.classes[name], name)] })),
            { key: "all", total: true, cells: ["All", ...cells(overlap.all, "all")] },
          ]} />
      ) : !error && <p className="lab-note">Comparing the masks…</p>}
      <p className="lab-note">
        The table above pairs one box with one label (box IoU {run.settings.match_iou}, the COCO rule). When the model draws one box
        over several small labels, or several boxes inside one big label, that counts found damage as FP and FN.
        Here a box is right if at least {share} of it lies on labels of its class, and a label is found if at least {share} of it
        lies under boxes of its class. A box that lies mostly under a higher-scored box of its class is a duplicate and counts as wrong.
        {run.test_set.box_only ? " This is a box-only test set, so boxes are compared." : " Masks are compared."}
      </p>
      <p className="lab-note">
        Click a count to see those errors by this rule. Use it to see how much of the error is only box style.
        COCO AP and the table above stay the numbers to compare with other work.
      </p>
    </section>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────

function ThresholdChart({ run }) {
  const [name, setName] = useState("dent");
  const { thresholds, classes } = run.metrics.sweep;
  const { tp, fp, objects } = classes[name];
  const { class_thresholds: runThresholds, cascade_bands: bands } = applied(run);
  const start = bands?.[name]?.[0] ?? runThresholds[name];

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
        file={`thresholds_${name}_run_${run.id}.png`}
        caption={`Precision, recall and F1 of ${modelNames([run])[0]} for ${CLASS_LABELS[name]} by threshold, on ${testSetText(run.test_set)}. The dashed line is the lowest score that this run shows (${start}).`}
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
  const { settings } = run;
  const time  = (value) => value && new Date(value).toLocaleString();
  const facts = {
    "Model file SHA-256":  run.weights_sha256,
    ...Object.fromEntries(Object.entries(run.specialists_sha256 ?? {}).map(([c, hash]) => [`${CLASS_LABELS[c]} specialist SHA-256`, hash])),
    "Test set SHA-256":    run.test_set_sha256,
    "Photos":              run.test_set.images_dir,
    "Labels":              run.test_set.labels_path,
    ...(run.settings_from_run_id ? { "Thresholds from": <Link to={`/lab/runs/${run.settings_from_run_id}`}>run #{run.settings_from_run_id}</Link> } : {}),
    ...(run.settings.split ? { "Split": `tuned on ${run.settings.split.tune_files.length} photos (${100 * run.settings.split.tune_share}%, seed ${run.settings.split.seed}), tested on the rest` } : {}),
    "Settings":            `image size ${settings.imgsz ?? "same as training"}, NMS IoU ${settings.iou}, lowest score ${settings.conf}, batch ${settings.batch}, `
                         + `max ${settings.max_det} boxes per photo, TTA ${settings.augment ? "on" : "off"}, fp16 ${settings.half ? "on" : "off"}, `
                         + `match IoU ${settings.match_iou}${settings.cascade_bands || settings.tune_bands ? `, specialist keep p ${settings.specialist_keep_p}` : ""}`,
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
