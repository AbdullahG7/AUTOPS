import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

/** Opened from the link in the password reset email. That link already logs the user in. */
export default function ResetPassword() {
  const { user, setPassword } = useAuth();
  const navigate = useNavigate();
  const [password,   setPasswordText] = useState("");
  const [error,      setError]        = useState(null);
  const [submitting, setSubmitting]   = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await setPassword(password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-base)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" }}>
      <form onSubmit={handleSubmit} style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: "16px", padding: "2rem", width: "100%", maxWidth: "400px", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <h1 style={{ fontSize: "1.2rem", fontWeight: "700", color: "var(--text-primary)" }}>Set a new password</h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>For the account {user.username}</p>
        <input type="password" required minLength={8} autoFocus autoComplete="new-password" placeholder="Min. 8 characters"
          value={password} onChange={(e) => setPasswordText(e.target.value)}
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: "8px", padding: "0.65rem 0.85rem", color: "var(--text-primary)", fontSize: "0.9rem" }} />
        {error && <p style={{ color: "var(--danger)", fontSize: "0.82rem" }}>{error}</p>}
        <button type="submit" disabled={submitting}
          style={{ background: "var(--accent)", color: "white", border: "none", borderRadius: "8px", padding: "0.75rem", fontSize: "0.92rem", fontWeight: "600", cursor: "pointer", opacity: submitting ? 0.5 : 1 }}>
          Save password
        </button>
      </form>
    </div>
  );
}
