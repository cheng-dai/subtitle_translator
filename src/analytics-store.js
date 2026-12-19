export const ANALYTICS_PREFIX = "analytics:";
export const ANALYTICS_SETTINGS_KEY = `${ANALYTICS_PREFIX}settings`;
const ANALYTICS_SESSIONS_KEY = `${ANALYTICS_PREFIX}sessions`;
const REPLAY_EVENTS_KEY = `${ANALYTICS_PREFIX}replayEvents`;
const SESSION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

function videoKey(videoId) {
  return `${ANALYTICS_PREFIX}video:${encodeURIComponent(videoId)}`;
}

function dayKey(date) {
  return `${ANALYTICS_PREFIX}day:${date}`;
}

function finiteNumber(value, fallback = 0) {
  return Number.isFinite(value) ? Number(value) : fallback;
}

function nonNegativeNumber(value, fallback = 0) {
  return Math.max(0, finiteNumber(value, fallback));
}

function cleanLanguageTotals(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([language, seconds]) =>
          typeof language === "string" &&
          language.length <= 20 &&
          Number.isFinite(seconds) &&
          seconds >= 0,
      )
      .map(([language, seconds]) => [language, Number(seconds)]),
  );
}

function languageDeltas(current, previous) {
  const deltas = {};
  for (const [language, seconds] of Object.entries(current)) {
    const delta = Math.max(0, seconds - nonNegativeNumber(previous[language]));
    if (delta > 0) deltas[language] = delta;
  }
  return deltas;
}

function addLanguageTotals(existing = {}, deltas = {}) {
  const totals = { ...existing };
  for (const [language, seconds] of Object.entries(deltas)) {
    totals[language] = nonNegativeNumber(totals[language]) + seconds;
  }
  return totals;
}

function validLocalDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function cleanUrl(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^www\./, "");
    const allowedHost =
      hostname === "svtplay.se" ||
      hostname.endsWith(".svtplay.se") ||
      hostname === "svt.se" ||
      hostname.endsWith(".svt.se") ||
      hostname === "urplay.se" ||
      hostname.endsWith(".urplay.se") ||
      hostname === "youtube.com";
    return url.protocol === "https:" && allowedHost ? url.href.slice(0, 2_000) : "";
  } catch {
    return "";
  }
}

function normalizeHeartbeat(payload) {
  const recordedAt = nonNegativeNumber(payload.recordedAt, Date.now());
  const date = validLocalDate(payload.localDate)
    ? payload.localDate
    : new Date(recordedAt).toISOString().slice(0, 10);

  return {
    sessionId: cleanText(payload.sessionId, 128),
    videoId: cleanText(payload.videoId, 256),
    provider: ["urplay", "youtube"].includes(payload.provider) ? payload.provider : "svt",
    title: cleanText(payload.title, 300),
    url: cleanUrl(payload.url),
    durationSeconds: nonNegativeNumber(payload.durationSeconds),
    positionSeconds: nonNegativeNumber(payload.positionSeconds),
    watchedSeconds: nonNegativeNumber(payload.sessionWatchedSeconds),
    translatedSeconds: nonNegativeNumber(payload.sessionTranslatedSeconds),
    translatedByLanguage: cleanLanguageTotals(payload.translatedByLanguage),
    recordedAt,
    date,
    completed: Boolean(payload.completed),
  };
}

/**
 * Applies one cumulative heartbeat. Persisted session totals make retries
 * idempotent even when the extension service worker has restarted.
 */
export async function recordWatchProgress(storage, payload) {
  const heartbeat = normalizeHeartbeat(payload || {});
  if (!heartbeat.sessionId || !heartbeat.videoId) {
    throw new Error("A watch heartbeat requires a session and video ID");
  }

  const currentVideoKey = videoKey(heartbeat.videoId);
  const currentDayKey = dayKey(heartbeat.date);
  const stored = await storage.get([
    currentVideoKey,
    currentDayKey,
    ANALYTICS_SESSIONS_KEY,
  ]);
  const sessions = stored[ANALYTICS_SESSIONS_KEY] || {};
  const previousSession = sessions[heartbeat.sessionId] || {};
  const previousLanguages = cleanLanguageTotals(
    previousSession.translatedByLanguage,
  );
  const deltaWatched = Math.max(
    0,
    heartbeat.watchedSeconds - nonNegativeNumber(previousSession.watchedSeconds),
  );
  const deltaTranslated = Math.max(
    0,
    heartbeat.translatedSeconds -
      nonNegativeNumber(previousSession.translatedSeconds),
  );
  const translatedLanguageDeltas = languageDeltas(
    heartbeat.translatedByLanguage,
    previousLanguages,
  );
  const startsSession =
    deltaWatched > 0 &&
    (nonNegativeNumber(previousSession.watchedSeconds) === 0 ||
      previousSession.date !== heartbeat.date);

  const existingVideo = stored[currentVideoKey] || {};
  const video = {
    videoId: heartbeat.videoId,
    provider: heartbeat.provider,
    title: heartbeat.title || existingVideo.title || "Untitled video",
    url: heartbeat.url || existingVideo.url || "",
    durationSeconds:
      heartbeat.durationSeconds || existingVideo.durationSeconds || 0,
    watchedSeconds:
      nonNegativeNumber(existingVideo.watchedSeconds) + deltaWatched,
    translatedSeconds:
      nonNegativeNumber(existingVideo.translatedSeconds) + deltaTranslated,
    replayCount: nonNegativeNumber(existingVideo.replayCount),
    translatedByLanguage: addLanguageTotals(
      existingVideo.translatedByLanguage,
      translatedLanguageDeltas,
    ),
    lastPositionSeconds: heartbeat.positionSeconds,
    firstWatchedAt: existingVideo.firstWatchedAt || heartbeat.recordedAt,
    lastWatchedAt: heartbeat.recordedAt,
    completedAt:
      existingVideo.completedAt ||
      (heartbeat.completed ? heartbeat.recordedAt : undefined),
  };

  const existingDay = stored[currentDayKey] || {};
  const day = {
    date: heartbeat.date,
    watchedSeconds:
      nonNegativeNumber(existingDay.watchedSeconds) + deltaWatched,
    translatedSeconds:
      nonNegativeNumber(existingDay.translatedSeconds) + deltaTranslated,
    sessions: nonNegativeNumber(existingDay.sessions) + (startsSession ? 1 : 0),
    replayCount: nonNegativeNumber(existingDay.replayCount),
    languages: addLanguageTotals(
      existingDay.languages,
      translatedLanguageDeltas,
    ),
  };

  const cutoff = heartbeat.recordedAt - SESSION_RETENTION_MS;
  const retainedSessions = Object.fromEntries(
    Object.entries(sessions).filter(
      ([sessionId, session]) =>
        sessionId === heartbeat.sessionId ||
        nonNegativeNumber(session.lastSeenAt) >= cutoff,
    ),
  );
  retainedSessions[heartbeat.sessionId] = {
    videoId: heartbeat.videoId,
    date: heartbeat.date,
    watchedSeconds: Math.max(
      heartbeat.watchedSeconds,
      nonNegativeNumber(previousSession.watchedSeconds),
    ),
    translatedSeconds: Math.max(
      heartbeat.translatedSeconds,
      nonNegativeNumber(previousSession.translatedSeconds),
    ),
    translatedByLanguage: addLanguageTotals(
      previousLanguages,
      translatedLanguageDeltas,
    ),
    lastSeenAt: heartbeat.recordedAt,
  };

  await storage.set({
    [currentVideoKey]: video,
    [currentDayKey]: day,
    [ANALYTICS_SESSIONS_KEY]: retainedSessions,
  });

  return { recorded: true, deltaWatched, deltaTranslated };
}

/** One successful replay activation; no subtitle text or cue content is stored. */
export async function recordSubtitleReplay(storage, payload = {}) {
  const eventId = cleanText(payload.eventId, 128);
  const heartbeat = normalizeHeartbeat(payload);
  if (!/^[a-z0-9-]+$/i.test(eventId) || !/^(svt|urplay|youtube):.+$/.test(heartbeat.videoId)) {
    throw new Error("A replay requires an event ID and video ID");
  }
  const currentVideoKey = videoKey(heartbeat.videoId);
  const currentDayKey = dayKey(heartbeat.date);
  const stored = await storage.get([ANALYTICS_SETTINGS_KEY, REPLAY_EVENTS_KEY, currentVideoKey, currentDayKey]);
  if (stored[ANALYTICS_SETTINGS_KEY]?.trackingEnabled === false) return { recorded: false };
  const events = stored[REPLAY_EVENTS_KEY] || {};
  if (Object.hasOwn(events, eventId)) return { recorded: false, duplicate: true };
  const existingVideo = stored[currentVideoKey] || {};
  const existingDay = stored[currentDayKey] || {};
  // Bounded retry bookkeeping, separate from permanent aggregate counts.
  const retainedEvents = Object.fromEntries(Object.entries(events)
    .filter(([, timestamp]) => timestamp >= heartbeat.recordedAt - SESSION_RETENTION_MS)
    .sort(([, left], [, right]) => right - left)
    .slice(0, 1999));
  retainedEvents[eventId] = heartbeat.recordedAt;
  await storage.set({
    [REPLAY_EVENTS_KEY]: retainedEvents,
    [currentVideoKey]: {
      videoId: heartbeat.videoId,
      provider: heartbeat.videoId.startsWith("urplay:")
        ? "urplay"
        : heartbeat.videoId.startsWith("youtube:") ? "youtube" : "svt",
      title: heartbeat.title || existingVideo.title || "Untitled video",
      url: heartbeat.url || existingVideo.url || "",
      durationSeconds: heartbeat.durationSeconds || existingVideo.durationSeconds || 0,
      watchedSeconds: nonNegativeNumber(existingVideo.watchedSeconds),
      translatedSeconds: nonNegativeNumber(existingVideo.translatedSeconds),
      translatedByLanguage: cleanLanguageTotals(existingVideo.translatedByLanguage),
      lastPositionSeconds: heartbeat.positionSeconds,
      firstWatchedAt: existingVideo.firstWatchedAt || heartbeat.recordedAt,
      lastWatchedAt: Math.max(nonNegativeNumber(existingVideo.lastWatchedAt), heartbeat.recordedAt),
      completedAt: existingVideo.completedAt,
      replayCount: nonNegativeNumber(existingVideo.replayCount) + 1,
    },
    [currentDayKey]: {
      date: heartbeat.date,
      watchedSeconds: nonNegativeNumber(existingDay.watchedSeconds),
      translatedSeconds: nonNegativeNumber(existingDay.translatedSeconds),
      languages: cleanLanguageTotals(existingDay.languages),
      sessions: nonNegativeNumber(existingDay.sessions),
      replayCount: nonNegativeNumber(existingDay.replayCount) + 1,
    },
  });
  return { recorded: true };
}

export async function getAnalyticsSnapshot(storage) {
  const stored = await storage.get(null);
  const videos = [];
  const days = [];

  for (const [key, value] of Object.entries(stored)) {
    const counts = { replayCount: nonNegativeNumber(value?.replayCount) };
    if (key.startsWith(`${ANALYTICS_PREFIX}video:`)) videos.push({ ...value, ...counts });
    if (key.startsWith(`${ANALYTICS_PREFIX}day:`)) days.push({ ...value, ...counts });
  }

  videos.sort(
    (left, right) =>
      nonNegativeNumber(right.lastWatchedAt) -
      nonNegativeNumber(left.lastWatchedAt),
  );
  days.sort((left, right) => String(left.date).localeCompare(String(right.date)));

  return {
    videos,
    days,
    trackingEnabled: stored[ANALYTICS_SETTINGS_KEY]?.trackingEnabled !== false,
  };
}

export async function setAnalyticsTrackingEnabled(storage, trackingEnabled) {
  await storage.set({
    [ANALYTICS_SETTINGS_KEY]: { trackingEnabled: Boolean(trackingEnabled) },
  });
}

export async function clearAnalyticsData(storage) {
  const stored = await storage.get(null);
  const historyKeys = Object.keys(stored).filter(
    (key) =>
      key.startsWith(ANALYTICS_PREFIX) && key !== ANALYTICS_SETTINGS_KEY,
  );
  if (historyKeys.length > 0) await storage.remove(historyKeys);
  return historyKeys.length;
}
