import express, { type NextFunction, type Request, type Response } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { AppError, MODEL, aiConfigured, explainCard, generateFlashcards, gradeAnswer } from "./claude.js";
import { FileBackend, isUserId, PgBackend, Store, uid, UserStores } from "./db.js";
import { isDue, newCardState, previews, schedule } from "./srs.js";
import { computeStats, mastery } from "./stats.js";
import type { Card, Deck } from "./types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

// Load backend/.env (ANTHROPIC_API_KEY, PORT) if it exists.
try {
  process.loadEnvFile(path.join(root, ".env"));
} catch {
  /* no .env file: rely on the real environment */
}

const PORT = Number(process.env.PORT ?? 8787);
// Local default is this computer only. On a host, set HOST=0.0.0.0.
const HOST = process.env.HOST ?? "127.0.0.1";
// Where decks are saved. With DATABASE_URL (e.g. Neon Postgres) they go in the database;
// otherwise in files under DATA_DIR (default backend/data).
const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? "";
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data");

let backend: FileBackend | PgBackend;
let migratedKey: string | null = null;
if (DATABASE_URL) {
  try {
    backend = await new PgBackend(DATABASE_URL).init();
  } catch (err) {
    console.error(`Can't connect to the database in DATABASE_URL: ${(err as Error).message}`);
    process.exit(1);
  }
} else {
  const files = new FileBackend(path.join(DATA_DIR, "users"));
  migratedKey = await files.migrateLegacy(path.join(DATA_DIR, "db.json"));
  backend = files;
}

// Every browser gets its own private storage, keyed by a random ID in a cookie.
const users = new UserStores(backend);
if (migratedKey) {
  // Earlier versions kept one shared db.json. It now belongs to this key.
  const note = path.join(DATA_DIR, "MIGRATED-KEY.txt");
  await import("node:fs/promises").then((fs) =>
    fs.writeFile(note, `Your decks from before per-browser storage were moved to this key.
Open Recall, go to "Your data", paste this key under "Open your decks from another device" and choose "Use this key":

${migratedKey}
`),
  );
  console.log(`Moved your existing decks to key ${migratedKey} (also saved in ${note}).`);
}

// AI calls cost money, and the app needs no login, so each visitor (by IP) gets a daily allowance.
const AI_DAILY_LIMIT = Math.max(0, Number(process.env.AI_DAILY_LIMIT ?? 60));

const app = express();
app.disable("x-powered-by");
// Behind a host's proxy (Render, Railway...), set TRUST_PROXY=1 so visitor IPs and https are read correctly.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || true);

// Optional password for a deployed copy. Without it, anyone with the link
// could use your API key and change your decks.
const PASSWORD = process.env.APP_PASSWORD ?? "";
const digest = (s: string) => createHash("sha256").update(s).digest();
app.use((req, res, next) => {
  if (!PASSWORD || req.path === "/api/health") return next();
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Basic ") ? Buffer.from(header.slice(6), "base64").toString("utf8").split(":").slice(1).join(":") : "";
  if (timingSafeEqual(digest(given), digest(PASSWORD))) return next();
  res.setHeader("WWW-Authenticate", 'Basic realm="Recall", charset="UTF-8"');
  if (req.path.startsWith("/api/")) return void res.status(401).json({ error: "Password required." });
  res.status(401).type("text/plain").send("Recall is password protected. Reload the page to sign in.");
});

app.use(express.json({ limit: "45mb" })); // PDFs arrive base64-encoded

// ---------- per-browser identity (no login) ----------

const COOKIE = "recall_uid";
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60 * 1000; // the longest browsers allow; renewed on each visit

function readCookie(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

function setUserCookie(req: Request, res: Response, id: string) {
  res.cookie(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: COOKIE_MAX_AGE, path: "/" });
}

app.use("/api", async (req, res, next) => {
  if (req.path === "/health") return next();
  let id = readCookie(req, COOKIE);
  if (!isUserId(id)) {
    id = uid();
    setUserCookie(req, res, id);
  }
  res.locals.userId = id;
  res.locals.store = await users.get(id);
  next();
});

/** The signed-in-free user's own data. */
const st = (res: Response): Store => res.locals.store;

/** Run an AI call against the visitor's daily allowance (per IP). Failed calls don't count. */
async function withAi<T>(req: Request, call: () => Promise<T>): Promise<T> {
  if (!AI_DAILY_LIMIT || !aiConfigured()) return call();
  const visitor = req.ip ?? "unknown";
  if (!(await backend.chargeAi(visitor, AI_DAILY_LIMIT)))
    throw new AppError(429, `You've reached today's limit of ${AI_DAILY_LIMIT} AI ${AI_DAILY_LIMIT === 1 ? "request" : "requests"}. It resets at midnight UTC.`);
  try {
    return await call();
  } catch (err) {
    await backend.refundAi(visitor).catch(() => {});
    throw err;
  }
}

// ---------- helpers ----------

function findDeck(res: Response, id: string): Deck {
  const deck = st(res).db.decks.find((d) => d.id === id);
  if (!deck) throw new AppError(404, "Deck not found.");
  return deck;
}

function findCard(deck: Deck, cardId: string): Card {
  const card = deck.cards.find((c) => c.id === cardId);
  if (!card) throw new AppError(404, "Card not found.");
  return card;
}

function makeCard(c: { front: string; back: string; distractors?: string[] }, now = Date.now()): Card {
  return {
    id: uid(),
    front: c.front.trim(),
    back: c.back.trim(),
    distractors: (c.distractors ?? []).map((d) => d.trim()).filter(Boolean).slice(0, 3),
    flagged: false,
    createdAt: now,
    ...newCardState(now),
  };
}

function summary(deck: Deck, now = Date.now()) {
  const { cards, ...rest } = deck;
  return {
    ...rest,
    cardCount: cards.length,
    dueCount: cards.filter((c) => isDue(c, now)).length,
    newCount: cards.filter((c) => c.lastReviewed === null).length,
    flaggedCount: cards.filter((c) => c.flagged).length,
    mastery: mastery(cards),
  };
}

const params = (req: Request) => req.params as Record<string, string>;
const parse = <T>(schema: z.ZodType<T>, data: unknown): T => {
  const r = schema.safeParse(data);
  if (!r.success) throw new AppError(400, r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return r.data;
};

const CardInput = z.object({
  front: z.string().trim().min(1).max(2000),
  back: z.string().trim().min(1).max(2000),
  distractors: z.array(z.string().max(500)).max(5).optional(),
});
const DeckMeta = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(100).default("General"),
  description: z.string().trim().max(1000).default(""),
});

// ---------- meta ----------

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: aiConfigured(), model: MODEL, storage: backend.kind });
});

/** Who am I: the private key for this browser's data. */
app.get("/api/me", (req, res) => {
  const id: string = res.locals.userId;
  setUserCookie(req, res, id); // keep the cookie fresh
  res.json({ key: id, deckCount: st(res).db.decks.length, aiDailyLimit: AI_DAILY_LIMIT });
});

/** Open existing data on this browser by pasting its key (from another device). */
app.post("/api/me/switch", async (req, res) => {
  const { key } = parse(z.object({ key: z.string().trim() }), req.body);
  const id = key.toLowerCase();
  if (!isUserId(id) || !(await users.exists(id))) throw new AppError(404, "No saved data was found for that key. Check that you copied all of it.");
  setUserCookie(req, res, id);
  const store = await users.get(id);
  res.json({ key: id, deckCount: store.db.decks.length });
});

app.get("/api/stats", (_req, res) => {
  res.json(computeStats(st(res).db));
});

app.get("/api/search", (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();
  if (q.length < 2) return void res.json({ results: [] });
  const results = st(res).db.decks.flatMap((d) =>
    d.cards
      .filter((c) => c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q))
      .map((c) => ({ deckId: d.id, deckTitle: d.title, cardId: c.id, front: c.front, back: c.back })),
  );
  res.json({ results: results.slice(0, 50) });
});

// ---------- decks ----------

app.get("/api/decks", (_req, res) => {
  const now = Date.now();
  res.json({ decks: [...st(res).db.decks].sort((a, b) => b.updatedAt - a.updatedAt).map((d) => summary(d, now)) });
});

app.post("/api/decks", async (req, res) => {
  const body = parse(DeckMeta.extend({ cards: z.array(CardInput).max(1000).default([]), source: z.string().max(200).optional() }), req.body);
  const now = Date.now();
  const deck: Deck = {
    id: uid(),
    title: body.title,
    subject: body.subject || "General",
    description: body.description,
    source: body.source ?? "Created manually",
    createdAt: now,
    updatedAt: now,
    cards: body.cards.map((c) => makeCard(c, now)),
  };
  await st(res).mutate((db) => db.decks.push(deck));
  res.status(201).json(deck);
});

app.get("/api/decks/:id", (req, res) => {
  const deck = findDeck(res, params(req).id);
  res.json({ ...deck, summary: summary(deck) });
});

app.patch("/api/decks/:id", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const body = parse(DeckMeta.partial(), req.body);
  await st(res).mutate(() => Object.assign(deck, body, { updatedAt: Date.now() }));
  res.json(summary(deck));
});

app.delete("/api/decks/:id", async (req, res) => {
  const id = params(req).id;
  findDeck(res, id);
  await st(res).mutate((db) => {
    db.decks = db.decks.filter((d) => d.id !== id);
    db.reviews = db.reviews.filter((r) => r.deckId !== id);
  });
  res.status(204).end();
});

/** Make every card due now (cram before an exam) or reset all progress. */
app.post("/api/decks/:id/reschedule", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const { mode } = parse(z.object({ mode: z.enum(["cram", "reset"]) }), req.body);
  const now = Date.now();
  await st(res).mutate(() => {
    deck.cards = deck.cards.map((c) => (mode === "cram" ? { ...c, due: now } : { ...c, ...newCardState(now) }));
    deck.updatedAt = now;
  });
  res.json(summary(deck));
});

app.get("/api/decks/:id/export", (req, res) => {
  const deck = findDeck(res, params(req).id);
  const name = deck.title.replace(/[^\w-]+/g, "_").slice(0, 60) || "deck";
  if (req.query.format === "csv") {
    // Tab-separated front/back: imports directly into Anki and Quizlet.
    const clean = (s: string) => s.replace(/[\t\r\n]+/g, " ");
    res.setHeader("Content-Disposition", `attachment; filename="${name}.txt"`);
    res.type("text/plain").send(deck.cards.map((c) => `${clean(c.front)}\t${clean(c.back)}`).join("\n"));
    return;
  }
  res.setHeader("Content-Disposition", `attachment; filename="${name}.json"`);
  res.json({
    title: deck.title,
    subject: deck.subject,
    description: deck.description,
    cards: deck.cards.map(({ front, back, distractors }) => ({ front, back, distractors })),
  });
});

// ---------- cards ----------

app.post("/api/decks/:id/cards", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const card = makeCard(parse(CardInput, req.body));
  await st(res).mutate(() => {
    deck.cards.push(card);
    deck.updatedAt = Date.now();
  });
  res.status(201).json(card);
});

app.patch("/api/decks/:id/cards/:cardId", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const card = findCard(deck, params(req).cardId);
  const body = parse(CardInput.partial().extend({ flagged: z.boolean().optional() }), req.body);
  await st(res).mutate(() => {
    Object.assign(card, body);
    if (body.distractors) card.distractors = body.distractors.map((d) => d.trim()).filter(Boolean).slice(0, 3);
    deck.updatedAt = Date.now();
  });
  res.json(card);
});

app.delete("/api/decks/:id/cards/:cardId", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const cardId = params(req).cardId;
  findCard(deck, cardId);
  await st(res).mutate(() => {
    deck.cards = deck.cards.filter((c) => c.id !== cardId);
    deck.updatedAt = Date.now();
  });
  res.status(204).end();
});

// ---------- study ----------

/** The study queue: due cards (or flagged / all, for practice), with button previews. */
app.get("/api/decks/:id/study", (req, res) => {
  const deck = findDeck(res, params(req).id);
  const now = Date.now();
  const mode = String(req.query.mode ?? "due");
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
  let cards = deck.cards;
  if (mode === "due") cards = cards.filter((c) => isDue(c, now)).sort((a, b) => a.due - b.due);
  else if (mode === "flagged") cards = cards.filter((c) => c.flagged);
  res.json({ cards: cards.slice(0, limit).map((c) => ({ ...c, previews: previews(c, now) })) });
});

app.post("/api/decks/:id/cards/:cardId/review", async (req, res) => {
  const deck = findDeck(res, params(req).id);
  const card = findCard(deck, params(req).cardId);
  const { rating } = parse(z.object({ rating: z.enum(["again", "hard", "good", "easy"]) }), req.body);
  const now = Date.now();
  const next = schedule(card, rating, now);
  await st(res).mutate((db) => {
    Object.assign(card, next);
    db.reviews.push({ deckId: deck.id, cardId: card.id, rating, at: now });
  });
  res.json({ card: { ...card, previews: previews(card, now) } });
});

// ---------- AI ----------

const GenerateBody = z
  .object({
    text: z.string().max(400_000).default(""),
    topic: z.string().max(300).default(""),
    pdf: z.object({ name: z.string().max(300), base64: z.string().max(44_000_000) }).optional(),
    count: z.number().int().min(5).max(50).default(15),
    focus: z.string().max(500).default(""),
    difficulty: z.enum(["intro", "standard", "advanced"]).default("standard"),
  })
  .refine((b) => b.text.trim().length >= 20 || b.topic.trim().length >= 2 || b.pdf, {
    message: "Provide notes, a PDF, or a topic.",
  });

app.post("/api/generate", async (req, res) => {
  const body = parse(GenerateBody, req.body);
  const set = await withAi(req, () => generateFlashcards(body));
  const now = Date.now();
  const deck: Deck = {
    id: uid(),
    title: set.title,
    subject: set.subject || "General",
    description: set.description,
    source: body.pdf ? `Generated from ${body.pdf.name}` : body.text.trim() ? "Generated from notes" : `Generated from topic: ${body.topic.trim()}`,
    createdAt: now,
    updatedAt: now,
    cards: set.cards.map((c) => makeCard(c, now)),
  };
  await st(res).mutate((db) => db.decks.push(deck));
  res.status(201).json(deck);
});

app.post("/api/decks/:id/cards/:cardId/explain", async (req, res) => {
  const card = findCard(findDeck(res, params(req).id), params(req).cardId);
  res.json(await withAi(req, () => explainCard(card.front, card.back)));
});

app.post("/api/decks/:id/cards/:cardId/grade", async (req, res) => {
  const card = findCard(findDeck(res, params(req).id), params(req).cardId);
  const { answer } = parse(z.object({ answer: z.string().trim().min(1).max(4000) }), req.body);
  res.json(await withAi(req, () => gradeAnswer(card.front, card.back, answer)));
});

// ---------- production: serve the built frontend ----------

const dist = path.resolve(root, "..", "frontend", "dist");
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (_req, res, next) => res.sendFile(path.join(dist, "index.html"), (err) => err && next()));

// ---------- errors ----------

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) return void res.status(err.status).json({ error: err.message });
  const type = (err as { type?: string }).type;
  if (type === "entity.too.large") return void res.status(413).json({ error: "That upload is too large." });
  if (type === "entity.parse.failed") return void res.status(400).json({ error: "The request body isn't valid JSON." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

app.listen(PORT, HOST, () => {
  console.log(`Recall API listening on http://${HOST}:${PORT}`);
  console.log(`Saving data to ${DATABASE_URL ? "the database in DATABASE_URL" : DATA_DIR}${PASSWORD ? " · password protection on" : ""}`);
  if (!PASSWORD && HOST !== "127.0.0.1" && HOST !== "localhost")
    console.log(`Open to anyone with the link. Each visitor's decks are private; AI use is ${AI_DAILY_LIMIT ? `limited to ${AI_DAILY_LIMIT} requests per visitor per day` : "not limited (set AI_DAILY_LIMIT)"}.`);
  if (!aiConfigured()) console.warn("ANTHROPIC_API_KEY is not set: AI features are disabled. Add it to backend/.env.");
});
