import { useState, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BarChart3, Settings } from "lucide-react";
import LanguageSelector, { getLanguageName, selectClassName } from "@/components/LanguageSelector";
import Changelog from "@/components/Changelog";
import HolidaySnow from "@/components/HolidaySnow";
import HolidayTree from "@/components/HolidayTree";
import PopupFooter from "@/components/PopupFooter";
import { getFeedbackUrl } from "@/data/feedback";
import { hasYouTubeAccess, isYouTubeUrl, requestYouTubeAccess } from "@/data/youtube-access";
import {
  REVIEW_PROMPT_KEY,
  REVIEW_URL,
  loadReviewPrompt,
  nextReviewPromptState,
  type ReviewPromptState,
} from "@/data/review-prompt";
import { getTrialStage, trialDaysLeft, trialEndDay, type LicenseStatus } from "@/data/trial";
import "./popup.css";

interface SubtitleOption {
  url: string;
  label: string;
}

interface Status {
  text: string;
  type?: "success" | "error" | "info";
}

interface Offer {
  amount: number;
  currency: string;
  displayPrice: string;
}

const feedbackUrl = getFeedbackUrl(chrome.runtime.getManifest().version);
const EMPTY: Status = { text: "" };

// Lingon's buttons: square, black for the one main action, outlined otherwise.
const primaryButton =
  "bg-neutral-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-wait";
const secondaryButton =
  "border border-neutral-900 bg-white px-3 py-2 text-xs font-medium text-neutral-900 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50";

// A message about one control, shown right under it. Always rendered, so
// screen readers already know the live region when the text changes.
const StatusLine = ({ status, id }: { status: Status; id?: string }) => (
  <p
    id={id}
    role="status"
    className={
      !status.text
        ? "sr-only"
        : status.type === "error"
          ? "border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800"
          : "text-xs leading-5 text-neutral-500"
    }
  >
    {status.text}
  </p>
);

// Success messages confirm and go; errors and hints stay until something changes.
function useClearSuccess(status: Status, setStatus: (status: Status) => void) {
  useEffect(() => {
    if (status.type !== "success") return;
    const timer = setTimeout(() => setStatus(EMPTY), 3000);
    return () => clearTimeout(timer);
  }, [status, setStatus]);
}

const Popup = () => {
  const [recentTargetLanguages, setRecentTargetLanguages] = useState<string[]>([]);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(false);
  const [subtitleOptions, setSubtitleOptions] = useState<SubtitleOption[]>([]);
  const [selectedSubtitleOption, setSelectedSubtitleOption] = useState("closed");
  const [targetLanguage, setTargetLanguage] = useState("en");
  const [isLanguageLoading, setIsLanguageLoading] = useState(false);
  const [videoDetected, setVideoDetected] = useState(false);
  const [pageStatus, setPageStatus] = useState<Status>(EMPTY);
  const [languageStatus, setLanguageStatus] = useState<Status>(EMPTY);
  const [trackStatus, setTrackStatus] = useState<Status>(EMPTY);
  const [showSubtitleSelect, setShowSubtitleSelect] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [licenseKey, setLicenseKey] = useState("");
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [licenseError, setLicenseError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [showLicenseEntry, setShowLicenseEntry] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  // "needed": the open tab is YouTube and Lingon hasn't been allowed there yet.
  const [youtubeAccess, setYouTubeAccess] = useState<"needed" | "granted" | "not-youtube">("not-youtube");
  const [reviewPrompt, setReviewPrompt] = useState<{ show: boolean; state: ReviewPromptState | undefined }>({ show: false, state: undefined });

  useClearSuccess(languageStatus, setLanguageStatus);
  useClearSuccess(trackStatus, setTrackStatus);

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
      void loadReviewPrompt(chrome.storage.local).then(setReviewPrompt).catch(() => undefined);

      if (
        savedSettings.showChangelog &&
        savedSettings.previousVersion &&
        savedSettings.previousVersion !== chrome.runtime.getManifest().version
      ) {
        setShowChangelog(true);
      }

      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const onYouTube = isYouTubeUrl(activeTab?.url);
      const youtubeAllowed = onYouTube && await hasYouTubeAccess();
      setYouTubeAccess(!onYouTube ? "not-youtube" : youtubeAllowed ? "granted" : "needed");

      if (enabled && (!onYouTube || youtubeAllowed)) {
        checkVideoAndLoadOptions(onYouTube);
      }
    })();
  }, []);

  // Chrome shows its own prompt; once allowed, the background loads Lingon
  // into this tab by reloading it.
  const enableYouTube = async () => {
    if (await requestYouTubeAccess()) {
      setYouTubeAccess("granted");
      window.close();
    }
  };

  const startCheckout = async () => {
    setCheckoutBusy(true);
    setCheckoutError("");
    try {
      const result = await chrome.runtime.sendMessage({ action: "createCheckout" });
      if (!result?.url) throw new Error("checkout");
      await chrome.tabs.create({ url: result.url });
    } catch {
      setCheckoutError("Couldn't open checkout. Check your connection and try again.");
    } finally {
      setCheckoutBusy(false);
    }
  };

  const activateEnteredLicense = async () => {
    if (!licenseKey.trim() || licenseBusy) return;
    setLicenseBusy(true);
    setLicenseError("");
    try {
      const status = (await chrome.runtime.sendMessage({
        action: "activateLicense",
        licenseKey,
      })) as LicenseStatus;
      if (!status.licensed) {
        setLicenseError(
          status.validationError
            ? "Couldn't check the key. Check your connection and try again."
            : "That key wasn't recognised. Copy it again from the page you saw after paying.",
        );
        return;
      }
      setLicenseStatus(status);
      setLicenseKey("");
    } catch {
      setLicenseError("Couldn't check the key. Check your connection and try again.");
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleReviewChoice = (choice: "review" | "feedback" | "later") => {
    const state = nextReviewPromptState(choice, reviewPrompt.state, Date.now());
    setReviewPrompt({ show: false, state });
    void chrome.storage.local.set({ [REVIEW_PROMPT_KEY]: state });
  };

  const handleCloseChangelog = async () => {
    setShowChangelog(false);
    await chrome.storage.local.set({ showChangelog: false });
    // Read here, so the overlay's update note has nothing left to say.
    await chrome.storage.local.remove("updateNotice");
    await chrome.action.setBadgeText({ text: "" });
  };

  const openPage = async (page: "dashboard.html" | "settings.html") => {
    await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    window.close();
  };

  // The background opens the page and clears the badge and update note, as
  // reading the notes panel does. Closing doesn't wait for it to answer.
  const openWhatsNew = () => {
    void chrome.runtime.sendMessage({ action: "openWhatsNew" }).catch(() => undefined);
    window.close();
  };

  const checkVideoAndLoadOptions = (onYouTube = youtubeAccess !== "not-youtube") => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const onSupportedSite = /^https:\/\/([^/]+\.)?(svtplay|urplay)\.se\//.test(tabs[0]?.url ?? "");
      chrome.tabs.sendMessage(
        tabs[0]?.id || 0,
        { action: "initialCheck" },
        (response) => {
          setVideoDetected(Boolean(response?.videoDetected));
          if (response && response.videoDetected) {
            loadSubtitleOptions(response.videoId);
          } else if (response && !response.videoDetected) {
            setPageStatus({ text: "Open a video to see subtitles", type: "info" });
          } else if (onYouTube || onSupportedSite) {
            // Lingon is allowed here, but this tab was open before it could load.
            setPageStatus({ text: "Reload this page to start Lingon", type: "info" });
          } else {
            setPageStatus({ text: "Open a video on SVT Play, UR Play or YouTube", type: "info" });
          }
        },
      );
    });
  };

  const loadSubtitleOptions = (videoId?: string) => {
    const timeout = setTimeout(() => {
      setPageStatus({ text: "Subtitles took too long to load. Reload the page and try again.", type: "error" });
      setShowSubtitleSelect(false);
    }, 10000);

    chrome.runtime.sendMessage(
      { action: "videoFound", videoId },
      (response) => {
        clearTimeout(timeout);
        if (chrome.runtime.lastError || !response) {
          console.error("Error loading subtitle options:", chrome.runtime.lastError);
          setPageStatus({ text: "Couldn't load subtitles. Reload the page and try again.", type: "error" });
          setShowSubtitleSelect(false);
          return;
        }

        if (response.subtitleOptions?.length > 0) {
          setSubtitleOptions(response.subtitleOptions);
          setShowSubtitleSelect(response.subtitleOptions.length > 1);
        } else if (response.error) {
          setPageStatus({
            text:
              response.error === "Translator not available"
                ? "Translation isn't available here. Lingon needs a recent Chrome on a computer."
                : "Couldn't load subtitles. Reload the page and try again.",
            type: "error",
          });
          setShowSubtitleSelect(false);
        } else {
          setPageStatus({ text: "This video has no subtitles", type: "info" });
          setShowSubtitleSelect(false);
        }
      },
    );
  };

  const handleSubtitleToggle = (enabled: boolean) => {
    setSubtitlesEnabled(enabled);
    chrome.storage.local.set({ subtitlesEnabled: enabled });

    if (enabled) {
      // On YouTube without access, the "Enable on YouTube" card says what to do.
      if (youtubeAccess !== "needed") checkVideoAndLoadOptions();
    } else {
      setShowSubtitleSelect(false);
      setPageStatus(EMPTY);
      setLanguageStatus(EMPTY);
      setTrackStatus(EMPTY);
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.tabs.sendMessage(tabs[0]?.id || 0, {
        action: "toggleSubtitles",
        enabled: enabled,
      });
    });
  };

  const handleSubtitleChange = (subtitleUrl: string) => {
    if (!subtitleUrl) return;
    setSelectedSubtitleOption(subtitleUrl);

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.storage.local.set({
        selectedSubtitleOption: subtitleUrl,
        selectedSubtitleUrl: subtitleUrl,
      });
      setTrackStatus({ text: "Switching subtitles…", type: "info" });

      chrome.tabs.sendMessage(
        tabs[0]?.id || 0,
        { action: "updateSubtitleTrack", subtitleUrl },
        (response) => {
          if (chrome.runtime.lastError || !response?.success) {
            console.error("Subtitle update failed:", chrome.runtime.lastError ?? response?.error);
            setTrackStatus({ text: "Couldn't switch subtitles. Reload the page and try again.", type: "error" });
            return;
          }
          setTrackStatus({ text: "Subtitles switched", type: "success" });
        },
      );
    });
  };

  // The status reflects what the background actually reports: the on-device
  // model can take a while to download, so a timer can't say it's done.
  const handleLanguageChange = async (langCode: string) => {
    const nextRecentTargetLanguages = [
      langCode,
      ...recentTargetLanguages.filter((code) => code !== langCode),
    ].slice(0, 3);
    const name = getLanguageName(langCode);

    setTargetLanguage(langCode);
    setRecentTargetLanguages(nextRecentTargetLanguages);
    chrome.storage.local.set({
      targetLanguage: langCode,
      recentTargetLanguages: nextRecentTargetLanguages,
    });

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    if (/svtplay\.se|urplay\.se|youtube\.com/.test(tab.url ?? "")) {
      chrome.tabs
        .sendMessage(tab.id, { action: "languageChanging", newLanguage: langCode })
        .catch(() => undefined);
    }

    setIsLanguageLoading(true);
    setLanguageStatus({ text: `Preparing ${name}…`, type: "info" });
    try {
      const result = await chrome.runtime.sendMessage({
        action: "changeTargetLanguage",
        targetLanguage: langCode,
      });
      if (!result?.success) throw new Error(result?.error);
      setLanguageStatus(videoDetected ? { text: `Translating into ${name}`, type: "success" } : EMPTY);
    } catch {
      setLanguageStatus({ text: `Couldn't load ${name}. Try again, or choose another language.`, type: "error" });
    } finally {
      setIsLanguageLoading(false);
    }
  };

  const selectedSubtitleValue =
    subtitleOptions.find((option) => option.url === selectedSubtitleOption)?.url ??
    subtitleOptions.find((option) => option.url.includes(selectedSubtitleOption))?.url ??
    subtitleOptions[0]?.url ??
    "";

  const stage = licenseStatus ? getTrialStage(licenseStatus) : null;
  const buyLabel = checkoutBusy ? "Opening…" : offer ? `Buy for ${offer.displayPrice}` : "Buy";

  const licenseForm = (id: string, autoFocus = false) => (
    <form
      className="flex flex-col gap-1.5 text-left"
      onSubmit={(event) => {
        event.preventDefault();
        void activateEnteredLicense();
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-neutral-600">License key</label>
      <div className="flex gap-2">
        <input
          id={id}
          name="licenseKey"
          value={licenseKey}
          onChange={(event) => setLicenseKey(event.target.value)}
          placeholder="LINGON-XXXX-…"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          aria-invalid={Boolean(licenseError)}
          aria-describedby={`${id}-help`}
          className="min-w-0 flex-1 border border-neutral-500 bg-white px-2 py-2 text-xs text-neutral-900 placeholder:text-neutral-500"
        />
        <button type="submit" disabled={licenseBusy || !licenseKey.trim()} className={secondaryButton}>
          {licenseBusy ? "Checking…" : "Activate"}
        </button>
      </div>
      <p id={`${id}-help`} role="status" className={`text-xs leading-5 ${licenseError ? "text-rose-700" : "text-neutral-500"}`}>
        {licenseError || "It was shown on the page after you paid."}
      </p>
    </form>
  );

  const alreadyPurchased = (id: string) => (
    <>
      <button
        type="button"
        onClick={() => setShowLicenseEntry((shown) => !shown)}
        aria-expanded={showLicenseEntry}
        aria-controls={`${id}-form`}
        className="-my-1 self-start py-1 text-xs text-neutral-500 underline underline-offset-2 hover:text-neutral-900"
      >
        Already purchased?
      </button>
      {showLicenseEntry && <div id={`${id}-form`}>{licenseForm(id, true)}</div>}
    </>
  );

  const checkoutNote = (
    <p className={`text-xs leading-5 ${checkoutError ? "text-rose-700" : "text-neutral-500"}`} role="status">
      {checkoutError || "Opens Stripe in a new tab. Lingon unlocks itself when you've paid."}
    </p>
  );

  const section = (children: ReactNode, label: string) => (
    <section aria-label={label} className="flex flex-col gap-2 border-t border-neutral-200 pt-4">
      {children}
    </section>
  );

  return (
    <div className={`relative flex w-[320px] flex-col overflow-hidden bg-white font-sans text-neutral-900 ${showChangelog ? "min-h-[540px]" : ""}`}>
      {showChangelog && <Changelog onClose={handleCloseChangelog} />}

      <header className="relative isolate flex items-center justify-between overflow-hidden border-b border-neutral-200 px-4 py-3">
        <HolidaySnow />
        <h1 className="flex items-center gap-2 text-sm font-medium">Lingon<HolidayTree /></h1>
        <nav aria-label="Lingon pages" className="flex items-center">
          <button
            type="button"
            onClick={() => void openPage("dashboard.html")}
            aria-label="Statistics"
            title="Statistics"
            className="p-2 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            <BarChart3 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void openPage("settings.html")}
            aria-label="Settings"
            title="Settings"
            className="p-2 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        </nav>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4">
        {stage === "ended" && (
          <section aria-labelledby="paywall-heading" className="flex flex-col gap-3 border border-neutral-200 p-4">
            <div className="text-center">
              <h2 id="paywall-heading" className="text-base font-medium">Your free trial has ended</h2>
              <p className="mt-1 text-xs leading-5 text-neutral-500">
                Unlock Lingon permanently{offer ? ` for ${offer.displayPrice}` : ""}. No subscription or account.
              </p>
            </div>
            <button type="button" disabled={checkoutBusy} onClick={startCheckout} className={`${primaryButton} py-2.5 text-sm`}>
              {checkoutBusy ? "Opening…" : offer ? `Unlock for ${offer.displayPrice}` : "Unlock Lingon"}
            </button>
            {checkoutNote}
            <div className="border-t border-neutral-200 pt-3">{licenseForm("paywall-key")}</div>
          </section>
        )}

        {stage === "last-day" && licenseStatus?.trialEndsAt && (
          <section aria-labelledby="last-day-heading" className="flex flex-col gap-3 border border-neutral-900 p-4">
            <div>
              <h2 id="last-day-heading" className="text-sm font-medium">
                Your free trial ends {trialEndDay(licenseStatus.trialEndsAt)}
              </h2>
              <p className="mt-1 text-xs leading-5 text-neutral-500">
                After that, subtitles stop until you unlock Lingon. One payment, no subscription.
              </p>
            </div>
            <button type="button" disabled={checkoutBusy} onClick={startCheckout} className={primaryButton}>
              {buyLabel}
            </button>
            {checkoutNote}
            {alreadyPurchased("last-day-key")}
          </section>
        )}

        {youtubeAccess === "needed" && (
          <section aria-labelledby="youtube-access-heading" className="border border-neutral-200 p-4">
            <h2 id="youtube-access-heading" className="text-sm font-medium">Use Lingon on YouTube</h2>
            <p className="mt-1 text-xs leading-relaxed text-neutral-500">
              Chrome will ask to let Lingon read and change youtube.com, so it can show subtitles there.
            </p>
            <button type="button" onClick={() => void enableYouTube()} className={`${primaryButton} mt-3`}>
              Enable on YouTube
            </button>
          </section>
        )}

        {licenseStatus?.hasAccess && (
          <section aria-label="Subtitles" className="flex flex-col gap-2">
            <div className="flex items-center justify-between py-1">
              <label htmlFor="subtitlesEnabled" className="text-sm font-medium">
                Bilingual subtitles
              </label>
              <span className="relative inline-block h-6 w-11">
                <input
                  id="subtitlesEnabled"
                  type="checkbox"
                  role="switch"
                  checked={subtitlesEnabled}
                  onChange={(e) => handleSubtitleToggle(e.target.checked)}
                  className="absolute h-0 w-0 opacity-0"
                />
                <label htmlFor="subtitlesEnabled" className="slider" aria-hidden="true" />
              </span>
            </div>
            <StatusLine status={pageStatus} />
          </section>
        )}

        {licenseStatus?.hasAccess && subtitlesEnabled && (
          <section aria-label="Languages" className="flex flex-col gap-4 border-t border-neutral-200 pt-4">
            <div className="flex flex-col gap-2">
              <LanguageSelector
                selectedLanguage={targetLanguage}
                handleLanguageChange={(code) => void handleLanguageChange(code)}
                isLanguageLoading={isLanguageLoading}
                recentTargetLanguages={recentTargetLanguages}
                describedBy="language-status"
              />
              <StatusLine status={languageStatus} id="language-status" />
            </div>

            {/* Below the language on purpose: the list arrives a moment after
                opening, and nothing the user reaches for should move then. */}
            {showSubtitleSelect && subtitleOptions.length > 1 && (
              <div className="flex flex-col gap-2">
                <label htmlFor="subtitleSelect" className="text-xs font-medium text-neutral-600">
                  Original subtitles
                </label>
                <select
                  id="subtitleSelect"
                  className={selectClassName}
                  value={selectedSubtitleValue}
                  onChange={(e) => handleSubtitleChange(e.target.value)}
                  aria-describedby="track-status"
                >
                  {subtitleOptions.map((option) => (
                    <option key={option.url} value={option.url}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <StatusLine status={trackStatus} id="track-status" />
              </div>
            )}
          </section>
        )}

        {(stage === "running" || stage === "not-started") && licenseStatus && section(
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{stage === "running" ? "Free trial" : "7-day free trial"}</p>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {stage === "running" && licenseStatus.trialEndsAt
                    ? trialDaysLeft(licenseStatus.trialEndsAt)
                    : "Starts when you watch"}
                </p>
              </div>
              <button type="button" disabled={checkoutBusy} onClick={startCheckout} className={`${secondaryButton} shrink-0`}>
                {buyLabel}
              </button>
            </div>
            {checkoutError && checkoutNote}
            {alreadyPurchased("trial-key")}
          </>,
          "Free trial",
        )}

        {stage === "licensed" && section(
          <p className="text-xs text-neutral-500">Lifetime license. Thank you for supporting Lingon.</p>,
          "License",
        )}

        {reviewPrompt.show && (
          <section aria-labelledby="review-heading" className="border border-neutral-200 p-4">
            <h2 id="review-heading" className="text-sm font-medium">Enjoying Lingon?</h2>
            <p className="mt-1 text-xs leading-relaxed text-neutral-500">
              A review helps other learners find it.{feedbackUrl && " Something not right? Tell me."}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href={REVIEW_URL}
                target="_blank"
                rel="noreferrer"
                onClick={() => handleReviewChoice("review")}
                className={primaryButton}
              >
                Leave a review
              </a>
              {feedbackUrl && (
                <a
                  href={feedbackUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => handleReviewChoice("feedback")}
                  className={secondaryButton}
                >
                  Send feedback
                </a>
              )}
              <button
                type="button"
                onClick={() => handleReviewChoice("later")}
                className="ml-auto px-1 py-1.5 text-xs text-neutral-500 hover:text-neutral-900"
              >
                Not now
              </button>
            </div>
          </section>
        )}
      </div>

      <PopupFooter version={chrome.runtime.getManifest().version} onOpenWhatsNew={openWhatsNew} />
    </div>
  );
};

const container = document.getElementById("popup");
if (container) {
  const root = createRoot(container);
  root.render(<Popup />);
}
