export const isVideoPlayerPage = (url: string) => {
  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.replace(/^www\./, "");

    return (
      (hostname === "svtplay.se" &&
        /\/(?:video|klipp)\/[^/?]+/.test(parsedUrl.pathname)) ||
      (hostname === "urplay.se" &&
        /\/(?:program|serie)\/\d+(?:[-/]|$)/i.test(parsedUrl.pathname))
    );
  } catch {
    return false;
  }
};
