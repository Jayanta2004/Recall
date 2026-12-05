export type Rating = "again" | "hard" | "good" | "easy";

export interface Card {
  id: string;
  front: string;
  back: string;
  distractors: string[];
  flagged: boolean;
  createdAt: number;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  due: number;
  lastReviewed: number | null;
}

export interface StudyCard extends Card {
  previews: Record<Rating, string>;
}

export interface DeckSummary {
  id: string;
  title: string;
  subject: string;
  description: string;
  source: string;
  createdAt: number;
  updatedAt: number;
  cardCount: number;
  dueCount: number;
  newCount: number;
  flaggedCount: number;
  mastery: number;
}

export interface Deck extends Omit<DeckSummary, "cardCount" | "dueCount" | "newCount" | "flaggedCount" | "mastery"> {
  cards: Card[];
  summary: DeckSummary;
}

export interface Stats {
  totals: { decks: number; cards: number; newCards: number; learning: number; mature: number; dueToday: number };
  reviewsToday: number;
  streak: number;
  retention: number | null;
  activity: { date: string; count: number }[];
  forecast: { date: string; count: number }[];
}

export interface Health {
  ok: boolean;
  aiConfigured: boolean;
  model: string;
}

export interface Explanation {
  explanation: string;
  example: string;
  mnemonic: string;
}

export interface Grade {
  verdict: "correct" | "partial" | "incorrect";
  score: number;
  feedback: string;
}

export interface SearchResult {
  deckId: string;
  deckTitle: string;
  cardId: string;
  front: string;
  back: string;
}
