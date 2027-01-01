import { Link } from "react-router-dom";
import DataTable from "./DataTable";
import { CLASS_LABELS } from "../damageClasses";
import { modelNames, percentCell, sourceText, testSetText } from "../labFormat";

// Boxes on photos without any damage, one row per run. Only for test sets that have such photos.
export default function FalseAlarmTable({ runs }) {
  const names = modelNames(runs);
  const { undamaged } = runs[0].metrics.false_alarms;
  return (
    <section className="lab-card">
      <h2>False alarms on undamaged cars</h2>
      <DataTable
        caption={`False alarms on the ${undamaged} undamaged cars of ${testSetText(runs[0].test_set)}, at the thresholds of each run. The class columns count photos.`}
        source={sourceText(runs)}
        columns={[
          { label: "Run", latex: "Model", text: true }, { label: "Photos with a box" }, { label: "% of photos" }, { label: "Boxes" },
          ...Object.values(CLASS_LABELS).map((label) => ({ label })),
        ]}
        rows={runs.map((run, i) => {
          const { photos, boxes, classes } = run.metrics.false_alarms;
          return {
            key: run.id, note: `run ${run.id}`,
            cells: [
              { text: names[i], node: <Link to={`/lab/runs/${run.id}/errors?kind=fp`}>{names[i]}</Link> },
              photos, percentCell(photos / undamaged), boxes, ...Object.keys(CLASS_LABELS).map((name) => classes[name].photos),
            ],
          };
        })} />
      <p className="lab-note">
        There is no damage on these {undamaged} photos, so every box is a mistake. Lower is better.
        The class columns count photos. One photo can be in more than one class.
      </p>
    </section>
  );
}
