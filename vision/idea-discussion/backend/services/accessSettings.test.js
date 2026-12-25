import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROFILES,
  effectiveMode,
  normalizeSettings,
  parseSettingsInput,
} from "./accessSettings.js";

const now = Date.parse("2026-01-01T00:00:00Z");
const input = (patch = {}) => ({
  mode: "event",
  eventUntil: "2026-01-01T03:00:00Z",
  searchIndex: true,
  ...DEFAULT_PROFILES,
  ...patch,
});

describe("accessSettings", () => {
  it("uses the defaults when nothing is saved", () => {
    const s = normalizeSettings(null);
    expect(s.normal).toEqual(DEFAULT_PROFILES.normal);
    expect(s.searchIndex).toBe(true);
    expect(effectiveMode(s, now)).toBe("normal");
  });

  it("fills in settings added after the last save", () => {
    const s = normalizeSettings({ normal: { chatPerIpPerMinute: 5 } });
    expect(s.normal).toEqual({
      ...DEFAULT_PROFILES.normal,
      chatPerIpPerMinute: 5,
    });
  });

  it("returns to normal when the event ends", () => {
    const { value } = parseSettingsInput(input(), now);
    expect(effectiveMode(value, now)).toBe("event");
    expect(effectiveMode(value, Date.parse("2026-01-01T03:00:00Z"))).toBe(
      "normal"
    );
    expect(effectiveMode({ ...value, eventUntil: null }, now + 1e12)).toBe(
      "event"
    );
  });

  it("rejects bad input", () => {
    for (const bad of [
      { mode: "x" },
      { searchIndex: "yes" },
      { eventUntil: "2025-12-31T00:00:00Z" },
      { eventUntil: "nope" },
      { normal: { ...DEFAULT_PROFILES.normal, chatPerIpPerMinute: -1 } },
      { normal: { ...DEFAULT_PROFILES.normal, chatPerIpPerMinute: 1.5 } },
      { event: { ...DEFAULT_PROFILES.event, topPageCacheSeconds: 99999 } },
      { event: undefined },
      { normal: { ...DEFAULT_PROFILES.normal, heavyBlockMinutes: 0 } },
    ]) {
      expect(parseSettingsInput(input(bad), now).error).toBeTruthy();
    }
  });
});
