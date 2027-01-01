import { CLASS_COLORS, CLASS_LABELS } from "../damageClasses";

// Same rule as the backend: the cascade verdict, or the class threshold.
function isKept(det, thresholds) {
  return det.cascade ? det.cascade.keep : det.confidence >= thresholds[det.class_name];
}

// Two layers: a label is never hidden under the mask of another box.
function Overlay({ detections, width, height }) {
  const font = width * 0.032;
  const tagW = font * 2.3, tagH = font * 1.25;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      {detections.map((det, i) => {
        const [x1, y1, x2, y2] = det.bbox;
        const color = CLASS_COLORS[det.class_name];
        return (
          <g key={i} data-testid="box">
            <title>{`${CLASS_LABELS[det.class_name]} ${det.confidence.toFixed(3)}`}</title>
            {det.outlines.map((points, j) => (
              <polygon key={j} points={points.join(" ")} fill={color} fillOpacity="0.35" stroke={color} vectorEffect="non-scaling-stroke" />
            ))}
            <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="transparent" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
      {detections.map((det, i) => {
        const x = Math.min(det.bbox[0], width - tagW);
        const y = Math.max(det.bbox[1] - tagH, 0);
        return (
          <g key={i} pointerEvents="none">
            <rect x={x} y={y} width={tagW} height={tagH} fill={CLASS_COLORS[det.class_name]} />
            <text x={x + tagW / 2} y={y + font} fontSize={font} fontWeight="600" textAnchor="middle" fill="#0f172a">{det.confidence.toFixed(2)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function ModelPanel({ model, photo }) {
  const kept = model.detections.filter((det) => isKept(det, photo.class_thresholds));

  return (
    <section className="pg-panel" aria-label={model.version}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem", marginBottom: "0.6rem" }}>
        <h2 style={{ fontSize: "0.95rem", fontWeight: "700" }}>{model.version.replace("/best.pt", "")}</h2>
        <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>image size {model.imgsz}</span>
      </header>

      <div style={{ position: "relative", borderRadius: "8px", overflow: "hidden" }}>
        <img src={photo.url} alt={photo.name} style={{ display: "block", width: "100%" }} />
        <Overlay detections={kept} width={photo.width} height={photo.height} />
      </div>

      <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0.7rem 0 0.4rem" }}>
        {kept.length} shown, {model.detections.length} raw boxes from confidence {photo.min_conf}
      </p>
      <ul style={{ listStyle: "none" }}>
        {kept.map((det, i) => (
          <li key={i} className="pg-row">
            <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: CLASS_COLORS[det.class_name] }} />
            <span style={{ flex: 1 }}>{CLASS_LABELS[det.class_name]}</span>
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: "600" }}>{det.confidence.toFixed(3)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
