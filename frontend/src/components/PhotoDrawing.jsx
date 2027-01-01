import { CLASS_LABELS } from "../damageClasses";

// A photo, or a part of it, with labels (solid blue) and boxes of the model (dashed orange).
// area is [x, y, width, height] in photo pixels: the part that the picture shows.
// Every line has a dark edge, so it is visible on a car of any color.
// lineScale makes the lines thicker, for a large PNG.
function Shape({ item, kind, bold, lineScale }) {
  const [x, y, width, height] = item.bbox;
  const color = `var(--drawn-${kind})`;
  const line  = (bold ? 4 : 2) * lineScale;
  const rect  = { x, y, width, height, fill: "none", vectorEffect: "non-scaling-stroke" };
  return (
    <g className={`drawn-${kind}`}>
      <title>{`${kind === "label" ? "Label" : "Model"}: ${CLASS_LABELS[item.class_name]}`}</title>
      {item.outlines?.map((points, i) => <polygon key={i} points={points.join(" ")} fill={color} fillOpacity="0.18" stroke={color} strokeWidth={lineScale} vectorEffect="non-scaling-stroke" />)}
      <rect {...rect} stroke="#000000" strokeOpacity="0.55" strokeWidth={line + 2 * lineScale} />
      <rect {...rect} className="drawn-line" stroke={color} strokeWidth={line} strokeDasharray={kind === "box" ? `${8 * lineScale} ${5 * lineScale}` : undefined} />
    </g>
  );
}

export default function PhotoDrawing({ picture, area, labels, boxes, isBold = () => false, lineScale = 1 }) {
  const [x, y, width, height] = area;
  return (
    <svg className="drawing" viewBox={area.join(" ")} role="img" aria-label={`${labels.length} labels and ${boxes.length} boxes of the model`}>
      <image href={picture} x={x} y={y} width={width} height={height} preserveAspectRatio="none" />
      {labels.map((item, i) => <Shape key={i} item={item} kind="label" bold={isBold(item)} lineScale={lineScale} />)}
      {boxes.map((item, i) => <Shape key={i} item={item} kind="box" bold={isBold(item)} lineScale={lineScale} />)}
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
