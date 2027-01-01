import { useState } from "react";
import CopyButton from "./CopyButton";

// save: makes the PNG file. caption: a plain text for under the figure.
export default function FigureButtons({ save, caption }) {
  const [error, setError] = useState("");
  const click = () => { setError(""); save().catch((e) => setError(e.message)); };
  return (
    <div className="export-row">
      <button type="button" className="lab-small-button" onClick={click}>Save PNG</button>
      <CopyButton label="Copy caption" text={caption} />
      {error && <span role="alert" className="lab-error">{error}</span>}
    </div>
  );
}
