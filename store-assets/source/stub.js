window.chrome = {
  storage: {
    local: { get: (k, cb) => { const v = { subtitlesEnabled: false, fontScale: 1, subtitleLayout: "stacked" }; if (cb) { cb(v); return; } return Promise.resolve(v); }, set: () => Promise.resolve(), remove: () => Promise.resolve() },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage: () => Promise.resolve({}), onMessage: { addListener() {} }, getURL: (p) => p, lastError: undefined },
};
