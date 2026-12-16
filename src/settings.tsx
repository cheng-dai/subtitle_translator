import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Download, MessageSquare, Star, Trash2 } from "lucide-react";
import PageNavigation from "@/components/PageNavigation";
import { getFeedbackUrl } from "@/data/feedback";
import { hasYouTubeAccess, removeYouTubeAccess, requestYouTubeAccess } from "@/data/youtube-access";
import { REVIEW_URL } from "@/data/review-prompt";
import { ANALYTICS_PREFIX, clearAnalyticsData, getAnalyticsSnapshot, setAnalyticsTrackingEnabled } from "./analytics-store.js";
import "./settings.css";

const buttonClass = "inline-flex items-center gap-2 rounded-sm border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40";

const feedbackUrl = getFeedbackUrl(chrome.runtime.getManifest().version);

function Settings() {
  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [subtitleLayout, setSubtitleLayout] = useState("stacked");
  const [hasHistory, setHasHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [youtubeAllowed, setYouTubeAllowed] = useState(false);

  const loadSettings = useCallback(async () => {
    const [snapshot, preferences] = await Promise.all([
      getAnalyticsSnapshot(chrome.storage.local),
      chrome.storage.local.get("subtitleLayout"),
    ]);
    setSubtitleLayout(preferences.subtitleLayout === "side-by-side" ? "side-by-side" : "stacked");
    setYouTubeAllowed(await hasYouTubeAccess());
    setTrackingEnabled(snapshot.trackingEnabled);
    setHasHistory(snapshot.videos.length > 0 || snapshot.days.length > 0);
    setLoading(false);
  }, []);

  useEffect(() => {
    const refresh = () => { void loadSettings().catch(() => setError("Could not load settings. Please reopen this page.")); };
    refresh();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && Object.keys(changes).some((key) => key === "subtitleLayout" || key.startsWith(ANALYTICS_PREFIX))) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    // Access can also be granted from the popup or removed in Chrome's own settings.
    chrome.permissions.onAdded.addListener(refresh);
    chrome.permissions.onRemoved.addListener(refresh);
    return () => {
      chrome.storage.onChanged.removeListener(onChange);
      chrome.permissions.onAdded.removeListener(refresh);
      chrome.permissions.onRemoved.removeListener(refresh);
    };
  }, [loadSettings]);

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch { setError("Could not complete that action. Please try again."); }
    finally { setBusy(false); }
  };

  const changeTracking = (enabled: boolean) => runAction(async () => {
    await setAnalyticsTrackingEnabled(chrome.storage.local, enabled);
    setTrackingEnabled(enabled);
    setNotice(enabled ? "Activity tracking enabled." : "Activity tracking paused. Existing history is kept.");
  });

  const changeYouTube = (enable: boolean) => runAction(async () => {
    const changed = enable ? await requestYouTubeAccess() : await removeYouTubeAccess();
    if (!changed) return;
    setYouTubeAllowed(enable);
    setNotice(enable ? "Lingon is on for YouTube. Reload open YouTube tabs to start it." : "Lingon is off for YouTube.");
  });

  const changeSubtitleLayout = (layout: string) => runAction(async () => {
    await chrome.storage.local.set({ subtitleLayout: layout });
    setSubtitleLayout(layout);
    setNotice("Subtitle layout saved. Open videos update automatically.");
  });

  const exportHistory = () => runAction(async () => {
    const snapshot = await getAnalyticsSnapshot(chrome.storage.local);
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...snapshot }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `lingon-activity-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const clearHistory = () => {
    if (!window.confirm("Clear all Lingon viewing activity on this device? This cannot be undone. Your settings will be kept.")) return;
    void runAction(async () => {
      await clearAnalyticsData(chrome.storage.local);
      await loadSettings();
      setNotice("History cleared. New activity will still be recorded if tracking is enabled.");
    });
  };

  return (
    <main className="mx-auto max-w-4xl px-5 py-10 text-neutral-900 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-3xl font-normal tracking-tight">Settings</h1>
        </div>
        <PageNavigation current="settings" />
      </header>

      <section aria-labelledby="subtitles-heading" className="mt-8 rounded-none border border-neutral-200 bg-white p-6">
        <h2 id="subtitles-heading" className="text-base font-medium">Subtitles</h2>
        <fieldset disabled={loading || busy} aria-describedby="layout-help" className="mt-5">
          <legend className="text-sm font-medium">Subtitle layout</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {[
              { value: "stacked", title: "Stacked", description: "Original above the translation" },
              { value: "side-by-side", title: "Side by side", description: "Original left, translation right" },
            ].map((layout) => (
              <label key={layout.value} className={`flex cursor-pointer items-start gap-3 rounded-none border p-4 ${subtitleLayout === layout.value ? "border-neutral-900 bg-white" : "border-neutral-200"}`}>
                <input type="radio" name="subtitle-layout" value={layout.value} checked={subtitleLayout === layout.value} onChange={() => void changeSubtitleLayout(layout.value)} className="mt-0.5 h-4 w-4 shrink-0 accent-neutral-900" />
                <span><span className="block text-sm font-medium">{layout.title}</span><span className="mt-1 block text-xs text-neutral-500">{layout.description}</span></span>
              </label>
            ))}
          </div>
          <p id="layout-help" className="mt-3 text-xs leading-5 text-neutral-500">Side by side automatically stacks when the video is narrow or text is large.</p>
        </fieldset>
        <div className="mt-6 flex items-center justify-between gap-4 border-t border-neutral-100 pt-5">
          <div>
            <p className="text-sm font-medium">YouTube</p>
            <p className="mt-1 text-xs text-neutral-500">{youtubeAllowed ? "Lingon shows subtitles on YouTube videos." : "Off until you allow Lingon on youtube.com. SVT Play and UR Play always work."}</p>
          </div>
          <button type="button" disabled={loading || busy} onClick={() => void changeYouTube(!youtubeAllowed)} className={buttonClass}>
            {youtubeAllowed ? "Turn off" : "Turn on"}
          </button>
        </div>
      </section>
      <p role="status" className="mt-3 text-sm text-neutral-600">{notice}</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}

      <section id="activity" aria-labelledby="activity-heading" className="mt-4 rounded-none border border-neutral-200 bg-white p-6">
        <h2 id="activity-heading" className="text-base font-medium">Privacy &amp; activity</h2>
        <label className="mt-5 flex cursor-pointer items-center justify-between gap-5">
          <span><span className="block text-sm font-medium">Track viewing activity</span><span className="mt-1 block text-xs text-neutral-500">Listening time, practice streaks, sentence replays, and recent videos.</span></span>
          <input type="checkbox" checked={trackingEnabled} disabled={loading || busy} onChange={(event) => void changeTracking(event.target.checked)} className="h-5 w-5 shrink-0 accent-neutral-900" />
        </label>
        <p className="mt-5 border-t border-neutral-100 pt-5 text-sm leading-6 text-neutral-500">Your statistics stay in this browser, on this device. Uninstalling Lingon removes them. Export a copy if you want to keep them. Subtitle text is never included in activity history.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" disabled={loading || busy || !hasHistory} onClick={() => void exportHistory()} className={buttonClass}><Download size={16} aria-hidden="true" />Export JSON</button>
          <button type="button" disabled={loading || busy || !hasHistory} onClick={clearHistory} className={`${buttonClass} text-rose-700`}><Trash2 size={16} aria-hidden="true" />Clear history</button>
        </div>
        {loading && !error && <p className="mt-3 text-sm text-neutral-500">Loading settings…</p>}
      </section>

      <section id="good-to-know" aria-labelledby="good-to-know-heading" className="mt-4 rounded-none border border-neutral-200 bg-white p-6">
        <h2 id="good-to-know-heading" className="text-base font-medium">Good to know</h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-neutral-600">
          <li>On SVT Play and UR Play, turn off the player’s own subtitles (Av) so they don’t show twice.</li>
          <li>Drag the empty area around the subtitles to move them, drag any corner to resize, and double-click to reset.</li>
          <li>Hid the subtitles with −? Bring them back with Show subtitles in the video’s top-right corner.</li>
          <li>YouTube’s auto-generated captions can lack punctuation and contain mistakes.</li>
        </ul>
      </section>
      <section id="feedback" aria-labelledby="feedback-heading" className="mt-4 rounded-none border border-neutral-200 bg-white p-6">
        <h2 id="feedback-heading" className="text-base font-medium">Feedback</h2>
        <p className="mt-2 text-sm leading-6 text-neutral-600">
          {feedbackUrl ? "Found a bug, or have an idea? I read every message. " : ""}
          A review on the Chrome Web Store helps other learners find Lingon.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          {feedbackUrl && <a href={feedbackUrl} target="_blank" rel="noreferrer" className={buttonClass}><MessageSquare size={16} aria-hidden="true" />Send feedback</a>}
          <a href={REVIEW_URL} target="_blank" rel="noreferrer" className={buttonClass}><Star size={16} aria-hidden="true" />Rate Lingon</a>
        </div>
      </section>
      <footer className="mt-6 text-xs text-neutral-500">
        Lingon {chrome.runtime.getManifest().version} · <a href="whats-new.html" className="text-neutral-900 underline">What’s new</a>
      </footer>
    </main>
  );
}

const container = document.getElementById("settings");
if (container) createRoot(container).render(<Settings />);
