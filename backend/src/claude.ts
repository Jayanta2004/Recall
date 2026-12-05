import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

export const MODEL = "claude-opus-5-5";

// The zero-argument client reads ANTHROPIC_API_KEY from the environment
// (loaded from backend/.env by server.ts). The key never reaches the browser.
let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic();
  return client;
}

export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** An error with an HTTP status and a message that is safe to show the user. */
export class AppError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const COMMON = {
  model: MODEL,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default" as const,
};

function checkStop(stop: string | null) {
  if (stop === "refusal") throw new AppError(422, "Claude declined this request. Try different material.");
  if (stop === "max_tokens") throw new AppError(422, "The response was cut off. Ask for fewer cards or use shorter material.");
}

/** Turn SDK errors into AppErrors with friendly messages. */
export function mapClaudeError(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (err instanceof Anthropic.AuthenticationError) {
    throw new AppError(502, "The server's Claude API key was rejected. Check ANTHROPIC_API_KEY in backend/.env.");
  }
  if (err instanceof Anthropic.PermissionDeniedError) throw new AppError(502, "The server's API key doesn't have access to the model.");
  if (err instanceof Anthropic.RateLimitError) throw new AppError(429, "Rate limit reached. Wait a minute and try again.");
  if (err instanceof Anthropic.BadRequestError) throw new AppError(400, `Claude rejected the request: ${err.message}`);
  if (err instanceof Anthropic.APIConnectionError) throw new AppError(502, "The server couldn't reach the Claude API.");
  if (err instanceof Anthropic.APIError) throw new AppError(502, `Claude API error (${err.status ?? "unknown"}).`);
  throw err;
}

function requireKey() {
  if (!aiConfigured()) {
    throw new AppError(503, "AI features are off: add ANTHROPIC_API_KEY to backend/.env and restart the server.");
  }
}

// ---------- Generate flashcards ----------

const FlashcardSet = z.object({
  title: z.string().describe("A short, specific title for the deck"),
  subject: z.string().describe("The broad subject, e.g. Biology, Linear Algebra, History"),
  description: z.string().describe("One sentence describing what the deck covers"),
  cards: z.array(
    z.object({
      front: z.string().describe("The question or prompt"),
      back: z.string().describe("The correct answer, concise"),
      distractors: z.array(z.string()).describe("Exactly 3 plausible but wrong answers, similar in length and style to the back"),
    }),
  ),
});
export type GeneratedSet = z.infer<typeof FlashcardSet>;

const GENERATE_SYSTEM = `You turn a student's study material into high-quality flashcards.

Rules for good cards:
- One idea per card. Split lists and multi-part facts into separate cards.
- Write the front as a clear question a student could answer from memory. Avoid yes/no questions.
- Keep the back short: a word, a phrase, a formula or one sentence (at most about 25 words).
- Cover the most important concepts, definitions, formulas, causes and relationships first.
- When given material, use only what it supports. Do not invent facts.
- When given only a topic, use well-established knowledge suitable for a university course.
- Write formulas in plain text (for example: E = mc^2, sqrt(x), sum_{i=1}^{n} x_i).
- For each card, give exactly 3 distractors: wrong answers a confused student might pick, the same length and style as the real answer, and never correct.
- Write in the same language as the material.`;

const DIFFICULTY: Record<string, string> = {
  intro: "Pitch the cards at an introductory level: core definitions and key facts.",
  standard: "Pitch the cards at a standard university level: definitions, relationships and applications.",
  advanced: "Pitch the cards at an advanced level: subtle distinctions, derivations, edge cases and applications.",
};

export interface GenerateInput {
  text: string;
  topic: string;
  pdf?: { name: string; base64: string };
  count: number;
  focus: string;
  difficulty: "intro" | "standard" | "advanced";
}

export async function generateFlashcards(input: GenerateInput): Promise<GeneratedSet> {
  requireKey();
  const hasText = input.text.trim().length > 0;
  const subjectLine = input.pdf
    ? `the attached PDF${hasText ? " and the notes below" : ""}`
    : hasText
      ? "the notes below"
      : `the topic "${input.topic.trim()}"`;

  const instructions = [
    `Make about ${input.count} flashcards from ${subjectLine}.`,
    DIFFICULTY[input.difficulty],
    input.topic.trim() && (input.pdf || hasText) ? `The material is about: ${input.topic.trim()}` : "",
    input.focus.trim() ? `Focus on: ${input.focus.trim()}` : "",
    hasText ? `<notes>\n${input.text}\n</notes>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.pdf) {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: input.pdf.base64 },
      title: input.pdf.name,
    });
  }
  content.push({ type: "text", text: instructions });

  try {
    const response = await getClient().beta.messages.parse({
      ...COMMON,
      max_tokens: 16000,
      system: GENERATE_SYSTEM,
      output_config: { effort: "medium", format: betaZodOutputFormat(FlashcardSet) },
      messages: [{ role: "user", content }],
    });
    checkStop(response.stop_reason);
    const parsed = response.parsed_output;
    if (!parsed || parsed.cards.length === 0) throw new AppError(422, "Claude didn't return any cards. Try adding more detail.");
    return parsed;
  } catch (err) {
    mapClaudeError(err);
  }
}

// ---------- Explain a card ----------

const Explanation = z.object({
  explanation: z.string().describe("A clear explanation of why the answer is correct, 2-4 short sentences"),
  example: z.string().describe("A concrete worked example or real-world illustration"),
  mnemonic: z.string().describe("A short memory aid; empty string if none fits naturally"),
});
export type ExplanationResult = z.infer<typeof Explanation>;

export async function explainCard(front: string, back: string): Promise<ExplanationResult> {
  requireKey();
  try {
    const response = await getClient().beta.messages.parse({
      ...COMMON,
      max_tokens: 4000,
      system:
        "You are a patient tutor. Explain flashcard answers to a university student in plain language. Be accurate and brief. Write formulas in plain text.",
      output_config: { effort: "low", format: betaZodOutputFormat(Explanation) },
      messages: [{ role: "user", content: `Question: ${front}\nAnswer: ${back}\n\nHelp me understand and remember this.` }],
    });
    checkStop(response.stop_reason);
    if (!response.parsed_output) throw new AppError(502, "Claude didn't return an explanation.");
    return response.parsed_output;
  } catch (err) {
    mapClaudeError(err);
  }
}

// ---------- Grade a written answer ----------

const Grade = z.object({
  verdict: z.enum(["correct", "partial", "incorrect"]),
  score: z.number().describe("0 to 100"),
  feedback: z.string().describe("One or two sentences: what was right, what was missing or wrong"),
});
export type GradeResult = z.infer<typeof Grade>;

export async function gradeAnswer(front: string, back: string, answer: string): Promise<GradeResult> {
  requireKey();
  try {
    const response = await getClient().beta.messages.parse({
      ...COMMON,
      max_tokens: 2000,
      system:
        "You grade a student's written answer to a flashcard against the reference answer. Judge meaning, not wording: accept synonyms, equivalent formulas and minor spelling mistakes. 'partial' means the key idea is there but something important is missing or slightly wrong. Address the student as 'you'.",
      output_config: { effort: "low", format: betaZodOutputFormat(Grade) },
      messages: [
        {
          role: "user",
          content: `Question: ${front}\nReference answer: ${back}\n\n<student_answer>\n${answer}\n</student_answer>`,
        },
      ],
    });
    checkStop(response.stop_reason);
    const g = response.parsed_output;
    if (!g) throw new AppError(502, "Claude didn't return a grade.");
    return { ...g, score: Math.max(0, Math.min(100, Math.round(g.score))) };
  } catch (err) {
    mapClaudeError(err);
  }
}
