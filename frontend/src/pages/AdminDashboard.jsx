import { useState, useEffect, useCallback, useRef } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  getAdminStats, getAdminHealth, getAdminUsers,
  toggleUser, getAdminLogs, getModelInfo,
  switchModel, downloadModel, getAdminFeedback,
} from "../services/api";

// ── Colors ─────────────────────────────────────────────────────────────────
const CLASS_COLORS = {
  dent:"#ff6347", scratch:"#3b82f6", crack:"#22c55e",
  glass_shatter:"#a855f7", lamp_broken:"#eab308", tire_flat:"#f97316",
};
const SEV_COLORS = { Minor:"#22c55e", Moderate:"#f59e0b", Severe:"#ef4444", Unknown:"#64748b" };
const TABS = ["Overview","Model","Users","Logs","Feedback"];

// ── Mini bar chart ──────────────────────────────────────────────────────────
function BarChart({ data, colorKey, labelKey, valueKey, maxVal }) {
  if (!data?.length) return <p style={{color:"var(--text-faint)",fontSize:"0.82rem"}}>No data</p>;
  const max = maxVal || Math.max(...data.map(d => d[valueKey]));
  return (
    <div style={{display:"flex",flexDirection:"column",gap:"0.4rem"}}>
      {data.map((d,i) => {
        const pct   = max > 0 ? (d[valueKey] / max) * 100 : 0;
        const color = colorKey ? (d[colorKey] || "#64748b") : Object.values(CLASS_COLORS)[i % 6];
        return (
          <div key={i} style={{display:"flex",alignItems:"center",gap:"0.6rem"}}>
            <span style={{fontSize:"0.75rem",color:"var(--text-muted)",minWidth:"90px",textAlign:"right",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
              {d[labelKey]}
            </span>
            <div style={{flex:1,height:"18px",background:"var(--bg-elevated)",borderRadius:"4px",overflow:"hidden"}}>
              <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:"4px",transition:"width 0.5s ease"}} />
            </div>
            <span style={{fontSize:"0.75rem",color:"var(--text-primary)",fontWeight:"600",minWidth:"30px"}}>{d[valueKey]}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Chart helpers ───────────────────────────────────────────────────────────
// Categorical palette, validated for each theme's surface. Fixed order, never cycled.
const SERIES = {
  dark:  ["#338ced", "#e76624", "#00a888", "#d28e05"],
  light: ["#257de0", "#f47230", "#00b894", "#f2a600"],
};

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function niceTicks(min, max, count = 4) {
  const raw  = (max - min) / count || 1;
  const mag  = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
  const lo   = Math.floor(min / step) * step;
  const hi   = Math.ceil(max / step) * step;
  const out  = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(6));
  return out;
}

function Legend({ series }) {
  return (
    <div style={{display:"flex",flexWrap:"wrap",gap:"0.4rem 1.1rem",marginBottom:"0.5rem"}}>
      {series.map(s => (
        <span key={s.key} style={{display:"inline-flex",alignItems:"center",gap:"6px",fontSize:"0.78rem",color:"var(--text-muted)"}}>
          <span style={{width:"14px",height:"3px",borderRadius:"2px",background:s.color}} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

// ── Line chart (training curves) ────────────────────────────────────────────
// Drawn at real pixel size, so text and lines stay the same size on any screen.
function LineChart({ data, series, height = 240 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  if (!data?.length) return <p style={{color:"var(--text-faint)",fontSize:"0.82rem"}}>No data</p>;

  const pad  = { t: 8, r: 12, b: 26, l: 40 };
  const W    = Math.max(width - pad.l - pad.r, 10);
  const H    = height - pad.t - pad.b;
  const vals = series.flatMap(s => data.map(d => d[s.key])).filter(v => v != null);
  const yT   = niceTicks(Math.min(...vals), Math.max(...vals));
  const y0 = yT[0], y1 = yT[yT.length - 1];
  const minX = data[0].epoch, maxX = data[data.length - 1].epoch;
  const px = e => pad.l + ((e - minX) / (maxX - minX || 1)) * W;
  const py = v => pad.t + H - ((v - y0) / (y1 - y0 || 1)) * H;
  const xT = [...new Set([minX, ...data.map(d => d.epoch).filter(e => e % 10 === 0), maxX])];

  const path = key => {
    let d = "", pen = false;
    for (const r of data) {
      if (r[key] == null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${px(r.epoch).toFixed(1)},${py(r[key]).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const onMove = e => {
    const box = e.currentTarget.getBoundingClientRect();
    const ep  = minX + ((e.clientX - box.left - pad.l) / W) * (maxX - minX);
    setHover(data.reduce((a, b) => Math.abs(b.epoch - ep) < Math.abs(a.epoch - ep) ? b : a));
  };

  const tipLeft = hover && (px(hover.epoch) + 180 > width ? px(hover.epoch) - 172 : px(hover.epoch) + 12);

  return (
    <div>
      <Legend series={series} />
      <div ref={ref} style={{position:"relative",width:"100%"}}>
        {width > 0 && (
          <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} style={{display:"block"}}>
            {yT.map(v => (
              <g key={v}>
                <line x1={pad.l} x2={pad.l + W} y1={py(v)} y2={py(v)} stroke="var(--border)" strokeWidth="1" strokeDasharray="2,4" />
                <text x={pad.l - 8} y={py(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-faint)">{v}%</text>
              </g>
            ))}
            {xT.map(e => (
              <text key={e} x={px(e)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--text-faint)">{e}</text>
            ))}
            {series.map(s => (
              <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {hover && (
              <g>
                <line x1={px(hover.epoch)} x2={px(hover.epoch)} y1={pad.t} y2={pad.t + H} stroke="var(--text-faint)" strokeWidth="1" />
                {series.filter(s => hover[s.key] != null).map(s => (
                  <circle key={s.key} cx={px(hover.epoch)} cy={py(hover[s.key])} r="4" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />
                ))}
              </g>
            )}
            <rect x={pad.l} y={pad.t} width={W} height={H} fill="transparent" />
          </svg>
        )}
        {hover && (
          <div style={{
            position:"absolute", top:8, left:tipLeft, width:"160px", pointerEvents:"none",
            background:"var(--bg-elevated)", border:"1px solid var(--border)", borderRadius:"8px",
            padding:"6px 10px", fontSize:"0.75rem", color:"var(--text-primary)", boxShadow:"0 4px 14px #0004",
          }}>
            <div style={{color:"var(--text-faint)",marginBottom:"3px"}}>Epoch {hover.epoch}</div>
            {series.filter(s => hover[s.key] != null).map(s => (
              <div key={s.key} style={{display:"flex",alignItems:"center",gap:"6px"}}>
                <span style={{width:"8px",height:"8px",borderRadius:"2px",background:s.color}} />
                <span style={{flex:1,color:"var(--text-muted)"}}>{s.label}</span>
                <span style={{fontWeight:"600"}}>{hover[s.key].toFixed(1)}%</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <p style={{textAlign:"center",fontSize:"0.7rem",color:"var(--text-faint)",marginTop:"2px"}}>Epoch</p>
    </div>
  );
}

// ── Stat card ───────────────────────────────────────────────────────────────
function StatCard({ label, value, icon, color="#3b82f6", sub }) {
  return (
    <div style={{background:"var(--bg-surface)",border:"1px solid var(--border)",borderRadius:"12px",padding:"1rem 1.25rem",display:"flex",gap:"0.85rem",alignItems:"flex-start"}}>
      <div style={{width:"40px",height:"40px",borderRadius:"10px",background:color+"22",border:`1px solid ${color}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:"1.2rem",flexShrink:0}}>
        {icon}
      </div>
      <div>
        <p style={{fontSize:"0.72rem",color:"var(--text-faint)",letterSpacing:"0.05em",textTransform:"uppercase",marginBottom:"2px"}}>{label}</p>
        <p style={{fontSize:"1.5rem",fontWeight:"700",color:"var(--text-primary)",lineHeight:1}}>{value?.toLocaleString() ?? "—"}</p>
        {sub && <p style={{fontSize:"0.72rem",color:"var(--text-muted)",marginTop:"3px"}}>{sub}</p>}
      </div>
    </div>
  );
}

// ── Health indicator ────────────────────────────────────────────────────────
function HealthDot({ status }) {
  const ok    = status === "connected" || status === "loaded" || status === "healthy";
  const color = ok ? "var(--success)" : "var(--danger)";
  return (
    <span style={{display:"inline-flex",alignItems:"center",gap:"5px"}}>
      <span style={{width:"8px",height:"8px",borderRadius:"50%",background:color,display:"inline-block"}} />
      <span style={{fontSize:"0.8rem",color,fontWeight:"600",textTransform:"capitalize"}}>{status}</span>
    </span>
  );
}

// ── Metric badge ────────────────────────────────────────────────────────────
function MetricBadge({ label, value }) {
  return (
    <div style={{background:"var(--bg-elevated)",border:"1px solid var(--border)",borderRadius:"10px",padding:"0.7rem 0.9rem"}}>
      <p style={{fontSize:"0.68rem",color:"var(--text-faint)",letterSpacing:"0.05em",textTransform:"uppercase",marginBottom:"4px"}}>{label}</p>
      <p style={{fontSize:"1.3rem",fontWeight:"700",color:"var(--text-primary)"}}>{value.toFixed(1)}%</p>
    </div>
  );
}

// ── Main Dashboard ──────────────────────────────────────────────────────────
export default function AdminDashboard() {
  const { isAdmin, loading: authLoading } = useAuth();
  const [tab,       setTab]       = useState("Overview");
  const [stats,     setStats]     = useState(null);
  const [health,    setHealth]    = useState(null);
  const [users,     setUsers]     = useState(null);
  const [logs,      setLogs]      = useState(null);
  const [model,     setModel]     = useState(null);
  const [feedback,  setFeedback]  = useState(null);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState(null);
  const [userSearch, setUserSearch] = useState("");
  const [logFilter,  setLogFilter]  = useState("");
  const [switching,  setSwitching]  = useState(false);
  const [metricsVer, setMetricsVer] = useState(null);
  const { theme } = useTheme();
  const palette = SERIES[theme] || SERIES.dark;

  if (!authLoading && !isAdmin) return <Navigate to="/" replace />;

  const load = useCallback(async (t) => {
    setLoading(true); setError(null);
    try {
      switch(t) {
        case "Overview": {
          const [s, h] = await Promise.all([getAdminStats(), getAdminHealth()]);
          setStats(s); setHealth(h); break;
        }
        case "Model":    setModel(await getModelInfo()); break;
        case "Users":    setUsers(await getAdminUsers({ search: userSearch })); break;
        case "Logs":     setLogs(await getAdminLogs({ action: logFilter })); break;
        case "Feedback": setFeedback(await getAdminFeedback()); break;
      }
    } catch(e) {
      setError(e?.response?.data?.detail || "Failed to load data");
    } finally {
      setLoading(false); }
  }, [userSearch, logFilter]);

  useEffect(() => { load(tab); }, [tab]);

  const handleTabChange = (t) => { setTab(t); };

  const handleToggleUser = async (userId, current) => {
    await toggleUser(userId, !current);
    load("Users");
  };

  const handleDownloadModel = async (version) => {
    setSwitching(true);
    try {
      await downloadModel(version);
      await load("Model");
    } catch(e) {
      alert(e?.response?.data?.detail || "Failed to download model");
    } finally { setSwitching(false); }
  };

  const handleSwitchModel = async (version) => {
    setSwitching(true);
    try {
      await switchModel(version);
      await load("Model");
    } catch(e) {
      alert(e?.response?.data?.detail || "Failed to switch model");
    } finally { setSwitching(false); }
  };

  return (
    <>
      <style>{`
        .adm-wrap{max-width:1100px;margin:0 auto;padding:1rem;}
        .adm-tabs{display:flex;gap:0.3rem;margin-bottom:1.5rem;overflow-x:auto;padding-bottom:2px;}
        .adm-tab{padding:0.5rem 1rem;background:var(--bg-elevated);border:1px solid var(--border);border-radius:8px;cursor:pointer;font-size:0.82rem;color:var(--text-muted);transition:all 0.15s;white-space:nowrap;}
        .adm-tab:hover{border-color:var(--text-faint);color:var(--text-primary);}
        .adm-tab.on{background:var(--accent)22;border-color:var(--accent);color:var(--accent);font-weight:600;}
        .adm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0.85rem;margin-bottom:1.5rem;}
        .adm-card{background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;padding:1.25rem;}
        .adm-card h3{font-size:0.78rem;color:var(--text-faint);letter-spacing:0.05em;text-transform:uppercase;margin-bottom:1rem;}
        .adm-table{width:100%;border-collapse:collapse;}
        .adm-table th{padding:0.65rem 0.85rem;text-align:left;font-size:0.68rem;color:var(--text-faint);font-weight:700;letter-spacing:0.06em;text-transform:uppercase;border-bottom:1px solid var(--border);}
        .adm-table td{padding:0.65rem 0.85rem;font-size:0.8rem;color:var(--text-secondary);border-bottom:1px solid var(--border-subtle);}
        .adm-table tr:hover td{background:var(--bg-hover);}
        .adm-input{background:var(--bg-elevated);border:1px solid var(--border);border-radius:8px;padding:0.45rem 0.75rem;color:var(--text-primary);font-size:0.82rem;outline:none;transition:border-color 0.2s;}
        .adm-input:focus{border-color:var(--accent);}
        .toggle-btn{padding:3px 10px;border-radius:6px;font-size:0.72rem;font-weight:600;cursor:pointer;border:1px solid;transition:all 0.15s;}
        @media(max-width:600px){
          .adm-grid{grid-template-columns:1fr 1fr;}
          .adm-table thead{display:none;}
          .adm-table td{display:block;padding:0.4rem 0.6rem;}
        }
      `}</style>

      <div className="adm-wrap">
        <div style={{marginBottom:"1.25rem"}}>
          <h1 style={{fontSize:"1.4rem",fontWeight:"700",color:"var(--text-primary)"}}>Admin Dashboard</h1>
          <p style={{color:"var(--text-muted)",fontSize:"0.85rem",marginTop:"0.3rem"}}>System management and analytics</p>
        </div>

        {/* Tabs */}
        <div className="adm-tabs">
          {TABS.map(t => (
            <button key={t} className={`adm-tab ${tab===t?"on":""}`} onClick={() => handleTabChange(t)}>{t}</button>
          ))}
        </div>

        {error && <div style={{background:"var(--bg-elevated)",border:"1px solid var(--danger)",borderRadius:"8px",padding:"0.75rem",color:"var(--danger)",fontSize:"0.82rem",marginBottom:"1rem"}}>{error}</div>}
        {loading && <div style={{textAlign:"center",color:"var(--text-muted)",padding:"2rem",fontSize:"0.88rem"}}>Loading...</div>}

        {/* ── Overview tab ── */}
        {!loading && tab==="Overview" && stats && health && (
          <>
            {/* Stat cards */}
            <div className="adm-grid">
              <StatCard label="Total Users"      value={stats.overview.total_users}      icon="👥" color="#3b82f6" />
              <StatCard label="Total Sessions"   value={stats.overview.total_sessions}   icon="📁" color="#a855f7" />
              <StatCard label="Total Detections" value={stats.overview.total_detections} icon="🔍" color="#f59e0b" />
              <StatCard label="Damage Instances" value={stats.overview.total_instances}  icon="⚠️" color="#ef4444" />
            </div>

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0.85rem",marginBottom:"1rem"}}>

              {/* Damage distribution */}
              <div className="adm-card">
                <h3>Damage Distribution</h3>
                <BarChart
                  data={stats.damage_distribution}
                  labelKey="class_name" valueKey="count"
                  colorKey={null}
                />
              </div>

              {/* Severity distribution */}
              <div className="adm-card">
                <h3>Severity Distribution</h3>
                <BarChart
                  data={stats.severity_distribution.map(s => ({...s, color: SEV_COLORS[s.severity]||"#64748b"}))}
                  labelKey="severity" valueKey="count" colorKey="color"
                />
              </div>
            </div>

            {/* System health */}
            <div className="adm-card" style={{marginBottom:"1rem"}}>
              <h3>System Health</h3>
              <div style={{display:"flex",flexWrap:"wrap",gap:"1.5rem"}}>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>DATABASE</p>
                  <HealthDot status={health.database.status} />
                </div>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>MODEL</p>
                  <HealthDot status={health.model.status} />
                </div>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>UPTIME</p>
                  <span style={{fontSize:"0.8rem",color:"var(--text-primary)",fontWeight:"600"}}>{health.system.uptime}</span>
                </div>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>MEMORY</p>
                  <span style={{fontSize:"0.8rem",color:"var(--text-primary)",fontWeight:"600"}}>{health.system.memory_mb} MB</span>
                </div>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>CPU</p>
                  <span style={{fontSize:"0.8rem",color:"var(--text-primary)",fontWeight:"600"}}>{health.system.cpu_pct}%</span>
                </div>
                <div>
                  <p style={{fontSize:"0.72rem",color:"var(--text-faint)",marginBottom:"4px"}}>ACTIVE MODEL</p>
                  <span style={{fontSize:"0.8rem",color:"var(--accent)",fontWeight:"600"}}>{health.model.version}</span>
                </div>
              </div>
            </div>

            {/* Recent sessions */}
            <div className="adm-card">
              <h3>Recent Sessions</h3>
              <table className="adm-table">
                <thead><tr><th>Name</th><th>Instances</th><th>Severity</th><th>Date</th></tr></thead>
                <tbody>
                  {stats.recent_sessions.map(s => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>{s.total_instances}</td>
                      <td>
                        {s.overall_severity && (
                          <span style={{color:SEV_COLORS[s.overall_severity]||"#64748b",fontWeight:"600",fontSize:"0.75rem"}}>{s.overall_severity}</span>
                        )}
                      </td>
                      <td style={{color:"var(--text-faint)",fontSize:"0.75rem"}}>{new Date(s.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ── Model tab ── */}
        {!loading && tab==="Model" && model && (
          <>
            {/* Model switcher */}
            <div className="adm-card" style={{marginBottom:"1rem"}}>
              <h3>Model Management</h3>
              <p style={{color:"var(--text-faint)",fontSize:"0.8rem",marginBottom:"0.75rem"}}>
                All versions in the Hugging Face repo. Download a version, then activate it.
              </p>
              <div style={{display:"flex",flexDirection:"column",gap:"0.5rem",marginBottom:"0.75rem"}}>
                {model.versions.map(({ version: v, downloaded }) => {
                  const active = v === model.active_version;
                  const btn = {
                    padding:"5px 12px", borderRadius:"8px", fontSize:"0.78rem", fontWeight:"600",
                    border:"1px solid var(--accent)", background:"transparent", color:"var(--accent)",
                    cursor: switching ? "default" : "pointer", opacity: switching ? 0.5 : 1,
                  };
                  return (
                    <div key={v} style={{
                      display:"flex", alignItems:"center", justifyContent:"space-between", gap:"0.75rem",
                      padding:"8px 12px", borderRadius:"8px", border:"1px solid",
                      borderColor: active ? "var(--accent)" : "var(--border)",
                      background:  active ? "var(--accent)22" : "var(--bg-elevated)",
                    }}>
                      <span style={{fontSize:"0.85rem",fontWeight:"600",color: active ? "var(--accent)" : "var(--text-muted)"}}>
                        {v.replace("/best.pt","")}{active ? " ✓ Active" : ""}
                        {!downloaded && <span style={{fontWeight:"400",color:"var(--text-faint)"}}> · not downloaded</span>}
                      </span>
                      {!downloaded && <button style={btn} disabled={switching} onClick={() => handleDownloadModel(v)}>Download</button>}
                      {downloaded && !active && <button style={btn} disabled={switching} onClick={() => handleSwitchModel(v)}>Activate</button>}
                    </div>
                  );
                })}
              </div>
              {switching && <p style={{color:"var(--text-muted)",fontSize:"0.82rem"}}>Working... downloading or loading a model can take a few minutes.</p>}
            </div>

            {/* Model metrics */}
            {(() => {
              const vers     = Object.keys(model.metrics).sort().reverse();   // fixed order → fixed colours
              const colorOf  = v => palette[vers.indexOf(v) % palette.length];
              const name     = v => v.replace("/best.pt","");
              const segVers  = vers.filter(v => model.metrics[v].has_mask);
              const merged   = model.metrics[segVers[0]]?.curve.map((_, i) => {
                const row = { epoch: model.metrics[segVers[0]].curve[i].epoch };
                segVers.forEach(v => { row[v] = model.metrics[v].curve[i]?.mAP50_95_mask ?? null; });
                return row;
              }) || [];
              const sel = metricsVer && model.metrics[metricsVer] ? metricsVer
                        : (model.metrics[model.active_version] ? model.active_version : vers[0]);
              const m   = model.metrics[sel];
              const detailSeries = [
                {key:"mAP50_95_box",  label:"Box mAP50-95"},
                {key:"mAP50_95_mask", label:"Mask mAP50-95"},
                {key:"precision",     label:"Precision"},
                {key:"recall",        label:"Recall"},
              ].filter(s => m.curve.some(r => r[s.key] != null)).map((s, i) => ({ ...s, color: palette[i] }));

              return (
                <>
                  <div className="adm-card" style={{marginBottom:"1rem"}}>
                    <h3>Compare Models</h3>
                    <p style={{fontSize:"0.75rem",color:"var(--text-muted)",marginBottom:"1rem"}}>
                      Validation set during training (Ultralytics). Test-set COCO AP is on the{" "}
                      <a href="https://huggingface.co/abdullahg7/AUTOPS-yolo_models" target="_blank" rel="noreferrer" style={{color:"var(--accent)"}}>model card</a>.
                    </p>
                    <div style={{overflowX:"auto",marginBottom:"1.25rem"}}>
                      <table className="adm-table">
                        <thead><tr>
                          <th>Model</th><th>Best epoch</th><th>Box mAP50</th><th>Box mAP50-95</th>
                          <th>Mask mAP50</th><th>Mask mAP50-95</th><th>Precision</th><th>Recall</th>
                        </tr></thead>
                        <tbody>
                          {vers.map(v => {
                            const b = model.metrics[v].best;
                            const f = x => x == null ? "—" : `${x.toFixed(1)}%`;
                            return (
                              <tr key={v}>
                                <td style={{fontWeight:"600",color:"var(--text-primary)",whiteSpace:"nowrap"}}>
                                  <span style={{display:"inline-block",width:"10px",height:"10px",borderRadius:"2px",background:colorOf(v),marginRight:"8px"}} />
                                  {name(v)}{v === model.active_version ? " ✓" : ""}
                                </td>
                                <td>{model.metrics[v].best_epoch} / {model.metrics[v].epochs}</td>
                                <td>{f(b.mAP50_box)}</td><td>{f(b.mAP50_95_box)}</td>
                                <td>{f(b.mAP50_mask)}</td><td>{f(b.mAP50_95_mask)}</td>
                                <td>{f(b.precision)}</td><td>{f(b.recall)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <p style={{fontSize:"0.72rem",color:"var(--text-faint)",letterSpacing:"0.05em",textTransform:"uppercase",marginBottom:"0.5rem"}}>Mask mAP50-95 per epoch</p>
                    <LineChart data={merged} series={segVers.map(v => ({ key: v, label: name(v), color: colorOf(v) }))} />
                  </div>

                  <div className="adm-card" style={{marginBottom:"1rem"}}>
                    <h3>Training Details</h3>
                    <div style={{display:"flex",flexWrap:"wrap",gap:"0.4rem",margin:"0.25rem 0 1rem"}}>
                      {vers.map(v => (
                        <button key={v} onClick={() => setMetricsVer(v)} style={{
                          padding:"5px 12px", borderRadius:"8px", fontSize:"0.78rem", fontWeight:"600", cursor:"pointer",
                          border:"1px solid", borderColor: v === sel ? "var(--accent)" : "var(--border)",
                          background: v === sel ? "var(--accent)22" : "var(--bg-elevated)",
                          color: v === sel ? "var(--accent)" : "var(--text-muted)",
                        }}>{name(v)}</button>
                      ))}
                    </div>
                    <p style={{fontSize:"0.75rem",color:"var(--text-muted)",marginBottom:"0.75rem"}}>
                      {m.epochs} epochs · best epoch {m.best_epoch} (by {m.has_mask ? "mask" : "box"} mAP50-95){m.has_mask ? "" : " · detection only"}
                    </p>
                    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(130px,1fr))",gap:"0.6rem",marginBottom:"1.25rem"}}>
                      {[["Box mAP50","mAP50_box"],["Box mAP50-95","mAP50_95_box"],["Mask mAP50","mAP50_mask"],
                        ["Mask mAP50-95","mAP50_95_mask"],["Precision","precision"],["Recall","recall"]]
                        .filter(([, k]) => m.best[k] != null)
                        .map(([label, k]) => <MetricBadge key={k} label={label} value={m.best[k]} />)}
                    </div>
                    <LineChart data={m.curve} series={detailSeries} />
                  </div>
                </>
              );
            })()}
          </>
        )}

        {/* ── Users tab ── */}
        {!loading && tab==="Users" && users && (
          <div className="adm-card">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1rem",flexWrap:"wrap",gap:"0.5rem"}}>
              <h3 style={{margin:0}}>{users.total} Users</h3>
              <input className="adm-input" placeholder="Search users..." value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                onKeyDown={e => e.key==="Enter" && load("Users")} />
            </div>
            <div style={{overflowX:"auto"}}>
              <table className="adm-table">
                <thead><tr><th>Username</th><th>Email</th><th>Role</th><th>Sessions</th><th>Last Login</th><th>Status</th></tr></thead>
                <tbody>
                  {users.users.map(u => (
                    <tr key={u.id}>
                      <td style={{fontWeight:"500",color:"var(--text-primary)"}}>{u.username}</td>
                      <td>{u.email}</td>
                      <td>
                        {u.role === "admin"
                          ? <span style={{color:"var(--accent)",fontWeight:"700",fontSize:"0.72rem"}}>ADMIN</span>
                          : <span style={{color:"var(--text-faint)",fontSize:"0.75rem"}}>user</span>
                        }
                      </td>
                      <td>{u.sessions}</td>
                      <td style={{color:"var(--text-faint)",fontSize:"0.75rem"}}>{u.last_login ? new Date(u.last_login).toLocaleDateString() : "Never"}</td>
                      <td>
                        {u.role !== "admin" && (
                          <button className="toggle-btn"
                            onClick={() => handleToggleUser(u.id, u.is_active)}
                            style={{
                              background: u.is_active ? "#22c55e18" : "#ef444418",
                              color:      u.is_active ? "#22c55e"   : "#ef4444",
                              borderColor:u.is_active ? "#22c55e44" : "#ef444444",
                            }}>
                            {u.is_active ? "Active" : "Disabled"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Logs tab ── */}
        {!loading && tab==="Logs" && logs && (
          <div className="adm-card">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1rem",flexWrap:"wrap",gap:"0.5rem"}}>
              <h3 style={{margin:0}}>{logs.total} Log Entries</h3>
              <div style={{display:"flex",gap:"0.5rem"}}>
                <select className="adm-input" value={logFilter} onChange={e => { setLogFilter(e.target.value); load("Logs"); }}>
                  <option value="">All actions</option>
                  {["login","register","logout","detect","list_sessions","delete_session","update_session","admin_view","admin_action","feedback","token_refresh"].map(a => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{overflowX:"auto"}}>
              <table className="adm-table">
                <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Method</th><th>Path</th><th>Status</th><th>IP</th></tr></thead>
                <tbody>
                  {logs.logs.map(l => (
                    <tr key={l.id}>
                      <td style={{color:"var(--text-faint)",fontSize:"0.72rem",whiteSpace:"nowrap"}}>{new Date(l.created_at).toLocaleString()}</td>
                      <td style={{color:"var(--text-primary)",fontWeight:"500"}}>{l.username}</td>
                      <td>
                        <span style={{
                          background:"var(--bg-elevated)",border:"1px solid var(--border)",
                          borderRadius:"5px",padding:"1px 6px",fontSize:"0.72rem",color:"var(--text-secondary)",
                        }}>{l.action}</span>
                      </td>
                      <td style={{fontSize:"0.72rem",color: l.method==="DELETE"?"var(--danger)":l.method==="POST"?"var(--accent)":"var(--text-muted)",fontWeight:"600"}}>{l.method}</td>
                      <td style={{color:"var(--text-faint)",fontSize:"0.72rem",maxWidth:"160px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{l.path}</td>
                      <td>
                        <span style={{
                          color: l.status < 300 ? "var(--success)" : l.status < 500 ? "var(--warning)" : "var(--danger)",
                          fontWeight:"600",fontSize:"0.75rem",
                        }}>{l.status}</span>
                      </td>
                      <td style={{color:"var(--text-faint)",fontSize:"0.72rem"}}>{l.ip_address}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Feedback tab ── */}
        {!loading && tab==="Feedback" && feedback && (
          <div className="adm-card">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1rem"}}>
              <h3 style={{margin:0}}>{feedback.total} Feedback Entries</h3>
              {feedback.avg_rating && (
                <div style={{display:"flex",alignItems:"center",gap:"0.4rem"}}>
                  <span style={{fontSize:"1.2rem"}}>{"★".repeat(Math.round(feedback.avg_rating))}</span>
                  <span style={{fontSize:"0.82rem",color:"var(--text-muted)"}}>avg {feedback.avg_rating.toFixed(1)}/5</span>
                </div>
              )}
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:"0.6rem"}}>
              {feedback.feedbacks.map(f => (
                <div key={f.id} style={{background:"var(--bg-elevated)",borderRadius:"10px",padding:"0.85rem",border:"1px solid var(--border)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"0.4rem"}}>
                    <span style={{fontWeight:"600",color:"var(--text-primary)",fontSize:"0.85rem"}}>{f.username}</span>
                    <div style={{display:"flex",alignItems:"center",gap:"0.5rem"}}>
                      {f.rating && <span style={{color:"#eab308",fontSize:"0.8rem"}}>{"★".repeat(Math.round(f.rating))} {f.rating}/5</span>}
                      <span style={{color:"var(--text-faint)",fontSize:"0.72rem"}}>{new Date(f.created_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <p style={{color:"var(--text-secondary)",fontSize:"0.83rem",lineHeight:"1.5"}}>{f.message}</p>
                </div>
              ))}
              {feedback.feedbacks.length === 0 && (
                <p style={{color:"var(--text-faint)",fontSize:"0.85rem",textAlign:"center",padding:"1rem"}}>No feedback yet.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}