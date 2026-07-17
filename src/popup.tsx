import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import LanguageSelector, {
  getLanguageName,
} from "@/components/LanguageSelector";
import Changelog from "@/components/Changelog";
import Support from "@/components/Support";
import "./popup.css";

interface SubtitleOption {
  url: string;
  label: string;
}

interface VideoStatus {
  text: string;
  type?: "success" | "error" | "info";
}

const EXTENSION_VERSION = chrome.runtime.getManifest().version;

const Popup = () => {
  const [recentTargetLanguages, setRecentTargetLanguages] = useState<string[]>(
    [],
  );
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(false);
  const [subtitleOptions, setSubtitleOptions] = useState<SubtitleOption[]>([]);
  const [selectedSubtitleOption, setSelectedSubtitleOption] =
    useState("closed");
  const [targetLanguage, setTargetLanguage] = useState("en");
  const [isLanguageLoading, setIsLanguageLoading] = useState(false);
  const [videoStatus, setVideoStatus] = useState<VideoStatus>({
    text: "",
  });
  const [showSubtitleSelect, setShowSubtitleSelect] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [showChangelog, setShowChangelog] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [previousVersion, setPreviousVersion] = useState<string | undefined>();

  // Load saved state on component mount
  useEffect(() => {
    (async () => {
      const savedSettings = await chrome.storage.local.get([
        "subtitlesEnabled",
        "recentTargetLanguages",
        "selectedSubtitleOption",
        "selectedSubtitleUrl",
        "targetLanguage",
        "showChangelog",
        "previousVersion",
        "fontScale",
      ]);
      const enabled = savedSettings.subtitlesEnabled ?? false;
      setSubtitlesEnabled(enabled as boolean);
      setRecentTargetLanguages(
        (savedSettings.recentTargetLanguages as string[]) ?? [],
      );
      setSelectedSubtitleOption(
        ((savedSettings.selectedSubtitleUrl ||
          savedSettings.selectedSubtitleOption) as string) ?? "closed",
      );
      setTargetLanguage((savedSettings.targetLanguage as string) ?? "en");
      setFontScale((savedSettings.fontScale as number) ?? 1);

      // Check if we should show changelog
      if (savedSettings.showChangelog) {
        setShowChangelog(true);
        setPreviousVersion(savedSettings.previousVersion as string | undefined);
      }

      if (enabled) {
        checkVideoAndLoadOptions();
      }
    })();
  }, []);

  const handleCloseChangelog = async () => {
    setShowChangelog(false);
    // Mark changelog as seen
    await chrome.storage.local.set({ showChangelog: false });
    // Clear the badge
    await chrome.action.setBadgeText({ text: "" });
  };

  const handleOpenChangelog = () => {
    setShowChangelog(true);
  };

  const checkVideoAndLoadOptions = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.tabs.sendMessage(
        tabs[0]?.id || 0,
        { action: "initialCheck" },
        (response) => {
          if (response && response.videoDetected) {
            loadSubtitleOptions(response.videoId);
          } else if (response && !response.videoDetected) {
            setVideoStatus({ text: "No video detected", type: "info" });
          } else {
            setVideoStatus({ text: "Unknown", type: "info" });
          }
        },
      );
    });
  };

  const loadSubtitleOptions = (videoId?: string) => {
    console.log("Loading subtitle options...");

    const timeout = setTimeout(() => {
      setVideoStatus({
        text: "Loading subtitles timed out",
        type: "error",
      });
      setShowSubtitleSelect(false);
    }, 10000);

    chrome.runtime.sendMessage(
      { action: "videoFound", videoId },
      (response) => {
        clearTimeout(timeout);
        if (chrome.runtime.lastError) {
          console.error(
            "Error loading subtitle options:",
            chrome.runtime.lastError,
          );
          setVideoStatus({
            text: "Error loading subtitles",
            type: "error",
          });
          setShowSubtitleSelect(false);
          return;
        }

        if (
          response &&
          response.subtitleOptions &&
          response.subtitleOptions.length > 0
        ) {
          setSubtitleOptions(response.subtitleOptions);
          setShowSubtitleSelect(true);
        } else if (!response) {
          setVideoStatus({
            text: "Extension background did not respond",
            type: "error",
          });
          setShowSubtitleSelect(false);
        } else if (response.error) {
          setVideoStatus({
            text:
              response.error === "Translator not available"
                ? "Translation service not available"
                : "Error loading subtitles",
            type: "error",
          });
          setShowSubtitleSelect(false);
        } else {
          setVideoStatus({
            text: "No subtitles available for this video",
            type: "info",
          });
          setShowSubtitleSelect(false);
        }
      },
    );
  };

  const handleSubtitleToggle = (enabled: boolean) => {
    setSubtitlesEnabled(enabled);
    chrome.storage.local.set({ subtitlesEnabled: enabled });

    if (enabled) {
      checkVideoAndLoadOptions();
    } else {
      setShowSubtitleSelect(false);
      setVideoStatus({ text: "" });
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.tabs.sendMessage(tabs[0]?.id || 0, {
        action: "toggleSubtitles",
        enabled: enabled,
      });
    });
  };

  const handleSubtitleChange = (subtitleUrl: string) => {
    if (!subtitleUrl) {
      console.error("No subtitle selected - selectedSubtitle is empty or null");
      return;
    }

    setSelectedSubtitleOption(subtitleUrl);

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      try {
        chrome.storage.local.set({
          selectedSubtitleOption: subtitleUrl,
          selectedSubtitleUrl: subtitleUrl,
        });
      } catch (error) {
        console.error("Error saving selected subtitle:", error);
      }

      setVideoStatus({ text: "Updating subtitles...", type: "info" });

      chrome.tabs.sendMessage(
        tabs[0]?.id || 0,
        {
          action: "updateSubtitleTrack",
          subtitleUrl: subtitleUrl,
        },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error(
              "Error updating subtitle track:",
              chrome.runtime.lastError,
            );
            setVideoStatus({
              text: "Error updating subtitles",
              type: "error",
            });
            return;
          }

          if (response && response.success) {
            setVideoStatus({
              text: "Subtitles updated successfully",
              type: "success",
            });
          } else {
            setVideoStatus({
              text: "Failed to update subtitles",
              type: "error",
            });
            console.error("Subtitle update failed:", response?.error);
          }
        },
      );
    });
  };

  const handleFontScaleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fontScale = parseFloat(e.target.value);
    setFontScale(fontScale);
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.tabs.sendMessage(tabs[0]?.id || 0, {
        action: "updateFontScale",
        fontScale: fontScale,
      });
    });
  };

  const handleLanguageChange = (langCode: string) => {
    const nextRecentTargetLanguages = [
      langCode,
      ...recentTargetLanguages.filter((code) => code !== langCode),
    ].slice(0, 3);

    setTargetLanguage(langCode);
    setRecentTargetLanguages(nextRecentTargetLanguages);
    chrome.storage.local.set({
      targetLanguage: langCode,
      recentTargetLanguages: nextRecentTargetLanguages,
    });
    setIsLanguageLoading(true);

    setVideoStatus({
      text: "Loading language model...",
      type: "info",
    });

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (
        tabs[0]?.id &&
        (tabs[0].url?.includes("svtplay.se") ||
          tabs[0].url?.includes("urplay.se"))
      ) {
        chrome.tabs
          .sendMessage(tabs[0].id, {
            action: "languageChanging",
            newLanguage: langCode,
          })
          .catch((error) => {
            console.log(
              "Could not send language changing message to content script:",
              error,
            );
          });
      }
    });
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.runtime.sendMessage({
          action: "changeTargetLanguage",
          targetLanguage: langCode,
        });
      }
    });

    setTimeout(() => {
      setIsLanguageLoading(false);
      setVideoStatus({
        text: "Language changed successfully",
        type: "success",
      });
    }, 2000);
  };

  const getStatusStyles = (type?: string) => {
    switch (type) {
      case "success":
        return "bg-emerald-50 text-emerald-800 border-emerald-200";
      case "error":
        return "bg-rose-50 text-rose-800 border-rose-200";
      case "info":
      default:
        return "bg-sky-50 text-sky-800 border-sky-200";
    }
  };

  const selectedSubtitleValue =
    subtitleOptions.find((option) => option.url === selectedSubtitleOption)
      ?.url ??
    subtitleOptions.find((option) =>
      option.url.includes(selectedSubtitleOption),
    )?.url ??
    subtitleOptions[0]?.url ??
    "";

  return (
    <div className="relative flex w-[320px] min-h-[360px] flex-col overflow-hidden bg-stone-50 text-slate-900 font-sans">
      {/* Changelog Overlay */}
      {showChangelog && (
        <Changelog
          previousVersion={previousVersion}
          onClose={handleCloseChangelog}
        />
      )}
      {showSupport && <Support onClose={() => setShowSupport(false)} />}

      {/* Header */}
      <div className="px-4 py-4 border-b border-stone-200 bg-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-semibold leading-tight">
              Lingon
            </h1>
          </div>
          <button
            onClick={handleOpenChangelog}
            className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-stone-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-300"
          >
            What's new
          </button>
        </div>
      </div>

      <div className="flex-1 p-4 flex flex-col gap-4">
        {/* Status Message */}
        {videoStatus.text && (
          <div
            className={`text-xs font-medium px-3 py-2 rounded-md border ${getStatusStyles(videoStatus.type)}`}
          >
            {videoStatus.text}
          </div>
        )}

        {/* Main Controls Section */}
        <section className="flex flex-col gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Playback
          </span>

          {/* Enable Subtitles Toggle */}
          <div className="py-1">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-sm font-medium text-slate-900">
                  Translated subtitles
                </span>
                <span className="text-[11px] text-slate-500">
                  Show subtitles over the video
                </span>
              </div>
              <label className="relative inline-block w-11 h-6">
                <input
                  type="checkbox"
                  checked={subtitlesEnabled}
                  onChange={(e) => handleSubtitleToggle(e.target.checked)}
                  className="w-0 h-0 opacity-0"
                />
                <span className="slider"></span>
              </label>
            </div>
          </div>

          {/* Subtitle Track Selector */}
          {showSubtitleSelect && (
            <div className="border-t border-stone-200 pt-3">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="subtitleSelect"
                  className="text-xs font-medium text-slate-600"
                >
                  Subtitle Track
                </label>
                <select
                  id="subtitleSelect"
                  className="w-full cursor-pointer rounded-md border border-stone-300 bg-white px-3 py-2 text-xs text-slate-900 transition-colors hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  value={selectedSubtitleValue}
                  onChange={(e) => handleSubtitleChange(e.target.value)}
                >
                  {subtitleOptions.length > 0 ? (
                    subtitleOptions.map((option) => (
                      <option key={option.url} value={option.url}>
                        {option.label}
                      </option>
                    ))
                  ) : (
                    <option value="">Loading...</option>
                  )}
                </select>
              </div>
            </div>
          )}
        </section>

        {/* Translation Settings Section */}
        {subtitlesEnabled && (
          <section className="flex flex-col gap-3 border-t border-stone-200 pt-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Translation
              </span>
              <span className="truncate text-[11px] text-slate-500">
                to {getLanguageName(targetLanguage)}
              </span>
            </div>

            <div className="flex flex-col gap-4">
              <LanguageSelector
                selectedLanguage={targetLanguage}
                handleLanguageChange={handleLanguageChange}
                isLanguageLoading={isLanguageLoading}
                recentTargetLanguages={recentTargetLanguages}
              />

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="fontSize"
                  className="text-xs font-medium text-slate-600"
                >
                  Font Size
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 text-[10px]">A</span>
                  <input
                    type="range"
                    id="fontSize"
                    value={fontScale}
                    min={0.5}
                    max={3}
                    step={0.1}
                    onChange={(e) => handleFontScaleChange(e)}
                    className="w-[112px] accent-slate-900"
                  />
                  <span className="text-slate-700 text-xs font-medium">A</span>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 bg-white border-t border-stone-200 flex items-center justify-between">
        <span className="text-slate-400 text-[10px]">v{EXTENSION_VERSION}</span>
        <button
          type="button"
          onClick={() => setShowSupport(true)}
          className="text-[10px] text-slate-500 hover:text-slate-900 font-medium transition-colors"
        >
          Support developer
        </button>
      </div>
    </div>
  );
};

// Initialize the React app
const container = document.getElementById("popup");
if (container) {
  const root = createRoot(container);
  root.render(<Popup />);
}
