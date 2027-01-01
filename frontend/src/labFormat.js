export const shortVersion = (version) => version.replace("/best.pt", "");
export const percent      = (value) => value == null ? "–" : (100 * value).toFixed(1);
export const ratio        = (value) => value == null ? "–" : value.toFixed(3);
export const signed       = (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(3)}`;
export const interval     = ([low, high], format = ratio) => `${format(low)} to ${format(high)}`;

export const runName = (run) => `#${run.id} ${shortVersion(run.model_version)}${run.settings.cascade_bands ? " + cascade" : ""}`;

// FastAPI sends a text for its own errors and a list for wrong form values.
export function errorText(error) {
  const detail = error.response?.data?.detail;
  return Array.isArray(detail) ? detail.map((d) => `${d.loc.slice(1).join(" ")} ${d.msg.replace("Value error, ", "")}`.trim()).join(". ") : detail || error.message;
}
