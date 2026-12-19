import { defineConfig } from "vite";
import { resolve } from "path";
import tailwindcss from "@tailwindcss/vite";
import { copyFileSync, mkdirSync } from "fs";

export default defineConfig({
  plugins: [
    tailwindcss(),
    {
      name: "copy-extension-files",
      closeBundle() {
        // Copy manifest
        copyFileSync("src/manifest.json", "dist/manifest.json");

        // Copy HTML files
        copyFileSync("src/popup.html", "dist/popup.html");
        copyFileSync("src/dashboard.html", "dist/dashboard.html");
        copyFileSync("src/settings.html", "dist/settings.html");
        copyFileSync("src/whats-new.html", "dist/whats-new.html");
        copyFileSync("src/purchased.html", "dist/purchased.html");

        // Copy non-built JS files
        copyFileSync("src/background.js", "dist/background.js");
        copyFileSync("src/analytics-store.js", "dist/analytics-store.js");
        copyFileSync("src/content.js", "dist/content.js");
        // subtitle-explanations.js (Explain) is held back from releases for now;
        // see docs/decisions.md for how to turn it back on.
        copyFileSync("src/svt-video-detector.js", "dist/svt-video-detector.js");
        copyFileSync("src/watch-tracker.js", "dist/watch-tracker.js");
        copyFileSync("src/youtube-bridge.js", "dist/youtube-bridge.js");

        // Copy CSS files
        copyFileSync("src/content.css", "dist/content.css");
        copyFileSync("src/styles.css", "dist/styles.css");

        // Copy icons
        mkdirSync("dist/icons", { recursive: true });
        copyFileSync("icons/icon16.png", "dist/icons/icon16.png");
        copyFileSync("icons/icon32.png", "dist/icons/icon32.png");
        copyFileSync("icons/icon48.png", "dist/icons/icon48.png");
        copyFileSync("icons/icon128.png", "dist/icons/icon128.png");
      },
    },
  ],

  build: {
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/popup.tsx"),
        dashboard: resolve(__dirname, "src/dashboard.tsx"),
        settings: resolve(__dirname, "src/settings.tsx"),
        "whats-new": resolve(__dirname, "src/whats-new.tsx"),
        purchased: resolve(__dirname, "src/purchased.tsx"),
      },
      output: {
        entryFileNames: "[name].js",
        // Keep bundled shared chunks distinct from the raw service-worker modules.
        chunkFileNames: "chunk-[name].js",
        assetFileNames: "[name].[ext]",
      },
    },
    outDir: "dist",
    emptyOutDir: true,
  },

  resolve: {
    extensions: [".ts", ".tsx", ".js", ".jsx"],
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
