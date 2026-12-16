# Store screenshot source

`index.html?shot=intro`, `?shot=svt` and `?shot=youtube` render the three
1280×800 Chrome Web Store screenshots.

- `intro` draws the real Lingon overlay on white, with no player. Before
  opening it, copy `content.js` and `content.css` from `dist/` into this folder
  and remove the `@import "./styles.css";` line from `content.css`.
- `svt` and `youtube` frame real captures (`svt-capture.png`,
  `youtube-capture.png`) taken in Chrome with Lingon running.

Serve the folder over http and capture each page at 1280×800, device scale 1.
