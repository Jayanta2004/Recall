import { describe, expect, it } from "vitest";
import { newCardState } from "./srs.js";
import { computeStats, dayKey, mastery, streak } from "./stats.js";
import type { Card, Database, ReviewLog } from "./types.js";

const NOW = new Date(2026, 11, 5, 15, 0, 0).getTime(); // 5 Dec 2026, 3pm local
const DAY = 86_400_000;

function card(overrides: Partial<Card> = {}): Card {
  return { id: Math.random().toString(), front: "Q", back: "A", distractors: [], flagged: false, createdAt: NOW, ...newCardState(NOW), ...overrides };
}

function review(daysAgo: number, rating: ReviewLog["rating"] = "good"): ReviewLog {
  return { deckId: "d", cardId: "c", rating, at: NOW - daysAgo * DAY };
}

describe("streak", () => {
  it("counts consecutive days ending today", () => {
    const days = new Set([0, 1, 2].map((d) => dayKey(NOW - d * DAY)));
    expect(streak(days, NOW)).toBe(3);
  });
  it("still counts when the last review was yesterday", () => {
    const days = new Set([1, 2].map((d) => dayKey(NOW - d * DAY)));
    expect(streak(days, NOW)).toBe(2);
  });
  it("is zero after a missed day", () => {
    expect(streak(new Set([dayKey(NOW - 2 * DAY)]), NOW)).toBe(0);
  });
});

describe("computeStats", () => {
  const db: Database = {
    version: 1,
    decks: [
      {
        id: "d", title: "T", subject: "S", description: "", source: "", createdAt: NOW, updatedAt: NOW,
        cards: [
          card(), // new, due now
          card({ reps: 3, intervalDays: 30, due: NOW + 2 * DAY, lastReviewed: NOW - DAY }), // mature
          card({ reps: 1, intervalDays: 1, due: NOW + 1 * DAY, lastReviewed: NOW }), // learning, due tomorrow
        ],
      },
    ],
    reviews: [review(0), review(0, "again"), review(1), review(5, "again")],
  };
  const s = computeStats(db, NOW);

  it("totals", () => {
    expect(s.totals).toMatchObject({ decks: 1, cards: 3, newCards: 1, learning: 1, mature: 1, dueToday: 1 });
  });
  it("reviews today, streak and retention", () => {
    expect(s.reviewsToday).toBe(2);
    expect(s.streak).toBe(2);
    expect(s.retention).toBe(50);
  });
  it("activity covers 30 days ending today", () => {
    expect(s.activity).toHaveLength(30);
    expect(s.activity.at(-1)).toEqual({ date: dayKey(NOW), count: 2 });
  });
  it("forecast buckets upcoming due cards", () => {
    expect(s.forecast.map((f) => f.count)).toEqual([1, 1, 1, 0, 0, 0, 0]);
  });
});

describe("mastery", () => {
  it("is 0 for new cards and 100 for mature ones", () => {
    expect(mastery([{ reps: 0, intervalDays: 0 }])).toBe(0);
    expect(mastery([{ reps: 5, intervalDays: 40 }])).toBe(100);
  });
});
