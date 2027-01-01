import PhotoDrawing from "./PhotoDrawing";
import { CLASS_LABELS } from "../damageClasses";
import { REASONS } from "../errorReasons";

export default function ErrorTile({ tile, onOpen }) {
  const { label, box } = tile;
  return (
    <button className="error-tile" onClick={onOpen}>
      <PhotoDrawing picture={tile.picture} area={tile.crop} labels={label ? [label] : []} boxes={box ? [box] : []} />
      <strong>{REASONS[tile.reason]}</strong>
      <span>{label ? `Label: ${CLASS_LABELS[label.class_name]}` : "No label"}</span>
      <span>{box ? `Model: ${CLASS_LABELS[box.class_name]} ${box.score.toFixed(3)}` : "Model: no box"}</span>
      <span className="error-file">{tile.file_name}</span>
    </button>
  );
}
