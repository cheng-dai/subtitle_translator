import { describe, expect, test } from "bun:test";
import { unlockedPage } from "../supabase/functions/_shared/success-page.ts";

const KEY = "LINGON-AAAA-BBBB-CCCC-DDDD-EEEE";

// The page after paying is plain text (Supabase won't serve HTML on its own
// domain). It has to work for 2.0+, which unlocks itself, and for 1.8, which
// needs the key pasted in.
describe("page after paying", () => {
  const page = unlockedPage(KEY);

  test("says Lingon unlocks itself, then how to unlock it by hand", () => {
    expect(page).toContain("unlocks itself");
    expect(page).toContain("Already purchased?");
    expect(page.indexOf("unlocks itself")).toBeLessThan(page.indexOf(KEY));
  });

  test("asks to save the key before saying the tab can be closed", () => {
    expect(page.indexOf(KEY)).toBeLessThan(page.indexOf("close this tab"));
  });

  test("shows the key exactly once, on its own line, so it is easy to select", () => {
    expect(page.split(KEY)).toHaveLength(2);
    expect(page.split("\n")).toContain(KEY);
  });
});
