// svt.se pages (news, sport, regional) embed SVT's player, but their address
// has no video ID. The player fetches video.svt.se/video/<id> when a video
// starts, so the latest such request on this page is the video being watched.
// A PerformanceObserver keeps receiving requests after the page's 250-entry
// resource timing buffer is full, which performance.getEntries would miss.
// Shared with content.js and watch-tracker.js, which load after this file.
// eslint-disable-next-line no-unused-vars
var lingonSvtVideo = (() => {
  const VIDEO_REQUEST = /^https:\/\/video\.svt\.se\/video\/([A-Za-z0-9_-]+)(?:[?#]|$)/;
  // svt.se changes articles without reloading, so a video belongs to the
  // article it was started on.
  const pageOf = (href) => {
    try {
      const url = new URL(href);
      return url.origin + url.pathname;
    } catch {
      return null;
    }
  };
  const hostname = String(location.hostname || "").replace(/^www\./, "");
  const onSvtSite = hostname === "svt.se" || hostname.endsWith(".svt.se");
  let latest = null;

  if (onSvtSite) {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const match = VIDEO_REQUEST.exec(entry.name);
          if (match && (!latest || entry.startTime >= latest.startTime)) {
            latest = { id: match[1], page: pageOf(location.href), startTime: entry.startTime };
          }
        }
      }).observe({ type: "resource", buffered: true });
    } catch {
      // Without resource timing there is no way to tell which video plays.
    }
  }

  return {
    videoIdForPage(href) {
      return latest && latest.page === pageOf(href) ? `svt:${latest.id}` : null;
    },
  };
})();
