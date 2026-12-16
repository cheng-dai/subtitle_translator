// Runs in YouTube's page context (manifest "world": "MAIN") because caption
// metadata lives on the page's player object, which content scripts cannot see.
// YouTube increasingly rejects caption downloads that lack the player's own
// proof-of-origin token, so the bridge also keeps copies of caption responses
// the player fetches itself and can ask the player to fetch a track.
(() => {
  if (window.__lingonYouTubeBridge) return;
  window.__lingonYouTubeBridge = true;

  const FROM_CONTENT = "lingon-content";
  const FROM_BRIDGE = "lingon-youtube-bridge";
  const MAX_CAPTURED = 40;
  const captured = new Map();
  const waiters = new Set();

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const trackKey = (videoId, languageCode, isAsr) =>
    `${videoId}|${languageCode}|${isAsr ? "asr" : ""}`;

  function rememberCaption(url, body) {
    try {
      if (typeof body !== "string" || !body.trim()) return;
      const parsed = new URL(url, location.href);
      // Skip YouTube's own machine translations; Lingon translates itself.
      if (!parsed.pathname.endsWith("/api/timedtext") || parsed.searchParams.has("tlang")) return;
      const key = trackKey(
        parsed.searchParams.get("v"),
        parsed.searchParams.get("lang"),
        parsed.searchParams.get("kind") === "asr",
      );
      captured.delete(key);
      captured.set(key, body);
      if (captured.size > MAX_CAPTURED) captured.delete(captured.keys().next().value);
      for (const waiter of waiters) waiter(key);
    } catch {
      /* Capturing is best effort and must never break the player. */
    }
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const pending = originalFetch.apply(this, args);
    try {
      const input = args[0];
      const url = typeof input === "string" ? input : input?.url || String(input);
      if (url.includes("/api/timedtext")) {
        pending
          .then((response) => response.clone().text())
          .then((body) => rememberCaption(url, body))
          .catch(() => {});
      }
    } catch {
      /* Never interfere with the page's request. */
    }
    return pending;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try {
      this.__lingonUrl = String(url);
    } catch {
      this.__lingonUrl = "";
    }
    return originalOpen.call(this, method, url, ...rest);
  };
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__lingonUrl?.includes("/api/timedtext")) {
      const url = this.__lingonUrl;
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") {
            rememberCaption(url, this.responseText);
          } else if (this.responseType === "json" && this.response) {
            rememberCaption(url, JSON.stringify(this.response));
          }
        } catch {
          /* Best effort. */
        }
      });
    }
    return originalSend.apply(this, args);
  };

  function hasCaptionEvents(body) {
    try {
      const events = JSON.parse(body)?.events;
      return Array.isArray(events) && events.length > 0;
    } catch {
      return false;
    }
  }

  function getPlayer() {
    return document.getElementById("movie_player");
  }

  function readPlayerResponse() {
    try {
      const response = getPlayer()?.getPlayerResponse?.();
      if (response) return response;
    } catch {
      /* Fall back to the initial page data below. */
    }
    return window.ytInitialPlayerResponse || null;
  }

  function trackName(track) {
    return (
      track.name?.simpleText ||
      track.name?.runs?.map((run) => run.text).join("") ||
      track.languageCode
    );
  }

  // After in-app navigation the player can briefly still describe the previous
  // video, so only answer once it reports the requested video ID.
  async function getCaptionTracks(videoId, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const response = readPlayerResponse();
      if (response?.videoDetails?.videoId === videoId) {
        const tracks =
          response.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        return tracks
          .filter((track) => track?.baseUrl && track.languageCode)
          .map((track) => ({
            baseUrl: track.baseUrl,
            languageCode: track.languageCode,
            kind: track.kind === "asr" ? "asr" : "",
            name: trackName(track),
          }));
      }
      if (Date.now() >= deadline) return null;
      await sleep(250);
    }
  }

  function waitForCapture(key, timeoutMs) {
    return new Promise((resolve) => {
      const waiter = (capturedKey) => {
        if (capturedKey !== key) return;
        clearTimeout(timer);
        waiters.delete(waiter);
        resolve(captured.get(key) || null);
      };
      const timer = setTimeout(() => {
        waiters.delete(waiter);
        resolve(null);
      }, timeoutMs);
      waiters.add(waiter);
    });
  }

  // Ask the player to load the track so its own (token-bearing) request is
  // captured, then put the viewer's caption choice back.
  async function captureFromPlayer(key, track) {
    const player = getPlayer();
    if (!player?.setOption) return null;
    const capture = waitForCapture(key, 10000);
    let previous = null;
    try {
      player.loadModule?.("captions");
      previous = player.getOption?.("captions", "track") || null;
      const available = player.getOption?.("captions", "tracklist", { includeAsr: true }) || [];
      const isAsr = track.kind === "asr";
      const match =
        available.find(
          (candidate) =>
            candidate.languageCode === track.languageCode &&
            (candidate.kind === "asr") === isAsr,
        ) || { languageCode: track.languageCode, ...(isAsr ? { kind: "asr" } : {}) };
      player.setOption("captions", "track", match);
    } catch {
      /* The capture simply times out. */
    }
    const body = await capture;
    try {
      if (previous?.languageCode) player.setOption("captions", "track", previous);
      else player.unloadModule?.("captions");
    } catch {
      /* Restoring the viewer's caption choice is best effort. */
    }
    return body;
  }

  async function getCaptionBody(videoId, languageCode, kind) {
    const isAsr = kind === "asr";
    const key = trackKey(videoId, languageCode, isAsr);
    if (captured.has(key)) return captured.get(key);

    const tracks = (await getCaptionTracks(videoId)) || [];
    const track = tracks.find(
      (candidate) =>
        candidate.languageCode === languageCode && (candidate.kind === "asr") === isAsr,
    );
    if (!track) return null;

    try {
      const url = new URL(track.baseUrl, location.href);
      url.searchParams.set("fmt", "json3");
      const response = await originalFetch.call(window, url.href, { credentials: "include" });
      const body = response.ok ? await response.text() : "";
      // Without the player's token YouTube answers 200 with an empty body.
      if (hasCaptionEvents(body)) {
        rememberCaption(url.href, body);
        return body;
      }
    } catch {
      /* Fall through to capturing the player's own request. */
    }

    return captureFromPlayer(key, track);
  }

  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (event.source !== window || data?.source !== FROM_CONTENT || typeof data.requestId !== "string") return;
    let result = null;
    try {
      if (data.type === "getCaptionTracks" && typeof data.videoId === "string") {
        result = { tracks: await getCaptionTracks(data.videoId) };
      } else if (
        data.type === "getCaptionBody" &&
        typeof data.videoId === "string" &&
        typeof data.languageCode === "string"
      ) {
        result = { body: await getCaptionBody(data.videoId, data.languageCode, data.kind) };
      }
    } catch (error) {
      result = { error: error?.message || String(error) };
    }
    window.postMessage({ source: FROM_BRIDGE, requestId: data.requestId, result }, location.origin);
  });
})();
