import { describe, expect, test } from "bun:test";
import {
  ANALYTICS_SETTINGS_KEY,
  clearAnalyticsData,
  getAnalyticsSnapshot,
  recordWatchProgress,
  recordSubtitleReplay,
  setAnalyticsTrackingEnabled,
} from "./analytics-store.js";

class MemoryStorage {
  values = {};

  async get(keys) {
    if (keys == null) return structuredClone(this.values);
    const requestedKeys = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(
      requestedKeys
        .filter((key) => key in this.values)
        .map((key) => [key, structuredClone(this.values[key])]),
    );
  }

  async set(values) {
    Object.assign(this.values, structuredClone(values));
  }

  async remove(keys) {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      delete this.values[key];
    }
  }
}

function heartbeat(overrides = {}) {
  return {
    sessionId: "session-1",
    videoId: "svt:video-1",
    provider: "svt",
    title: "A useful programme",
    url: "https://www.svtplay.se/video/video-1",
    durationSeconds: 1_200,
    positionSeconds: 20,
    sessionWatchedSeconds: 10,
    sessionTranslatedSeconds: 8,
    translatedByLanguage: { en: 8 },
    recordedAt: 1_788_710_400_000,
    localDate: "2026-09-07",
    completed: false,
    ...overrides,
  };
}

describe("watch analytics aggregation", () => {
  test("deduplicates cumulative heartbeats", async () => {
    const storage = new MemoryStorage();
    await recordWatchProgress(storage, heartbeat());
    await recordWatchProgress(storage, heartbeat());

    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.videos).toHaveLength(1);
    expect(snapshot.videos[0].watchedSeconds).toBe(10);
    expect(snapshot.videos[0].translatedSeconds).toBe(8);
    expect(snapshot.days[0].sessions).toBe(1);
  });

  test("adds only the new portion of a session", async () => {
    const storage = new MemoryStorage();
    await recordWatchProgress(storage, heartbeat());
    await recordWatchProgress(
      storage,
      heartbeat({
        positionSeconds: 45,
        sessionWatchedSeconds: 35,
        sessionTranslatedSeconds: 28,
        translatedByLanguage: { en: 20, de: 8 },
        completed: true,
      }),
    );

    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.videos[0].watchedSeconds).toBe(35);
    expect(snapshot.videos[0].translatedByLanguage).toEqual({ en: 20, de: 8 });
    expect(snapshot.videos[0].completedAt).toBeTruthy();
    expect(snapshot.days[0].watchedSeconds).toBe(35);
  });

  test("counts a continued session on each local day", async () => {
    const storage = new MemoryStorage();
    await recordWatchProgress(storage, heartbeat());
    await recordWatchProgress(
      storage,
      heartbeat({
        localDate: "2026-09-08",
        recordedAt: 1_788_796_800_000,
        sessionWatchedSeconds: 20,
        sessionTranslatedSeconds: 18,
        translatedByLanguage: { en: 18 },
      }),
    );

    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.days).toHaveLength(2);
    expect(snapshot.days[1].watchedSeconds).toBe(10);
    expect(snapshot.days[1].sessions).toBe(1);
  });

  test("clears history without changing the tracking preference", async () => {
    const storage = new MemoryStorage();
    await setAnalyticsTrackingEnabled(storage, false);
    await recordWatchProgress(storage, heartbeat());

    expect(await clearAnalyticsData(storage)).toBeGreaterThan(0);
    expect(storage.values[ANALYTICS_SETTINGS_KEY]).toEqual({
      trackingEnabled: false,
    });
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.videos).toEqual([]);
    expect(snapshot.trackingEnabled).toBe(false);
  });
});

function replay(overrides = {}) {
  return { ...heartbeat(), eventId: "replay-1", ...overrides };
}

describe("listening replay activity", () => {
  test("counts each activation once across retries and store reloads", async () => {
    const storage = new MemoryStorage();
    await recordSubtitleReplay(storage, replay());
    const reloaded = new MemoryStorage();
    reloaded.values = structuredClone(storage.values);
    expect(await recordSubtitleReplay(reloaded, replay())).toEqual({ recorded: false, duplicate: true });
    await recordSubtitleReplay(reloaded, replay({ eventId: "replay-2" }));
    const snapshot = await getAnalyticsSnapshot(reloaded);
    expect(snapshot.days[0].replayCount).toBe(2);
    expect(snapshot.videos[0].replayCount).toBe(2);
    expect(snapshot.days[0].watchedSeconds).toBe(0);
    expect(snapshot.days[0].sessions).toBe(0);
  });

  test("replay and watch updates preserve each other's totals", async () => {
    const storage = new MemoryStorage();
    await recordWatchProgress(storage, heartbeat());
    await recordSubtitleReplay(storage, replay());
    await recordWatchProgress(storage, heartbeat({ sessionWatchedSeconds: 20 }));
    await recordSubtitleReplay(storage, replay({ eventId: "replay-2" }));
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.days[0].replayCount).toBe(2);
    expect(snapshot.videos[0].replayCount).toBe(2);
    expect(snapshot.days[0].watchedSeconds).toBe(20);
    expect(snapshot.videos[0].watchedSeconds).toBe(20);
    expect(snapshot.days[0].translatedSeconds).toBe(8);
  });

  test("respects tracking being off, including when resumed later", async () => {
    const storage = new MemoryStorage();
    await setAnalyticsTrackingEnabled(storage, false);
    expect(await recordSubtitleReplay(storage, replay())).toEqual({ recorded: false });
    expect(Object.keys(storage.values)).toEqual([ANALYTICS_SETTINGS_KEY]);
    await setAnalyticsTrackingEnabled(storage, true);
    await recordSubtitleReplay(storage, replay({ eventId: "replay-2" }));
    expect((await getAnalyticsSnapshot(storage)).days[0].replayCount).toBe(1);
  });

  test("separates local dates and programmes", async () => {
    const storage = new MemoryStorage();
    await recordSubtitleReplay(storage, replay());
    await recordSubtitleReplay(storage, replay({ eventId: "replay-2", localDate: "2026-09-08" }));
    await recordSubtitleReplay(storage, replay({ eventId: "replay-3", localDate: "2026-09-08", videoId: "urplay:123" }));
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.days.map((day) => day.replayCount)).toEqual([1, 2]);
    expect(snapshot.videos.find((video) => video.videoId === "svt:video-1").replayCount).toBe(2);
    expect(snapshot.videos.find((video) => video.videoId === "urplay:123").replayCount).toBe(1);
  });

  test("exports combined totals without subtitle text and clears them with history", async () => {
    const storage = new MemoryStorage();
    await recordSubtitleReplay(storage, replay({ originalText: "secret subtitle", translatedText: "secret translation", mode: "slow" }));
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.videos[0].replayCount).toBe(1);
    expect(JSON.stringify(storage.values)).not.toContain("secret");
    expect(JSON.stringify(snapshot)).not.toContain("mode");
    await setAnalyticsTrackingEnabled(storage, false);
    await clearAnalyticsData(storage);
    expect(Object.keys(storage.values)).toEqual([ANALYTICS_SETTINGS_KEY]);
    expect((await getAnalyticsSnapshot(storage)).days).toEqual([]);
  });

  test("old history defaults to zero replays without losing watch time", async () => {
    const storage = new MemoryStorage();
    storage.values["analytics:day:2026-09-07"] = { date: "2026-09-07", watchedSeconds: 50 };
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(snapshot.days[0].replayCount).toBe(0);
    expect(snapshot.days[0].watchedSeconds).toBe(50);
  });

  test("rejects missing replay identities without writing data", async () => {
    const storage = new MemoryStorage();
    await expect(recordSubtitleReplay(storage, {})).rejects.toThrow();
    expect(storage.values).toEqual({});
  });
});
