export const shortVersion = (version) => version.replace("/best.pt", "");
export const percent      = (value) => value == null ? "–" : (100 * value).toFixed(1);
export const ratio        = (value) => value == null ? "–" : value.toFixed(3);
export const signed       = (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(3)}`;
export const interval     = ([low, high], format = ratio) => `${format(low)} to ${format(high)}`;

// A date and time, the same on the page and in a report: "2 January 2027 at 04:31".
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const dateTime = (value) => DATE_TIME.format(new Date(value));

// A test run with bands, or a split run that tested its tuned bands. A tune run never shows its numbers with the cascade.
export const usesCascade = (run) => Boolean(run.settings.cascade_bands || run.settings.split?.test_with_bands);

export const runName = (run) => `#${run.id} ${shortVersion(run.model_version)}${usesCascade(run) ? " + cascade" : ""}`;

// Names for a reader of the thesis. The run number stays only when two runs would have the same name.
export function modelNames(runs) {
  const names = runs.map((run) => runName(run).replace(/^#\d+ /, ""));
  return names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name) ? name : runName(runs[i]));
}

export const BOX_ONLY_NOTE = "This is a box-only test set. Its labels have no masks, so there are no mask numbers.";
export const testSetName   = (testSet) => testSet.name + (testSet.box_only ? " (box-only)" : "");

export const testSetText = (testSet) => `${testSet.name} (${testSet.split} set, ${testSet.image_count} photos)`;
export const sourceText  = (runs) => `AUTOPS lab, ${runs.map((run) => `run ${run.id} (${runName(run).replace(/^#\d+ /, "")})`).join(", ")}, ${runs[0].test_set.name}`;

// Table cells with a stored number, for DataTable.
export const percentCell = (value) => ({ value, format: percent });
export const ratioCell   = (value) => ({ value, format: ratio });

// FastAPI sends a text for its own errors and a list for wrong form values.
export function errorText(error) {
  const detail = error.response?.data?.detail;
  return Array.isArray(detail) ? detail.map((d) => `${d.loc.slice(1).join(" ")} ${d.msg.replace("Value error, ", "")}`.trim()).join(". ") : detail || error.message;
}
