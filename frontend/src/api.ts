import type { Card, Deck, DeckSummary, Explanation, Grade, Health, Rating, SearchResult, Stats, StudyCard } from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the Recall server. Is the backend running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`);
  return data as T;
}

const deck = (id: string) => `/api/decks/${encodeURIComponent(id)}`;
const card = (deckId: string, cardId: string) => `${deck(deckId)}/cards/${encodeURIComponent(cardId)}`;

export interface GenerateRequest {
  text: string;
  topic: string;
  pdf?: { name: string; base64: string };
  count: number;
  focus: string;
  difficulty: "intro" | "standard" | "advanced";
}

export const api = {
  health: () => request<Health>("GET", "/api/health"),
  me: () => request<{ key: string; deckCount: number; aiDailyLimit: number }>("GET", "/api/me"),
  switchKey: (key: string) => request<{ key: string; deckCount: number }>("POST", "/api/me/switch", { key }),
  stats: () => request<Stats>("GET", "/api/stats"),
  search: (q: string) => request<{ results: SearchResult[] }>("GET", `/api/search?q=${encodeURIComponent(q)}`),

  decks: () => request<{ decks: DeckSummary[] }>("GET", "/api/decks"),
  deck: (id: string) => request<Deck>("GET", deck(id)),
  createDeck: (body: { title: string; subject?: string; description?: string; source?: string; cards?: { front: string; back: string; distractors?: string[] }[] }) =>
    request<Deck>("POST", "/api/decks", body),
  updateDeck: (id: string, body: Partial<{ title: string; subject: string; description: string }>) => request<DeckSummary>("PATCH", deck(id), body),
  deleteDeck: (id: string) => request<void>("DELETE", deck(id)),
  reschedule: (id: string, mode: "cram" | "reset") => request<DeckSummary>("POST", `${deck(id)}/reschedule`, { mode }),
  exportUrl: (id: string, format: "json" | "csv") => `${deck(id)}/export?format=${format}`,

  addCard: (deckId: string, body: { front: string; back: string; distractors?: string[] }) => request<Card>("POST", `${deck(deckId)}/cards`, body),
  updateCard: (deckId: string, cardId: string, body: Partial<Pick<Card, "front" | "back" | "distractors" | "flagged">>) =>
    request<Card>("PATCH", card(deckId, cardId), body),
  deleteCard: (deckId: string, cardId: string) => request<void>("DELETE", card(deckId, cardId)),

  studyQueue: (deckId: string, mode: "due" | "all" | "flagged") => request<{ cards: StudyCard[] }>("GET", `${deck(deckId)}/study?mode=${mode}&limit=200`),
  review: (deckId: string, cardId: string, rating: Rating) => request<{ card: StudyCard }>("POST", `${card(deckId, cardId)}/review`, { rating }),

  generate: (body: GenerateRequest) => request<Deck>("POST", "/api/generate", body),
  explain: (deckId: string, cardId: string) => request<Explanation>("POST", `${card(deckId, cardId)}/explain`),
  grade: (deckId: string, cardId: string, answer: string) => request<Grade>("POST", `${card(deckId, cardId)}/grade`, { answer }),
};
