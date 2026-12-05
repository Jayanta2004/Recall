export type Rating = "again" | "hard" | "good" | "easy";
export const RATINGS: Rating[] = ["again", "hard", "good", "easy"];

export interface Card {
  id: string;
  front: string;
  back: string;
  /** Plausible wrong answers, used by quiz mode. */
  distractors: string[];
  flagged: boolean;
  createdAt: number;
  // Spaced-repetition state
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  due: number; // epoch ms
  lastReviewed: number | null;
}

export interface Deck {
  id: string;
  title: string;
  subject: string;
  description: string;
  source: string;
  createdAt: number;
  updatedAt: number;
  cards: Card[];
}

export interface ReviewLog {
  deckId: string;
  cardId: string;
  rating: Rating;
  at: number;
}

export interface Database {
  version: 1;
  decks: Deck[];
  reviews: ReviewLog[];
}
