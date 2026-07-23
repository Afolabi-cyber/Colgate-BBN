import { useEffect, useState } from "react";
import { fetchStats } from "../utils/endpoints";

export default function AnalyticsPanel({ open, onClose }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        const data = await fetchStats();
        if (alive) setStats(data);
      } catch (err) {
        if (alive) setStats(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [open]);

  if (!open) return null;

  const analytics = stats?.analytics || {};
  const latest = analytics.latest || [];
  const scoreLabel = analytics.average_smile_score >= 80 ? "Radiant" : analytics.average_smile_score >= 60 ? "Bright" : "Building";

  return (
    <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-t-3xl border border-white/10 bg-[#121212]/95 p-4 text-white shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-white/50">Analytics</p>
            <h3 className="text-lg font-semibold">Smile dashboard</h3>
          </div>
          <button onClick={onClose} className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">Close</button>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">Loading latest captures…</div>
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <p className="text-[10px] uppercase tracking-[0.25em] text-white/45">Captures</p>
                <p className="mt-1 text-2xl font-bold">{analytics.total_captures ?? 0}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <p className="text-[10px] uppercase tracking-[0.25em] text-white/45">Avg smile</p>
                <p className="mt-1 text-2xl font-bold">{analytics.average_smile_score ?? 0}%</p>
                <p className="text-xs text-white/60">{scoreLabel}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold">Latest captures</p>
                <p className="text-xs text-white/50">{analytics.highest_smile_score ?? 0}% peak</p>
              </div>
              {latest.length === 0 ? (
                <p className="text-sm text-white/60">No captures yet. Smile big and take the first shot.</p>
              ) : (
                <div className="space-y-2">
                  {latest.map((entry) => (
                    <div key={entry.photo_id} className="rounded-xl border border-white/10 bg-black/20 p-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">{entry.user_name || "Guest"}</span>
                        <span className="text-white/60">{entry.smile_score}%</span>
                      </div>
                      <p className="mt-1 text-xs text-white/55">{entry.quote || "A beautiful moment"}</p>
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
