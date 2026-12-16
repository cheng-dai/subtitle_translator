// Where "Send feedback" goes: a Tally form URL (or a mailto: address). While
// empty, the feedback links stay hidden (see docs/release.md).
export const FEEDBACK_URL = "https://tally.so/r/1WrQMb";

// Reports should say which release they are about. Tally fills a hidden field
// named "version" from the URL; email gets it in the subject.
export function getFeedbackUrl(version: string, url: string = FEEDBACK_URL): string {
  if (!url) return "";
  if (url.startsWith("mailto:")) {
    if (url.includes("?")) return url;
    return `${url}?subject=${encodeURIComponent(`Lingon ${version} feedback`)}`;
  }
  const withVersion = new URL(url);
  withVersion.searchParams.set("version", version);
  return withVersion.toString();
}
