import { randomUUID } from "node:crypto";
import { newCardState } from "./srs.js";
import type { Deck } from "./types.js";

const raw: [string, string, string[]][] = [
  ["What does the mean of a dataset measure?", "The average: sum of values divided by their count", ["The most frequent value", "The middle value when sorted", "The spread of the values"]],
  ["What is the median of 3, 9, 1, 7, 5?", "5", ["7", "3", "25"]],
  ["Which measure of centre is least affected by outliers?", "The median", ["The mean", "The range", "The variance"]],
  ["What does a correlation coefficient of −0.9 indicate?", "A strong negative linear relationship", ["A weak positive relationship", "No relationship", "A strong positive linear relationship"]],
  ["What is the variance of a dataset?", "The average squared deviation from the mean", ["The square root of the mean", "The largest minus the smallest value", "The average absolute value"]],
  ["How is standard deviation related to variance?", "It is the square root of the variance", ["It is the variance squared", "It is half the variance", "It is the variance divided by n"]],
  ["In a normal distribution, about what share of values lie within 1 SD of the mean?", "About 68%", ["About 95%", "About 50%", "About 99.7%"]],
  ["What is P(A or B) for mutually exclusive events A and B?", "P(A) + P(B)", ["P(A) × P(B)", "P(A) + P(B) − 1", "P(A) / P(B)"]],
];

export function sampleDeck(): Deck {
  const now = Date.now();
  return {
    id: randomUUID(),
    title: "Introduction to Statistics",
    subject: "Statistics",
    description: "A sample deck covering measures of centre, spread and basic probability.",
    source: "Sample deck",
    createdAt: now,
    updatedAt: now,
    cards: raw.map(([front, back, distractors]) => ({
      id: randomUUID(),
      front,
      back,
      distractors,
      flagged: false,
      createdAt: now,
      ...newCardState(now),
    })),
  };
}
