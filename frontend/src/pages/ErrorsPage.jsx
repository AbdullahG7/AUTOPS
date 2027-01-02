import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import ErrorTile from "../components/ErrorTile";
import { DrawingLegend } from "../components/PhotoDrawing";
import PhotoView from "../components/PhotoView";
import { getErrors, getRun } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { KINDS, REASONS, RULES, SIZES } from "../errorReasons";
import { errorText, runName } from "../labFormat";
import "../lab.css";

const START = { rule: "match", share: "0.5", kind: "fp", class_name: "all", reason: "all", size: "all", min_conf: "0", max_conf: "1", page: "1" };

export default function ErrorsPage() {
  const { runId } = useParams();
  const [params, setParams] = useSearchParams();   // all filters are in the address, so a view can be opened again
  const filters = { ...START, ...Object.fromEntries(params) };
  const query   = new URLSearchParams(filters).toString();

  const [run,   setRun]   = useState(null);
  const [found, setFound] = useState(null);   // { query, page }: the answer and its question
  const [open,  setOpen]  = useState(null);   // the tile that is open as a full photo
  const [error, setError] = useState("");

  const change = (values) => setParams({ ...filters, page: "1", ...values }, { replace: true });

  useEffect(() => { getRun(runId).then(setRun).catch((e) => setError(errorText(e))); }, [runId]);

  // Ask the backend when the filters rest. An answer to an older question is ignored.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      getErrors(runId, query)
        .then((page) => { if (current) { setFound({ query, page }); setError(""); } })
        .catch((e) => { if (current) setError(errorText(e)); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [runId, query]);

  return (
    <main className="lab-page">
      <Link to={`/lab/runs/${runId}`} className="lab-note">← Run {runId}</Link>
      <h1>Errors{run && ` of ${runName(run)}`}</h1>
      {run && <p className="lab-note">{run.test_set.name} ({run.test_set.split}), {run.test_set.image_count} photos, at the {{ tune: "tuned thresholds of this tune run (val set, not a test result)", test: "thresholds of this run", split: "thresholds tuned on the other part: test part of the split only" }[run.kind]}</p>}
      {error && <p role="alert" className="lab-error">{error}</p>}

      {found && (
        <>
          <Filters matchIou={run?.settings.match_iou} filters={filters} page={found.page} onChange={(values) => change({ ...values, ...(values.rule ? { reason: "all" } : {}) })} />
          <section className="lab-card" style={{ opacity: found.query === query ? 1 : 0.5 }}>
            <DrawingLegend />
            {found.page.total === 0 && <p className="lab-note">No errors with these filters.</p>}
            <div className="error-grid">
              {found.page.tiles.map((tile, i) => <ErrorTile key={`${found.query}-${i}`} tile={tile} onOpen={() => setOpen(tile)} />)}
            </div>
            <Pages number={Number(filters.page)} total={found.page.total} size={found.page.page_size} onChange={(page) => change({ page })} />
          </section>
        </>
      )}
      {open && <PhotoView runId={runId} tile={open} rule={filters.rule} share={filters.share} onClose={() => setOpen(null)} />}
    </main>
  );
}

// matchIou: the box IoU from which a box counts as found, a setting of the run. share: the overlap rule's share, a page setting.
const notes = (matchIou, rule, share) => rule === "match" ? {
  fp:        `The model shows a box, but it matches no label of that class (box IoU under ${matchIou}). The size is the mask of the model, or its box on a box-only test set.`,
  fn:        "There is a label, but no matching box. The confidence is the best box of the model on it, or 0 without one.",
  confusion: `The place is right (box IoU ${matchIou} or more), but the class is wrong. These errors are also in the other two lists.`,
} : {
  fp:        `Less than ${share} of the box lies on labels of its class, or it lies mostly under a higher box of its class (a duplicate). One box over several labels, or several boxes on one label, is no error here.`,
  fn:        `Less than ${share} of the label lies under boxes of its class. The confidence is the best box on it, or 0 without one.`,
  confusion: `At least ${share} of the box lies on a label of another class. These errors are also in the other two lists.`,
};

function Filters({ filters, page, matchIou, onChange }) {
  const select = (label, name, options) => (
    <label>{label}
      <select className="lab-input" value={filters[name]} onChange={(e) => onChange({ [name]: e.target.value })}>
        <option value="all">All</option>
        {Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
  const slider = (label, name) => (
    <label style={{ flex: "1 1 150px" }}>{label} {Number(filters[name]).toFixed(2)}
      <input type="range" min="0" max="1" step="0.01" value={filters[name]} onChange={(e) => onChange({ [name]: e.target.value })} />
    </label>
  );
  const reasons = Object.fromEntries(Object.entries(page.reasons).map(([reason, count]) => [reason, `${REASONS[reason]} (${count})`]));
  if (filters.reason !== "all" && !reasons[filters.reason]) reasons[filters.reason] = `${REASONS[filters.reason]} (0)`;

  return (
    <section className="lab-card">
      <div className="lab-filters" style={{ marginBottom: "0.8rem" }}>
        <div className="error-tabs" role="group" aria-label="Rule">
          {Object.entries(RULES).map(([rule, label]) => (
            <button key={rule} aria-pressed={filters.rule === rule} onClick={() => onChange({ rule })}>{label}</button>
          ))}
        </div>
        {filters.rule === "overlap" && (
          <label>Overlap share
            <input className="lab-input" type="number" min="0.05" max="0.95" step="0.05" value={filters.share} onChange={(e) => onChange({ share: e.target.value })} />
          </label>
        )}
      </div>
      <div className="error-tabs" role="group" aria-label="Kind of error">
        {Object.entries(KINDS).map(([kind, label]) => (
          <button key={kind} aria-pressed={filters.kind === kind} onClick={() => onChange({ kind, reason: "all" })}>{label} ({page.counts[kind]})</button>
        ))}
      </div>
      <p className="lab-note" style={{ margin: "0.7rem 0" }}>{matchIou != null && notes(matchIou, filters.rule, filters.share)[filters.kind]}</p>
      <div className="lab-filters">
        {select("Class", "class_name", CLASS_LABELS)}
        {filters.kind !== "confusion" && select("Reason", "reason", reasons)}
        {select("Size", "size", SIZES)}
        {slider("Confidence from", "min_conf")}
        {slider("Confidence to", "max_conf")}
      </div>
    </section>
  );
}

function Pages({ number, total, size, onChange }) {
  const last = Math.max(Math.ceil(total / size), 1);
  return (
    <div className="error-pages">
      <button className="lab-button" disabled={number <= 1} onClick={() => onChange(String(number - 1))}>Previous</button>
      <span>{total} errors, page {number} of {last}</span>
      <button className="lab-button" disabled={number >= last} onClick={() => onChange(String(number + 1))}>Next</button>
    </div>
  );
}
