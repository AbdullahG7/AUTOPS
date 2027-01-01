import { useEffect, useRef, useState } from "react";

const HEIGHT = 260;
const PAD    = { left: 38, right: 12, top: 10, bottom: 38 };
const Y_TICKS = [0, 0.25, 0.5, 0.75, 1];

// Lines over a numeric x axis, y from 0 to 1. series: [{ name, color, values }], one value per x.
// marker: a dashed line at one x, with a label.
export default function LineChart({ x, series, xLabel, formatX, marker }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(null);   // the point under the crosshair

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const last  = x.length - 1;
  const plotW = Math.max(width - PAD.left - PAD.right, 1);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const toX   = (value) => PAD.left + plotW * (value - x[0]) / (x[last] - x[0]);
  const toY   = (value) => PAD.top + plotH * (1 - value);
  const point = index === null ? null : Math.min(index, last);

  const markerRight = marker && toX(marker.x) > width / 2;   // then its label is on the left side

  const follow = (e) => {
    const share = (e.clientX - box.current.getBoundingClientRect().left - PAD.left) / plotW;
    setIndex(Math.round(Math.min(Math.max(share, 0), 1) * last));
  };
  const step = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    setIndex(Math.min(Math.max((point ?? 0) + move, 0), last));
  };
  // A missing value (no boxes, so no precision) leaves a gap in the line.
  const path = (values) => values.slice(0, x.length)
    .map((v, i) => v == null ? "" : `${i === 0 || values[i - 1] == null ? "M" : "L"}${toX(x[i]).toFixed(1)} ${toY(v).toFixed(1)}`).join("");

  return (
    <>
      <div className="chart-legend">
        {series.map((s) => <span key={s.name}><i className="chart-key" style={{ background: s.color }} />{s.name}</span>)}
      </div>
      <div className="chart" ref={box} tabIndex={0} role="img" aria-label={`${series.map((s) => s.name).join(", ")} by ${xLabel}`}
        onPointerMove={follow} onPointerLeave={() => setIndex(null)} onKeyDown={step} onBlur={() => setIndex(null)}>
        <svg width={width} height={HEIGHT} style={{ display: "block" }}>
          {Y_TICKS.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + plotW} y1={toY(t)} y2={toY(t)} stroke="var(--grid)" />
              <text x={PAD.left - 6} y={toY(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((share) => {
            const i = Math.round(share * last);
            return <text key={share} x={toX(x[i])} y={HEIGHT - 20} textAnchor={share === 1 ? "end" : "middle"}>{formatX(x[i])}</text>;
          })}
          <text x={PAD.left + plotW / 2} y={HEIGHT - 4} textAnchor="middle">{xLabel}</text>

          {marker && (
            <g>
              <line x1={toX(marker.x)} x2={toX(marker.x)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--text-secondary)" strokeWidth="1.5" strokeDasharray="6 4" />
              <text x={toX(marker.x) + (markerRight ? -6 : 6)} y={PAD.top + plotH - 6} textAnchor={markerRight ? "end" : "start"}>{marker.label}</text>
            </g>
          )}
          {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}

          {point !== null && (
            <g>
              <line x1={toX(x[point])} x2={toX(x[point])} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--text-secondary)" />
              {series.map((s) => s.values[point] != null && (
                <circle key={s.name} cx={toX(x[point])} cy={toY(s.values[point])} r="4" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
        {point !== null && (
          <div className="chart-tip" style={toX(x[point]) > width / 2 ? { right: width - toX(x[point]) + 10 } : { left: toX(x[point]) + 10 }}>
            <span>{xLabel} {formatX(x[point])}</span>
            {series.map((s) => (
              <div key={s.name}><i className="chart-key" style={{ background: s.color }} /><strong>{s.values[point]?.toFixed(3) ?? "–"}</strong> <span>{s.name}</span></div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
