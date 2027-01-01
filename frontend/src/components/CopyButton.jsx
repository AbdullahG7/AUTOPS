import { useState } from "react";

export default function CopyButton({ label, text }) {
  const [result, setResult] = useState("");

  const copy = () => navigator.clipboard.writeText(text)
    .then(() => setResult("Copied"))
    .catch((e) => setResult(`Not copied: ${e.message}`))
    .finally(() => setTimeout(() => setResult(""), 2500));

  return (
    <>
      <button type="button" className="lab-small-button" onClick={copy}>{label}</button>
      <span className="lab-note" role="status">{result}</span>
    </>
  );
}
