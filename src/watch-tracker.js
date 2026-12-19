(() => {
  const HEARTBEAT_INTERVAL_MS = 10_000;
  const MAX_TICK_SECONDS = 15;

  let trackedVideo = null;
  let trackedVideoId = null;
  let session = null;
  let lastTick = null;
  let isPlaying = false;
  let trackingEnabled = true;
  let subtitlesEnabled = false;
  let targetLanguage = "en";
  let heartbeatTimer = null;
  let scanTimer = null;
  let observer = null;
  let listenerCleanup = [];

  function getVideoId() {
    try {
      const url = new URL(location.href);
      const hostname = url.hostname.replace(/^www\./, "");

      if (hostname === "svtplay.se") {
        const match = url.pathname.match(/\/(?:video|klipp)\/([^/?]+)/);
        return match ? `svt:${match[1]}` : null;
      }

      if (hostname === "svt.se" || hostname.endsWith(".svt.se")) {
        return typeof lingonSvtVideo === "undefined" ? null : lingonSvtVideo.videoIdForPage(location.href);
      }

      if (hostname === "urplay.se") {
        const programMatch = url.pathname.match(/\/program\/(\d+)(?:[-/]|$)/i);
        if (programMatch) return `urplay:${programMatch[1]}`;

        const productId = document
          .querySelector("[data-trk-share-product-id]")
          ?.getAttribute("data-trk-share-product-id");
        return /^\d+$/.test(productId || "") ? `urplay:${productId}` : null;
      }

      if (hostname === "youtube.com") {
        const id = url.pathname === "/watch"
          ? url.searchParams.get("v")
          : url.pathname.match(/^\/live\/([^/?]+)/)?.[1];
        return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? `youtube:${id}` : null;
      }
    } catch {
      return null;
    }

    return null;
  }

  function getActiveVideo() {
    // Ignore YouTube's hover-preview players; only the main player counts.
    if (/(^|\.)youtube\.com$/.test(location.hostname)) {
      return document.querySelector("#movie_player video.html5-main-video") ||
        document.querySelector("#movie_player video");
    }
    const videos = Array.from(document.querySelectorAll("video"));
    const visibleVideos = videos.filter((video) => {
      const rect = video.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && video.isConnected;
    });
    return (
      visibleVideos.find((video) => !video.paused && !video.ended) ||
      visibleVideos[0] ||
      null
    );
  }

  function getLocalDate(timestamp) {
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function getTitle() {
    const metaTitle = document
      .querySelector('meta[property="og:title"]')
      ?.getAttribute("content");
    const title = metaTitle || document.title || "Untitled video";
    return title
      .replace(/\s*[|–-]\s*(SVT Play|UR Play|YouTube)\s*$/i, "")
      .trim();
  }

  function getCanonicalUrl() {
    const canonical = document
      .querySelector('link[rel="canonical"]')
      ?.getAttribute("href");
    try {
      return new URL(canonical || location.href, location.href).href;
    } catch {
      return location.href;
    }
  }

  function providerForVideoId(videoId) {
    if (videoId?.startsWith("urplay:")) return "urplay";
    if (videoId?.startsWith("youtube:")) return "youtube";
    return "svt";
  }

  function createSession() {
    session = {
      id: crypto.randomUUID(),
      watchedSeconds: 0,
      translatedSeconds: 0,
      translatedByLanguage: {},
      sequence: 0,
      startedAt: Date.now(),
    };
  }

  function canAccrue(force) {
    return (
      trackingEnabled &&
      trackedVideo &&
      isPlaying &&
      (force ||
        (!trackedVideo.paused &&
          !trackedVideo.ended &&
          !trackedVideo.seeking &&
          trackedVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA))
    );
  }

  function accrue(force = false) {
    const now = performance.now();
    if (lastTick == null) {
      lastTick = now;
      return;
    }

    const elapsedSeconds = Math.min(
      MAX_TICK_SECONDS,
      Math.max(0, (now - lastTick) / 1000),
    );
    lastTick = now;
    if (!canAccrue(force) || elapsedSeconds === 0) return;

    if (!session) createSession();
    session.watchedSeconds += elapsedSeconds;
    if (subtitlesEnabled) {
      session.translatedSeconds += elapsedSeconds;
      session.translatedByLanguage[targetLanguage] =
        (session.translatedByLanguage[targetLanguage] || 0) + elapsedSeconds;
    }
  }

  function sendHeartbeat(completed = false) {
    accrue();
    if (!session || !trackedVideo || !trackedVideoId) return;
    if (session.watchedSeconds <= 0) return;

    session.sequence += 1;
    const recordedAt = Date.now();
    const duration = Number.isFinite(trackedVideo.duration)
      ? trackedVideo.duration
      : 0;
    const crossedCompletionThreshold =
      duration > 0 && trackedVideo.currentTime / duration >= 0.9;

    void chrome.runtime
      .sendMessage({
        action: "recordWatchProgress",
        sessionId: session.id,
        sequence: session.sequence,
        videoId: trackedVideoId,
        provider: providerForVideoId(trackedVideoId),
        title: getTitle(),
        url: getCanonicalUrl(),
        durationSeconds: duration,
        positionSeconds: trackedVideo.currentTime || 0,
        sessionWatchedSeconds: session.watchedSeconds,
        sessionTranslatedSeconds: session.translatedSeconds,
        translatedByLanguage: session.translatedByLanguage,
        recordedAt,
        localDate: getLocalDate(recordedAt),
        completed: completed || crossedCompletionThreshold,
      })
      .catch(() => {
        // Navigation or extension reload can invalidate the content-script context.
      });
  }

  function startPlaying() {
    if (!trackingEnabled) return;
    if (!session) createSession();
    isPlaying = true;
    lastTick = performance.now();
  }

  function pauseTracking(flush = true) {
    accrue(true);
    isPlaying = false;
    lastTick = null;
    if (flush) sendHeartbeat();
  }

  function listen(target, event, handler) {
    target.addEventListener(event, handler);
    listenerCleanup.push(() => target.removeEventListener(event, handler));
  }

  function detachVideo(finalHeartbeat = true) {
    if (trackedVideo) {
      accrue(true);
      if (finalHeartbeat) sendHeartbeat(trackedVideo.ended);
    }
    listenerCleanup.forEach((cleanup) => cleanup());
    listenerCleanup = [];
    trackedVideo = null;
    trackedVideoId = null;
    session = null;
    isPlaying = false;
    lastTick = null;
  }

  function attachVideo(video, videoId) {
    detachVideo();
    trackedVideo = video;
    trackedVideoId = videoId;

    listen(video, "playing", startPlaying);
    listen(video, "pause", () => pauseTracking());
    listen(video, "waiting", () => pauseTracking());
    listen(video, "seeking", () => pauseTracking());
    listen(video, "seeked", () => {
      if (!video.paused && !video.ended) startPlaying();
    });
    listen(video, "ended", () => {
      accrue(true);
      isPlaying = false;
      lastTick = null;
      sendHeartbeat(true);
    });

    if (!video.paused && !video.ended) startPlaying();
  }

  function scanForVideo() {
    const video = getActiveVideo();
    const videoId = getVideoId();
    if (!video || !videoId) {
      if (trackedVideo && (!trackedVideo.isConnected || !videoId)) detachVideo();
      return;
    }

    if (video !== trackedVideo || videoId !== trackedVideoId) {
      attachVideo(video, videoId);
    }
  }

  function stopTracking() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (scanTimer) clearInterval(scanTimer);
    if (observer) observer.disconnect();
    detachVideo();
  }

  chrome.storage.local.get(
    ["analytics:settings", "subtitlesEnabled", "targetLanguage"],
    (stored) => {
      trackingEnabled = stored["analytics:settings"]?.trackingEnabled !== false;
      subtitlesEnabled = Boolean(stored.subtitlesEnabled);
      targetLanguage = stored.targetLanguage || "en";
      scanForVideo();
    },
  );

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (
      !changes["analytics:settings"] &&
      !changes.subtitlesEnabled &&
      !changes.targetLanguage
    ) {
      return;
    }
    accrue(true);

    if (changes["analytics:settings"]) {
      trackingEnabled =
        changes["analytics:settings"].newValue?.trackingEnabled !== false;
      if (!trackingEnabled) pauseTracking();
      else if (trackedVideo && !trackedVideo.paused) startPlaying();
    }
    if (changes.subtitlesEnabled) {
      subtitlesEnabled = Boolean(changes.subtitlesEnabled.newValue);
    }
    if (changes.targetLanguage) {
      targetLanguage = changes.targetLanguage.newValue || "en";
    }
  });

  observer = new MutationObserver(scanForVideo);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  heartbeatTimer = setInterval(() => sendHeartbeat(), HEARTBEAT_INTERVAL_MS);
  scanTimer = setInterval(scanForVideo, 1_000);
  window.addEventListener("pagehide", () => sendHeartbeat());
  window.addEventListener("beforeunload", stopTracking);
})();
