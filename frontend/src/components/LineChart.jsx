import { useEffect, useRef, useState } from "react";
import FigureButtons from "./FigureButtons";
import { HEIGHT, PAD, PLOT_H, chartPng, plotSvg, plotW, scaleX, scaleY } from "../chartFigure";
import { downloadBlob } from "../figure";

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
  const save = async () => downloadBlob(await chartPng(chart), file);

  return (
    <>
      <div className="chart-legend">
        {series.map((s) => <span key={s.name}><i className="chart-key" style={{ background: s.color }} />{s.name}</span>)}
      </div>
      <div className="chart" ref={box} tabIndex={0} role="img" aria-label={`${series.map((s) => s.name).join(", ")} by ${xLabel}`}
        onPointerMove={follow} onPointerLeave={() => setIndex(null)} onKeyDown={step} onBlur={() => setIndex(null)}>
        <svg width={width} height={HEIGHT} style={{ display: "block" }}>
          {plotSvg(chart, width)}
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
