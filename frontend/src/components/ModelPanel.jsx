import { useState } from "react";
import { Link } from "react-router-dom";
import { CLASS_COLORS, CLASS_LABELS } from "../damageClasses";

// Same rule as the backend: the cascade verdict, or the class threshold. det.cascade is set only for a class with a band.
function isKept(det, thresholds, cascadeOn) {
  return cascadeOn && det.cascade ? det.cascade.keep : det.confidence >= thresholds[det.class_name];
}

// A tag sits above the top left corner of its box. Boxes that start at about the same place would hide each other's tags:
// the most confident box keeps its place, and each next tag moves down a row at its own corner until it is free.
function placeTags(detections, width, tagW, tagH) {
  const placed = [];
  const free   = (x, y) => placed.every((p) => x >= p.x + tagW || x + tagW <= p.x || y >= p.y + tagH || y + tagH <= p.y);
  const order  = detections.map((_, i) => i).sort((a, b) => detections[b].confidence - detections[a].confidence);
  const spots  = [];
  for (const i of order) {
    const x = Math.min(detections[i].bbox[0], width - tagW);
    let y = Math.max(detections[i].bbox[1] - tagH, 0);
    while (!free(x, y)) y += tagH;
    placed.push({ x, y });
    spots[i] = { x, y };
  }
  return { spots, order };
}

// Two layers: a label is never hidden under the mask of another box. The most confident label is on top.
function Overlay({ detections, width, height }) {
  const font = width * 0.032;
  const tagW = font * 2.3, tagH = font * 1.25;
  const { spots, order } = placeTags(detections, width, tagW, tagH);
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
      {order.toReversed().map((i) => {
        const det = detections[i], { x, y } = spots[i];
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

// A class the cascade decides has no slider: its band replaces the threshold.
function ThresholdRow({ className, value, min, band, onChange }) {
  return (
    <label className="pg-row">
      <span className="pg-dot" style={{ background: CLASS_COLORS[className] }} />
      <span style={{ width: "88px" }}>{CLASS_LABELS[className]}</span>
      {band ? (
        <span style={{ flex: 1, textAlign: "right", color: "var(--text-secondary)" }}>cascade band {band[0].toFixed(2)} to {band[1].toFixed(2)}</span>
      ) : (
        <>
          <input className="pg-slider" type="range" min={min} max="1" step="0.01" value={value} onChange={(e) => onChange(Number(e.target.value))}
            style={{ color: CLASS_COLORS[className] }} />
          <span className="pg-number">{value.toFixed(2)}</span>
        </>
      )}
    </label>
  );
}

function JudgedCrops({ detections, keepP }) {
  return (
    <>
      <h3 className="pg-heading">Judged by a specialist (kept from p {keepP.toFixed(2)})</h3>
      {detections.length === 0 && <p className="pg-note">No box is in a cascade band.</p>}
      {detections.map((det, i) => (
        <div key={i} className="pg-row" data-testid="crop">
          <img src={det.cascade.crop} alt={`${CLASS_LABELS[det.class_name]} crop`} width="96" height="96" style={{ borderRadius: "6px" }} />
          <div style={{ lineHeight: "1.6" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <span className="pg-dot" style={{ background: CLASS_COLORS[det.class_name] }} />{CLASS_LABELS[det.class_name]}
            </div>
            <div>confidence {det.confidence.toFixed(3)}</div>
            <div>specialist p {det.cascade.p.toFixed(3)}</div>
            <strong style={{ color: det.cascade.keep ? "var(--success)" : "var(--danger)" }}>{det.cascade.keep ? "kept" : "rejected"}</strong>
          </div>
        </div>
      ))}
    </>
  );
}

// Each panel has its own sliders, because models score differently. They stay when the photo changes.
// The sliders start at the app settings of the model (from a lab run).
export default function ModelPanel({ model, photo }) {
  const [thresholds, setThresholds] = useState(model.class_thresholds);
  const [cascadeOn,  setCascadeOn]  = useState(Boolean(model.cascade_bands));

  const kept = model.detections.filter((det) => isKept(det, thresholds, cascadeOn));

  return (
    <section className="pg-panel" aria-label={model.version}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem", marginBottom: "0.6rem" }}>
        <h2 style={{ fontSize: "0.95rem", fontWeight: "700" }}>{model.version.replace("/best.pt", "")}</h2>
        <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>image size {model.imgsz}, NMS {model.iou}</span>
      </header>
      <p className="pg-note">App settings from <Link to={`/lab/runs/${model.source_run_id}`}>lab run #{model.source_run_id}</Link>.</p>

      <div style={{ position: "relative", borderRadius: "8px", overflow: "hidden" }}>
        <img src={photo.url} alt={photo.name} style={{ display: "block", width: "100%" }} />
        <Overlay detections={kept} width={photo.width} height={photo.height} />
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 className="pg-heading">Thresholds</h3>
        <button className="pg-reset" onClick={() => setThresholds(model.class_thresholds)}>Reset</button>
      </div>
      {Object.keys(CLASS_LABELS).map((name) => (
        <ThresholdRow key={name} className={name} value={thresholds[name]} min={model.min_conf}
          band={cascadeOn ? model.cascade_bands[name] : undefined}
          onChange={(value) => setThresholds({ ...thresholds, [name]: value })} />
      ))}
      {model.cascade_bands && (
        <label className="pg-row" style={{ cursor: "pointer" }}>
          <input type="checkbox" role="switch" checked={cascadeOn} onChange={(e) => setCascadeOn(e.target.checked)} />
          Specialist cascade for glass and lamp
        </label>
      )}

      <h3 className="pg-heading">{kept.length} shown of {model.detections.length} raw boxes</h3>
      {kept.length === 0 && <p className="pg-note">No damage above these thresholds.</p>}
      {kept.map((det, i) => (
        <div key={i} className="pg-row" data-testid="kept">
          <span className="pg-dot" style={{ background: CLASS_COLORS[det.class_name] }} />
          <span style={{ flex: 1 }}>{CLASS_LABELS[det.class_name]}</span>
          <span className="pg-number">{det.confidence.toFixed(3)}</span>
        </div>
      ))}

      {cascadeOn && <JudgedCrops detections={model.detections.filter((det) => det.cascade?.crop)} keepP={model.specialist_keep_p} />}
    </section>
  );
}
