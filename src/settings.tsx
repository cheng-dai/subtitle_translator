import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BookOpen, ChevronDown, Download, Settings as SettingsIcon, Trash2 } from "lucide-react";
import PageNavigation from "@/components/PageNavigation";
import { ANALYTICS_PREFIX, clearAnalyticsData, getAnalyticsSnapshot, setAnalyticsTrackingEnabled } from "./analytics-store.js";
import "./settings.css";

const buttonClass = "inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-40";

function Settings() {
  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [subtitleLayout, setSubtitleLayout] = useState("stacked");
  const [hasHistory, setHasHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadSettings = useCallback(async () => {
    const [snapshot, preferences] = await Promise.all([
      getAnalyticsSnapshot(chrome.storage.local),
      chrome.storage.local.get("subtitleLayout"),
    ]);
    setSubtitleLayout(preferences.subtitleLayout === "side-by-side" ? "side-by-side" : "stacked");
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
    return () => chrome.storage.onChanged.removeListener(onChange);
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
    <main className="mx-auto max-w-4xl px-5 py-10 text-slate-900 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-orange-600"><SettingsIcon size={17} aria-hidden="true" /> Lingon</div>
          <h1 className="text-4xl font-semibold tracking-tight">Settings</h1>
        </div>
        <PageNavigation current="settings" />
      </header>

      <section aria-labelledby="subtitles-heading" className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 id="subtitles-heading" className="text-base font-semibold">Subtitles</h2>
        <fieldset disabled={loading || busy} aria-describedby="layout-help" className="mt-5">
          <legend className="text-sm font-medium">Subtitle layout</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {[
              { value: "stacked", title: "Stacked", description: "Swedish above the translation" },
              { value: "side-by-side", title: "Side by side", description: "Swedish left, translation right" },
            ].map((layout) => (
              <label key={layout.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${subtitleLayout === layout.value ? "border-orange-500 bg-orange-50" : "border-stone-200"}`}>
                <input type="radio" name="subtitle-layout" value={layout.value} checked={subtitleLayout === layout.value} onChange={() => void changeSubtitleLayout(layout.value)} className="mt-0.5 h-4 w-4 shrink-0 accent-orange-600" />
                <span><span className="block text-sm font-medium">{layout.title}</span><span className="mt-1 block text-xs text-slate-500">{layout.description}</span></span>
              </label>
            ))}
          </div>
          <p id="layout-help" className="mt-3 text-xs leading-5 text-slate-500">Side by side automatically stacks when the video is narrow or text is large.</p>
        </fieldset>
      </section>
      <p role="status" className="mt-3 text-sm text-slate-600">{notice}</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}

      <section id="activity" aria-labelledby="activity-heading" className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 id="activity-heading" className="text-base font-semibold">Privacy &amp; activity</h2>
        <label className="mt-5 flex cursor-pointer items-center justify-between gap-5">
          <span><span className="block text-sm font-medium">Track viewing activity</span><span className="mt-1 block text-xs text-slate-500">Listening time, practice streaks, sentence replays, and recent videos.</span></span>
          <input type="checkbox" checked={trackingEnabled} disabled={loading || busy} onChange={(event) => void changeTracking(event.target.checked)} className="h-5 w-5 shrink-0 accent-orange-600" />
        </label>
        <p className="mt-5 border-t border-stone-100 pt-5 text-sm leading-6 text-slate-500">Your statistics stay in this browser, on this device. Uninstalling Lingon removes them. Export a copy if you want to keep them. Subtitle text is never included in activity history.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" disabled={loading || busy || !hasHistory} onClick={() => void exportHistory()} className={buttonClass}><Download size={16} aria-hidden="true" />Export JSON</button>
          <button type="button" disabled={loading || busy || !hasHistory} onClick={clearHistory} className={`${buttonClass} text-rose-700`}><Trash2 size={16} aria-hidden="true" />Clear history</button>
        </div>
        {loading && !error && <p className="mt-3 text-sm text-slate-500">Loading settings…</p>}
      </section>

      <details id="instructions" className="group mt-4 rounded-2xl border border-stone-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">
          <BookOpen size={20} className="text-orange-600" aria-hidden="true" />
          <span className="flex-1 text-sm font-semibold">How to use Lingon</span>
          <ChevronDown size={18} className="text-slate-400 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-stone-100 px-6 pb-6 pt-5 text-sm leading-6 text-slate-600">
          <h2 className="font-semibold text-slate-900">Set up bilingual subtitles</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>Open a programme with Swedish subtitles on SVT Play or UR Play.</li>
            <li>Turn off the player’s built-in subtitles: choose Off (Av) in its subtitle menu to prevent duplicates. Lingon will still show Swedish.</li>
            <li>Open the Lingon popup, enable Bilingual subtitles, and choose your translation language. Use Text size to resize both lines.</li>
          </ol>
          <h2 className="mt-5 font-semibold text-slate-900">Position &amp; appearance</h2>
          <p className="mt-2">Swedish is warm yellow and 25% larger than the white translation. Select text in either language to copy a word or phrase. Drag the empty area around the text vertically to adjust the block’s height; it stays centered horizontally. Drag its corner to resize, or double-click the empty area to reset the height. Swedish stays visible while translation loads.</p>
          <p className="mt-2">Choose Stacked or Side by side in Subtitle layout above. Side by side puts Swedish on the left and the translation on the right, aligned at the top. Narrow videos or large text automatically use the stacked layout without changing your preference.</p>
          <h2 className="mt-5 font-semibold text-slate-900">Replay a sentence</h2>
          <p className="mt-2">Use the ‹ and › buttons in the bottom-left corner to jump to the previous or next subtitle and continue playing. They are disabled at the beginning or end of the subtitle track. These jumps do not add to your replay count.</p>
          <p className="mt-2">Replay and Replay 0.75x are always visible in the bottom-right corner while a subtitle is active. Replay repeats the current sentence at your usual speed; Replay 0.75x repeats it at 0.75×, then restores your previous speed.</p>
          <p className="mt-2">With a keyboard, use Tab to reach Replay, then Tab again for Replay 0.75x. On touch screens, tap either button to replay.</p>
          <h2 className="mt-5 font-semibold text-slate-900">Explain a subtitle</h2>
          <p className="mt-2">During your 3-day free trial, choose Explain to understand the current sentence. Select a word or phrase in either language and choose Explain selection for a focused explanation. Playback pauses so you can read; resume with the player when you’re ready.</p>
          <p className="mt-2">Explanations cover meaning, useful vocabulary or grammar, and a short example in your translation language. The subtitle and selection are sent to OpenAI only when you request an explanation. AI can make mistakes. The trial includes up to 20 new explanations per day; lifetime subtitle licenses do not extend AI access.</p>
        </div>
      </details>
    </main>
  );
}

const container = document.getElementById("settings");
if (container) createRoot(container).render(<Settings />);
