import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { changelog, getCurrentRelease } from "./data/changelog.ts";

const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));

// Patch versions (2.0.1) ship quietly under their release's notes (2.0).
const release = manifest.version.split(".").slice(0, 2).join(".");

describe("changelog", () => {
  test("the newest entry is the release being shipped", () => {
    expect(changelog[0].version).toBe(release);
  });

  test("each version lists at most four changes", () => {
    for (const entry of changelog) expect(entry.changes.length).toBeLessThanOrEqual(4);
  });

  test("What's new shows only the current version", () => {
    expect(getCurrentRelease().map((entry) => entry.version)).toEqual([release]);
  });
});

describe("release contents", () => {
  // Explain is held back from this release (docs/decisions.md). Update this
  // test on purpose when turning it on.
  test("the extension does not load AI explanations", () => {
    const scripts = manifest.content_scripts.flatMap((entry) => entry.js);
    expect(scripts).not.toContain("subtitle-explanations.js");
  });
});
