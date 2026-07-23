import axios from "axios";

// Resolve the backend URL at runtime so the app works from any origin —
// localhost on the laptop, the laptop's LAN IP when opened on a phone,
// or a deployed domain — without needing a code change each time.
//
// In production, app.py serves the built frontend itself (see the
// `app.mount("/", StaticFiles(directory="dist"))` line at the bottom of
// app.py), so the frontend and API are normally on the exact same origin.
// The one exception is the Vite dev server (`npm run dev`, port 2526),
// which only serves the frontend — in that case the API lives on the
// separate backend process (port 2626 per backend/conf.json).
//
// Override with VITE_API_BASE_URL in a .env file for any other setup
// (e.g. a reverse proxy that puts the API behind a path prefix).
const resolveApiBaseUrl = () => {
  const override = import.meta.env.VITE_API_BASE_URL;
  if (override) return override;

  // SSR / build-time guard
  if (typeof window === "undefined") return "";

  const { protocol, hostname, port, origin } = window.location;

  // Vite dev server default port -> talk to the local backend directly.
  if (port === "2526" || port === "5173" || port === "5174") {
    return `${protocol}//${hostname}:2626`;
  }

  // Any other origin (merged production deployment, LAN IP preview build,
  // custom domain, etc.) — the backend serves the frontend itself, so the
  // API is same-origin.
  return origin;
};

export const API_BASE_URL = resolveApiBaseUrl();

if (typeof window !== "undefined") {
  // Deliberately visible in devtools — "Network Error" on any API call
  // almost always means the browser couldn't reach *this* URL at all
  // (backend not running, wrong port, or blocked by a firewall/CORS).
  // Compare this against where the backend is actually listening.
  console.info("[colgate-app] API_BASE_URL =", API_BASE_URL || "(same origin)");
}

export const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});