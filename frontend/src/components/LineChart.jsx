import { useEffect, useRef, useState } from "react";
import FigureButtons from "./FigureButtons";
import { savePng, textWidth } from "../figure";

const HEIGHT = 260;
const PAD    = { left: 38, right: 12, top: 10, bottom: 38 };
const Y_TICKS = [0, 0.25, 0.5, 0.75, 1];

const FIGURE_WIDTH = 720;   // the PNG is four times as large, so it is sharp in print
const FIGURE_SCALE = 4;

const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
const plotW  = (width) => Math.max(width - PAD.left - PAD.right, 1);
const scaleX = (x, width) => (value) => PAD.left + plotW(width) * (value - x[0]) / (x.at(-1) - x[0]);
const scaleY = (value) => PAD.top + PLOT_H * (1 - value);

// Grid, axes, marker and lines. The page and the PNG use the same drawing.
function Plot({ x, series, xLabel, formatX, marker, width }) {
  const toX  = scaleX(x, width);
  const last = x.length - 1;
  const markerRight = toX(marker.x) > width / 2;   // then its label is on the left side

  // A missing value (no boxes, so no precision) leaves a gap in the line.
  const path = (values) => values.slice(0, x.length)
    .map((v, i) => v == null ? "" : `${i === 0 || values[i - 1] == null ? "M" : "L"}${toX(x[i]).toFixed(1)} ${scaleY(v).toFixed(1)}`).join("");

  return (
    <g fill="var(--text-secondary)" fontSize="11">
      {Y_TICKS.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={PAD.left + plotW(width)} y1={scaleY(t)} y2={scaleY(t)} stroke="var(--grid)" />
          <text x={PAD.left - 6} y={scaleY(t) + 4} textAnchor="end">{t}</text>
        </g>
      ))}
      {[0, 0.25, 0.5, 0.75, 1].map((share) => {
        const i = Math.round(share * last);
        return <text key={share} x={toX(x[i])} y={HEIGHT - 20} textAnchor={share === 1 ? "end" : "middle"}>{formatX(x[i])}</text>;
      })}
      <text x={PAD.left + plotW(width) / 2} y={HEIGHT - 4} textAnchor="middle">{xLabel}</text>

      <line x1={toX(marker.x)} x2={toX(marker.x)} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="var(--text-secondary)" strokeWidth="1.5" strokeDasharray="6 4" />
      <text x={toX(marker.x) + (markerRight ? -6 : 6)} y={PAD.top + PLOT_H - 6} textAnchor={markerRight ? "end" : "start"}>{marker.label}</text>
      {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
    </g>
  );
}

// The chart as a figure: white background, and the legend above the plot.
function figureOf(chart) {
  const size = 12, row = 20;
  let x = PAD.left, y = 18;
  const keys = chart.series.map((s) => {
    const width = 24 + textWidth(s.name, size);
    if (x > PAD.left && x + width > FIGURE_WIDTH - PAD.right) { x = PAD.left; y += row; }
    const key = { ...s, x, y };
    x += width + 20;
    return key;
  });
  const top    = y + 10;
  const height = top + HEIGHT + 6;
  const svg = (
    <svg viewBox={`0 0 ${FIGURE_WIDTH} ${height}`}>
      <rect width={FIGURE_WIDTH} height={height} fill="#ffffff" />
      {keys.map((key) => (
        <g key={key.name}>
          <line x1={key.x} x2={key.x + 18} y1={key.y - 4} y2={key.y - 4} stroke={key.color} strokeWidth="2" />
          <text x={key.x + 24} y={key.y} fontSize={size} fill="var(--text-primary)">{key.name}</text>
        </g>
      ))}
      <g transform={`translate(0 ${top})`}><Plot {...chart} width={FIGURE_WIDTH} /></g>
    </svg>
  );
  return { svg, height };
}

// Lines over a numeric x axis, y from 0 to 1. series: [{ name, color, values }], one value per x.
// marker: a dashed line at one x, with a label. file and caption are for the PNG.
export default function LineChart({ x, series, xLabel, formatX, marker, file, caption }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(null);   // the point under the crosshair

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const chart = { x, series, xLabel, formatX, marker };
  const last  = x.length - 1;
  const toX   = scaleX(x, width);
  const point = index === null ? null : Math.min(index, last);

  const follow = (e) => {
    const share = (e.clientX - box.current.getBoundingClientRect().left - PAD.left) / plotW(width);
    setIndex(Math.round(Math.min(Math.max(share, 0), 1) * last));
  };
  const step = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    setIndex(Math.min(Math.max((point ?? 0) + move, 0), last));
  };
  const save = async () => {
    const { svg, height } = figureOf(chart);
    await savePng(svg, FIGURE_SCALE * FIGURE_WIDTH, FIGURE_SCALE * height, file);
  };

  return (
    <>
      <div className="chart-legend">
        {series.map((s) => <span key={s.name}><i className="chart-key" style={{ background: s.color }} />{s.name}</span>)}
      </div>
      <div className="chart" ref={box} tabIndex={0} role="img" aria-label={`${series.map((s) => s.name).join(", ")} by ${xLabel}`}
        onPointerMove={follow} onPointerLeave={() => setIndex(null)} onKeyDown={step} onBlur={() => setIndex(null)}>
        <svg width={width} height={HEIGHT} style={{ display: "block" }}>
          <Plot {...chart} width={width} />
          {point !== null && (
            <g>
              <line x1={toX(x[point])} x2={toX(x[point])} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="var(--text-secondary)" />
              {series.map((s) => s.values[point] != null && (
                <circle key={s.name} cx={toX(x[point])} cy={scaleY(s.values[point])} r="4" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />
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
      <FigureButtons save={save} caption={caption} />
    </>
  );
}
