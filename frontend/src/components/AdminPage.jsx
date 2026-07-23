import { useEffect, useState } from "react";
import { adminLogin, fetchStats } from "../utils/endpoints";
import { API_BASE_URL } from "../utils/axios";

const ADMIN_SESSION_KEY = "colgate_admin_authed";

function ScoreRing({ score = 0, size = 56 }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score));
  const color = pct >= 80 ? "#22c55e" : pct >= 60 ? "#f59e0b" : "#E30000";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="4"
          strokeDasharray={c} strokeDashoffset={c - (pct / 100) * c} strokeLinecap="round"
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-xs font-extrabold text-white">{pct}%</span>
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-[#0d0d10] p-4 min-w-[140px] flex-1">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">{label}</p>
      <p className="mt-2 text-2xl font-extrabold tabular-nums" style={{ color: accent || "#fff" }}>{value}</p>
    </div>
  );
}

export default function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => sessionStorage.getItem(ADMIN_SESSION_KEY) === "1"
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadStats = async () => {
    try {
      setError(null);
      const data = await fetchStats();
      setStats(data);
    } catch (err) {
      console.error(err);
      setError("Unable to load analytics data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    loadStats();
  }, [isAuthenticated]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError("");
    setLoggingIn(true);
    try {
      await adminLogin(username, password);
      sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
      setIsAuthenticated(true);
    } catch (err) {
      setLoginError(
        err?.response?.status === 401
          ? "Incorrect username or password."
          : "Couldn't reach the server. Please try again."
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    setIsAuthenticated(false);
    setStats(null);
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-[100dvh] bg-[#08080a] flex items-center justify-center text-white p-6">
        <form onSubmit={handleLogin} className="rounded-3xl border border-white/8 bg-[#0d0d10] p-8 max-w-sm w-full">
          <div className="mb-6 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#E30000] flex items-center justify-center font-extrabold text-sm">C</div>
            <div>
              <h2 className="text-lg font-bold leading-tight">Admin Dashboard</h2>
              <p className="text-xs text-white/40">Smile Meter analytics</p>
            </div>
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/40 mb-1.5">Username</label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            className="w-full px-4 py-3 rounded-xl bg-black/50 border border-white/10 text-white mb-4 outline-none focus:border-[#E30000] transition-colors"
          />
          <label className="block text-xs font-semibold uppercase tracking-wider text-white/40 mb-1.5">Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className="w-full px-4 py-3 rounded-xl bg-black/50 border border-white/10 text-white mb-4 outline-none focus:border-[#E30000] transition-colors"
          />
          {loginError && (
            <p className="text-rose-400 text-sm mb-4">{loginError}</p>
          )}
          <button
            type="submit"
            disabled={loggingIn}
            className="w-full rounded-xl bg-[#E30000] py-3 font-semibold text-white hover:bg-[#c00000] transition-colors disabled:opacity-60"
          >
            {loggingIn ? "Checking…" : "Sign in"}
          </button>
        </form>
      </div>
    );
  }

  const analytics = stats?.analytics;
  const latest = analytics?.latest ?? [];

  return (
    <div className="min-h-[100dvh] bg-[#08080a] text-white">
      <div className="max-w-6xl mx-auto px-5 py-6 sm:px-8 sm:py-8">
        {/* Header */}
        <div className="mb-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#E30000] flex items-center justify-center font-extrabold text-sm">C</div>
            <div>
              <h1 className="text-lg font-bold leading-tight">Smile Meter — Admin</h1>
              <p className="text-xs text-white/40">Live capture analytics</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadStats}
              className="rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              Refresh
            </button>
            <a
              href="/"
              className="rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              Back to camera
            </a>
            <button
              onClick={handleLogout}
              className="rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-rose-300/80 transition hover:bg-rose-500/10 hover:text-rose-300"
            >
              Log out
            </button>
          </div>
        </div>

        {loading && (
          <div className="flex items-center gap-2 text-white/40 text-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-white/40 animate-pulse" />
            Loading analytics…
          </div>
        )}
        {error && <p className="text-rose-400 text-sm">{error}</p>}

        {analytics && (
          <>
            {/* Stat strip */}
            <div className="flex flex-wrap gap-3 mb-8">
              <StatCard label="Total Captures" value={analytics.total_captures ?? 0} />
              <StatCard label="Avg Smile Score" value={`${analytics.average_smile_score ?? 0}%`} accent="#f59e0b" />
              <StatCard label="Highest Score" value={`${analytics.highest_smile_score ?? 0}%`} accent="#22c55e" />
              <StatCard label="Session Attempts" value={stats.attempts ?? 0} />
            </div>

            {/* Recent captures */}
            <div>
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="text-base font-bold">Recent captures</h2>
                <span className="text-xs text-white/35">Last {latest.length}</span>
              </div>

              {latest.length === 0 ? (
                <div className="rounded-2xl border border-white/8 bg-[#0d0d10] p-10 text-center">
                  <p className="text-white/50 text-sm">No captures yet — they'll show up here as soon as someone uses the kiosk.</p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {latest.map((item) => (
                    <div
                      key={item.photo_id || item.created_at}
                      className="rounded-2xl border border-white/8 bg-[#0d0d10] p-3.5 flex gap-3"
                    >
                      <div className="w-16 h-20 rounded-lg overflow-hidden bg-black/40 shrink-0 border border-white/5">
                        {item.photo_id ? (
                          <img
                            src={`${API_BASE_URL}/download/${item.photo_id}`}
                            alt=""
                            className="w-full h-full object-cover"
                            loading="lazy"
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                          />
                        ) : null}
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <p className="text-sm font-semibold text-white truncate">
                            {item.user_name || "Guest"}
                          </p>
                          <p className="text-xs text-white/40 mt-0.5">
                            {new Date(item.created_at).toLocaleString(undefined, {
                              month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                            })}
                          </p>
                          {item.quote && (
                            <p className="text-xs text-white/50 italic mt-1.5 line-clamp-2">"{item.quote}"</p>
                          )}
                        </div>
                        {(item.filter && item.filter !== "none") || (item.skin_filter && item.skin_filter !== "none") ? (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {item.filter && item.filter !== "none" && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/8 text-white/60">{item.filter}</span>
                            )}
                            {item.skin_filter && item.skin_filter !== "none" && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/8 text-white/60">{item.skin_filter}</span>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <ScoreRing score={item.smile_score} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}