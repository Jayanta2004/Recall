import { describe, expect, it } from "vitest";
import { isDue, newCardState, previews, schedule } from "./srs.js";
import type { Card } from "./types.js";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

function card(): Card {
  return { id: "c", front: "Q", back: "A", distractors: [], flagged: false, createdAt: NOW, ...newCardState(NOW) };
}

describe("schedule", () => {
  it("new cards are due immediately", () => {
    expect(isDue(card(), NOW)).toBe(true);
  });

  it("good on a new card schedules one day out", () => {
    const c = schedule(card(), "good", NOW);
    expect(c.intervalDays).toBe(1);
    expect(c.due).toBe(NOW + DAY);
    expect(c.lastReviewed).toBe(NOW);
    expect(isDue(c, NOW)).toBe(false);
  });

  it("intervals grow with repeated good answers", () => {
    let c = card();
    const intervals: number[] = [];
    for (let i = 0; i < 5; i++) {
      c = schedule(c, "good", NOW);
      intervals.push(c.intervalDays);
    }
    for (let i = 1; i < intervals.length; i++) expect(intervals[i]).toBeGreaterThan(intervals[i - 1]);
  });

  it("again resets progress and records a lapse", () => {
    let c = schedule(schedule(card(), "good", NOW), "good", NOW);
    c = schedule(c, "again", NOW);
    expect(c.reps).toBe(0);
    expect(c.lapses).toBe(1);
    expect(c.due).toBe(NOW + 60_000);
  });

  it("ease never drops below 1.3", () => {
    let c = card();
    for (let i = 0; i < 20; i++) c = schedule(c, "again", NOW);
    expect(c.ease).toBeCloseTo(1.3);
  });

  it("easy beats good beats hard", () => {
    const base = schedule(schedule(card(), "good", NOW), "good", NOW);
    const hard = schedule(base, "hard", NOW).intervalDays;
    const good = schedule(base, "good", NOW).intervalDays;
    const easy = schedule(base, "easy", NOW).intervalDays;
    expect(easy).toBeGreaterThan(good);
    expect(good).toBeGreaterThan(hard);
  });

  it("previews label every rating", () => {
    expect(previews(card(), NOW)).toEqual({ again: "1m", hard: "12h", good: "1d", easy: "3d" });
  });
});
