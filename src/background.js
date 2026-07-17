const DEFAULT_TARGET_LANGUAGE = "en";
const MAX_CACHE_SIZE = 1000;
const CACHE_RETAIN_COUNT = 500;
const DEBUG_LOGS = false;

const tabState = new Map();

function debugLog(...args) {
  if (DEBUG_LOGS) {
    console.log(...args);
  }
}

function createEmptyState() {
  return {
    subtitles: [],
    cache: {},
    videoId: null,
    subtitleUrl: null,
    targetLanguage: null,
    translator: null,
  };
}

function getSessionKeys(tabId) {
  return {
    videoId: `tab_${tabId}_videoId`,
    subtitleUrl: `tab_${tabId}_subtitleUrl`,
    targetLanguage: `tab_${tabId}_targetLanguage`,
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
  ]);

  const state = createEmptyState();
  state.videoId = stored[keys.videoId] || null;
  state.subtitleUrl = stored[keys.subtitleUrl] || null;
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
  });
}

async function updateTabState(tabId, updates) {
  const state = await getTabState(tabId);
  Object.assign(state, updates);
  await persistTabState(tabId);
  return state;
}

function getVideoIdFromUrl(url = "") {
  const match = url.match(/\/(?:video|klipp)\/([^/?]+)/);
  return match ? match[1] : null;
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

async function getVideoIdForRequest(sender, request) {
  if (request.videoId) {
    return request.videoId;
  }

  if (sender.tab?.url) {
    return getVideoIdFromUrl(sender.tab.url);
  }

  const activeTab = await getActiveTab();
  return getVideoIdFromUrl(activeTab?.url);
}

async function initTranslator(tabId, targetLanguage = null, forceRecreate = false) {
  const state = await getTabState(tabId);
  const nextLanguage =
    targetLanguage || state.targetLanguage || (await getStoredTargetLanguage());

  if (state.translator && state.targetLanguage === nextLanguage && !forceRecreate) {
    return true;
  }

  if (!("Translator" in self)) {
    console.error("Translator API not available");
    return false;
  }

  try {
    state.translator = await Translator.create({
      sourceLanguage: "sv",
      targetLanguage: nextLanguage,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => {
          debugLog("Translator download progress:", event);
        });
      },
    });
    state.targetLanguage = nextLanguage;
    await persistTabState(tabId);
    return true;
  } catch (error) {
    console.error("Error creating translator:", error);
    state.translator = null;
    return false;
  }
}

function parseWebVTTTime(timeStr) {
  const match = timeStr.match(/(\d{2,}):(\d{2}):(\d{2})\.(\d{3})/);
  if (!match) return 0;

  const [, hours, minutes, seconds, milliseconds] = match;
  return (
    Number.parseInt(hours, 10) * 3600 +
    Number.parseInt(minutes, 10) * 60 +
    Number.parseInt(seconds, 10) +
    Number.parseInt(milliseconds, 10) / 1000
  );
}

function cleanSubtitleText(text) {
  if (!text) return text;
  return text.replace(/<[^>]*>/g, "").trim();
}

function parseWebVTT(vttContent) {
  const lines = vttContent.split("\n");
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
      /(\d{2,}:\d{2}:\d{2}\.\d{3})\s+-->\s+(\d{2,}:\d{2}:\d{2}\.\d{3})/,
    );

    if (timeMatch) {
      if (currentSubtitle) {
        subtitles.push(currentSubtitle);
      }

      currentSubtitle = {
        startTime: parseWebVTTTime(timeMatch[1]),
        endTime: parseWebVTTTime(timeMatch[2]),
        text: "",
      };
      continue;
    }

    if (currentSubtitle) {
      const cleanedLine = cleanSubtitleText(line);
      if (cleanedLine) {
        currentSubtitle.text +=
          (currentSubtitle.text ? " " : "") + cleanedLine;
      }
    }
  }

  if (currentSubtitle) {
    subtitles.push(currentSubtitle);
  }

  return subtitles;
}

async function fetchSubtitleOptions(videoId) {
  try {
    const response = await fetch(`https://video.svt.se/video/${videoId}`);
    if (!response.ok) {
      throw new Error(`SVT video request failed with ${response.status}`);
    }

    const data = await response.json();
    return (data.subtitleReferences || []).filter((ref) => ref.language === "sv");
  } catch (error) {
    console.error("Error fetching subtitle options:", error);
    return [];
  }
}

async function fetchSubtitle(subtitleUrl) {
  if (!subtitleUrl) return [];

  try {
    const response = await fetch(subtitleUrl);
    if (!response.ok) {
      throw new Error(`Subtitle request failed with ${response.status}`);
    }

    return parseWebVTT(await response.text());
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

async function ensureSubtitlesLoaded(tabId) {
  const state = await getTabState(tabId);
  if (state.subtitles.length > 0 || !state.subtitleUrl) {
    return state;
  }

  state.subtitles = await fetchSubtitle(state.subtitleUrl);
  await persistTabState(tabId);
  return state;
}

async function getSubtitleForTime(tabId, time) {
  const state = await ensureSubtitlesLoaded(tabId);
  if (!state.videoId || state.subtitles.length === 0) {
    return null;
  }

  const subtitleIndex = state.subtitles.findIndex(
    (subtitle) => time + 0.5 >= subtitle.startTime && time <= subtitle.endTime,
  );
  if (subtitleIndex === -1) {
    return null;
  }

  const cacheKey = makeCacheKey(state, subtitleIndex);
  const cached = state.cache[cacheKey];
  if (cached) {
    await prefetchNextSubtitles(tabId, subtitleIndex, 2);
    return { translatedText: cached.translatedText };
  }

  const result = await translateSubtitleText(
    tabId,
    state.subtitles[subtitleIndex].text,
  );

  if (result.cacheable) {
    state.cache[cacheKey] = {
      translatedText: result.translatedText,
      timestamp: Date.now(),
    };
    await cleanupCache(tabId);
  }

  await prefetchNextSubtitles(tabId, subtitleIndex, 2);
  return { translatedText: result.translatedText };
}

async function handleFetchSubtitleOptions(tabId, sender, request) {
  const videoId = await getVideoIdForRequest(sender, request);
  if (!videoId) {
    return { subtitleOptions: [] };
  }

  await updateTabState(tabId, { videoId });
  return { subtitleOptions: await fetchSubtitleOptions(videoId) };
}

async function handleLoadSubtitle(tabId, sender, request) {
  const videoId = await getVideoIdForRequest(sender, request);
  const subtitleUrl = request.subtitleUrl;

  if (!videoId) {
    return { loaded: false, error: "No video ID provided" };
  }

  if (!subtitleUrl) {
    return { loaded: false, error: "No subtitle URL provided" };
  }

  const state = await getTabState(tabId);
  const sourceChanged =
    videoId !== state.videoId || subtitleUrl !== state.subtitleUrl;

  await updateTabState(tabId, {
    videoId,
    subtitleUrl,
    subtitles: sourceChanged ? [] : state.subtitles,
    cache: sourceChanged ? {} : state.cache,
  });

  const translatorReady = await initTranslator(tabId);
  if (!translatorReady) {
    return { loaded: false, error: "Translator not available" };
  }

  const subtitles = await fetchSubtitle(subtitleUrl);
  await updateTabState(tabId, { subtitles });

  if (subtitles.length === 0) {
    return { loaded: false, error: "No subtitles found" };
  }

  return { loaded: true, subtitleCount: subtitles.length };
}

async function handleVideoFound(tabId, sender, request) {
  const videoId = await getVideoIdForRequest(sender, request);
  if (!videoId) {
    return { subtitleOptions: [] };
  }

  await updateTabState(tabId, { videoId });

  const translatorReady = await initTranslator(tabId);
  if (!translatorReady) {
    return { subtitleOptions: [], error: "Translator not available" };
  }

  return { subtitleOptions: await fetchSubtitleOptions(videoId) };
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
  });

  const translatorReady = await initTranslator(tabId, targetLanguage, true);

  try {
    await chrome.tabs.sendMessage(tabId, { action: "refreshCurrentSubtitle" });
  } catch (error) {
    debugLog("Could not refresh current subtitle:", error);
  }

  return { success: translatorReady };
}

async function handleRuntimeMessage(request, sender) {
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

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.local.set({
      showChangelog: true,
      previousVersion: null,
    });
    return;
  }

  if (details.reason === "update") {
    chrome.storage.local.set({
      showChangelog: true,
      previousVersion: details.previousVersion,
    });
    chrome.action.setBadgeText({ text: "NEW" });
    chrome.action.setBadgeBackgroundColor({ color: "#2196F3" });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);

  const keys = getSessionKeys(tabId);
  chrome.storage.session.remove([
    keys.videoId,
    keys.subtitleUrl,
    keys.targetLanguage,
  ]);
});
