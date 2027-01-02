import axios from "axios";
import { supabase } from "./supabase";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

const api = axios.create({ baseURL: BASE_URL });

// ── Send the Supabase access token with every request ──────────────────────
api.interceptors.request.use(async (config) => {
  const { data, error } = await supabase.auth.getSession();   // refreshes an expired token
  if (error) throw error;
  if (data.session) config.headers.Authorization = `Bearer ${data.session.access_token}`;
  return config;
});

// ── The backend refused the login: log out, and the router shows the login page ──
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    if (error.response?.status === 401) await supabase.auth.signOut({ scope: "local" });
    throw error;
  }
);


// ── Auth ───────────────────────────────────────────────────────────────────

export async function getMe() {
  const { data } = await api.get("/api/auth/me");
  return data;
}

export async function submitFeedback(message, rating) {
  const { data } = await api.post("/api/auth/feedback", { message, rating });
  return data;
}


// ── Detection ──────────────────────────────────────────────────────────────

export async function detectDamage(files, sessionName) {
  const formData = new FormData();
  files.forEach((file) => formData.append("files", file));
  const { data } = await api.post(
    `/api/detect/?session_name=${encodeURIComponent(sessionName)}`,
    formData,
    { headers: { "Content-Type": "multipart/form-data" } }
  );
  return data;
}


// ── Playground (admin) ─────────────────────────────────────────────────────

export async function runPlayground(file) {
  const formData = new FormData();
  formData.append("file", file);
  const { data } = await api.post("/api/playground", formData, { headers: { "Content-Type": "multipart/form-data" } });
  return data;
}


// ── Lab (admin) ────────────────────────────────────────────────────────────

export async function getTestSets() {
  const { data } = await api.get("/api/lab/test-sets");
  return data;
}

export async function registerTestSet(testSet) {
  const { data } = await api.post("/api/lab/test-sets", testSet);
  return data;
}

export async function browseFolder(path) {
  const { data } = await api.get("/api/lab/browse", { params: path ? { path } : {} });
  return data;
}

export async function updateTestSet(testSetId, changes) {
  const { data } = await api.patch(`/api/lab/test-sets/${testSetId}`, changes);
  return data;
}

export async function deleteTestSet(testSetId) {
  await api.delete(`/api/lab/test-sets/${testSetId}`);
}

export async function getLabOptions() {
  const { data } = await api.get("/api/lab/options");
  return data;
}

export async function getRuns() {
  const { data } = await api.get("/api/lab/runs");
  return data;
}

export async function startRun(run) {
  const { data } = await api.post("/api/lab/runs", run);
  return data;
}

export async function deleteRun(runId) {
  await api.delete(`/api/lab/runs/${runId}`);
}

export async function getRun(runId) {
  const { data } = await api.get(`/api/lab/runs/${runId}`);
  return data;
}

export async function getAppSettings() {
  const { data } = await api.get("/api/lab/app-settings");
  return data;
}

export async function useInApp(runId) {
  const { data } = await api.put(`/api/lab/app-settings/from-run/${runId}`);
  return data;
}

export async function getOverlap(runId, share) {
  const { data } = await api.get(`/api/lab/runs/${runId}/overlap`, { params: { share } });
  return data;
}

export async function getErrors(runId, query) {
  const { data } = await api.get(`/api/lab/runs/${runId}/errors?${query}`);
  return data;
}

export async function getErrorPhoto(runId, imageId, rule, share) {
  const { data } = await api.get(`/api/lab/runs/${runId}/photos/${imageId}`, { params: { rule, share } });
  return data;
}

export async function getModels() {
  const { data } = await api.get("/api/lab/models");
  return data;
}

export async function getModel(name) {
  const { data } = await api.get(`/api/lab/models/${name}`);
  return data;
}

export async function saveModelNotes(name, notes) {
  const { data } = await api.put(`/api/lab/models/${name}/notes`, { notes });
  return data;
}

export async function compareRuns(runIds, className, maxFp) {
  const params = new URLSearchParams({ class_name: className, max_fp: maxFp });
  runIds.forEach((id) => params.append("run_ids", id));
  const { data } = await api.get(`/api/lab/compare?${params}`);
  return data;
}


// ── Sessions ───────────────────────────────────────────────────────────────

export async function getSessions({ skip=0, limit=20, search="", severity="", sort="date_desc" } = {}) {
  const params = new URLSearchParams({ skip, limit, sort });
  if (search)   params.append("search",   search);
  if (severity) params.append("severity", severity);
  const { data } = await api.get(`/api/sessions/?${params}`);
  return data;
}

export async function getSession(sessionId) {
  const { data } = await api.get(`/api/sessions/${sessionId}`);
  return data;
}

export async function renameSession(sessionId, name) {
  const { data } = await api.patch(`/api/sessions/${sessionId}/rename`, { name });
  return data;
}

export async function deleteSession(sessionId) {
  const { data } = await api.delete(`/api/sessions/${sessionId}`);
  return data;
}

export async function deleteSessionImages(sessionId, detectionIds) {
  const { data } = await api.delete(`/api/sessions/${sessionId}/images`, {
    data: { detection_ids: detectionIds },
  });
  return data;
}

export async function updateDetectionImage(sessionId, detectionId, imageData) {
  const { data } = await api.patch(
    `/api/sessions/${sessionId}/images/${detectionId}`,
    { image_data: imageData }
  );
  return data;
}

export async function reDetectImage(sessionId, detectionId) {
  const { data } = await api.post(`/api/sessions/${sessionId}/images/${detectionId}/redetect`);
  return data;
}

export async function copyDetectionImage(sessionId, detectionId, imageData, copyName) {
  const { data } = await api.post(
    `/api/sessions/${sessionId}/images/${detectionId}/copy`,
    { image_data: imageData, copy_name: copyName }
  );
  return data;
}

export async function getHistory(skip = 0, limit = 20) {
  return getSessions({ skip, limit });
}


// ── Admin ──────────────────────────────────────────────────────────────────

export async function getAdminStats() {
  const { data } = await api.get("/api/admin/stats");
  return data;
}

export async function getAdminHealth() {
  const { data } = await api.get("/api/admin/health");
  return data;
}

export async function getAdminUsers({ skip=0, limit=20, search="" } = {}) {
  const params = new URLSearchParams({ skip, limit });
  if (search) params.append("search", search);
  const { data } = await api.get(`/api/admin/users?${params}`);
  return data;
}

export async function getAdminLogs({ skip=0, limit=50, action="", userId=null, status=null } = {}) {
  const params = new URLSearchParams({ skip, limit });
  if (action) params.append("action", action);
  if (userId) params.append("user_id", userId);
  if (status) params.append("status", status);
  const { data } = await api.get(`/api/admin/logs?${params}`);
  return data;
}

export async function getModelInfo() {
  const { data } = await api.get("/api/admin/model");
  return data;
}

export async function downloadModel(version) {
  const { data } = await api.post("/api/admin/model/download", { version });
  return data;
}

export async function switchModel(version) {
  const { data } = await api.patch("/api/admin/model", { version });
  return data;
}

export async function getAdminFeedback({ skip=0, limit=50 } = {}) {
  const { data } = await api.get(`/api/admin/feedback?skip=${skip}&limit=${limit}`);
  return data;
}