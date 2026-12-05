import { DAY } from "./srs.js";
import type { Database } from "./types.js";

/** Local calendar date as YYYY-MM-DD. */
export function dayKey(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function startOfDay(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Consecutive days with at least one review, ending today (or yesterday, if nothing yet today). */
export function streak(reviewDays: Set<string>, now: number) {
  let day = startOfDay(now);
  if (!reviewDays.has(dayKey(day))) day -= DAY;
  let count = 0;
  while (reviewDays.has(dayKey(day))) {
    count++;
    day = startOfDay(day - DAY / 2); // step back one calendar day, safe across DST changes
  }
  return count;
}

export function computeStats(db: Database, now = Date.now()) {
  const cards = db.decks.flatMap((d) => d.cards);
  const todayStart = startOfDay(now);
  const endOfToday = todayStart + DAY;

  const reviewDays = new Set(db.reviews.map((r) => dayKey(r.at)));
  const last30 = db.reviews.filter((r) => r.at >= todayStart - 29 * DAY);
  const recalled = last30.filter((r) => r.rating !== "again").length;

  // Review counts for each of the last 30 days, oldest first.
  const counts = new Map<string, number>();
  for (const r of last30) counts.set(dayKey(r.at), (counts.get(dayKey(r.at)) ?? 0) + 1);
  const activity = Array.from({ length: 30 }, (_, i) => {
    const date = dayKey(todayStart - (29 - i) * DAY + DAY / 2);
    return { date, count: counts.get(date) ?? 0 };
  });

  // Cards coming due on each of the next 7 days; today includes anything overdue.
  const forecast = Array.from({ length: 7 }, (_, i) => {
    const start = i === 0 ? -Infinity : todayStart + i * DAY;
    const end = todayStart + (i + 1) * DAY;
    return { date: dayKey(todayStart + i * DAY + DAY / 2), count: cards.filter((c) => c.due >= start && c.due < end).length };
  });

  return {
    totals: {
      decks: db.decks.length,
      cards: cards.length,
      newCards: cards.filter((c) => c.reps === 0 && c.lastReviewed === null).length,
      learning: cards.filter((c) => c.lastReviewed !== null && c.intervalDays < 21).length,
      mature: cards.filter((c) => c.intervalDays >= 21).length,
      dueToday: cards.filter((c) => c.due < endOfToday).length,
    },
    reviewsToday: db.reviews.filter((r) => r.at >= todayStart).length,
    streak: streak(reviewDays, now),
    retention: last30.length ? Math.round((recalled / last30.length) * 100) : null,
    activity,
    forecast,
  };
}

/** Share of a deck's cards that have been reviewed and are not currently failing. */
export function mastery(cards: { reps: number; intervalDays: number }[]) {
  if (!cards.length) return 0;
  const score = cards.reduce((s, c) => s + Math.min(1, c.intervalDays / 21), 0);
  return Math.round((score / cards.length) * 100);
}
