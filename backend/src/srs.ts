import type { Card, Rating } from "./types.js";
import { RATINGS } from "./types.js";

export const DAY = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;

export function newCardState(now = Date.now()) {
  return { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0, due: now, lastReviewed: null };
}

/**
 * A simplified SM-2 scheduler.
 * - "again" resets the card and shows it again in 1 minute.
 * - "hard" grows the interval slowly and lowers ease.
 * - "good" multiplies the interval by ease.
 * - "easy" grows it faster and raises ease.
 */
export function schedule(card: Card, rating: Rating, now = Date.now()): Card {
  let { ease, intervalDays } = card;
  const { reps, lapses } = card;

  if (rating === "again") {
    return {
      ...card,
      ease: Math.max(MIN_EASE, ease - 0.2),
      intervalDays: 0,
      reps: 0,
      lapses: lapses + 1,
      due: now + 60 * 1000,
      lastReviewed: now,
    };
  }

  if (reps === 0) {
    intervalDays = rating === "hard" ? 0.5 : rating === "good" ? 1 : 3;
  } else if (reps === 1 && rating !== "easy") {
    intervalDays = rating === "hard" ? 2 : 3;
  } else {
    const mult = rating === "hard" ? 1.2 : rating === "good" ? ease : ease * 1.3;
    intervalDays = Math.max(intervalDays + (rating === "hard" ? 0 : 1), intervalDays * mult);
  }

  if (rating === "hard") ease = Math.max(MIN_EASE, ease - 0.15);
  if (rating === "easy") ease = ease + 0.15;

  return { ...card, ease, intervalDays, reps: reps + 1, due: now + intervalDays * DAY, lastReviewed: now };
}

export function isDue(card: Card, now = Date.now()) {
  return card.due <= now;
}

/** Next interval for each rating, as display strings, for the study buttons. */
export function previews(card: Card, now = Date.now()): Record<Rating, string> {
  return Object.fromEntries(RATINGS.map((r) => [r, formatInterval(schedule(card, r, now).intervalDays)])) as Record<
    Rating,
    string
  >;
}

export function formatInterval(days: number): string {
  if (days <= 0) return "1m";
  if (days < 1) return `${Math.round(days * 24)}h`;
  if (days < 30) return `${Math.round(days)}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1)}y`;
}
