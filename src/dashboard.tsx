import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BarChart3,
  Clock3,
  ExternalLink,
  Flame,
  RotateCcw,
  PlayCircle,
} from "lucide-react";
import PageNavigation from "@/components/PageNavigation";
import {
  ANALYTICS_PREFIX,
  getAnalyticsSnapshot,
} from "./analytics-store.js";
import "./dashboard.css";

interface VideoActivity {
  videoId: string;
  provider: "svt" | "urplay";
  title: string;
  url: string;
  watchedSeconds: number;
  lastWatchedAt: number;
  replayCount: number;
}

interface DayActivity {
  date: string;
  watchedSeconds: number;
  replayCount: number;
}

interface AnalyticsSnapshot {
  videos: VideoActivity[];
  days: DayActivity[];
  trackingEnabled: boolean;
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function recentDateKeys(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - (count - index - 1));
    return localDateKey(date);
  });
}

function formatDuration(seconds: number) {
  const totalMinutes = Math.round(Math.max(0, seconds) / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function formatLastWatched(timestamp: number) {
  if (!timestamp) return "Never";
  const formatter = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year:
      new Date(timestamp).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });
  return formatter.format(timestamp);
}

function calculateStreak(days: DayActivity[]) {
  const watchedDates = new Set(
    days.filter((day) => day.watchedSeconds > 0 || day.replayCount > 0).map((day) => day.date),
  );
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);

  if (!watchedDates.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (watchedDates.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function ActivityChart({ days, metric }: { days: DayActivity[]; metric: "listening" | "replays" }) {
  const dateKeys = recentDateKeys(14);
  const totals = new Map(days.map((day) => [day.date, metric === "replays" ? day.replayCount : day.watchedSeconds]));
  const values = dateKeys.map((date) => totals.get(date) || 0);
  const maxValue = Math.max(...values, metric === "replays" ? 1 : 60);

  return (
    <div
      className="flex h-52 items-end gap-2"
      role="list"
      aria-label={`${metric === "replays" ? "Sentence replays" : "Listening time"} for the last fourteen days`}
    >
      {dateKeys.map((date, index) => {
        const seconds = values[index] || 0;
        const height = seconds > 0 ? Math.max(8, (seconds / maxValue) * 100) : 3;
        const day = new Date(`${date}T12:00:00`);
        const label = metric === "replays" ? `${seconds} ${seconds === 1 ? "replay" : "replays"}` : formatDuration(seconds);
        return (
          <div key={date} role="listitem" tabIndex={0} aria-label={`${date}: ${label}`} className="group flex min-w-0 flex-1 flex-col items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">
            <div className="relative flex h-40 w-full items-end justify-center">
              <div className="pointer-events-none absolute -top-8 z-10 hidden whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white shadow-lg group-hover:block group-focus-visible:block">
                {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {label}
              </div>
              <div
                className={`w-full max-w-9 rounded-t-md transition-all ${
                  seconds > 0 ? "bg-orange-500 group-hover:bg-orange-600" : "bg-stone-200"
                }`}
                style={{ height: `${height}%` }}
              />
            </div>
            <span className="text-[10px] font-medium uppercase text-slate-500">
              {new Intl.DateTimeFormat(undefined, { weekday: "narrow" }).format(day)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {label}
        </span>
        <span className="rounded-lg bg-orange-50 p-2 text-orange-600">{icon}</span>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

const Dashboard = () => {
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot>({
    videos: [],
    days: [],
    trackingEnabled: true,
  });
  const [loading, setLoading] = useState(true);
  const [chartMetric, setChartMetric] = useState<"listening" | "replays">("listening");

  const loadSnapshot = useCallback(async () => {
    const nextSnapshot = (await getAnalyticsSnapshot(
      chrome.storage.local,
    )) as AnalyticsSnapshot;
    setSnapshot(nextSnapshot);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSnapshot();
    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (
        areaName === "local" &&
        Object.keys(changes).some((key) => key.startsWith(ANALYTICS_PREFIX))
      ) {
        void loadSnapshot();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, [loadSnapshot]);

  const metrics = useMemo(() => {
    const today = localDateKey();
    const lastSevenDays = new Set(recentDateKeys(7));
    const todayActivity = snapshot.days.find((day) => day.date === today);
    const weekSeconds = snapshot.days
      .filter((day) => lastSevenDays.has(day.date))
      .reduce((total, day) => total + day.watchedSeconds, 0);

    return {
      todaySeconds: todayActivity?.watchedSeconds || 0,
      weekSeconds,
      streak: calculateStreak(snapshot.days),
      replays: snapshot.days.reduce((total, day) => total + day.replayCount, 0),
      todayReplays: todayActivity?.replayCount || 0,
      weekReplays: snapshot.days.filter((day) => lastSevenDays.has(day.date)).reduce((total, day) => total + day.replayCount, 0),
    };
  }, [snapshot]);

  if (loading) {
    return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading activity…</div>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-8 py-10 text-slate-900">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-orange-600">
            <BarChart3 size={17} /> Lingon
          </div>
          <h1 className="text-4xl font-semibold tracking-tight">Statistics</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            A private view of your SVT Play and UR Play practice. Everything here stays in this browser.
          </p>
        </div>
        <PageNavigation current="statistics" />
      </header>

      {!snapshot.trackingEnabled && (
        <p role="status" className="mt-6 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          Activity tracking is paused. <a href="settings.html#activity" className="font-medium underline">Manage in Settings</a>
        </p>
      )}

      <section className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={<Clock3 size={19} />} label="Listening today" value={formatDuration(metrics.todaySeconds)} detail="Time spent watching" />
        <StatCard icon={<PlayCircle size={19} />} label="This week" value={formatDuration(metrics.weekSeconds)} detail="Listening over the last seven days" />
        <StatCard icon={<Flame size={19} />} label="Practice streak" value={`${metrics.streak} ${metrics.streak === 1 ? "day" : "days"}`} detail="Consecutive days watching or replaying" />
        <StatCard icon={<RotateCcw size={19} />} label="Total replays" value={metrics.replays.toLocaleString()} detail={`${metrics.todayReplays} today · ${metrics.weekReplays} this week`} />
      </section>

      <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Your practice · last 14 days</h2>
            <p className="mt-1 text-xs text-slate-500">{chartMetric === "listening" ? "Playback time, excluding pauses and seeks." : "Each successful replay counts once, at either speed."}</p>
          </div>
          <div role="group" aria-label="Practice chart metric" className="flex gap-1 rounded-lg bg-stone-100 p-1">
            {(["listening", "replays"] as const).map((metric) => (
              <button key={metric} type="button" aria-pressed={chartMetric === metric} onClick={() => setChartMetric(metric)} className={`rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${chartMetric === metric ? "bg-white text-orange-700 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}>
                {metric === "listening" ? "Listening time" : "Replays"}
              </button>
            ))}
          </div>
        </div>
        <ActivityChart days={snapshot.days} metric={chartMetric} />
        <p className="mt-3 text-xs text-slate-500">Replay counts start with this update; earlier replays are not available.</p>
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 px-6 py-5">
          <div>
            <h2 className="text-base font-semibold">Return to your practice</h2>
            <p className="mt-1 text-xs text-slate-500">Recent programmes and how often you replayed a sentence.</p>
          </div>
        </div>
        {snapshot.videos.length > 0 ? (
          <div className="divide-y divide-stone-100">
            {snapshot.videos.slice(0, 12).map((video) => {
              return (
                <div key={video.videoId} className="grid grid-cols-[minmax(0,1fr)_120px_130px_110px] items-center gap-5 px-6 py-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${video.provider === "svt" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}`}>
                        {video.provider === "svt" ? "SVT" : "UR"}
                      </span>
                      <p className="truncate text-sm font-medium">{video.title}</p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-500">{video.replayCount} {video.replayCount === 1 ? "replay" : "replays"}</span>
                  <span className="text-xs text-slate-500">{formatLastWatched(video.lastWatchedAt)}</span>
                  {video.url ? (
                    <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-end gap-1.5 text-xs font-semibold text-orange-700 hover:text-orange-800">
                      Open <ExternalLink size={13} />
                    </a>
                  ) : <span />}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-6 py-16 text-center">
            <PlayCircle className="mx-auto text-stone-300" size={34} />
            <h3 className="mt-4 text-sm font-semibold">No activity yet</h3>
            <p className="mt-1 text-xs text-slate-500">Play a video on SVT Play or UR Play and your progress will appear here.</p>
          </div>
        )}
      </section>

      <footer className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 py-6">
        <p className="text-xs text-slate-500">Lingon stores compact totals—not subtitle text or page content.</p>
        <a href="settings.html#activity" className="text-xs font-medium text-orange-700 underline">Privacy &amp; data settings</a>
      </footer>
    </main>
  );
};

const container = document.getElementById("dashboard");
if (container) createRoot(container).render(<Dashboard />);
