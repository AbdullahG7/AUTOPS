import { useState } from "react";
import { browseFolder } from "../services/api";
import { errorText } from "../labFormat";

// Pick a folder (kind "folder") or a labels file (kind "labels") under the folder the backend may browse.
// start: the folder the picker opens in (null: the top folder).
export default function PathPicker({ kind, label, value, start, onChange }) {
  const [listing, setListing] = useState(null);   // the folder shown while the picker is open
  const [error,   setError]   = useState("");

  const open = async (path) => {
    setError("");
    try {
      setListing(await browseFolder(path));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const choose = (path) => {
    onChange(path);
    setListing(null);
  };

  return (
    <div className="wide path-picker">
      <span className="path-picker-label">{label}</span>
      <div className="path-picker-row">
        <input className="lab-input" readOnly required value={value} placeholder="Nothing chosen yet" aria-label={label} />
        <button type="button" className="lab-button quiet" onClick={() => listing ? setListing(null) : open(start)}>
          {listing ? "Close" : "Browse…"}
        </button>
      </div>
      {error && <p role="alert" className="lab-error">{error}</p>}
      {listing && (
        <div className="path-picker-list">
          <p className="lab-note">{listing.path}</p>
          <ul>
            {listing.parent && <li><button type="button" onClick={() => open(listing.parent)}>⬑ Up</button></li>}
            {listing.folders.map(({ name, path }) => <li key={path}><button type="button" onClick={() => open(path)}>📁 {name}</button></li>)}
            {kind === "labels" && listing.label_files.map(({ name, path }) => (
              <li key={path}><button type="button" className="path-picker-file" onClick={() => choose(path)}>📄 {name}</button></li>
            ))}
          </ul>
          {kind === "labels" && listing.label_files.length === 0 && <p className="lab-note">No .json or .yaml file in this folder.</p>}
          {kind === "folder" && (
            <button type="button" className="lab-button" disabled={listing.photo_count === 0} onClick={() => choose(listing.path)}>
              Choose this folder ({listing.photo_count} photos)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
