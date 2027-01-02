import { useState } from "react";
import { downloadBlob } from "../figure";

// Makes a report (make: an async function that gives the zip) and downloads it as file.
// waiting: why the report can't be made yet, or null.
export default function ReportButton({ make, file, waiting }) {
  const [making, setMaking] = useState(false);
  const [error,  setError]  = useState("");

  const click = () => {
    setMaking(true);
    setError("");
    make()
      .then((zip) => downloadBlob(zip, file))
      .catch((e) => setError(e.message))
      .finally(() => setMaking(false));
  };
  return (
    <div className="export-row">
      <button type="button" className="lab-button" disabled={Boolean(waiting) || making} onClick={click}>{making ? "Making the report…" : "Generate report"}</button>
      {waiting && <span className="lab-note">{waiting}</span>}
      {error && <span role="alert" className="lab-error">{error}</span>}
    </div>
  );
}
