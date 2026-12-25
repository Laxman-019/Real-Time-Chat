import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayKey, dayLabel, lastSeenLabel } from "./dates";

// "Now" is 20 Dec 2026, 12:00 local time
const at = (month, day, hour = 9) => new Date(2026, month, day, hour, 0).toISOString();

describe("dates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("dayLabel says Today and Yesterday", () => {
    expect(dayLabel(at(11, 20))).toBe("Today");
    expect(dayLabel(at(11, 19, 23))).toBe("Yesterday");
  });

  it("dayLabel prints a full date for older days", () => {
    expect(dayLabel(at(10, 3))).toContain("2026");
  });

  it("dayKey groups messages by calendar day", () => {
    expect(dayKey(at(11, 20, 1))).toBe(dayKey(at(11, 20, 23)));
    expect(dayKey(at(11, 20, 23))).not.toBe(dayKey(at(11, 21, 1)));
  });

  it("lastSeenLabel handles missing, today, yesterday and older times", () => {
    expect(lastSeenLabel(null)).toBe("Offline");
    expect(lastSeenLabel(at(11, 20, 8))).toMatch(/^Last seen today at /);
    expect(lastSeenLabel(at(11, 19, 8))).toMatch(/^Last seen yesterday at /);

    const older = lastSeenLabel(at(10, 3));
    expect(older).toMatch(/^Last seen /);
    expect(older).not.toMatch(/today|yesterday/);
  });
});