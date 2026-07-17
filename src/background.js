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
  } catch (error) {
    debugLog("Unable to parse video URL:", error);
  }

  return null;
}

function getVideoContextFromVideoId(videoId) {
  if (typeof videoId !== "string") return null;
  const match = videoId.match(/^(svt|urplay):(.+)$/);
  if (!match) return null;
  if (match[1] === "urplay" && !/^\d+$/.test(match[2])) return null;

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
          (currentSubtitle.text ? " " : "") + cleanedLine;
      }
    }
  }

  if (currentSubtitle) {
    subtitles.push(currentSubtitle);
  }

  return subtitles;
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

async function fetchSubtitleOptions(videoContext) {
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

async function fetchSubtitle(subtitleUrl) {
  if (!subtitleUrl) return [];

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
  const videoContext = await getVideoContextForRequest(tabId, sender, request);
  if (!videoContext) {
    return { subtitleOptions: [] };
  }

  await updateTabState(tabId, { videoId: videoContext.videoId });
  return { subtitleOptions: await fetchSubtitleOptions(videoContext) };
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

  await updateTabState(tabId, {
    videoId: videoContext.videoId,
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

  const translatorReady = await initTranslator(tabId);
  if (!translatorReady) {
    return { subtitleOptions: [], error: "Translator not available" };
  }

  return { subtitleOptions: await fetchSubtitleOptions(videoContext) };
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
