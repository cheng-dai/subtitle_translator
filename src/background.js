import { recordWatchProgress, recordSubtitleReplay } from "./analytics-store.js";

const DEFAULT_TARGET_LANGUAGE = "en";
// SVT Play and UR Play only publish Swedish subtitle tracks.
const DEFAULT_SOURCE_LANGUAGE = "sv";
const YOUTUBE_CAPTION_SCHEME = "youtube-caption:";
const MAX_CACHE_SIZE = 1000;
const CACHE_RETAIN_COUNT = 500;
const DEBUG_LOGS = false;
const LICENSING_API =
  "https://tuhpfbwxxwwvzctmvxuc.supabase.co/functions/v1";
// The trial starts the first time Lingon shows subtitles, not at install, so
// someone who installs midweek and watches at the weekend gets the whole week.
const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const LICENSE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
// When the license server can't answer (an outage, an error, no connection),
// a buyer keeps access on their last successful check for this long. Only a
// clear "no" from the server takes access away (docs/decisions.md).
const LICENSE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

const tabState = new Map();
const explanationCache = new Map();
const pendingExplanations = new Map();
let analyticsWriteQueue = Promise.resolve();

function enqueueAnalyticsWrite(payload) {
  const operation = analyticsWriteQueue.then(() =>
    payload.action === "recordSubtitleReplay"
      ? recordSubtitleReplay(chrome.storage.local, payload)
      : recordWatchProgress(chrome.storage.local, payload),
  );
  analyticsWriteQueue = operation.catch(() => undefined);
  return operation;
}

function debugLog(...args) {
  if (DEBUG_LOGS) {
    console.log(...args);
  }
}

async function ensureLicensingIdentity() {
  const stored = await chrome.storage.local.get([
    "trialStartedAt",
    "licenseInstallationId",
  ]);
  const updates = {};
  if (!stored.licenseInstallationId) {
    updates.licenseInstallationId = crypto.randomUUID();
  }
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);
  return { ...stored, ...updates };
}

async function startTrialIfNeeded() {
  const { trialStartedAt } = await chrome.storage.local.get("trialStartedAt");
  if (trialStartedAt) return trialStartedAt;
  const startedAt = Date.now();
  await chrome.storage.local.set({ trialStartedAt: startedAt });
  return startedAt;
}

async function validateStoredLicense(force = false) {
  const identity = await ensureLicensingIdentity();
  const stored = await chrome.storage.local.get([
    "licenseKey",
    "licenseValidatedAt",
  ]);
  if (!stored.licenseKey) return false;
  if (
    !force &&
    stored.licenseValidatedAt &&
    Date.now() - stored.licenseValidatedAt < LICENSE_CACHE_MS
  ) return true;

  const response = await fetch(`${LICENSING_API}/validate-license`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      licenseKey: stored.licenseKey,
      installationId: identity.licenseInstallationId,
    }),
  });
  const result = await response.json().catch(() => null);
  if (response.ok && result?.valid === true) {
    await chrome.storage.local.set({ licenseValidatedAt: Date.now() });
    return true;
  }
  // validate-license answers 400 for a malformed key and 403 for a refunded
  // or over-used one. A 500 also says valid: false, but only means it failed.
  if ((response.status === 400 || response.status === 403) && result?.valid === false) {
    await chrome.storage.local.remove("licenseValidatedAt");
    return false;
  }
  throw new Error(result?.error || `License check failed (${response.status})`);
}

async function getLicenseStatus(forceValidation = false) {
  const identity = await ensureLicensingIdentity();
  let licensed = false;
  let validationError = null;
  try {
    licensed = await validateStoredLicense(forceValidation);
  } catch (error) {
    validationError = error.message || String(error);
    const cached = await chrome.storage.local.get("licenseValidatedAt");
    licensed = Boolean(
      cached.licenseValidatedAt &&
      Date.now() - cached.licenseValidatedAt < LICENSE_GRACE_MS,
    );
  }
  const trialStarted = Boolean(identity.trialStartedAt);
  const trialEndsAt = trialStarted ? identity.trialStartedAt + TRIAL_DURATION_MS : null;
  const inTrial = !trialStarted || Date.now() < trialEndsAt;
  return {
    hasAccess: licensed || inTrial,
    licensed,
    trialStarted,
    trialEndsAt,
    trialActive: !licensed && inTrial,
    validationError,
  };
}

// Usage stats (docs/specs/2026-12-19-usage-stats.md). One summary
// per active day, sent once the day is over, so the owner can see how many
// people really use Lingon and how many go from trial to paying. It never
// holds a URL, video, programme, subtitle text or watch time.
const USAGE_DAY_KEY = "usageDay";
const USAGE_PENDING_KEY = "usagePending";
const USAGE_ENABLED_KEY = "usageStatsEnabled";
const USAGE_SITES = { svt: "svt", urplay: "urplay", youtube: "youtube" };
// Records run one at a time: two at once would both read the old day and one
// would lose its change.
let usageQueue = Promise.resolve();

function usageDayOf(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function usageSiteOf(videoId = "") {
  return USAGE_SITES[String(videoId).split(":")[0]] ?? null;
}

function usageAccessOf(status) {
  if (status.licensed) return "paid";
  if (!status.trialStarted) return "not_started";
  return status.hasAccess ? "trial" : "ended";
}

async function usageStatsEnabled() {
  const stored = await chrome.storage.local.get(USAGE_ENABLED_KEY);
  return stored[USAGE_ENABLED_KEY] !== false;
}

function queueUsage(task) {
  usageQueue = usageQueue.then(task).catch((error) => debugLog("Usage stats:", error));
  return usageQueue;
}

// A finished day becomes the one pending report; an older unsent one is
// dropped, so a long offline spell sends one report, not a backlog.
async function finishUsageDay() {
  const stored = await chrome.storage.local.get(USAGE_DAY_KEY);
  const record = stored[USAGE_DAY_KEY];
  if (!record || record.day === usageDayOf()) return false;
  await chrome.storage.local.set({ [USAGE_PENDING_KEY]: record });
  await chrome.storage.local.remove(USAGE_DAY_KEY);
  return true;
}

async function sendPendingUsageReport() {
  if (!(await usageStatsEnabled())) return;
  const { [USAGE_PENDING_KEY]: pending } = await chrome.storage.local.get(USAGE_PENDING_KEY);
  if (!pending) return;
  const identity = await ensureLicensingIdentity();
  const response = await fetch(`${LICENSING_API}/usage-report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      installationId: identity.licenseInstallationId,
      day: pending.day,
      version: pending.version,
      access: pending.access,
      sites: pending.sites,
      lockedVideo: pending.lockedVideo,
      popupOpened: pending.popupOpened,
      clickedBuy: pending.clickedBuy,
    }),
  });
  // Kept on failure; the next finished day or browser start tries again.
  if (response.ok) await chrome.storage.local.remove(USAGE_PENDING_KEY);
}

function recordUsage(change) {
  return queueUsage(async () => {
    if (!(await usageStatsEnabled())) return;
    const dayFinished = await finishUsageDay();
    const stored = await chrome.storage.local.get(USAGE_DAY_KEY);
    const record = stored[USAGE_DAY_KEY] ?? {
      day: usageDayOf(), sites: [], lockedVideo: false, popupOpened: false, clickedBuy: false,
    };
    record.version = chrome.runtime.getManifest().version;
    record.access = usageAccessOf(await getLicenseStatus());
    if (change.site && !record.sites.includes(change.site)) record.sites = [...record.sites, change.site];
    for (const flag of ["lockedVideo", "popupOpened", "clickedBuy"]) {
      if (change[flag]) record[flag] = true;
    }
    await chrome.storage.local.set({ [USAGE_DAY_KEY]: record });
    if (dayFinished) await sendPendingUsageReport();
  });
}

// Always the current price, never a remembered one: the popup must never show
// a different price than checkout charges. Until it arrives the button says "Buy".
async function getOffer() {
  const response = await fetch(`${LICENSING_API}/get-offer`);
  const result = await response.json();
  if (!response.ok || !result.displayPrice) {
    throw new Error("Unable to load price");
  }
  return result;
}

async function activateLicense(licenseKey) {
  await chrome.storage.local.set({ licenseKey: licenseKey.trim().toUpperCase() });
  const status = await getLicenseStatus(true);
  // A key the server couldn't check stays saved and is checked again later.
  if (!status.licensed && !status.validationError) {
    await chrome.storage.local.remove(["licenseKey", "licenseValidatedAt"]);
  }
  return status;
}

// After paying, Stripe sends the buyer to the checkout-success page, which
// shows their license key. Lingon picks the key up from there, so nobody has
// to copy and paste it. The host permission for the licensing API lets the
// worker see that tab's URL; no other tabs are visible to it.
const CHECKOUT_SUCCESS_URL = `${LICENSING_API}/checkout-success`;
const LICENSE_KEY_PATTERN = /LINGON-(?:[A-F0-9]{4}-){4}[A-F0-9]{4}/;
const PURCHASE_RETRY_DELAY_MS = 2000;
const PURCHASE_ATTEMPTS = 5;
const purchasesInProgress = new Set();

function getCheckoutSessionFromUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (`${parsed.origin}${parsed.pathname}` !== CHECKOUT_SUCCESS_URL) return null;
  if (parsed.searchParams.get("cancelled") === "true") return null;
  const sessionId = parsed.searchParams.get("session_id");
  return sessionId?.startsWith("cs_") ? sessionId : null;
}

async function fetchPurchasedLicenseKey(sessionId) {
  const url = `${CHECKOUT_SUCCESS_URL}?session_id=${encodeURIComponent(sessionId)}&format=json`;
  for (let attempt = 1; attempt <= PURCHASE_ATTEMPTS; attempt += 1) {
    const response = await fetch(url);
    // 202: Stripe hasn't marked the payment paid yet.
    if (response.status !== 202) {
      if (!response.ok) return null;
      // Older versions of the page answer in plain text; the key is in it either way.
      const body = await response.text();
      return body.match(LICENSE_KEY_PATTERN)?.[0] ?? null;
    }
    if (attempt < PURCHASE_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, PURCHASE_RETRY_DELAY_MS));
    }
  }
  return null;
}

// Swap Stripe's plain-text page for Lingon's own thank-you page, which can
// show the key with a copy button. Only if the buyer is still on that page.
async function showPurchaseThanks(tabId) {
  if (tabId == null) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!getCheckoutSessionFromUrl(tab?.url ?? "")) return;
    await chrome.tabs.update(tabId, { url: chrome.runtime.getURL("purchased.html") });
  } catch (error) {
    console.warn("Could not open the thank-you page", error);
  }
}

async function activatePurchaseFromUrl(url, tabId = null) {
  const sessionId = getCheckoutSessionFromUrl(url);
  if (!sessionId || purchasesInProgress.has(sessionId)) return null;
  purchasesInProgress.add(sessionId);
  try {
    const { licensePurchaseSession } = await chrome.storage.local.get("licensePurchaseSession");
    if (licensePurchaseSession === sessionId) return null;
    // A browser that already has a working license keeps it.
    if ((await getLicenseStatus()).licensed) return null;
    const licenseKey = await fetchPurchasedLicenseKey(sessionId);
    if (!licenseKey) return null;
    const status = await activateLicense(licenseKey);
    if (status.licensed) {
      await chrome.storage.local.set({ licensePurchaseSession: sessionId });
      await showPurchaseThanks(tabId);
    }
    return status;
  } catch (error) {
    console.warn("Automatic license activation failed", error);
    return null;
  } finally {
    purchasesInProgress.delete(sessionId);
  }
}

// Lingon 2.0 registered its YouTube scripts at runtime, while YouTube was an
// optional permission. They now load from the manifest, so leftovers from an
// update would run every YouTube script twice.
const LEGACY_YOUTUBE_SCRIPT_IDS = ["youtube-bridge", "youtube-overlay"];

async function removeLegacyYouTubeScripts() {
  try {
    const registered = (await chrome.scripting.getRegisteredContentScripts({ ids: LEGACY_YOUTUBE_SCRIPT_IDS }))
      .map((script) => script.id);
    if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered });
  } catch (error) {
    console.warn("Unable to remove old YouTube scripts", error);
  }
}

function createEmptyState() {
  return {
    subtitles: [],
    cache: {},
    videoId: null,
    subtitleUrl: null,
    targetLanguage: null,
    sourceLanguage: DEFAULT_SOURCE_LANGUAGE,
    subtitleOptions: [],
    translator: null,
    translatorLanguages: null,
  };
}

function getSessionKeys(tabId) {
  return {
    videoId: `tab_${tabId}_videoId`,
    subtitleUrl: `tab_${tabId}_subtitleUrl`,
    targetLanguage: `tab_${tabId}_targetLanguage`,
    sourceLanguage: `tab_${tabId}_sourceLanguage`,
  };
}

async function getStoredTargetLanguage() {
  const stored = await chrome.storage.local.get("targetLanguage");
  return stored.targetLanguage || DEFAULT_TARGET_LANGUAGE;
}

async function getTabState(tabId) {
  if (tabState.has(tabId)) {
    return tabState.get(tabId);
  }

  const keys = getSessionKeys(tabId);
  const stored = await chrome.storage.session.get([
    keys.videoId,
    keys.subtitleUrl,
    keys.targetLanguage,
    keys.sourceLanguage,
  ]);

  const state = createEmptyState();
  state.videoId = stored[keys.videoId] || null;
  state.subtitleUrl = stored[keys.subtitleUrl] || null;
  state.sourceLanguage = stored[keys.sourceLanguage] || DEFAULT_SOURCE_LANGUAGE;
  state.targetLanguage =
    stored[keys.targetLanguage] || (await getStoredTargetLanguage());

  tabState.set(tabId, state);
  await persistTabState(tabId);
  return state;
}

async function persistTabState(tabId) {
  const state = tabState.get(tabId);
  if (!state) return;

  const keys = getSessionKeys(tabId);
  await chrome.storage.session.set({
    [keys.videoId]: state.videoId,
    [keys.subtitleUrl]: state.subtitleUrl,
    [keys.targetLanguage]: state.targetLanguage,
    [keys.sourceLanguage]: state.sourceLanguage,
  });
}

async function updateTabState(tabId, updates) {
  const state = await getTabState(tabId);
  Object.assign(state, updates);
  await persistTabState(tabId);
  return state;
}

function getVideoContextFromUrl(url = "") {
  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.replace(/^www\./, "");

    if (hostname === "svtplay.se") {
      const match = parsedUrl.pathname.match(/\/(?:video|klipp)\/([^/?]+)/);
      if (match) {
        return {
          provider: "svt",
          providerVideoId: match[1],
          videoId: `svt:${match[1]}`,
        };
      }
    }

    if (hostname === "urplay.se") {
      const match = parsedUrl.pathname.match(/\/program\/(\d+)(?:[-/]|$)/i);
      if (match) {
        return {
          provider: "urplay",
          providerVideoId: match[1],
          videoId: `urplay:${match[1]}`,
        };
      }
    }

    if (hostname === "youtube.com") {
      const id = getYouTubeVideoIdFromUrl(parsedUrl);
      if (id) {
        return { provider: "youtube", providerVideoId: id, videoId: `youtube:${id}` };
      }
    }
  } catch (error) {
    debugLog("Unable to parse video URL:", error);
  }

  return null;
}

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function getYouTubeVideoIdFromUrl(parsedUrl) {
  const id = parsedUrl.pathname === "/watch"
    ? parsedUrl.searchParams.get("v")
    : parsedUrl.pathname.match(/^\/live\/([^/?]+)/)?.[1];
  return YOUTUBE_VIDEO_ID.test(id || "") ? id : null;
}

function getVideoContextFromVideoId(videoId) {
  if (typeof videoId !== "string") return null;
  const match = videoId.match(/^(svt|urplay|youtube):(.+)$/);
  if (!match) return null;
  if (match[1] === "urplay" && !/^\d+$/.test(match[2])) return null;
  if (match[1] === "youtube" && !YOUTUBE_VIDEO_ID.test(match[2])) return null;

  return {
    provider: match[1],
    providerVideoId: match[2],
    videoId,
  };
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function getTabIdFromSender(sender) {
  if (sender.tab?.id != null) {
    return sender.tab.id;
  }

  const activeTab = await getActiveTab();
  return activeTab?.id ?? null;
}

async function getVideoContextForRequest(tabId, sender, request) {
  let context = getVideoContextFromVideoId(request.videoId);
  if (!context && sender.tab?.url) {
    context = getVideoContextFromUrl(sender.tab.url);
  }

  if (!context) {
    const activeTab = await getActiveTab();
    context = getVideoContextFromUrl(activeTab?.url);
  }

  if (!context) {
    try {
      const pageContext = await chrome.tabs.sendMessage(tabId, {
        action: "getVideoContext",
      });
      context = getVideoContextFromVideoId(pageContext?.videoId);
    } catch (error) {
      debugLog("Unable to read video context from page:", error);
    }
  }

  return context;
}

// Map caption language tags (YouTube uses some legacy and script-based codes)
// to tags Chrome's Translator API understands.
function normalizeLanguageCode(code) {
  const value = String(code || "").trim().replace(/_/g, "-");
  if (!value) return DEFAULT_SOURCE_LANGUAGE;
  const lower = value.toLowerCase();
  const legacy = { iw: "he", in: "id", ji: "yi", jw: "jv", "zh-cn": "zh", "zh-sg": "zh" };
  if (legacy[lower]) return legacy[lower];
  if (lower === "zh-hans" || lower.startsWith("zh-hans-")) return "zh";
  if (lower === "zh-hant" || lower.startsWith("zh-hant-") || lower === "zh-tw" || lower === "zh-hk") {
    return "zh-Hant";
  }
  return value;
}

function getBaseLanguage(code) {
  return normalizeLanguageCode(code).split("-")[0].toLowerCase();
}

// The original is already in the viewer's language, so there is nothing to translate.
function isSameLanguage(sourceLanguage, targetLanguage) {
  const source = normalizeLanguageCode(sourceLanguage).toLowerCase();
  const target = normalizeLanguageCode(targetLanguage).toLowerCase();
  if (source === target) return true;
  // Simplified and Traditional Chinese are different targets.
  if (getBaseLanguage(source) === "zh") return false;
  return getBaseLanguage(source) === getBaseLanguage(target);
}

function getLanguageCandidates(code) {
  const normalized = normalizeLanguageCode(code);
  const base = normalized.split("-")[0];
  return [...new Set([normalized, base])];
}

// Model loads in progress, per tab: { languages, promise }.
const translatorLoads = new Map();

async function initTranslator(tabId, targetLanguage = null, forceRecreate = false) {
  const state = await getTabState(tabId);
  const nextLanguage =
    targetLanguage || state.targetLanguage || (await getStoredTargetLanguage());
  const sourceLanguage = state.sourceLanguage || DEFAULT_SOURCE_LANGUAGE;
  const languages = `${sourceLanguage}>${nextLanguage}`;

  if (state.translator && state.translatorLanguages === languages && !forceRecreate) {
    return true;
  }

  if (!("Translator" in self)) {
    console.error("Translator API not available");
    return false;
  }

  // Cues that arrive while a model downloads wait for that download rather
  // than each starting their own and reporting progress over one another.
  const pending = translatorLoads.get(tabId);
  if (pending?.languages === languages && !forceRecreate) return pending.promise;

  const promise = loadTranslator(tabId, state, sourceLanguage, nextLanguage);
  translatorLoads.set(tabId, { languages, promise });
  try {
    return await promise;
  } finally {
    if (translatorLoads.get(tabId)?.promise === promise) translatorLoads.delete(tabId);
  }
}


async function loadTranslator(tabId, state, sourceLanguage, nextLanguage) {
  const languages = `${sourceLanguage}>${nextLanguage}`;
  // The first translation into a language downloads its model, which can take
  // a minute; without a word the overlay just looks broken.
  const announce = (status, extra = {}) =>
    sendToTab(tabId, { action: "translationModelStatus", status, ...extra, sourceLanguage, targetLanguage: nextLanguage });
  let downloading = false;

  state.translator = null;
  for (const candidateSource of getLanguageCandidates(sourceLanguage)) {
    for (const candidateTarget of getLanguageCandidates(nextLanguage)) {
      try {
        const availability = await Translator.availability?.({
          sourceLanguage: candidateSource,
          targetLanguage: candidateTarget,
        }).catch(() => null);
        let progress = -1;
        const reportProgress = (loaded) => {
          const percent = Math.floor(Math.min(1, Math.max(0, Number(loaded) || 0)) * 100);
          if (percent === progress) return;
          progress = percent;
          announce("downloading", { progress });
        };
        if (availability === "downloadable" || availability === "downloading") {
          downloading = true;
          reportProgress(0);
        }
        const translator = await Translator.create({
          sourceLanguage: candidateSource,
          targetLanguage: candidateTarget,
          monitor(monitor) {
            monitor.addEventListener("downloadprogress", (event) => {
              downloading = true;
              reportProgress(event.loaded);
            });
          },
        });
        // Switching to a track in another language while the model loaded makes this one stale.
        if ((state.sourceLanguage || DEFAULT_SOURCE_LANGUAGE) !== sourceLanguage) {
          translator.destroy?.();
          if (downloading) announce("cancelled");
          return false;
        }
        state.translator = translator;
        state.translatorLanguages = languages;
        state.targetLanguage = nextLanguage;
        await persistTabState(tabId);
        if (downloading) announce("ready");
        return true;
      } catch (error) {
        debugLog("Translator unavailable for", candidateSource, candidateTarget, error);
      }
    }
  }

  console.error(`No translation model available for ${sourceLanguage} → ${nextLanguage}`);
  state.translatorLanguages = null;
  if (downloading) announce("failed");
  return false;
}

function parseWebVTTTime(timeStr) {
  const parts = timeStr.trim().split(":");
  if (parts.length < 2 || parts.length > 3) return 0;

  const seconds = Number(parts.pop());
  const minutes = Number(parts.pop());
  const hours = parts.length ? Number(parts.pop()) : 0;
  if (![hours, minutes, seconds].every(Number.isFinite)) return 0;

  return hours * 3600 + minutes * 60 + seconds;
}

function cleanSubtitleText(text) {
  if (!text) return text;
  return text.replace(/<[^>]*>/g, "").trim();
}

function parseWebVTT(vttContent, timeOffset = 0) {
  const lines = vttContent.replace(/\r/g, "").split("\n");
  const subtitles = [];
  let currentSubtitle = null;
  let skippingNote = false;

  for (const rawLine of lines) {
    const line = rawLine
      .replace(
        /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
        "",
      )
      .trim();

    if (!line) {
      skippingNote = false;
      continue;
    }

    if (line === "WEBVTT" || /^[a-f0-9]{32}$/i.test(line)) {
      continue;
    }

    if (line.startsWith("NOTE")) {
      skippingNote = true;
      continue;
    }

    if (skippingNote) {
      continue;
    }

    const timeMatch = line.match(
      /((?:\d{2}:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d{2}:)?\d{2}:\d{2}\.\d{3})/,
    );

    if (timeMatch) {
      if (currentSubtitle) {
        subtitles.push(currentSubtitle);
      }

      currentSubtitle = {
        startTime: parseWebVTTTime(timeMatch[1]) + timeOffset,
        endTime: parseWebVTTTime(timeMatch[2]) + timeOffset,
        text: "",
      };
      continue;
    }

    if (currentSubtitle) {
      const cleanedLine = cleanSubtitleText(line);
      if (cleanedLine) {
        currentSubtitle.text +=
          (currentSubtitle.text ? "\n" : "") + cleanedLine;
      }
    }
  }

  if (currentSubtitle) {
    subtitles.push(currentSubtitle);
  }

  return subtitles;
}

// YouTube "json3" captions. Auto-generated tracks roll: each line stays on
// screen while the next one appears, so a line ends when the next one starts.
// YouTube marks a change of speaker with ">>"; SVT's subtitles start the new
// speaker's line with a dash, which reads better and translates cleanly.
function markSpeakerChanges(text) {
  if (!text.includes(">>")) return text;
  return text
    .split(">>")
    .map((part, index) => {
      const words = part.trim();
      return words && index > 0 ? `–${words}` : words;
    })
    .filter(Boolean)
    .join("\n");
}

function parseYouTubeCaptions(body) {
  if (typeof body !== "string" || !body.trim()) return [];
  if (body.trimStart().startsWith("WEBVTT")) return parseWebVTT(body);

  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return [];
  }

  const cues = [];
  for (const event of data?.events || []) {
    if (!Array.isArray(event.segs) || !Number.isFinite(event.tStartMs)) continue;
    let text = event.segs
      .map((segment) => segment?.utf8 || "")
      .join("")
      .replace(/\u200b/g, "")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    text = markSpeakerChanges(text);
    if (!text) continue;
    const startTime = event.tStartMs / 1000;
    const duration = Number.isFinite(event.dDurationMs) ? event.dDurationMs : 0;
    cues.push({ startTime, endTime: startTime + duration / 1000, text });
  }

  cues.sort((a, b) => a.startTime - b.startTime);
  const merged = [];
  for (const cue of cues) {
    const previous = merged[merged.length - 1];
    // Two lines starting together are one caption (e.g. two speakers).
    if (previous && Math.abs(previous.startTime - cue.startTime) < 0.001) {
      if (!previous.text.split("\n").includes(cue.text)) previous.text += `\n${cue.text}`;
      previous.endTime = Math.max(previous.endTime, cue.endTime);
      continue;
    }
    if (previous && previous.endTime > cue.startTime) previous.endTime = cue.startTime;
    merged.push({ ...cue });
  }
  return merged.filter((cue) => cue.endTime > cue.startTime);
}

function makeYouTubeCaptionUrl(videoId, track) {
  const params = new URLSearchParams({ v: videoId, lang: track.languageCode });
  if (track.kind === "asr") params.set("kind", "asr");
  return `${YOUTUBE_CAPTION_SCHEME}?${params}`;
}

function parseYouTubeCaptionUrl(subtitleUrl) {
  if (typeof subtitleUrl !== "string" || !subtitleUrl.startsWith(YOUTUBE_CAPTION_SCHEME)) {
    return null;
  }
  const params = new URLSearchParams(subtitleUrl.slice(YOUTUBE_CAPTION_SCHEME.length));
  const videoId = params.get("v");
  const languageCode = params.get("lang");
  if (!YOUTUBE_VIDEO_ID.test(videoId || "") || !languageCode) return null;
  return { videoId, languageCode, kind: params.get("kind") === "asr" ? "asr" : "" };
}

// Prefer human captions in the spoken language (the auto-generated track tells
// us which language is spoken), then the auto-generated track, then the rest.
function toYouTubeSubtitleOptions(videoId, tracks) {
  const spokenLanguage = tracks.find((track) => track.kind === "asr")?.languageCode;
  const rank = (track) => {
    if (track.kind !== "asr" && spokenLanguage && getBaseLanguage(track.languageCode) === getBaseLanguage(spokenLanguage)) return 0;
    if (track.kind === "asr") return 1;
    return 2;
  };
  return tracks
    .filter((track) => track && typeof track.languageCode === "string")
    .map((track, index) => ({ track, index }))
    .sort((a, b) => rank(a.track) - rank(b.track) || a.index - b.index)
    .map(({ track }) => ({
      url: makeYouTubeCaptionUrl(videoId, track),
      label: track.name || track.languageCode,
      language: track.languageCode,
      kind: track.kind === "asr" ? "asr" : "",
    }));
}

// YouTube labels a track with the language the uploader set for the video, not
// the language of its words: SVT's uploads carry Swedish auto-generated captions
// labelled English. One line is easily mistaken (Swedish reads as Norwegian), so
// the detector sees a stretch of the track and only a confident answer counts.
const LANGUAGE_SAMPLE_MAX_CHARS = 2000;
const LANGUAGE_SAMPLE_MIN_CHARS = 80;
const LANGUAGE_MIN_CONFIDENCE = 0.9;

async function detectSubtitleLanguage(subtitles, labelledLanguage) {
  if (typeof LanguageDetector === "undefined") return labelledLanguage;
  const sample = subtitles
    .map((cue) => cue.text.replace(/>>/g, " "))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LANGUAGE_SAMPLE_MAX_CHARS);
  if (sample.length < LANGUAGE_SAMPLE_MIN_CHARS) return labelledLanguage;
  try {
    const detector = await LanguageDetector.create();
    const [best] = await detector.detect(sample);
    detector.destroy?.();
    if (
      best?.detectedLanguage &&
      best.detectedLanguage !== "und" &&
      best.confidence >= LANGUAGE_MIN_CONFIDENCE &&
      getBaseLanguage(best.detectedLanguage) !== getBaseLanguage(labelledLanguage)
    ) {
      return best.detectedLanguage;
    }
  } catch (error) {
    debugLog("Language detection failed", error);
  }
  return labelledLanguage;
}

// A track whose words turned out to be in another language is listed under
// that language; its URL still names the track YouTube knows.
function relabelDetectedTrack(option, detectedLanguage) {
  if (!detectedLanguage || getBaseLanguage(detectedLanguage) === getBaseLanguage(option.language)) {
    return option;
  }
  let name = detectedLanguage;
  try {
    name = new Intl.DisplayNames(["en"], { type: "language" }).of(detectedLanguage) || detectedLanguage;
  } catch {
    // Keep the code as the name.
  }
  return {
    ...option,
    language: detectedLanguage,
    label: option.kind === "asr" ? `${name} (auto-generated)` : name,
  };
}

function getSubtitleSourceLanguage(subtitleUrl, subtitleOptions = []) {
  const youtubeTrack = parseYouTubeCaptionUrl(subtitleUrl);
  if (youtubeTrack) return youtubeTrack.languageCode;
  const option = subtitleOptions.find((candidate) => candidate.url === subtitleUrl);
  return option?.language || DEFAULT_SOURCE_LANGUAGE;
}

async function sendToTab(tabId, message) {
  if (tabId == null) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    debugLog("Tab did not answer", message.action, error);
    return null;
  }
}

function parseHlsAttributeList(line) {
  const attributes = {};
  const value = line.slice(line.indexOf(":") + 1);
  const attributePattern = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/gi;
  let match;

  while ((match = attributePattern.exec(value))) {
    attributes[match[1].toUpperCase()] = match[2].replace(/^"|"$/g, "");
  }

  return attributes;
}

function resolveHlsUrl(reference, baseUrl) {
  const resolved = new URL(reference, baseUrl);
  const base = new URL(baseUrl);
  if (!resolved.search && base.search) resolved.search = base.search;
  return resolved.href;
}

function parseHlsSubtitleOptions(masterPlaylist, masterUrl) {
  return masterPlaylist
    .replace(/\r/g, "")
    .split("\n")
    .filter((line) => line.startsWith("#EXT-X-MEDIA:"))
    .map(parseHlsAttributeList)
    .filter(
      (attributes) =>
        attributes.TYPE === "SUBTITLES" &&
        attributes.URI &&
        (["sv", "swe"].includes(
          (attributes.LANGUAGE || "").toLowerCase(),
        ) || attributes.NAME?.toLowerCase().includes("svenska")),
    )
    .map((attributes) => ({
      url: resolveHlsUrl(attributes.URI, masterUrl),
      label: attributes.NAME || "Svenska",
      language: "sv",
    }));
}

async function fetchSubtitleOptions(videoContext, tabId) {
  if (videoContext.provider === "youtube") {
    // Caption tracks are only visible to the YouTube page itself.
    const response = await sendToTab(tabId, {
      action: "getYouTubeCaptionTracks",
      videoId: videoContext.providerVideoId,
    });
    const options = toYouTubeSubtitleOptions(videoContext.providerVideoId, response?.tracks || []);
    const detected = tabId == null ? {} : (await getTabState(tabId)).trackLanguages || {};
    return options.map((option) => relabelDetectedTrack(option, detected[option.url]));
  }

  if (videoContext.provider === "urplay") {
    const sourceResponse = await fetch(
      `https://media-api.urplay.se/config-streaming/v1/urplay/sources/${videoContext.providerVideoId}`,
    );
    if (!sourceResponse.ok) {
      throw new Error(`UR Play source request failed (${sourceResponse.status})`);
    }

    const sourceData = await sourceResponse.json();
    const masterUrl = sourceData.sources?.hls;
    if (!masterUrl) return [];

    const masterResponse = await fetch(masterUrl);
    if (!masterResponse.ok) {
      throw new Error(`UR Play playlist request failed (${masterResponse.status})`);
    }

    return parseHlsSubtitleOptions(await masterResponse.text(), masterUrl);
  }

  const response = await fetch(
    `https://video.svt.se/video/${videoContext.providerVideoId}`,
  );
  if (!response.ok) {
    throw new Error(`SVT video request failed with ${response.status}`);
  }

  const data = await response.json();
  return (data.subtitleReferences || []).filter((ref) => ref.language === "sv");
}

async function mapWithConcurrency(items, concurrency, callback) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await callback(items[index], index);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

function getWebVttTimestampOffset(vttContent) {
  const match = vttContent.match(
    /X-TIMESTAMP-MAP\s*=\s*LOCAL:([^,\s]+)\s*,\s*MPEGTS:(\d+)/i,
  );
  if (!match) return 0;
  return Number(match[2]) / 90000 - parseWebVTTTime(match[1]);
}

async function fetchHlsSubtitlePlaylist(playlistUrl, playlistContent) {
  const segmentUrls = playlistContent
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => resolveHlsUrl(line, playlistUrl));

  const segmentContents = await mapWithConcurrency(
    segmentUrls,
    6,
    async (segmentUrl) => {
      const response = await fetch(segmentUrl);
      if (!response.ok) {
        throw new Error(`Subtitle segment request failed (${response.status})`);
      }
      return response.text();
    },
  );

  const timestampOffsets = segmentContents.map(getWebVttTimestampOffset);
  const timelineOrigin = timestampOffsets.find((offset) => offset !== 0) || 0;
  const subtitleGroups = segmentContents.map((content, index) =>
    parseWebVTT(content, timestampOffsets[index] - timelineOrigin),
  );

  const seen = new Set();
  return subtitleGroups
    .flat()
    .sort((a, b) => a.startTime - b.startTime)
    .filter((subtitle) => {
      const key = `${subtitle.startTime.toFixed(3)}:${subtitle.endTime.toFixed(
        3,
      )}:${subtitle.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

async function fetchSubtitle(subtitleUrl, tabId = null) {
  if (!subtitleUrl) return [];

  const youtubeTrack = parseYouTubeCaptionUrl(subtitleUrl);
  if (youtubeTrack) {
    const response = await sendToTab(tabId, {
      action: "getYouTubeCaptionBody",
      ...youtubeTrack,
    });
    return parseYouTubeCaptions(response?.body);
  }

  try {
    const response = await fetch(subtitleUrl);
    if (!response.ok) {
      throw new Error(`Subtitle request failed with ${response.status}`);
    }

    const content = await response.text();
    if (content.trimStart().startsWith("#EXTM3U")) {
      return fetchHlsSubtitlePlaylist(subtitleUrl, content);
    }

    return parseWebVTT(content);
  } catch (error) {
    console.error("Error fetching subtitles:", error);
    return [];
  }
}

function makeCacheKey(state, subtitleIndex) {
  return [
    state.videoId || "",
    state.subtitleUrl || "",
    state.targetLanguage || DEFAULT_TARGET_LANGUAGE,
    subtitleIndex,
  ]
    .map((part) => encodeURIComponent(String(part)))
    .join(":");
}

async function cleanupCache(tabId) {
  const state = await getTabState(tabId);
  const entries = Object.entries(state.cache);
  if (entries.length <= MAX_CACHE_SIZE) return;

  const retainedEntries = entries
    .sort(([, a], [, b]) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, CACHE_RETAIN_COUNT);

  state.cache = Object.fromEntries(retainedEntries);
  await persistTabState(tabId);
}

async function translateSubtitleText(tabId, text) {
  const cleanedText = cleanSubtitleText(text);
  if (!cleanedText) {
    return { translatedText: text, cacheable: false };
  }

  let state = await getTabState(tabId);
  if (isSameLanguage(state.sourceLanguage || DEFAULT_SOURCE_LANGUAGE, state.targetLanguage || DEFAULT_TARGET_LANGUAGE)) {
    return { translatedText: "", cacheable: true };
  }
  if (!state.translator) {
    const translatorReady = await initTranslator(tabId);
    if (!translatorReady) {
      return { translatedText: cleanedText, cacheable: false };
    }
    state = await getTabState(tabId);
  }

  try {
    return {
      translatedText: await state.translator.translate(cleanedText),
      cacheable: true,
    };
  } catch (error) {
    console.error("Error translating subtitle:", error);
    state.translator = null;
    return { translatedText: cleanedText, cacheable: false };
  }
}

async function prefetchNextSubtitles(tabId, currentIndex, count) {
  const state = await getTabState(tabId);
  if (!state.videoId || !state.subtitleUrl) return;

  for (let offset = 1; offset <= count; offset += 1) {
    const nextIndex = currentIndex + offset;
    const nextSubtitle = state.subtitles[nextIndex];
    if (!nextSubtitle?.text) continue;

    const cacheKey = makeCacheKey(state, nextIndex);
    if (state.cache[cacheKey]) continue;

    translateSubtitleText(tabId, nextSubtitle.text).then(async (result) => {
      if (!result.cacheable) return;

      const latestState = await getTabState(tabId);
      if (makeCacheKey(latestState, nextIndex) !== cacheKey) {
        return;
      }

      latestState.cache[cacheKey] = {
        translatedText: result.translatedText,
        timestamp: Date.now(),
      };
      await cleanupCache(tabId);
    });
  }
}

// A track and the language of its words, found out before either is stored,
// so that no cue is translated from YouTube's label first.
async function fetchSubtitleTrack(subtitleUrl, tabId, labelledLanguage) {
  const subtitles = await fetchSubtitle(subtitleUrl, tabId);
  const sourceLanguage = parseYouTubeCaptionUrl(subtitleUrl)
    ? await detectSubtitleLanguage(subtitles, labelledLanguage)
    : labelledLanguage;
  return { subtitles, sourceLanguage };
}

function useSubtitleTrack(state, subtitleUrl, { subtitles, sourceLanguage }) {
  state.subtitles = subtitles;
  if (parseYouTubeCaptionUrl(subtitleUrl)) {
    state.trackLanguages = { ...state.trackLanguages, [subtitleUrl]: sourceLanguage };
  }
  if (sourceLanguage !== state.sourceLanguage) {
    Object.assign(state, { sourceLanguage, translator: null, translatorLanguages: null });
  }
}

async function ensureSubtitlesLoaded(tabId) {
  const state = await getTabState(tabId);
  if (state.subtitles.length > 0 || !state.subtitleUrl) {
    return state;
  }

  const subtitleUrl = state.subtitleUrl;
  const track = await fetchSubtitleTrack(subtitleUrl, tabId, state.sourceLanguage || DEFAULT_SOURCE_LANGUAGE);
  // The user may have picked another track meanwhile.
  if (state.subtitleUrl !== subtitleUrl) return state;
  useSubtitleTrack(state, subtitleUrl, track);
  await persistTabState(tabId);
  return state;
}

async function getCueForTime(tabId, time) {
  const state = await ensureSubtitlesLoaded(tabId);
  if (!state.videoId || state.subtitles.length === 0) {
    return null;
  }

  const subtitleIndex = state.subtitles.findIndex(
    (subtitle) => time >= subtitle.startTime && time < subtitle.endTime,
  );
  if (subtitleIndex === -1) {
    return null;
  }

  const cacheKey = makeCacheKey(state, subtitleIndex);
  const subtitle = state.subtitles[subtitleIndex];
  return {
    videoId: state.videoId,
    subtitleUrl: state.subtitleUrl,
    targetLanguage: state.targetLanguage,
    sourceLanguage: state.sourceLanguage || DEFAULT_SOURCE_LANGUAGE,
    cueId: cacheKey,
    startTime: subtitle.startTime,
    endTime: subtitle.endTime,
    previousStartTime: state.subtitles.slice(0, subtitleIndex).findLast(
      (candidate) => candidate.startTime < subtitle.startTime,
    )?.startTime ?? null,
    nextStartTime: state.subtitles.slice(subtitleIndex + 1).find(
      (candidate) => candidate.startTime > subtitle.startTime,
    )?.startTime ?? null,
    originalText: subtitle.text,
    translatedText: state.cache[cacheKey]?.translatedText || "",
    subtitleIndex,
  };
}

async function getSubtitleForTime(tabId, time) {
  const cue = await getCueForTime(tabId, time);
  if (!cue) return null;
  const state = await getTabState(tabId);
  const { cueId: cacheKey, subtitleIndex } = cue;
  const cached = state.cache[cacheKey];
  if (cached) {
    await prefetchNextSubtitles(tabId, subtitleIndex, 2);
    return { ...cue, translatedText: cached.translatedText };
  }

  const result = await translateSubtitleText(
    tabId,
    cue.originalText,
  );

  // A language/track/episode change can finish while translation is running.
  if (makeCacheKey(state, subtitleIndex) !== cacheKey) return null;

  if (result.cacheable) {
    state.cache[cacheKey] = {
      translatedText: result.translatedText,
      timestamp: Date.now(),
    };
    await cleanupCache(tabId);
  }

  await prefetchNextSubtitles(tabId, subtitleIndex, 2);
  // Translation failure must not repeat the original as a fake translation.
  return { ...cue, translatedText: result.cacheable ? result.translatedText : "" };
}

async function handleFetchSubtitleOptions(tabId, sender, request) {
  const videoContext = await getVideoContextForRequest(tabId, sender, request);
  if (!videoContext) {
    return { subtitleOptions: [] };
  }

  await updateTabState(tabId, { videoId: videoContext.videoId });
  const subtitleOptions = await fetchSubtitleOptions(videoContext, tabId);
  await updateTabState(tabId, { subtitleOptions });
  return { subtitleOptions };
}

async function handleLoadSubtitle(tabId, sender, request) {
  const videoContext = await getVideoContextForRequest(tabId, sender, request);
  const subtitleUrl = request.subtitleUrl;

  if (!videoContext) {
    return { loaded: false, error: "No video ID provided" };
  }

  if (!subtitleUrl) {
    return { loaded: false, error: "No subtitle URL provided" };
  }

  const state = await getTabState(tabId);
  const sourceChanged =
    videoContext.videoId !== state.videoId || subtitleUrl !== state.subtitleUrl;
  // The same track keeps the language detected when it was first loaded.
  const sourceLanguage = sourceChanged
    ? getSubtitleSourceLanguage(subtitleUrl, state.subtitleOptions)
    : state.sourceLanguage || getSubtitleSourceLanguage(subtitleUrl, state.subtitleOptions);
  const languageChanged = sourceLanguage !== state.sourceLanguage;

  await updateTabState(tabId, {
    videoId: videoContext.videoId,
    subtitleUrl,
    sourceLanguage,
    subtitles: sourceChanged ? [] : state.subtitles,
    cache: sourceChanged ? {} : state.cache,
    ...(languageChanged ? { translator: null, translatorLanguages: null } : {}),
  });

  const track = await fetchSubtitleTrack(subtitleUrl, tabId, sourceLanguage);
  useSubtitleTrack(state, subtitleUrl, track);
  await persistTabState(tabId);
  const { subtitles } = track;

  if (subtitles.length === 0) {
    return { loaded: false, error: "No subtitles found" };
  }

  await startTrialIfNeeded();
  void recordUsage({ site: usageSiteOf(videoContext.videoId) });
  return { loaded: true, subtitleCount: subtitles.length };
}

async function handleVideoFound(tabId, sender, request) {
  const videoContext = await getVideoContextForRequest(tabId, sender, request);
  if (!videoContext) {
    return { subtitleOptions: [] };
  }

  const state = await getTabState(tabId);
  if (state.videoId !== videoContext.videoId) {
    await updateTabState(tabId, {
      videoId: videoContext.videoId,
      subtitleUrl: null,
      subtitles: [],
      cache: {},
    });
  }

  const subtitleOptions = await fetchSubtitleOptions(videoContext, tabId);
  await updateTabState(tabId, { subtitleOptions });
  return { subtitleOptions };
}

async function handleTargetLanguageChange(tabId, request) {
  const targetLanguage = request.targetLanguage;
  if (!targetLanguage) {
    return { success: false, error: "No target language provided" };
  }

  await updateTabState(tabId, {
    cache: {},
    targetLanguage,
    translator: null,
    translatorLanguages: null,
  });

  const translatorReady = await initTranslator(tabId, targetLanguage, true);

  try {
    await chrome.tabs.sendMessage(tabId, { action: "refreshCurrentSubtitle" });
  } catch (error) {
    debugLog("Could not refresh current subtitle:", error);
  }

  return { success: translatorReady };
}

async function explainSubtitle(tabId, request) {
  const identity = await ensureLicensingIdentity();
  // Explain needs loaded subtitles, which start the trial; this only covers a race.
  const trialStartedAt = identity.trialStartedAt || await startTrialIfNeeded();
  if (Date.now() >= trialStartedAt + TRIAL_DURATION_MS) {
    return { error: "AI explanations are available during the free trial. Your trial has ended." };
  }
  const cue = Number.isFinite(request.time) ? await getCueForTime(tabId, request.time) : null;
  if (!cue || cue.videoId !== request.videoId || cue.cueId !== request.cueId) {
    return { error: "This subtitle has changed. Select the current subtitle and try again." };
  }
  const selectedText = typeof request.selectedText === "string" ? request.selectedText.trim() : "";
  const normalize = (text) => text.replace(/\s+/g, " ").trim();
  if (selectedText && ![cue.originalText, cue.translatedText].some((text) => normalize(text).includes(normalize(selectedText)))) {
    return { error: "Select a word or phrase from one subtitle line." };
  }
  const payload = {
    originalText: cue.originalText, translatedText: cue.translatedText,
    selectedText, targetLanguage: cue.targetLanguage, sourceLanguage: cue.sourceLanguage,
  };
  const cacheKey = JSON.stringify(payload);
  if (explanationCache.has(cacheKey)) return explanationCache.get(cacheKey);
  if (pendingExplanations.has(cacheKey)) return pendingExplanations.get(cacheKey);
  const pending = (async () => {
    try {
      const response = await fetch(`${LICENSING_API}/explain-subtitle`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, installationId: identity.licenseInstallationId, trialStartedAt }),
        signal: AbortSignal.timeout(25000),
      });
      const result = await response.json();
      if (!response.ok || typeof result.explanation !== "string" || !result.explanation.trim()) {
        return { error: result.error || "AI explanations are temporarily unavailable. Please try again." };
      }
      explanationCache.set(cacheKey, { explanation: result.explanation });
      if (explanationCache.size > 100) explanationCache.delete(explanationCache.keys().next().value);
      return explanationCache.get(cacheKey);
    } catch {
      return { error: "Couldn’t reach the explanation service. Check your connection and try again." };
    } finally {
      pendingExplanations.delete(cacheKey);
    }
  })();
  pendingExplanations.set(cacheKey, pending);
  return pending;
}

async function handleRuntimeMessage(request, sender) {
  if (request.action === "recordWatchProgress" || request.action === "recordSubtitleReplay") {
    return enqueueAnalyticsWrite(request);
  }
  if (request.action === "getLicenseStatus") {
    // Other callers ask too; only the popup's own request means it was opened.
    if (sender?.url?.startsWith(chrome.runtime.getURL("popup.html"))) {
      void recordUsage({ popupOpened: true });
    }
    return getLicenseStatus(Boolean(request.forceValidation));
  }
  if (request.action === "openWhatsNew") {
    return openWhatsNew();
  }
  if (request.action === "activateLicense") {
    return activateLicense(request.licenseKey || "");
  }
  if (request.action === "createCheckout") {
    void recordUsage({ clickedBuy: true });
    const identity = await ensureLicensingIdentity();
    // Hashed on the server, so a payment can be matched to its installation.
    const response = await fetch(`${LICENSING_API}/create-checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ installationId: identity.licenseInstallationId }),
    });
    const result = await response.json();
    if (!response.ok || !result.url) throw new Error("Unable to start checkout");
    return result;
  }
  if (request.action === "getOffer") {
    return getOffer();
  }

  if (request.action === "explainSubtitle") {
    // AI access is its own entitlement; lifetime subtitle licenses do not extend it.
    const tabId = sender.tab?.id;
    if (tabId == null) return { error: "Open a video to explain its subtitles." };
    return explainSubtitle(tabId, request);
  }

  // Sent while subtitles are off, so it must pass the license check below.
  if (request.action === "videoOpened") {
    const status = await getLicenseStatus();
    if (!status.hasAccess) void recordUsage({ site: usageSiteOf(request.videoId), lockedVideo: true });
    return { ok: true };
  }

  const licenseStatus = await getLicenseStatus();
  if (!licenseStatus.hasAccess) {
    if (request.action === "videoFound") {
      void recordUsage({ site: usageSiteOf(request.videoId), lockedVideo: true });
    }
    return { error: "License required", licenseRequired: true };
  }

  const tabId = await getTabIdFromSender(sender);
  if (tabId == null) {
    return { error: "No tab ID available" };
  }

  switch (request.action) {
    case "fetchSubtitleOptions":
      return handleFetchSubtitleOptions(tabId, sender, request);
    case "getSavedSubtitleSelection": {
      const storageKey = `selectedSubtitle_${request.videoId}`;
      const result = await chrome.storage.session.get([storageKey]);
      return { selectedSubtitle: result[storageKey] || null };
    }
    case "loadSubtitle":
      return handleLoadSubtitle(tabId, sender, request);
    case "getCurrentSubtitle":
      return getSubtitleForTime(tabId, request.time);
    case "getCurrentCue":
      return getCueForTime(tabId, request.time);
    case "videoFound":
      return handleVideoFound(tabId, sender, request);
    case "videoNotFound":
      return { success: true };
    case "changeTargetLanguage":
      return handleTargetLanguageChange(tabId, request);
    default:
      return { error: `Unknown action: ${request.action}` };
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handleRuntimeMessage(request, sender)
    .then(sendResponse)
    .catch((error) => {
      console.error("Error handling message:", request.action, error);
      sendResponse({ error: error.message || String(error) });
    });

  return true;
});

// Opened from the update note in the overlay. Seeing the page counts as reading
// the popup's "What's new" too, so the badge and the note both go away.
async function openWhatsNew() {
  await chrome.tabs.create({ url: chrome.runtime.getURL("whats-new.html") });
  await chrome.storage.local.set({ showChangelog: false });
  await chrome.storage.local.remove("updateNotice");
  await chrome.action.setBadgeText({ text: "" });
  return { success: true };
}

// "2.0.1" → "2.0". Patch versions update quietly: no update note, badge or
// new What's new, so a fix days after a big release doesn't bury its notes.
function releaseOf(version = "") {
  return version.split(".").slice(0, 2).join(".");
}

chrome.runtime.onInstalled.addListener((details) => {
  ensureLicensingIdentity();
  void removeLegacyYouTubeScripts();
  // Only the optional-permission flow used this.
  void chrome.storage.local.remove("youtubeAccessDeclined");
  if (details.reason === "install") {
    chrome.storage.local.remove("updateNotice");
    chrome.storage.local.set({
      showChangelog: false,
      previousVersion: null,
      // New users should see subtitles on their first video. Updates keep the
      // existing choice, so users who never toggled stay off.
      subtitlesEnabled: true,
    });
    return;
  }

  if (
    details.reason === "update" &&
    releaseOf(details.previousVersion) !== releaseOf(chrome.runtime.getManifest().version)
  ) {
    const version = chrome.runtime.getManifest().version;
    chrome.storage.local.set({
      showChangelog: true,
      previousVersion: details.previousVersion,
      // Shown once in the subtitle overlay the next time subtitles appear, so
      // people who never open the popup still hear about the update.
      updateNotice: { version, previousVersion: details.previousVersion },
    });
    chrome.action.setBadgeText({ text: "NEW" });
    chrome.action.setBadgeBackgroundColor({ color: "#2196F3" });
  }
});

chrome.runtime.onStartup?.addListener(() => {
  void queueUsage(async () => {
    if (!(await usageStatsEnabled())) return;
    await finishUsageDay();
    await sendPendingUsageReport();
  });
});

chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== "local" || changes[USAGE_ENABLED_KEY]?.newValue !== false) return;
  void queueUsage(() => chrome.storage.local.remove([USAGE_DAY_KEY, USAGE_PENDING_KEY]));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === "complete") {
    void activatePurchaseFromUrl(changeInfo.url || tab.url || "", tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);

  const keys = getSessionKeys(tabId);
  chrome.storage.session.remove([
    keys.videoId,
    keys.subtitleUrl,
    keys.targetLanguage,
    keys.sourceLanguage,
  ]);
});
