// Lingon runs on YouTube only after people allow it (see docs/decisions.md).
// The background registers the YouTube scripts when access is granted.
export const YOUTUBE_ORIGINS = ["https://www.youtube.com/*"];

export function isYouTubeUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname === "www.youtube.com";
  } catch {
    return false;
  }
}

export function hasYouTubeAccess(): Promise<boolean> {
  return chrome.permissions.contains({ origins: YOUTUBE_ORIGINS });
}

// Must run from a click: Chrome only shows its prompt in response to one.
export function requestYouTubeAccess(): Promise<boolean> {
  return chrome.permissions.request({ origins: YOUTUBE_ORIGINS });
}

export function removeYouTubeAccess(): Promise<boolean> {
  return chrome.permissions.remove({ origins: YOUTUBE_ORIGINS });
}
