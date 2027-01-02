import { useState } from "react";
import { useDropzone } from "react-dropzone";
import ModelPanel from "../components/ModelPanel";
import { runPlayground } from "../services/api";

export default function Playground() {
  const [photo,   setPhoto]   = useState(null);   // photo name and URL + the backend's answer for it
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  const run = async (file) => {
    setLoading(true);
    setError("");
    try {
      const result = await runPlayground(file);
      if (photo) URL.revokeObjectURL(photo.url);
      setPhoto({ ...result, name: file.name, url: URL.createObjectURL(file) });
    } catch (e) {
      setError(e.response?.data?.detail || e.message);
    } finally {
      setLoading(false);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept:         { "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"] },
    multiple:       false,
    disabled:       loading,
    onDropAccepted: ([file]) => run(file),
    onDropRejected: () => setError("Choose one JPG or PNG photo."),
  });

  return (
    <>
      <style>{`
        .pg-page { max-width: 1500px; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
        .pg-drop {
          border: 2px dashed var(--border); border-radius: 12px; padding: 1.1rem;
          text-align: center; cursor: pointer; background: var(--bg-surface);
          color: var(--text-secondary); font-size: 0.88rem; margin: 1rem 0;
        }
        .pg-drop:hover, .pg-drop:focus-visible, .pg-drop.active { border-color: var(--accent); outline: none; }
        .pg-drop.busy { cursor: wait; }
        .pg-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1rem; align-items: start; }
        .pg-grid.busy { opacity: 0.45; }
        .pg-panel { background: var(--bg-surface); border: 1px solid var(--border); border-radius: 12px; padding: 0.9rem; min-width: 0; }
        .pg-row { display: flex; align-items: center; gap: 0.5rem; padding: 0.3rem 0; font-size: 0.82rem; border-top: 1px solid var(--border); }
        .pg-slider { flex: 1; min-width: 0; height: 4px; border-radius: 2px; background: var(--text-faint); appearance: none; cursor: pointer; }
        .pg-slider::-webkit-slider-thumb { appearance: none; width: 15px; height: 15px; border-radius: 50%; background: currentColor; }
        .pg-slider::-moz-range-thumb { border: none; width: 15px; height: 15px; border-radius: 50%; background: currentColor; }
        .pg-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
        .pg-number { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 2.4em; text-align: right; }
        .pg-heading { font-size: 0.82rem; font-weight: 700; margin: 1rem 0 0.4rem; }
        .pg-note { font-size: 0.82rem; color: var(--text-secondary); }
        .pg-note a { color: var(--accent); }
        .pg-reset { background: none; border: none; color: var(--accent); font-size: 0.78rem; cursor: pointer; }
      `}</style>

      <main className="pg-page">
        <h1 style={{ fontSize: "1.3rem", fontWeight: "700" }}>Playground</h1>
        <p style={{ fontSize: "0.88rem", color: "var(--text-secondary)", marginTop: "0.3rem" }}>
          Run one photo through three models, each with its app settings from a lab run. The sliders filter the stored boxes, so no model runs again. Nothing is saved.
        </p>

        <div {...getRootProps({ className: `pg-drop ${isDragActive ? "active" : ""} ${loading ? "busy" : ""}` })}>
          <input {...getInputProps()} />
          {loading ? "Running three models…" : photo ? `${photo.name}. Drop or click to try another photo.` : "Drop a photo here, or click to choose one."}
        </div>

        {error && <p role="alert" style={{ color: "var(--danger)", fontSize: "0.88rem", marginBottom: "1rem" }}>{error}</p>}

        {photo && (
          <div className={`pg-grid ${loading ? "busy" : ""}`}>
            {/* A panel starts again when the app settings of its model come from another run */}
            {photo.models.map((model) => <ModelPanel key={`${model.version} ${model.source_run_id}`} model={model} photo={photo} />)}
          </div>
        )}
      </main>
    </>
  );
}
