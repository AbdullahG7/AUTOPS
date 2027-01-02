import { pngBlob, textWidth } from "./figure";

// The drawing of a line chart: on the page (LineChart) and as a PNG figure (Save PNG and the run report).
// chart: { x, series, xLabel, formatX, marker }, see LineChart.

export const HEIGHT = 260;
export const PAD    = { left: 38, right: 12, top: 10, bottom: 38 };
const Y_TICKS = [0, 0.25, 0.5, 0.75, 1];

const FIGURE_WIDTH = 720;   // in drawing units. The PNG is four times as large, so it is sharp in print.
                            // A narrower figure keeps the same text size, so its text is larger in print.
const FIGURE_SCALE = 4;

export const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
export const plotW  = (width) => Math.max(width - PAD.left - PAD.right, 1);
export const scaleX = (x, width) => (value) => PAD.left + plotW(width) * (value - x[0]) / (x.at(-1) - x[0]);
export const scaleY = (value) => PAD.top + PLOT_H * (1 - value);

// Grid, axes, marker and lines. The page and the PNG use the same drawing.
export function plotSvg({ x, series, xLabel, formatX, marker }, width) {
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
function figureOf(chart, figureWidth) {
  const size = 12, row = 20;
  let x = PAD.left, y = 18;
  const keys = chart.series.map((s) => {
    const width = 24 + textWidth(s.name, size);
    if (x > PAD.left && x + width > figureWidth - PAD.right) { x = PAD.left; y += row; }
    const key = { ...s, x, y };
    x += width + 20;
    return key;
  });
  const top    = y + 10;
  const height = top + HEIGHT + 6;
  const svg = (
    <svg viewBox={`0 0 ${figureWidth} ${height}`}>
      <rect width={figureWidth} height={height} fill="#ffffff" />
      {keys.map((key) => (
        <g key={key.name}>
          <line x1={key.x} x2={key.x + 18} y1={key.y - 4} y2={key.y - 4} stroke={key.color} strokeWidth="2" />
          <text x={key.x + 24} y={key.y} fontSize={size} fill="var(--text-primary)">{key.name}</text>
        </g>
      ))}
      <g transform={`translate(0 ${top})`}>{plotSvg(chart, figureWidth)}</g>
    </svg>
  );
  return { svg, height };
}

// The chart as a PNG blob: Save PNG, and the reports (a narrower one for a grid of charts).
export function chartPng(chart, figureWidth = FIGURE_WIDTH) {
  const { svg, height } = figureOf(chart, figureWidth);
  return pngBlob(svg, FIGURE_SCALE * figureWidth, FIGURE_SCALE * height);
}
