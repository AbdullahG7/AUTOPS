import { createContext, useContext, useState, useEffect } from "react";
import { supabase } from "../services/supabase";
import { getMe } from "../services/api";

const AuthContext = createContext(null);

// Every function throws the Supabase error, so pages can show its message.
async function run(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

const login = (email, password) =>
  run(supabase.auth.signInWithPassword({ email, password }));

const loginWithGoogle = () =>
  run(supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } }));

// Supabase sends a confirmation email. The user is logged in after opening its link.
const register = (email, username, password) =>
  run(supabase.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: window.location.origin } }));

const sendPasswordReset = (email) =>
  run(supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` }));

const setPassword = (password) =>
  run(supabase.auth.updateUser({ password }));

const logout = () =>
  run(supabase.auth.signOut({ scope: "local" }));

export function AuthProvider({ children }) {
  const [userId,       setUserId]       = useState(undefined);  // undefined: not known yet, null: logged out
  const [profile,      setProfile]      = useState(null);
  const [profileError, setProfileError] = useState(null);
  const [linkError,    setLinkError]    = useState(null);       // e.g. an expired link from an email

  // Follow the Supabase login. No Supabase calls inside this callback: they would wait for each other.
  useEffect(() => {
    supabase.auth.initialize().then(({ error }) => { if (error) setLinkError(error.message); });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  // Load username and role from the backend
  useEffect(() => {
    if (!userId) return;
    getMe()
      .then((data) => { setProfile(data); setProfileError(null); })
      .catch((err) => setProfileError(err.response?.data?.detail || "Could not load your profile. Is the backend running?"));
  }, [userId]);

  const user    = userId && profile?.id === userId ? profile : null;
  const loading = userId === undefined || (userId !== null && !user && !profileError);
  const isAdmin = user?.role === "admin";

  return (
    <AuthContext.Provider value={{
      user, loading, isAdmin, linkError,
      profileError: userId ? profileError : null,
      login, loginWithGoogle, register, sendPasswordReset, setPassword, logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};
