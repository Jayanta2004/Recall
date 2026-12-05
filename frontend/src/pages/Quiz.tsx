import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { EmptyState, Skeleton, useToast } from "../components/ui";
import { href } from "../router";
import type { Deck } from "../types";

interface Question {
  prompt: string;
  answer: string;
  options: string[];
}

const LENGTH = 10;

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function build(deck: Deck): Question[] {
  return shuffle(deck.cards.filter((c) => c.distractors.length >= 2))
    .slice(0, LENGTH)
    .map((c) => ({ prompt: c.front, answer: c.back, options: shuffle([c.back, ...c.distractors.filter((d) => d.trim().toLowerCase() !== c.back.trim().toLowerCase()).slice(0, 3)].filter((o, k, all) => all.indexOf(o) === k)) }))
    .filter((q) => q.options.length >= 3);
}

export function Quiz({ id }: { id: string }) {
  const toast = useToast();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [qs, setQs] = useState<Question[]>([]);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [missed, setMissed] = useState<Question[]>([]);

  useEffect(() => {
    api.deck(id).then(
      (d) => {
        setDeck(d);
        setQs(build(d));
      },
      (e) => toast("error", e.message),
    );
  }, [id, toast]);

  const restart = () => {
    if (deck) setQs(build(deck));
    setI(0);
    setPicked(null);
    setScore(0);
    setMissed([]);
  };

  const q = qs[i];
  const choose = (opt: string) => {
    if (picked || !q) return;
    setPicked(opt);
    if (opt === q.answer) setScore((s) => s + 1);
    else setMissed((m) => [...m, q]);
  };
  const next = () => {
    setI((n) => n + 1);
    setPicked(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!q || e.ctrlKey || e.metaKey || e.altKey) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName)) return;
      const idx = "1234".indexOf(e.key);
      if (!picked && idx >= 0 && idx < q.options.length) choose(q.options[idx]);
      else if (picked && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!deck) return <Skeleton height={360} />;
  if (qs.length === 0)
    return <EmptyState icon="quiz" title="No quiz questions" body="Cards need at least 2 wrong answers to appear in a quiz. Add some in the card editor." action={<a className="btn btn-primary" href={href(`/decks/${id}`)}>Back to deck</a>} />;

  if (i >= qs.length) {
    const pct = Math.round((score / qs.length) * 100);
    return (
      <div className="session-done">
        <section className="panel">
          <div className="score-ring" style={{ ["--pct" as string]: pct }}>
            <span>{pct}%</span>
          </div>
          <h1 className="center">{score} of {qs.length} correct</h1>
          <p className="text-muted center">{pct >= 80 ? "Excellent. You know this material." : pct >= 50 ? "Solid progress. Review the ones you missed." : "Keep at it. Study the deck, then try again."}</p>
          {missed.length > 0 && (
            <>
              <h2>Review what you missed</h2>
              <ul className="missed">
                {missed.map((m, k) => (
                  <li key={k}>
                    <span className="text-muted small">{m.prompt}</span>
                    <strong>{m.answer}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="row-center">
            <a className="btn btn-secondary" href={href(`/decks/${id}`)}>Back to deck</a>
            <button className="btn btn-primary" onClick={restart}><Icon name="refresh" size={15} /> New quiz</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="study">
      <div className="study-top">
        <a className="back-link" href={href(`/decks/${id}`)}><Icon name="arrowLeft" size={14} /> {deck.title}</a>
        <span className="text-muted small">Question {i + 1} of {qs.length} · Score {score}</span>
      </div>
      <div className="progress-bar" aria-hidden="true"><div style={{ width: `${(i / qs.length) * 100}%` }} /></div>
      <div className="quiz-q">{q.prompt}</div>
      <div className="options">
        {q.options.map((opt, k) => {
          const state = !picked ? "" : opt === q.answer ? "correct" : opt === picked ? "wrong" : "dim";
          return (
            <button key={k} className={`option ${state}`} onClick={() => choose(opt)} disabled={!!picked}>
              <span className="option-key">{k + 1}</span>
              <span>{opt}</span>
              {state === "correct" && <Icon name="check" size={16} className="option-icon" />}
              {state === "wrong" && <Icon name="x" size={16} className="option-icon" />}
            </button>
          );
        })}
      </div>
      {picked && (
        <div className="quiz-foot">
          <span className={picked === q.answer ? "text-good" : "text-bad"}>{picked === q.answer ? "Correct" : "Not quite. The answer is highlighted."}</span>
          <button className="btn btn-primary" onClick={next} autoFocus>
            {i + 1 === qs.length ? "See results" : "Next"} <Icon name="arrowRight" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
