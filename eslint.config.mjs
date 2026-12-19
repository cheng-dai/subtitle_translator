import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["dist/**/*.{js,css}"], // Ignore compiled file
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      globals: {
        ...globals.browser,
        chrome: "readonly",
      },
    },
  },
  {
    // Defined by svt-video-detector.js, which Chrome loads before these.
    files: ["src/content.js", "src/watch-tracker.js"],
    languageOptions: { globals: { lingonSvtVideo: "readonly" } },
  },
];
