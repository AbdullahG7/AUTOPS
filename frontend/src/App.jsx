import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider }   from "./context/AuthContext";
import ProtectedRoute     from "./components/ProtectedRoute";
import Navbar             from "./components/Navbar";
import FeedbackButton     from "./components/FeedbackButton";
import Home               from "./pages/Home";
import History            from "./pages/History";
import LoginPage          from "./pages/LoginPage";
import AdminDashboard     from "./pages/AdminDashboard";
import Playground         from "./pages/Playground";
import ResetPassword      from "./pages/ResetPassword";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          {/* Public */}
          <Route path="/login" element={<LoginPage />} />

          {/* Protected — all authenticated users */}
          <Route path="/reset-password" element={<ProtectedRoute><ResetPassword /></ProtectedRoute>} />
          <Route path="/" element={
            <ProtectedRoute>
              <Navbar />
              <Home />
              <FeedbackButton />
            </ProtectedRoute>
          } />
          <Route path="/history" element={
            <ProtectedRoute>
              <Navbar />
              <History />
              <FeedbackButton />
            </ProtectedRoute>
          } />

          {/* Admin only — no feedback button for admin */}
          <Route path="/admin" element={
            <ProtectedRoute adminOnly>
              <Navbar />
              <AdminDashboard />
            </ProtectedRoute>
          } />

          <Route path="/playground" element={
            <ProtectedRoute adminOnly>
              <Navbar />
              <Playground />
            </ProtectedRoute>
          } />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}