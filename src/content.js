let selectedSubtitle = null;
let currentVideoId = null;
let subtitleInitializationInProgress = false; // Flag to prevent concurrent initializations
let currentVideo = null; // Store reference to current video
let currentSubtitleContainer = null; // Store reference to subtitle container
let timeUpdateHandler = null; // Store reference to time update handler
let videoObserver = null;
// Message listener for communication with popup and background script
let isDragging = false;
let isResizingSubtitle = false;
let dragOffsetY = 0;
let dragTimeout = null;
let fontScale = 1;
let subtitleLayout = "stacked";
let subtitleSizeObserver = null;
let subtitleRequestVersion = 0;
let activeSubtitleCue = null;
let activeSlowReplay = null;
const replayFeedback = new WeakMap();

function clearReplayFeedback(container) {
  const feedback = replayFeedback.get(container);
  if (feedback) clearTimeout(feedback.timer);
  replayFeedback.delete(container);
  const status = container.querySelector("[data-subtitle-replay-status]");
  if (status) status.textContent = "";
}

function showReplayFeedback(container, text) {
  clearReplayFeedback(container);
  const status = container.querySelector("[data-subtitle-replay-status]");
  if (!status) return;
  status.textContent = text;
  const feedback = {};
  replayFeedback.set(container, feedback);
  feedback.timer = setTimeout(() => {
    if (replayFeedback.get(container) === feedback) clearReplayFeedback(container);
  }, 1800);
}

function finishSlowReplay(restoreSpeed = true) {
  const replay = activeSlowReplay;
  if (!replay) return;
  activeSlowReplay = null;
  for (const [name, listener] of Object.entries(replay.listeners)) {
    replay.video.removeEventListener(name, listener);
  }
  // Respect a speed change made through the player's own controls.
  if (restoreSpeed && replay.video.playbackRate === 0.75) {
    replay.video.playbackRate = replay.previousRate;
  }
}

function startSlowReplay(video, cue) {
  const replay = { video, previousRate: video.playbackRate, listeners: {} };
  const finish = () => finishSlowReplay();
  const checkPosition = () => {
    if (video !== currentVideo || !video.isConnected ||
        cue.videoId !== getVideoIdFromUrl(window.location.href) ||
        video.currentTime < cue.startTime || video.currentTime >= cue.endTime) finish();
  };
  replay.listeners = {
    timeupdate: checkPosition,
    seeking: checkPosition,
    pause: finish,
    ended: finish,
    emptied: finish,
    abort: finish,
    error: finish,
    ratechange: () => { if (video.playbackRate !== 0.75) finishSlowReplay(false); },
  };
  activeSlowReplay = replay;
  for (const [name, listener] of Object.entries(replay.listeners)) {
    video.addEventListener(name, listener);
  }
  try {
    video.playbackRate = 0.75;
  } catch (error) {
    finishSlowReplay();
    throw error;
  }
  return replay;
}

function getActiveVideoElement() {
  const videos = Array.from(document.querySelectorAll("video"));
  const visibleVideos = videos.filter((video) => {
    const rect = video.getBoundingClientRect();
    return (
      rect.width > 0 && rect.height > 0 && video.getClientRects().length > 0
    );
  });

  return (
    visibleVideos.find((video) => !video.paused) ||
    visibleVideos[0] ||
    videos[0] ||
    null
  );
}

chrome.storage.local.get(["fontScale", "subtitleLayout"], (result) => {
  if (result.fontScale) {
    fontScale = result.fontScale;
  }
  subtitleLayout = result.subtitleLayout === "side-by-side" ? "side-by-side" : "stacked";
  updateSubtitleContainerStyles();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.subtitleLayout) return;
  subtitleLayout = changes.subtitleLayout.newValue === "side-by-side" ? "side-by-side" : "stacked";
  updateSubtitleContainerStyles();
});

function applySubtitleLayout(video, container) {
  const videoWidth = video.getBoundingClientRect().width;
  const width = Math.min(videoWidth * 0.86, 1400);
  const { fontSize, maxWidth } = getResponsiveSubtitleStyles(fontScale);
  // Use the actual player width, not the browser viewport. Larger text also
  // needs more room before two columns remain comfortable to read.
  const sideBySide = subtitleLayout === "side-by-side" && videoWidth >= 760 && width >= fontSize * 26;
  container.dataset.subtitleLayout = sideBySide ? "side-by-side" : "stacked";
  // Preserve a comfortable text width when this preference falls back to
  // stacked; auto width otherwise shrink-wraps a narrow player too tightly.
  const usePlayerWidth = subtitleLayout === "side-by-side" && width > 0;
  container.style.width = usePlayerWidth ? `${width}px` : "";
  container.style.maxWidth = usePlayerWidth ? `${width}px` : maxWidth;
  container.style.boxSizing = usePlayerWidth ? "border-box" : "";
}

function observeSubtitleVideoSize(video) {
  subtitleSizeObserver?.disconnect();
  subtitleSizeObserver = new ResizeObserver(() => updateSubtitleContainerStyles());
  subtitleSizeObserver.observe(video);
}

const detectVideoPage = () => {
  try {
    const parsedUrl = new URL(window.location.href);
    const hostname = parsedUrl.hostname.replace(/^www\./, "");
    return (
      getVideoIdFromUrl(window.location.href) !== null ||
      (hostname === "urplay.se" &&
        /\/serie\/\d+(?:[-/]|$)/i.test(parsedUrl.pathname))
    );
  } catch {
    return false;
  }
};

// Helper function to get video ID from URL
function getVideoIdFromUrl(url) {
  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.replace(/^www\./, "");

    if (hostname === "svtplay.se") {
      const match = parsedUrl.pathname.match(/\/(?:video|klipp)\/([^/?]+)/);
      return match ? `svt:${match[1]}` : null;
    }

    if (hostname === "urplay.se") {
      const match = parsedUrl.pathname.match(/\/program\/(\d+)(?:[-/]|$)/i);
      if (match) return `urplay:${match[1]}`;

      if (/\/serie\/\d+(?:[-/]|$)/i.test(parsedUrl.pathname)) {
        const activeProductId = document
          .querySelector("[data-trk-share-product-id]")
          ?.getAttribute("data-trk-share-product-id");
        return /^\d+$/.test(activeProductId || "")
          ? `urplay:${activeProductId}`
          : null;
      }
    }
  } catch (error) {
    console.warn("Unable to parse video URL:", error);
  }

  return null;
}
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  try {
    if (request.action === "initialCheck") {
      console.log("initialCheck is called");
      const video = getActiveVideoElement();
      if (video) {
        console.log("Video found when initialCheck is called");
        sendResponse({
          videoDetected: true,
          videoId: getVideoIdFromUrl(window.location.href),
        });
        return true;
      } else {
        console.log("No video found immediately, attempting retry detection");
        sendResponse({ videoDetected: false });
        return true;
      }
    }
    if (request.action === "getVideoContext") {
      sendResponse({
        videoId: getVideoIdFromUrl(window.location.href),
        videoDetected: Boolean(getActiveVideoElement()),
      });
      return true;
    }
    if (request.action === "toggleSubtitles") {
      if (request.enabled) {
        // Enable subtitles
        initializeSubtitleSystem();

        sendResponse({ subtitlesEnabled: request.enabled });
        return true;
      } else {
        // Disable subtitles
        resetSubtitleSystem();
        sendResponse({ subtitlesEnabled: request.enabled });
        return true;
      }
    }
    if (request.action === "updateFontScale") {
      fontScale = request.fontScale;
      console.log("Updating font scale to:", fontScale);
      const container = document.getElementById("svt-english-subtitles");
      if (container) {
        const { fontSize } = getResponsiveSubtitleStyles(fontScale);
        container.style.fontSize = `${fontSize}px`;
        const video = getActiveVideoElement();
        if (video) ensureSubtitleIsInsideVideo(video, container);
      }
      chrome.storage.local.set({ fontScale: fontScale });
      sendResponse({ success: true });
      return true;
    }

    if (request.action === "updateSubtitleTrack") {
      const newSubtitleUrl = request.subtitleUrl;
      console.log("Updating subtitle track");

      // Reset subtitle system to clear old subtitle data
      resetSubtitleSystem();

      // Reinitialize immediately with the new subtitle URL
      (async () => {
        try {
          // Add a small delay to ensure cleanup is complete
          await new Promise((resolve) => setTimeout(resolve, 100));

          // Wait for any ongoing initialization to complete
          while (subtitleInitializationInProgress) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }

          const success = await initializeSubtitleSystem(newSubtitleUrl);

          if (success) {
            // Ensure subtitles are visible if they should be
            const result = await chrome.storage.local.get(["subtitlesEnabled"]);
            if (result.subtitlesEnabled && currentSubtitleContainer) {
              currentSubtitleContainer.style.display = "block";
            }

            sendResponse({ success: true });
            return true;
          } else {
            console.error("Failed to reinitialize subtitle system");
            sendResponse({ success: false, error: "Failed to initialize" });
            return true;
          }
        } catch (error) {
          console.error("Error updating subtitle track:", error);
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;
    }
    if (request.action === "languageChanging") {
      subtitleRequestVersion += 1;
      activeSubtitleCue = null;
      // Show immediate loading indicator when language is changing
      console.log("Language changing to:", request.newLanguage);
      if (currentVideo && currentSubtitleContainer) {
        // Get language name from the language code
        const languageNames = {
          ar: "Arabic",
          bn: "Bengali",
          bg: "Bulgarian",
          "zh-cn": "Chinese",
          hr: "Croatian",
          cs: "Czech",
          da: "Danish",
          nl: "Dutch",
          en: "English",
          fi: "Finnish",
          fr: "French",
          de: "German",
          el: "Greek",
          he: "Hebrew",
          hi: "Hindi",
          hu: "Hungarian",
          id: "Indonesian",
          it: "Italian",
          ja: "Japanese",
          kn: "Kannada",
          ko: "Korean",
          lt: "Lithuanian",
          mr: "Marathi",
          no: "Norwegian",
          pl: "Polish",
          pt: "Portuguese",
          ro: "Romanian",
          ru: "Russian",
          sk: "Slovak",
          sl: "Slovenian",
          es: "Spanish",
          ta: "Tamil",
          te: "Telugu",
          th: "Thai",
          tr: "Turkish",
          uk: "Ukrainian",
          vi: "Vietnamese",
        };
        const languageName =
          languageNames[request.newLanguage] || request.newLanguage;

        // Show loading indicator immediately
        currentSubtitleContainer.style.display = "block";
        currentSubtitleContainer.className = ""; // Remove any existing classes
        currentSubtitleContainer.innerHTML = `
          <div id="language-loading-container" style="
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 12px;
            background: transparent;
            border-radius: 16px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 2px rgba(255, 255, 255, 0.2);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            pointer-events: none;
            animation: fadeInScale 0.3s ease-out;
          ">
            <div style="
              display: flex;
              align-items: center;
              gap: 12px;
            ">
              <div id="loading-spinner" style="
                width: 28px;
                height: 28px;
                border: 3px solid rgba(255, 255, 255, 0.3);
                border-top: 3px solid #ffffff;
                border-radius: 50%;
                animation: subtitle-spin 0.8s linear infinite;
              "></div>
              <div style="
                color: #ffffff;
                font-size: 18px;
                font-weight: 600;
                text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
                letter-spacing: 0.3px;
              ">Loading Translation Model</div>
            </div>
            <div style="
              color: rgba(255, 255, 255, 0.95);
              font-size: 15px;
              font-weight: 500;
              text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
              display: flex;
              align-items: center;
              gap: 8px;
            ">
              <span style="
                display: inline-block;
                width: 8px;
                height: 8px;
                background: #4CAF50;
                border-radius: 50%;
                box-shadow: 0 0 8px rgba(76, 175, 80, 0.8);
                animation: pulse 1.5s ease-in-out infinite;
              "></span>
              <span>Switching to <strong style="color: #ffffff; text-decoration: underline;">${languageName}</strong></span>
            </div>
            <div style="
              width: 100%;
              height: 3px;
              background: rgba(255, 255, 255, 0.2);
              border-radius: 2px;
              overflow: hidden;
              margin-top: 4px;
            ">
              <div id="progress-bar" style="
                width: 0%;
                height: 100%;
                background: linear-gradient(90deg, #4CAF50 0%, #8BC34A 100%);
                border-radius: 2px;
                animation: progressBar 2s ease-in-out forwards;
                box-shadow: 0 0 10px rgba(76, 175, 80, 0.6);
              "></div>
            </div>
          </div>
        `;

        // Add CSS animations
        if (!document.getElementById("subtitle-loading-styles")) {
          const style = document.createElement("style");
          style.id = "subtitle-loading-styles";
          style.textContent = `
            @keyframes subtitle-spin {
              0% { transform: rotate(0deg); }
              100% { transform: rotate(360deg); }
            }
            @keyframes fadeInScale {
              0% {
                opacity: 0;
                transform: scale(0.9);
              }
              100% {
                opacity: 1;
                transform: scale(1);
              }
            }
            @keyframes pulse {
              0%, 100% {
                opacity: 1;
                transform: scale(1);
              }
              50% {
                opacity: 0.6;
                transform: scale(1.2);
              }
            }
            @keyframes progressBar {
              0% { width: 0%; }
              50% { width: 70%; }
              100% { width: 100%; }
            }
          `;
          document.head.appendChild(style);
        }
      }
      return true;
    }
    if (request.action === "refreshCurrentSubtitle") {
      activeSubtitleCue = null;
      // Force immediate refresh of current subtitle
      console.log("refreshing current subtitle");
      if (currentVideo && currentSubtitleContainer && timeUpdateHandler) {
        // Just trigger the subtitle update - loading indicator already shown by languageChanging
        handleTimeUpdate(currentVideo, currentSubtitleContainer);
      }
      return true;
    }
  } catch (error) {
    console.error("Error in message listener:", error);
  }
});

// Helper function to safely send messages to background script
async function safeSendMessage(message) {
  return new Promise((resolve, reject) => {
    try {
      // Check if chrome.runtime is available
      if (!chrome.runtime || !chrome.runtime.sendMessage) {
        reject(new Error("Chrome runtime not available"));
        return;
      }

      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          // Check for extension context invalidated error
          if (
            chrome.runtime.lastError.message?.includes(
              "Extension context invalidated"
            )
          ) {
            console.warn("Extension context invalidated");
            resetSubtitleSystem();
            reject(new Error("Extension context invalidated"));
            return;
          }
          reject(chrome.runtime.lastError);
          return;
        }
        resolve(response);
      });
    } catch (error) {
      reject(error);
    }
  });
}

function makeFontSizeResizable(container, handle) {
  handle.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;

    isResizingSubtitle = true;
    const startX = event.clientX;
    const startY = event.clientY;
    const startScale = fontScale;

    const handleResize = (moveEvent) => {
      const horizontalDelta = moveEvent.clientX - startX;
      const verticalDelta = moveEvent.clientY - startY;
      const diagonalDelta = (horizontalDelta + verticalDelta) / 2;
      fontScale = Math.min(
        3,
        Math.max(0.5, startScale + diagonalDelta / 100)
      );

      const { fontSize } = getResponsiveSubtitleStyles(fontScale);
      container.style.fontSize = `${fontSize}px`;
      const video = getActiveVideoElement();
      if (video) ensureSubtitleIsInsideVideo(video, container);
      moveEvent.preventDefault();
    };

    const finishResize = (upEvent) => {
      isResizingSubtitle = false;
      fontScale = Math.round(fontScale * 100) / 100;
      chrome.storage.local.set({ fontScale });
      document.removeEventListener("mousemove", handleResize);
      document.removeEventListener("mouseup", finishResize);
      upEvent.preventDefault();
    };

    document.addEventListener("mousemove", handleResize);
    document.addEventListener("mouseup", finishResize);
    event.preventDefault();
    event.stopPropagation();
  });
}

function createReplayAnalytics(video, cue) {
  const now = new Date();
  return {
    action: "recordSubtitleReplay",
    eventId: crypto.randomUUID(),
    videoId: cue.videoId,
    title: (document.querySelector('meta[property="og:title"]')?.getAttribute("content") || document.title || "")
      .replace(/\s*[|–-]\s*(SVT Play|UR Play)\s*$/i, "").trim(),
    url: window.location.href,
    durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
    positionSeconds: cue.startTime,
    recordedAt: now.getTime(),
    localDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
  };
}

function canSeekToSubtitle(video, startTime) {
  if (!Number.isFinite(startTime) || startTime < 0) return false;
  if (video.seekable.length === 0) return true;
  for (let index = 0; index < video.seekable.length; index++) {
    if (startTime >= video.seekable.start(index) && startTime < video.seekable.end(index)) return true;
  }
  return false;
}

async function navigateSubtitle(container, direction) {
  const video = currentVideo;
  const cue = activeSubtitleCue;
  if (!video?.isConnected || container !== currentSubtitleContainer || !cue ||
      cue.videoId !== getVideoIdFromUrl(window.location.href) ||
      !["previous", "next"].includes(direction)) return false;
  const startTime = direction === "previous" ? cue.previousStartTime : cue.nextStartTime;
  if (!canSeekToSubtitle(video, startTime)) return false;
  if (direction === "previous" ? startTime >= cue.startTime : startTime <= cue.startTime) return false;
  try {
    finishSlowReplay();
    video.currentTime = startTime;
    activeSubtitleCue = null;
    // Refresh immediately, including while paused. This also disables the old
    // cue's navigation buttons until the destination cue has arrived.
    handleTimeUpdate(video, container);
    await video.play();
    return true;
  } catch (error) {
    console.warn("Unable to navigate subtitles:", error);
    return false;
  }
}

async function replayCurrentSubtitle(container, slow = false) {
  const video = currentVideo;
  const cue = activeSubtitleCue;
  if (
    !video?.isConnected || container !== currentSubtitleContainer ||
    !cue || cue.videoId !== getVideoIdFromUrl(window.location.href) ||
    !Number.isFinite(cue.startTime) || cue.startTime < 0 ||
    (slow && (!Number.isFinite(cue.endTime) || cue.endTime <= cue.startTime))
  ) return false;

  // A live player's seekable window may no longer include this sentence.
  if (!canSeekToSubtitle(video, cue.startTime)) return false;

  let slowReplay = null;
  // Capture metadata before awaiting playback so navigation cannot mix episodes.
  // Analytics must never prevent a replay from working.
  let analytics = null;
  try { analytics = createReplayAnalytics(video, cue); } catch { /* Optional analytics. */ }
  try {
    finishSlowReplay();
    video.currentTime = cue.startTime;
    if (slow) slowReplay = startSlowReplay(video, cue);
    await video.play();
    if (analytics) void safeSendMessage(analytics).catch(() => {});
    return true;
  } catch (error) {
    if (slowReplay && activeSlowReplay === slowReplay) finishSlowReplay();
    console.warn("Unable to replay this subtitle:", error);
    return false;
  }
}

function ensureSubtitleContent(container) {
  let originalElement = container.querySelector("[data-original-subtitle-text]");
  let textElement = container.querySelector("[data-translated-subtitle-text]");
  let resizeHandle = container.querySelector("[data-subtitle-resize-handle]");
  let replayButton = container.querySelector("[data-subtitle-replay]");
  let slowButton = container.querySelector("[data-subtitle-slow-replay]");
  const replayStatus = container.querySelector("[data-subtitle-replay-status]");
  const previousButton = container.querySelector("[data-subtitle-previous]");
  const nextButton = container.querySelector("[data-subtitle-next]");

  if (!originalElement || !textElement || !resizeHandle || !replayButton || !slowButton || !replayStatus || !previousButton || !nextButton || !container.querySelector("[data-subtitle-text-pair]")) {
    clearReplayFeedback(container);
    container.replaceChildren();

    const textPair = document.createElement("div");
    textPair.dataset.subtitleTextPair = "true";
    // Keep native selection, including touch selection and double-clicking words,
    // from starting a block drag or triggering the underlying player.
    for (const eventName of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "selectstart"]) {
      textPair.addEventListener(eventName, (event) => event.stopPropagation());
    }
    container.appendChild(textPair);

    originalElement = document.createElement("span");
    originalElement.dataset.originalSubtitleText = "true";
    originalElement.lang = "sv";
    originalElement.dir = "auto";
    textPair.appendChild(originalElement);

    textElement = document.createElement("span");
    textElement.dataset.translatedSubtitleText = "true";
    textElement.dir = "auto";
    textPair.appendChild(textElement);

    const controls = document.createElement("div");
    controls.dataset.subtitleControls = "true";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Subtitle controls");
    for (const direction of ["previous", "next"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset[direction === "previous" ? "subtitlePrevious" : "subtitleNext"] = "true";
      button.textContent = direction === "previous" ? "‹" : "›";
      button.title = direction === "previous" ? "Previous subtitle" : "Next subtitle";
      button.setAttribute("aria-label", button.title);
      button.disabled = true;
      for (const eventName of ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "keydown", "keyup"]) {
        button.addEventListener(eventName, (event) => event.stopPropagation());
      }
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        const success = await navigateSubtitle(container, direction);
        button.title = success
          ? (direction === "previous" ? "Previous subtitle" : "Next subtitle")
          : "Subtitle navigation unavailable. Try the player’s playback controls.";
      });
      controls.appendChild(button);
    }
    for (const slow of [false, true]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset[slow ? "subtitleSlowReplay" : "subtitleReplay"] = "true";
      button.textContent = slow ? "Replay 0.75x" : "↺ Replay";
      const title = slow ? "Replay at 0.75× speed" : "";
      button.title = title;
      button.setAttribute("aria-label", slow ? "Replay current subtitle slowly at 0.75× speed" : "Replay current subtitle");
      button.disabled = true;
      // Button interactions must not drag the block or reach player shortcuts.
      for (const eventName of ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "keydown", "keyup"]) {
        button.addEventListener(eventName, (event) => event.stopPropagation());
      }
      button.addEventListener("click", async (event) => {
        event.stopPropagation();
        clearReplayFeedback(container);
        const pending = {};
        replayFeedback.set(container, pending);
        const replayed = await replayCurrentSubtitle(container, slow);
        // A newer click, seek, or cleared cue invalidates this result.
        if (replayFeedback.get(container) !== pending) return;
        button.title = replayed ? title : "Replay unavailable. Try the player’s playback controls.";
        if (replayed) clearReplayFeedback(container);
        else showReplayFeedback(container, "Replay unavailable");
      });
      controls.appendChild(button);
    }
    const status = document.createElement("span");
    status.dataset.subtitleReplayStatus = "true";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.setAttribute("aria-atomic", "true");
    controls.appendChild(status);
    container.appendChild(controls);

    if (!container.dataset.replayTouchReady) {
      container.dataset.replayTouchReady = "true";
      let touchStart = null;
      container.addEventListener("pointerdown", (event) => {
        if (event.pointerType === "mouse" || event.target.closest("button, [data-subtitle-resize-handle]")) return;
        touchStart = { x: event.clientX, y: event.clientY };
        event.preventDefault(); // Avoid starting a mouse drag on a touch tap.
        event.stopPropagation();
      });
      container.addEventListener("pointerup", (event) => {
        if (!touchStart) return;
        if (Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) < 10) {
          container.dataset.controlsVisible = container.dataset.controlsVisible === "true" ? "false" : "true";
        }
        touchStart = null;
        event.stopPropagation();
      });
      container.addEventListener("pointercancel", () => { touchStart = null; });
      container.addEventListener("click", (event) => event.stopPropagation());
    }

    resizeHandle = document.createElement("div");
    resizeHandle.dataset.subtitleResizeHandle = "true";
    resizeHandle.className = "subtitle-resize-handle";
    resizeHandle.title = "Drag to resize subtitle text";
    resizeHandle.setAttribute("aria-label", "Resize subtitles");
    container.appendChild(resizeHandle);
    makeFontSizeResizable(container, resizeHandle);
    globalThis.LingonExplanations?.attach(container, {
      getCue: () => container === currentSubtitleContainer ? activeSubtitleCue : null,
      getVideo: () => currentVideo,
      request: safeSendMessage,
    });
  }

  return textElement;
}

function setTranslatedSubtitleText(container, text) {
  globalThis.LingonExplanations?.update(container, null);
  clearReplayFeedback(container);
  ensureSubtitleContent(container).textContent = text;
  container.querySelector("[data-original-subtitle-text]").textContent = "";
  container.querySelector("[data-subtitle-replay]").disabled = true;
  container.querySelector("[data-subtitle-slow-replay]").disabled = true;
  container.querySelector("[data-subtitle-previous]").disabled = true;
  container.querySelector("[data-subtitle-next]").disabled = true;
  container.dataset.controlsVisible = "false";
}

function setBilingualSubtitleText(container, cue) {
  const translated = ensureSubtitleContent(container);
  globalThis.LingonExplanations?.update(container, cue);
  const original = container.querySelector("[data-original-subtitle-text]");
  // Preserve selected text nodes when the same cue receives its translation.
  if (original.textContent !== cue.originalText) original.textContent = cue.originalText;
  const translation = cue.translatedText || "";
  if (translated.textContent !== translation) translated.textContent = translation;
  translated.lang = cue.targetLanguage || "en";
  const replayButton = container.querySelector("[data-subtitle-replay]");
  replayButton.disabled = false;
  replayButton.title = "";
  const slowButton = container.querySelector("[data-subtitle-slow-replay]");
  slowButton.disabled = false;
  slowButton.title = "Replay at 0.75× speed";
  const previousButton = container.querySelector("[data-subtitle-previous]");
  const nextButton = container.querySelector("[data-subtitle-next]");
  previousButton.disabled = !Number.isFinite(cue.previousStartTime) || cue.previousStartTime < 0;
  nextButton.disabled = !Number.isFinite(cue.nextStartTime) || cue.nextStartTime < 0;
  previousButton.title = previousButton.disabled ? "No previous subtitle" : "Previous subtitle";
  nextButton.title = nextButton.disabled ? "No next subtitle" : "Next subtitle";
}

function ensureSubtitleIsInsideVideo(video, subtitleContainer) {
  applySubtitleLayout(video, subtitleContainer);
  subtitleContainer.style.left = "50%";
  subtitleContainer.style.transform = "translateX(-50%)";
  const videoRect = video.getBoundingClientRect();
  const subtitleRect = subtitleContainer.getBoundingClientRect();
  // Keep both lines inside the video when text wraps or the player resizes.
  if (subtitleRect.top < videoRect.top || subtitleRect.bottom > videoRect.bottom) {
    const bottom = Math.max(0, Math.min(
      videoRect.bottom - subtitleRect.bottom,
      videoRect.height - subtitleRect.height,
    ));
    subtitleContainer.style.top = "auto";
    subtitleContainer.style.bottom = `${bottom}px`;
  }
}

// Function to handle video time updates
function handleTimeUpdate(video, subtitleContainer) {
  const currentTime = video.currentTime;
  const videoId = getVideoIdFromUrl(window.location.href);
  if (
    activeSubtitleCue?.videoId === videoId &&
    currentTime >= activeSubtitleCue.startTime &&
    currentTime < activeSubtitleCue.endTime
  ) return;

  // Invalidate any translation for the previous cue, including after a seek.
  const requestVersion = ++subtitleRequestVersion;
  activeSubtitleCue = null;
  if (!isDragging && !isResizingSubtitle) {
    setTranslatedSubtitleText(subtitleContainer, "");
    subtitleContainer.style.display = "none";
  }

  const isCurrent = (cue) =>
    requestVersion === subtitleRequestVersion &&
    video === currentVideo &&
    subtitleContainer === currentSubtitleContainer &&
    subtitleContainer.isConnected &&
    cue?.videoId === getVideoIdFromUrl(window.location.href) &&
    video.currentTime >= cue.startTime &&
    video.currentTime < cue.endTime;

  // Send message to background script to get subtitle for current time
  (async () => {
    try {
      const response = await safeSendMessage({
        action: "getCurrentCue",
        time: currentTime,
      });

      if (requestVersion !== subtitleRequestVersion) return;
      if (response?.originalText && isCurrent(response)) {
        activeSubtitleCue = response;
        subtitleContainer.style.display = "block";
        setBilingualSubtitleText(subtitleContainer, response);
        ensureSubtitleIsInsideVideo(video, subtitleContainer);
        // Also request cached cues so the background can prefetch the next ones.
        const translated = await safeSendMessage({
          action: "getCurrentSubtitle",
          time: currentTime,
        });
        if (isCurrent(translated) && translated.cueId === response.cueId) {
          setBilingualSubtitleText(subtitleContainer, translated);
          ensureSubtitleIsInsideVideo(video, subtitleContainer);
        }
      } else {
        if (!isDragging && !isResizingSubtitle) {
          setTranslatedSubtitleText(subtitleContainer, "");
          subtitleContainer.style.display = "none";
        } else {
          // Keep container visible with placeholder text during dragging
          setTranslatedSubtitleText(
            subtitleContainer,
            isResizingSubtitle ? "Drag to resize" : "Drag up or down"
          );
          subtitleContainer.style.display = "block";
        }
      }

      // Debug logging
      if (currentTime % 5 < 0.1) {
        // Log every 5 seconds to avoid spam
        console.log("Subtitle update:", {
          time: currentTime,
          hasResponse: !!response,
          hasTranslation: !!(response && response.translatedText),
          containerVisible: subtitleContainer.style.display !== "none",
        });
      }
    } catch (error) {
      console.error("Error sending message in handleTimeUpdate:", error);

      // If it's a context invalidated error, the safeSendMessage already handled reset
      if (!error.message?.includes("Extension context invalidated")) {
        // For other errors, just log them
        console.warn("Subtitle update failed, will retry on next time update");
      }
    }
  })();
}

// Function to initialize subtitle system
async function initializeSubtitleSystem(subtitleUrl = null) {
  try {
    const video = getActiveVideoElement();
    if (!video) {
      return false;
    }

    // Wait for video to be ready (has metadata and duration)
    if (!(await waitForVideoReady(video))) {
      console.log("Video not ready after waiting");
      return false;
    }
    currentVideoId = getVideoIdFromUrl(window.location.href);

    // Check if subtitles are already initialized
    const existingContainer =
      document.getElementById("svt-english-subtitles") ||
      currentSubtitleContainer;
    if (existingContainer) {
      const videoParent = video.parentElement;
      if (!videoParent) return false;

      // UR Play may replace or reparent its player when fullscreen changes.
      if (existingContainer.parentElement !== videoParent) {
        videoParent.appendChild(existingContainer);
      }

      // Store references for existing container
      if (currentVideo !== video) finishSlowReplay();
      if (currentVideo && timeUpdateHandler) {
        currentVideo.removeEventListener("timeupdate", timeUpdateHandler);
      }
      currentVideo = video;
      currentSubtitleContainer = existingContainer;
      observeSubtitleVideoSize(video);

      // Reattach time update handler
      timeUpdateHandler = () => handleTimeUpdate(video, existingContainer);
      video.addEventListener("timeupdate", timeUpdateHandler);
      ensureSubtitleIsInsideVideo(video, existingContainer);

      return true;
    }

    // Double-check that no container exists (race condition protection)
    if (document.getElementById("svt-english-subtitles")) {
      console.log("Subtitle container already exists, skipping initialization");
      return true;
    }

    // Check for available subtitles before creating container
    try {
      const response = await safeSendMessage({
        action: "videoFound",
        videoId: currentVideoId,
      });

      if (!response) {
        const error = "Extension background did not respond";
        console.error(error);
        return { error };
      }

      if (response.error) {
        console.error("Unable to initialize subtitles:", response.error);
        return {
          error: response.error,
          licenseRequired: Boolean(response.licenseRequired),
        };
      }

      const subtitleOptions = response?.subtitleOptions || [];

      if (subtitleOptions.length === 0) {
        console.log(
          "No subtitles available, skipping container initialization"
        );
        return { noSubtitles: true };
      }

      // Only initialize container if subtitles are available
      const subtitleContainer = await initSubtitleContainer();

      video.parentElement.appendChild(subtitleContainer);

      // Store references
      currentVideo = video;
      currentSubtitleContainer = subtitleContainer;
      observeSubtitleVideoSize(video);

      // Create and store the time update handler
      timeUpdateHandler = () => handleTimeUpdate(video, subtitleContainer);
      video.addEventListener("timeupdate", timeUpdateHandler);

      if (subtitleUrl) {
        selectedSubtitle = subtitleUrl;
        const loadResponse = await safeSendMessage({
          action: "loadSubtitle",
          videoId: currentVideoId,
          subtitleUrl: selectedSubtitle,
        });

        if (!loadResponse || !loadResponse.loaded) {
          console.error("Failed to load subtitle:", loadResponse?.error);
          return false;
        }
      } else if (subtitleOptions.length > 0) {
        // Get current video ID and load saved subtitle selection for this video
        // const videoId = getVideoIdFromUrl(window.location.href);
        console.log(
          "Found more than one subtitle, please select a subtitle in the popup of the extension"
        );
        const savedSettings = await chrome.storage.local.get([
          "selectedSubtitleUrl",
          "selectedSubtitleOption",
        ]);
        const savedSubtitleOption =
          savedSettings.selectedSubtitleUrl ||
          savedSettings.selectedSubtitleOption;
        const savedOption = subtitleOptions.find(
          (option) =>
            option.url === savedSubtitleOption ||
            (savedSubtitleOption && option.url.includes(savedSubtitleOption))
        );
        const closedCaptionOption = subtitleOptions.find((option) =>
          option.url.includes("closed")
        );
        selectedSubtitle =
          savedOption?.url ?? closedCaptionOption?.url ?? subtitleOptions[0].url;
        const loadResponse = await safeSendMessage({
          action: "loadSubtitle",
          videoId: currentVideoId,
          subtitleUrl: selectedSubtitle,
        });
        if (!loadResponse || !loadResponse.loaded) {
          console.error("Failed to load subtitle:", loadResponse?.error);
          return false;
        }
        return true;
      }
    } catch (error) {
      console.error("Error communicating with background script:", error);
      return false;
    }

    return true;
  } catch (error) {
    console.error("Error in initializeSubtitleSystem:", error);
    return false;
  }
}

// Function to wait for video to be ready
async function waitForVideoReady(video, timeout = 5000) {
  return new Promise((resolve) => {
    const startTime = Date.now();

    function checkReady() {
      // Check if video has basic properties loaded
      if (video.readyState >= 1 && video.duration && !isNaN(video.duration)) {
        console.log("Video is ready with duration:", video.duration);
        resolve(true);
        return;
      }

      // Check timeout
      if (Date.now() - startTime > timeout) {
        console.log("Video ready timeout reached");
        resolve(false);
        return;
      }

      // Continue checking
      setTimeout(checkReady, 100);
    }

    // Start checking immediately
    checkReady();

    // Also listen for loadedmetadata event as backup
    const onLoadedMetadata = () => {
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      resolve(true);
    };
    video.addEventListener("loadedmetadata", onLoadedMetadata);
  });
}

// Function to reset subtitle system state (useful for page navigation)
function resetSubtitleSystem() {
  if (currentSubtitleContainer) globalThis.LingonExplanations?.dispose(currentSubtitleContainer);
  subtitleSizeObserver?.disconnect();
  subtitleSizeObserver = null;
  if (currentSubtitleContainer) clearReplayFeedback(currentSubtitleContainer);
  finishSlowReplay();
  subtitleRequestVersion += 1;
  activeSubtitleCue = null;
  console.log("resetting subtitle system");
  subtitleInitializationInProgress = false;
  selectedSubtitle = null;

  // Clean up event listeners before resetting references
  if (currentVideo && timeUpdateHandler) {
    currentVideo.removeEventListener("timeupdate", timeUpdateHandler);
  }

  currentVideo = null;
  currentSubtitleContainer = null;
  timeUpdateHandler = null;

  // Remove existing subtitle container
  const existingContainer = document.getElementById("svt-english-subtitles");
  if (existingContainer) {
    existingContainer.remove();
  }
}

// Function to load saved subtitle position
async function loadSubtitlePosition() {
  try {
    const result = await chrome.storage.local.get("subtitlePosition");
    return result.subtitlePosition || null;
  } catch (error) {
    console.error("Error loading subtitle position:", error);
    return null;
  }
}

// Keep subtitles horizontally centered; dragging adjusts only their height.
function makeDraggable(container) {
  let isHovering = false;

  // Show drag cursor and visual feedback on hover
  container.addEventListener("mouseenter", () => {
    isHovering = true;
    container.style.cursor = "ns-resize";
    container.style.transform = "translateX(-50%)";

    // Add drag hint
    if (container.textContent && !container.dataset.dragHintShown) {
      const originalTitle = container.title;
      container.title = "Select text · Drag the surrounding area to move · Double-click that area to reset height";
      setTimeout(() => {
        container.title = originalTitle;
      }, 2000);
      container.dataset.dragHintShown = "true";
    }

    // Clear any existing timeout
    if (dragTimeout) {
      clearTimeout(dragTimeout);
      dragTimeout = null;
    }
  });

  container.addEventListener("mouseleave", () => {
    isHovering = false;
    if (!isDragging) {
      // Delay before resetting visual state
      dragTimeout = setTimeout(() => {
        if (!isHovering && !isDragging) {
          container.style.cursor = "default";
          container.style.transform = "translateX(-50%)";
        }
      }, 300);
    }
  });

  // Double-click to reset position
  container.addEventListener("dblclick", (e) => {
    e.preventDefault();

    // Reset to default center position
    container.style.left = "50%";
    container.style.top = "auto";
    container.style.bottom = "20px";
    container.style.transform = "translateX(-50%)";

    // Show feedback
    chrome.storage.local.remove("subtitlePosition");
    container.dataset.resetFeedback = "true";
    setTimeout(() => {
      container.dataset.resetFeedback = "false";
    }, 300);
  });

  container.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return; // Only left mouse button

    console.log("Subtitle drag started");
    isDragging = true;
    container.dataset.dragging = "true";
    container.style.cursor = "ns-resize";
    container.style.left = "50%";
    container.style.transform = "translateX(-50%)";

    const rect = container.getBoundingClientRect();
    dragOffsetY = e.clientY - rect.top;

    // Prevent text selection during drag
    e.preventDefault();
    e.stopPropagation();

    // Add global mouse event listeners
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  });

  function handleMouseMove(e) {
    if (!isDragging) return;

    const video = getActiveVideoElement();
    if (!video) return;

    const videoRect = video.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();

    const maxY = Math.max(0, videoRect.height - containerRect.height);
    const newY = Math.max(0, Math.min(e.clientY - dragOffsetY - videoRect.top, maxY));
    const bottom = maxY - newY;

    container.style.left = "50%";
    container.style.top = "auto";
    container.style.transform = "translateX(-50%)";
    container.style.bottom = `${videoRect.height > 0 ? bottom / videoRect.height * 100 : 0}%`;

    e.preventDefault();
  }

  function handleMouseUp(e) {
    if (!isDragging) return;

    console.log("Subtitle drag ended");
    isDragging = false;
    container.dataset.dragging = "false";

    // Save the new position
    const rect = container.getBoundingClientRect();
    const videoRect = getActiveVideoElement()?.getBoundingClientRect();

    if (videoRect?.height > 0) {
      const bottomPercent = Math.max(0, Math.min(100,
        (videoRect.bottom - rect.bottom) / videoRect.height * 100,
      ));
      saveSubtitlePosition(bottomPercent);
    }

    // Remove global event listeners
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);

    // Reset visual state after a delay if not hovering
    setTimeout(() => {
      if (!isHovering) {
        container.style.cursor = "default";
        container.style.transform = "translateX(-50%)";
      }
    }, 300);

    e.preventDefault();
  }
}

// Function to get responsive subtitle styles
function getResponsiveSubtitleStyles(fontScale) {
  const screenWidth = window.innerWidth;

  // Calculate responsive font size (base 24px, scales with screen size)
  let fontSize = 24 * fontScale;

  let maxWidth = "60%";

  if (screenWidth <= 480) {
    // Mobile phones
    fontSize = 18 * fontScale;
    maxWidth = "85%";
  } else if (screenWidth <= 768) {
    // Tablets
    fontSize = 20 * fontScale;
    maxWidth = "70%";
  } else if (screenWidth <= 1024) {
    // Small laptops
    fontSize = 22 * fontScale;
    maxWidth = "65%";
  } else if (screenWidth >= 1920) {
    // Large screens
    fontSize = 28 * fontScale;
    maxWidth = "65%";
  }

  return { fontSize, maxWidth };
}

// Function to create subtitle container
async function initSubtitleContainer() {
  const existingContainer = document.getElementById("svt-english-subtitles");
  if (existingContainer) {
    // Clear any existing content when reusing container
    setTranslatedSubtitleText(existingContainer, "");
    return existingContainer;
  }

  const container = document.createElement("div");
  container.id = "svt-english-subtitles";
  makeDraggable(container);
  ensureSubtitleContent(container);

  // Load saved position
  const savedPosition = await loadSubtitlePosition();
  const responsiveStyles = getResponsiveSubtitleStyles(fontScale);

  if (savedPosition && (Number.isFinite(savedPosition.bottomPercent) || Number.isFinite(savedPosition.y))) {
    // Use saved position
    console.log("using saved position", savedPosition);
    container.style.cssText = `
      position: absolute;
      left: 50%;
      transform: translateX(-50%);
      ${Number.isFinite(savedPosition.bottomPercent)
        ? `top: auto; bottom: ${Math.max(0, Math.min(100, savedPosition.bottomPercent))}%;`
        : `top: ${Math.max(0, savedPosition.y)}px; bottom: auto;`}

      color: #ffffff;
      font-size: ${responsiveStyles.fontSize}px;
      font-weight: 500;
      text-align: center;
      text-shadow: 2px 2px 8px rgba(0, 0, 0, 0.8), 0 0 20px rgba(0, 0, 0, 0.5);
      z-index: 9999;
      pointer-events: auto;
      max-width: ${responsiveStyles.maxWidth};
      border-radius: 12px;
      white-space: pre-wrap;
      word-wrap: break-word;
      display: block;
      user-select: none;

      cursor: default;
    `;
  } else {
    // Use default centered position
    console.log("using default centered position");
    container.style.cssText = `
      position: absolute;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      color: #ffffff;
      font-size: ${responsiveStyles.fontSize}px;
      font-weight: 500;
      text-align: center;
      text-shadow: 2px 2px 8px rgba(0, 0, 0, 0.8), 0 0 20px rgba(0, 0, 0, 0.5);
      z-index: 9999;
      pointer-events: auto;
      max-width: ${responsiveStyles.maxWidth};
      border-radius: 12px;
      white-space: pre-wrap;
      word-wrap: break-word;
      display: block;
      user-select: none;

      cursor: default;
    `;
  }

  return container;
}

// Function to update subtitle container styles on window resize
function updateSubtitleContainerStyles() {
  const container = document.getElementById("svt-english-subtitles");
  if (!container) return;

  const responsiveStyles = getResponsiveSubtitleStyles(fontScale);

  // Update font size, padding, and max-width
  container.style.fontSize = `${responsiveStyles.fontSize}px`;
  container.style.maxWidth = responsiveStyles.maxWidth;
  const video = getActiveVideoElement();
  if (video) ensureSubtitleIsInsideVideo(video, container);
}

// SPA-compatible video detection and subtitle system

// Function to check if we're on a video page (already declared above)

// Function to initialize subtitle system for current video
async function initializeSubtitleSystemForCurrentVideo() {
  console.log("Initializing subtitle system for video");
  subtitleInitializationInProgress = true;

  try {
    const result = await initializeSubtitleSystem();
    if (result?.error) {
      console.error("Subtitle system initialization failed:", result.error);
    } else if (result && !result.noSubtitles) {
      console.log("Subtitle system initialized successfully");
    } else if (result && result.noSubtitles) {
      console.log("No subtitles available for this video");
    }
  } catch (error) {
    console.error("Error initializing subtitle system:", error);
  } finally {
    subtitleInitializationInProgress = false;
  }
}

// Function to watch for video elements dynamically
function addVideoObserver() {
  if (videoObserver) {
    videoObserver.disconnect();
  }

  videoObserver = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // Check if the added node is a video or contains a video
          const videos = node.querySelectorAll
            ? Array.from(node.querySelectorAll("video"))
            : [];
          if (node.tagName === "VIDEO") {
            videos.push(node);
          }
          if (detectVideoPage() && videos.length > 0) {
            console.log("New video element detected via MutationObserver");

            // Check if subtitles are enabled and initialize
            try {
              chrome.storage.local.get(["subtitlesEnabled"], (result) => {
                console.log("subtitlesEnabled", result.subtitlesEnabled);
                if (chrome.runtime.lastError) {
                  console.error("Storage error:", chrome.runtime.lastError);
                  return;
                }

                if (
                  result.subtitlesEnabled &&
                  !subtitleInitializationInProgress
                ) {
                  const activeVideo = getActiveVideoElement();
                  const container =
                    document.getElementById("svt-english-subtitles") ||
                    currentSubtitleContainer;
                  const playerChanged = currentVideo !== activeVideo;
                  const overlayDetached = !container?.isConnected;
                  const overlayOnWrongPlayer =
                    container &&
                    container.parentElement !== activeVideo?.parentElement;

                  if (
                    activeVideo &&
                    (playerChanged || overlayDetached || overlayOnWrongPlayer)
                  ) {
                    initializeSubtitleSystemForCurrentVideo();
                  }
                }
              });
            } catch (error) {
              console.error("Error accessing storage:", error);
            }
          }
        }
      });
    });
  });

  videoObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// Function to handle video ID changes during navigation
function handleVideoIdChange() {
  const newVideoId = getVideoIdFromUrl(location.href);

  console.log("🔄 Checking video ID change:", currentVideoId, "→", newVideoId);

  // Navigated away from video page
  if (!detectVideoPage() && currentVideoId) {
    console.log("❌ Navigated away from video page");
    currentVideoId = null;
    resetSubtitleSystem();
    if (videoObserver) {
      videoObserver.disconnect();
      videoObserver = null;
    }
    return;
  }

  // Video ID changed (new episode)
  if (newVideoId && newVideoId !== currentVideoId) {
    console.log("📺 Video ID changed from", currentVideoId, "to", newVideoId);
    currentVideoId = newVideoId;
    resetSubtitleSystem();

    // Reinitialize for new video
    if (detectVideoPage()) {
      chrome.storage.local.get(["subtitlesEnabled"], (result) => {
        if (result.subtitlesEnabled) {
          console.log("🔄 Reinitializing subtitle system for new video");

          // First, set up observer for when video element appears
          addVideoObserver();

          // Also check if video already exists (common in SPAs)
          const existingVideo = getActiveVideoElement();
          if (existingVideo) {
            console.log(
              "✅ Video element already exists, initializing immediately"
            );
            initializeSubtitleSystemForCurrentVideo();
          }
        } else {
          console.log("⏸️ Subtitles disabled, skipping initialization");
        }
      });
    }
  }
}

// Setup navigation monitoring using PerformanceObserver + setInterval fallback
function setupNavigationMonitoring() {
  let lastUrl = location.href;
  let lastVideoId = getVideoIdFromUrl(lastUrl);

  // Modern approach: Watch for navigation events
  try {
    const perfObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.entryType === "navigation") {
          console.log("🔄 Navigation event detected via PerformanceObserver");
          handleVideoIdChange();
        }
      }
    });

    perfObserver.observe({ entryTypes: ["navigation"] });
    console.log("✅ PerformanceObserver active");
  } catch (error) {
    console.log("⚠️ PerformanceObserver not available:", error);
  }

  // Fallback: Poll for URL changes (catches SPA navigation)
  setInterval(() => {
    const currentUrl = location.href;
    const newVideoId = getVideoIdFromUrl(currentUrl);
    if (currentUrl !== lastUrl) {
      console.log("🔴 URL changed detected:", lastUrl, "→", currentUrl);
      lastUrl = currentUrl;
    }

    // UR Play series pages can switch episodes without changing the URL.
    if (newVideoId !== lastVideoId) {
      lastVideoId = newVideoId;
      handleVideoIdChange();
    }
  }, 500); // Check every 500ms

  console.log("✅ URL change monitoring active (polling every 500ms)");
}

function scheduleSubtitleReattachment() {
  [0, 150, 500].forEach((delay) => {
    setTimeout(() => {
      chrome.storage.local.get(["subtitlesEnabled"], (result) => {
        if (
          !result.subtitlesEnabled ||
          !detectVideoPage() ||
          subtitleInitializationInProgress
        ) {
          return;
        }

        const video = getActiveVideoElement();
        const container =
          document.getElementById("svt-english-subtitles") ||
          currentSubtitleContainer;
        if (!video) return;

        const playerChanged = currentVideo !== video;
        const overlayDetached = !container?.isConnected;
        const overlayOnWrongPlayer =
          container && container.parentElement !== video.parentElement;

        if (playerChanged || overlayDetached || overlayOnWrongPlayer) {
          console.log("Player layout changed, reattaching subtitles");
          initializeSubtitleSystemForCurrentVideo();
        }
      });
    }, delay);
  });
}

// Listen for back/forward button navigation
window.addEventListener("popstate", () => {
  console.log("🔙 Popstate event (back/forward button)");
  handleVideoIdChange();
});

// UR Play can replace or reparent the video when entering/exiting fullscreen.
document.addEventListener("fullscreenchange", scheduleSubtitleReattachment);
document.addEventListener(
  "webkitfullscreenchange",
  scheduleSubtitleReattachment
);

// Initialize when DOM is ready
console.log("SVT Play Subtitle Extension loaded");
console.log("Current URL:", window.location.href);

// Set up navigation monitoring for SPA
setupNavigationMonitoring();

// Check if we're on a video page and set up detection
if (detectVideoPage()) {
  console.log("on video page");
  currentVideoId = getVideoIdFromUrl(window.location.href);
  console.log("Initial video ID:", currentVideoId);
  addVideoObserver();

  // Also check for existing video immediately
  const existingVideo = getActiveVideoElement();
  if (existingVideo) {
    console.log("Video found on page load");
    initializeSubtitleSystemForCurrentVideo();
  }
} else {
  console.log("not on video page");
}

function saveSubtitlePosition(bottomPercent) {
  chrome.storage.local.set({
    subtitlePosition: { bottomPercent },
  });
}

// Add window resize listener for responsive subtitle styling
window.addEventListener("resize", () => {
  // Debounce the resize event to avoid excessive updates
  clearTimeout(window.subtitleResizeTimeout);
  window.subtitleResizeTimeout = setTimeout(updateSubtitleContainerStyles, 150);
});
