import { useEffect, useState } from "react";
import { api } from "../api";
import { useHealth } from "../App";
import { Icon } from "../components/Icon";
import { EmptyState, Skeleton, Spinner, useToast } from "../components/ui";
import { href } from "../router";
import type { Card, Deck, Grade } from "../types";

const LENGTH = 10;

/** Written practice: type the answer, Claude grades it on meaning rather than exact wording. */
export function Write({ id }: { id: string }) {
  const health = useHealth();
  const toast = useToast();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [i, setI] = useState(0);
  const [answer, setAnswer] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<number[]>([]);

  const pick = (d: Deck) => [...d.cards].sort(() => Math.random() - 0.5).slice(0, LENGTH);

  useEffect(() => {
    api.deck(id).then(
      (d) => {
        setDeck(d);
        setCards(pick(d));
      },
      (e) => toast("error", e.message),
    );
  }, [id, toast]);

  const aiOn = !!health?.aiConfigured;
  const card = cards[i];

  async function submit() {
    if (!card || !answer.trim()) return;
    if (!aiOn) {
      setRevealed(true);
      return;
    }
    setBusy(true);
    try {
      const g = await api.grade(id, card.id, answer);
      setGrade(g);
      setRevealed(true);
      setResults((r) => [...r, g.score]);
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function next(selfScore?: number) {
    if (selfScore !== undefined) setResults((r) => [...r, selfScore]);
    setI((n) => n + 1);
    setAnswer("");
    setGrade(null);
    setRevealed(false);
  }

  if (!deck) return <Skeleton height={360} />;
  if (cards.length === 0) return <EmptyState icon="pen" title="No cards" body="Add cards to this deck first." action={<a className="btn btn-primary" href={href(`/decks/${id}`)}>Back to deck</a>} />;

  if (i >= cards.length) {
    const avg = results.length ? Math.round(results.reduce((a, b) => a + b, 0) / results.length) : 0;
    return (
      <div className="session-done">
        <section className="panel center">
          <div className="score-ring" style={{ ["--pct" as string]: avg }}><span>{avg}</span></div>
          <h1>Average score {avg} / 100</h1>
          <p className="text-muted">Writing answers out is one of the strongest ways to make them stick.</p>
          <div className="row-center">
            <a className="btn btn-secondary" href={href(`/decks/${id}`)}>Back to deck</a>
            <button className="btn btn-primary" onClick={() => { setCards(pick(deck)); setI(0); setResults([]); }}>
              <Icon name="refresh" size={15} /> Practice again
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="study">
      <div className="study-top">
        <a className="back-link" href={href(`/decks/${id}`)}><Icon name="arrowLeft" size={14} /> {deck.title}</a>
        <span className="text-muted small">Written practice · {i + 1} of {cards.length}</span>
      </div>
      <div className="progress-bar" aria-hidden="true"><div style={{ width: `${(i / cards.length) * 100}%` }} /></div>

      {!aiOn && (
        <div className="banner info">
          <Icon name="bulb" size={16} /> AI grading is off, so you'll compare your answer with the reference and grade yourself.
        </div>
      )}

      <div className="quiz-q">{card.front}</div>
      <label className="field">
        <span>Your answer</span>
        <textarea
          className="input"
          rows={4}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          disabled={revealed || busy}
          autoFocus
          placeholder="Write it in your own words…"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
          }}
        />
        {!revealed && <span className="help"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> to check</span>}
      </label>

      {!revealed ? (
        <div className="quiz-foot">
          <button className="btn btn-ghost" onClick={() => { setRevealed(true); setResults((r) => [...r, 0]); }}>I don't know</button>
          <button className="btn btn-primary" onClick={submit} disabled={!answer.trim() || busy}>
            {busy ? <><Spinner /> Grading…</> : aiOn ? <><Icon name="sparkles" size={15} /> Check with AI</> : "Show answer"}
          </button>
        </div>
      ) : (
        <>
          {grade && (
            <div className={`grade grade-${grade.verdict}`}>
              <div className="grade-head">
                <strong>{grade.verdict === "correct" ? "Correct" : grade.verdict === "partial" ? "Partly right" : "Not quite"}</strong>
                <span>{grade.score} / 100</span>
              </div>
              <p>{grade.feedback}</p>
            </div>
          )}
          <div className="reference">
            <span className="face-label">Reference answer</span>
            <p>{card.back}</p>
          </div>
          <div className="quiz-foot">
            {grade || answer.trim() === "" ? (
              <button className="btn btn-primary" onClick={() => next()} autoFocus>Next <Icon name="arrowRight" size={15} /></button>
            ) : (
              <>
                <span className="text-muted small">How did you do?</span>
                <div className="row">
                  <button className="btn btn-secondary" onClick={() => next(0)}>Wrong</button>
                  <button className="btn btn-secondary" onClick={() => next(50)}>Partly</button>
                  <button className="btn btn-primary" onClick={() => next(100)}>Got it</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
