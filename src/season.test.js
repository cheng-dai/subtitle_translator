import { describe, expect, test } from "bun:test";
import { isHolidaySeason } from "./data/season.ts";

// The popup's little tree has to take itself down: once a version ships, it
// can't be removed without another release.
describe("holiday season", () => {
  test("runs from 1 December to Tjugondag Knut (13 January)", () => {
    expect(isHolidaySeason(new Date(2026, 11, 1, 0, 0))).toBe(true);
    expect(isHolidaySeason(new Date(2026, 11, 24, 18, 0))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 1, 12, 0))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 13, 23, 59))).toBe(true);
  });

  test("is off the rest of the year", () => {
    expect(isHolidaySeason(new Date(2026, 10, 30, 23, 59))).toBe(false);
    expect(isHolidaySeason(new Date(2027, 0, 14, 0, 0))).toBe(false);
    expect(isHolidaySeason(new Date(2027, 5, 21, 12, 0))).toBe(false);
  });
});
