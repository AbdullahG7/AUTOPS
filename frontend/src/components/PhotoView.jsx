import { useEffect, useRef, useState } from "react";
import PhotoDrawing, { DrawingLegend } from "./PhotoDrawing";
import { getErrorPhoto } from "../services/api";
import { CLASS_LABELS } from "../damageClasses";
import { REASONS } from "../errorReasons";
import { errorText } from "../labFormat";

const same = (a, b) => b && a.class_name === b.class_name && a.bbox.join() === b.bbox.join();

// The full photo of one tile, with every label and every box the run shows. The error of the tile has thick lines.
export default function PhotoView({ runId, tile, onClose }) {
  const dialog = useRef(null);
  const [photo,      setPhoto]      = useState(null);
  const [error,      setError]      = useState("");
  const [showLabels, setShowLabels] = useState(true);
  const [showBoxes,  setShowBoxes]  = useState(true);

  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    getErrorPhoto(runId, tile.image_id).then(setPhoto).catch((e) => setError(errorText(e)));
  }, [runId, tile.image_id]);

  const labels = photo?.labels.map((item) => ({ ...item, verdict: item.right ? "found" : "missed" }));
  const boxes  = photo?.boxes.map((item) => ({ ...item, verdict: item.right ? "correct" : "false positive" }));
  // A box under the threshold, or rejected by the specialist, is not part of the run's boxes. Here it explains the tile.
  if (boxes && tile.box && !boxes.some((item) => same(item, tile.box))) {
    boxes.push({ ...tile.box, verdict: `not shown (${REASONS[tile.reason].toLowerCase()})` });
  }

  return (
    <dialog ref={dialog} className="photo-view" aria-label={tile.file_name} onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="photo-view-body">
        <div className="photo-view-head">
          <h2>{tile.file_name}</h2>
          <button className="lab-button" onClick={() => dialog.current.close()}>Close</button>
        </div>
        {error && <p role="alert" className="lab-error">{error}</p>}
        {!photo && !error && <p className="lab-note">Loading the photo…</p>}
        {photo && (
          <>
            <DrawingLegend />
            <PhotoDrawing picture={photo.picture} area={[0, 0, photo.width, photo.height]}
              labels={showLabels ? labels : []} boxes={showBoxes ? boxes : []}
              isBold={(item) => same(item, tile.label) || same(item, tile.box)} />
            <div className="lab-filters">
              <label className="check"><input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />Labels</label>
              <label className="check"><input type="checkbox" checked={showBoxes} onChange={(e) => setShowBoxes(e.target.checked)} />Boxes of the model</label>
            </div>
            <div className="photo-view-lists">
              <ItemList title="Labels" items={labels} />
              <ItemList title="Boxes of the model" items={boxes} />
            </div>
            <p className="lab-note">The boxes are the ones at the thresholds of this run. The error you clicked has thick lines.</p>
          </>
        )}
      </div>
    </dialog>
  );
}

function ItemList({ title, items }) {
  return (
    <div>
      <h3>{title}</h3>
      {items.length === 0 && <p className="lab-note">None</p>}
      <ul>
        {items.map((item, i) => (
          <li key={i}>{CLASS_LABELS[item.class_name]}{item.score !== null && ` ${item.score.toFixed(3)}`}: {item.right ? item.verdict : <strong>{item.verdict}</strong>}</li>
        ))}
      </ul>
    </div>
  );
}
