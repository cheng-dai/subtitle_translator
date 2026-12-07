import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BarChart3, Settings } from "lucide-react";
import LanguageSelector from "@/components/LanguageSelector";
import Changelog from "@/components/Changelog";
import "./popup.css";

interface SubtitleOption {
  url: string;
  label: string;
}

interface VideoStatus {
  text: string;
  type?: "success" | "error" | "info";
}

interface LicenseStatus {
  hasAccess: boolean;
  licensed: boolean;
  trialActive: boolean;
  trialEndsAt: number;
  validationError?: string | null;
}

interface Offer {
  amount: number;
  currency: string;
  displayPrice: string;
}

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
  const [previousVersion, setPreviousVersion] = useState<string | undefined>();
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [licenseKey, setLicenseKey] = useState("");
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [licenseError, setLicenseError] = useState("");
  const [showLicenseEntry, setShowLicenseEntry] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);

  // Load saved state on component mount
  useEffect(() => {
    (async () => {
      const status = (await chrome.runtime.sendMessage({
        action: "getLicenseStatus",
      })) as LicenseStatus;
      setLicenseStatus(status);

      // Licensed customers don't need to wait for a network price lookup.
      if (!status.licensed) {
        void (chrome.runtime.sendMessage({ action: "getOffer" }) as Promise<Offer>)
          .then(setOffer)
          .catch(() => setOffer(null));
      }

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
      const enabled = status.hasAccess
        ? (savedSettings.subtitlesEnabled ?? false)
        : false;
      if (!status.hasAccess) await chrome.storage.local.set({ subtitlesEnabled: false });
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
      if (
        savedSettings.showChangelog &&
        savedSettings.previousVersion &&
        savedSettings.previousVersion !== chrome.runtime.getManifest().version
      ) {
        setShowChangelog(true);
        setPreviousVersion(savedSettings.previousVersion as string | undefined);
      }

      if (enabled) {
        checkVideoAndLoadOptions();
      }
    })();
  }, []);

  const startCheckout = async () => {
    setLicenseBusy(true);
    setLicenseError("");
    try {
      const result = await chrome.runtime.sendMessage({ action: "createCheckout" });
      if (!result?.url) throw new Error(result?.error || "Unable to start checkout");
      await chrome.tabs.create({ url: result.url });
    } catch (error) {
      setLicenseError(error instanceof Error ? error.message : "Unable to start checkout");
    } finally {
      setLicenseBusy(false);
    }
  };

  const activateEnteredLicense = async () => {
    setLicenseBusy(true);
    setLicenseError("");
    try {
      const status = (await chrome.runtime.sendMessage({
        action: "activateLicense",
        licenseKey,
      })) as LicenseStatus;
      if (!status.licensed) throw new Error("That license key is not valid");
      setLicenseStatus(status);
      setLicenseKey("");
    } catch (error) {
      setLicenseError(error instanceof Error ? error.message : "Unable to activate license");
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleCloseChangelog = async () => {
    setShowChangelog(false);
    // Mark changelog as seen
    await chrome.storage.local.set({ showChangelog: false });
    // Clear the badge
    await chrome.action.setBadgeText({ text: "" });
  };

  const openPage = async (page: "dashboard.html" | "settings.html") => {
    await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    window.close();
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
          setShowSubtitleSelect(response.subtitleOptions.length > 1);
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
                : response.licenseRequired
                  ? "License required"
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
    <div className={`relative flex w-[320px] flex-col overflow-hidden rounded-2xl bg-stone-50 text-slate-900 font-sans ${showChangelog ? "min-h-[360px]" : ""}`}>
      {/* Changelog Overlay */}
      {showChangelog && (
        <Changelog
          previousVersion={previousVersion}
          onClose={handleCloseChangelog}
        />
      )}

      {/* Header */}
      <div className="px-4 py-4 border-b border-stone-200 bg-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-semibold leading-tight">
              Lingon
            </h1>
          </div>
          <nav aria-label="Lingon pages" className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void openPage("dashboard.html")}
            aria-label="Statistics"
            title="Statistics"
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-stone-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <BarChart3 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void openPage("settings.html")}
            aria-label="Settings"
            title="Settings"
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-stone-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
          </nav>
        </div>
      </div>

      <div className="flex-1 p-4 flex flex-col gap-4">
        {licenseStatus?.trialActive && (
          <div className="flex flex-col gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
            <div className="flex items-center justify-between gap-2">
              <span>3-day free trial: {Math.max(1, Math.ceil((licenseStatus.trialEndsAt - Date.now()) / 86400000))} days left</span>
              <button type="button" onClick={startCheckout} disabled={licenseBusy || !offer} className="font-semibold underline disabled:opacity-50">Buy for {offer?.displayPrice ?? "…"}</button>
            </div>
            <button type="button" onClick={() => setShowLicenseEntry((shown) => !shown)} className="self-start text-[11px] font-medium text-orange-800 underline">Already purchased?</button>
            {showLicenseEntry && (
              <div className="flex gap-2">
                <input value={licenseKey} onChange={(event) => setLicenseKey(event.target.value)} placeholder="LINGON-XXXX-…" className="min-w-0 flex-1 rounded-md border border-orange-200 bg-white px-2 py-2 text-xs text-slate-900" />
                <button type="button" disabled={licenseBusy || !licenseKey.trim()} onClick={activateEnteredLicense} className="rounded-md bg-orange-600 px-3 text-xs font-semibold text-white disabled:opacity-50">Activate</button>
              </div>
            )}
            {licenseError && <p className="text-xs text-rose-700">{licenseError}</p>}
          </div>
        )}

        {licenseStatus && !licenseStatus.hasAccess && (
          <section className="flex flex-col gap-3 rounded-xl border border-orange-200 bg-white p-4 text-center">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Your free trial has ended</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">Unlock Lingon permanently for {offer?.displayPrice ?? "the displayed price"}. No subscription or account.</p>
            </div>
            <button type="button" disabled={licenseBusy || !offer} onClick={startCheckout} className="rounded-lg bg-orange-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50">
              {licenseBusy ? "Opening…" : `Unlock for ${offer?.displayPrice ?? "…"}`}
            </button>
            <div className="flex gap-2">
              <input value={licenseKey} onChange={(event) => setLicenseKey(event.target.value)} placeholder="LINGON-XXXX-…" className="min-w-0 flex-1 rounded-md border border-stone-300 px-2 py-2 text-xs" />
              <button type="button" disabled={licenseBusy || !licenseKey.trim()} onClick={activateEnteredLicense} className="rounded-md border border-stone-300 px-3 text-xs font-medium disabled:opacity-50">Activate</button>
            </div>
            {licenseError && <p className="text-xs text-rose-700">{licenseError}</p>}
          </section>
        )}

        {/* Status Message */}
        {videoStatus.text && (
          <div
            className={`text-xs font-medium px-3 py-2 rounded-md border ${getStatusStyles(videoStatus.type)}`}
          >
            {videoStatus.text}
          </div>
        )}

        {/* Main Controls Section */}
        {licenseStatus?.hasAccess && <section className="flex flex-col gap-3">
          {/* Enable Subtitles Toggle */}
          <div className="py-1">
            <div className="flex items-center justify-between">
                <label htmlFor="subtitlesEnabled" className="text-sm font-medium text-slate-900">
                  Bilingual subtitles
                </label>
              <label className="relative inline-block w-11 h-6">
                <input
                  id="subtitlesEnabled"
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
          {showSubtitleSelect && subtitleOptions.length > 1 && (
            <div className="border-t border-stone-200 pt-3">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="subtitleSelect"
                  className="text-xs font-medium text-slate-600"
                >
                  Track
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
        </section>}

        {/* Translation Settings Section */}
        {licenseStatus?.hasAccess && subtitlesEnabled && (
          <section className="flex flex-col gap-3 border-t border-stone-200 pt-4">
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
                  Text size
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    id="fontSize"
                    value={fontScale}
                    min={0.5}
                    max={3}
                    step={0.1}
                    onChange={(e) => handleFontScaleChange(e)}
                    className="w-[164px] accent-slate-900"
                  />
                </div>
              </div>
            </div>
          </section>
        )}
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
