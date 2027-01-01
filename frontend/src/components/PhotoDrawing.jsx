import { CLASS_LABELS } from "../damageClasses";

// A photo, or a part of it, with labels (solid blue) and boxes of the model (dashed orange).
// area is [x, y, width, height] in photo pixels: the part that the picture shows.
// Every line has a dark edge, so it is visible on a car of any color.
function Shape({ item, kind, bold }) {
  const [x, y, width, height] = item.bbox;
  const line = bold ? 4 : 2;
  return (
    <g className={`drawn-${kind}`} fill="none">
      <title>{`${kind === "label" ? "Label" : "Model"}: ${CLASS_LABELS[item.class_name]}`}</title>
      {item.outlines?.map((points, i) => <polygon key={i} points={points.join(" ")} className="drawn-mask" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
      <rect x={x} y={y} width={width} height={height} className="drawn-edge" strokeWidth={line + 2} vectorEffect="non-scaling-stroke" />
      <rect x={x} y={y} width={width} height={height} className="drawn-line" strokeWidth={line} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export default function PhotoDrawing({ picture, area, labels, boxes, isBold = () => false }) {
  const [x, y, width, height] = area;
  return (
    <svg className="drawing" viewBox={area.join(" ")} role="img" aria-label={`${labels.length} labels and ${boxes.length} boxes of the model`}>
      <image href={picture} x={x} y={y} width={width} height={height} preserveAspectRatio="none" />
      {labels.map((item, i) => <Shape key={i} item={item} kind="label" bold={isBold(item)} />)}
      {boxes.map((item, i) => <Shape key={i} item={item} kind="box" bold={isBold(item)} />)}
    </svg>
  );
}

export function DrawingLegend() {
  return (
    <div className="chart-legend">
      <span><i className="drawn-key" style={{ borderTop: "3px solid var(--drawn-label)" }} />Label (ground truth)</span>
      <span><i className="drawn-key" style={{ borderTop: "3px dashed var(--drawn-box)" }} />Box of the model</span>
    </div>
  );
}
