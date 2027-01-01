import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function LoginPage() {
  const { user, login, register, sendPasswordReset, loading, profileError, linkError } = useAuth();

  const [mode,     setMode]     = useState("login");   // "login" | "register" | "reset"
  const [form,     setForm]     = useState({ email: "", username: "", password: "" });
  const [error,    setError]    = useState(null);
  const [notice,   setNotice]   = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Already logged in — redirect
  if (!loading && (user || profileError)) return <Navigate to="/" replace />;

  const set = (field) => (e) => setForm(f => ({ ...f, [field]: e.target.value }));

  const switchMode = (next) => { setMode(next); setError(null); setNotice(null); };

  const handleSubmit = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(form.email, form.password);
      } else if (mode === "reset") {
        await sendPasswordReset(form.email);
        setNotice("If this email has an account, a reset link is on its way.");
      } else {
        if (!form.email || !form.username || !form.password) {
          setError("All fields are required"); return;
        }
        if (form.password.length < 8) {
          setError("Password must be at least 8 characters"); return;
        }
        await register(form.email, form.username, form.password);
        setNotice("Check your email and open the link to confirm your account.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <style>{`
        .auth-wrap {
          min-height: 100vh; background: var(--bg-base);
          display: flex; align-items: center; justify-content: center;
          padding: 1rem;
        }
        .auth-card {
          background: var(--bg-surface); border: 1px solid var(--border);
          border-radius: 16px; padding: 2rem; width: 100%; max-width: 400px;
          box-shadow: var(--shadow);
        }
        .auth-input {
          width: 100%; background: var(--bg-elevated);
          border: 1px solid var(--border); border-radius: 8px;
          padding: 0.65rem 0.85rem; color: var(--text-primary);
          font-size: 0.9rem; outline: none; transition: border-color 0.2s;
          box-sizing: border-box;
        }
        .auth-input:focus { border-color: var(--accent); }
        .auth-input::placeholder { color: var(--text-faint); }
        .auth-btn {
          width: 100%; background: linear-gradient(135deg, var(--accent), #0ea5e9);
          color: white; border: none; border-radius: 8px;
          padding: 0.75rem; font-size: 0.92rem; font-weight: 600;
          cursor: pointer; transition: opacity 0.2s;
        }
        .auth-btn:hover:not(:disabled) { opacity: 0.9; }
        .auth-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .auth-tab {
          flex: 1; padding: 0.6rem; background: none; border: none;
          cursor: pointer; font-size: 0.88rem; color: var(--text-muted);
          border-bottom: 2px solid transparent; transition: all 0.15s;
        }
        .auth-tab.on { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
        .field-label {
          font-size: 0.75rem; color: var(--text-muted);
          margin-bottom: 5px; display: block;
        }
      `}</style>

      <div className="auth-wrap">
        <div className="auth-card">

          {/* Logo */}
          <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
            <img src="/favicon.png" alt="AUTOPS" style={{ width: "48px", height: "48px", objectFit: "contain", filter: "invert(1) brightness(2)", marginBottom: "0.75rem" }} />
            <h1 style={{ fontSize: "1.4rem", fontWeight: "700", color: "var(--text-primary)" }}>
              AUT<span style={{ color: "var(--accent)" }}>O_O</span>PS
            </h1>
            <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", marginTop: "0.25rem" }}>
              Car Damage Detection
            </p>
          </div>

          {/* Tabs */}
          <div style={{ display: "flex", borderBottom: "1px solid var(--border)", marginBottom: "1.5rem" }}>
            <button className={`auth-tab ${mode==="login"?"on":""}`}   onClick={() => switchMode("login")}>Sign In</button>
            <button className={`auth-tab ${mode==="register"?"on":""}`} onClick={() => switchMode("register")}>Register</button>
          </div>

          {/* Fields */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>

            <div>
              <label className="field-label">Email</label>
              <input className="auth-input" type="email" placeholder="you@example.com"
                value={form.email} onChange={set("email")}
                onKeyDown={(e) => e.key === "Enter" && handleSubmit()} />
            </div>

            {mode === "register" && (
              <div>
                <label className="field-label">Username</label>
                <input className="auth-input" type="text" placeholder="your_username"
                  value={form.username} onChange={set("username")}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit()} />
              </div>
            )}

            {mode !== "reset" && (
              <div>
                <label className="field-label">Password</label>
                <input className="auth-input" type="password"
                  placeholder={mode === "register" ? "Min. 8 characters" : "Password"}
                  value={form.password} onChange={set("password")}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit()} />
              </div>
            )}

            {/* Error */}
            {(error || linkError) && (
              <div style={{ background: "var(--bg-elevated)", border: "1px solid var(--danger)", borderRadius: "8px", padding: "0.65rem 0.85rem", color: "var(--danger)", fontSize: "0.82rem" }}>
                {error || linkError}
              </div>
            )}
            {notice && (
              <div style={{ background: "var(--bg-elevated)", border: "1px solid var(--success)", borderRadius: "8px", padding: "0.65rem 0.85rem", color: "var(--success)", fontSize: "0.82rem" }}>
                {notice}
              </div>
            )}

            <button className="auth-btn" onClick={handleSubmit} disabled={submitting}>
              {submitting ? "..." : { login: "Sign In", register: "Create Account", reset: "Send Reset Link" }[mode]}
            </button>

            {mode === "login" && (
              <button onClick={() => switchMode("reset")}
                style={{ background: "none", border: "none", color: "var(--text-muted)", fontSize: "0.78rem", cursor: "pointer" }}>
                Forgot your password?
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}