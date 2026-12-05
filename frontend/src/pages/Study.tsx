import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useHealth, useRefreshDecks } from "../App";
import { Icon } from "../components/Icon";
import { EmptyState, Skeleton, Spinner, useToast } from "../components/ui";
import { href } from "../router";
import type { DeckSummary, Explanation, Rating, StudyCard } from "../types";

const RATINGS: { rating: Rating; label: string; key: string }[] = [
  { rating: "again", label: "Again", key: "1" },
  { rating: "hard", label: "Hard", key: "2" },
  { rating: "good", label: "Good", key: "3" },
  { rating: "easy", label: "Easy", key: "4" },
];

const MODE_LABEL = { due: "Review", all: "Practice all", flagged: "Flagged cards" } as const;

export function Study({ id, mode }: { id: string; mode: "due" | "all" | "flagged" }) {
  const health = useHealth();
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [title, setTitle] = useState("");
  const [queue, setQueue] = useState<StudyCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [counts, setCounts] = useState<Record<Rating, number>>({ again: 0, hard: 0, good: 0, easy: 0 });
  const [explain, setExplain] = useState<{ loading: boolean; data?: Explanation } | null>(null);
  const [nextDeck, setNextDeck] = useState<DeckSummary | null>(null);

  useEffect(() => {
    api.deck(id).then((d) => setTitle(d.title), () => {});
    api.studyQueue(id, mode).then(
      (r) => {
        const cards = mode === "due" ? r.cards : [...r.cards].sort(() => Math.random() - 0.5);
        setQueue(cards);
        setTotal(cards.length);
      },
      (e) => toast("error", e.message),
    );
  }, [id, mode, toast]);

  const card = queue?.[0];

  const rate = useCallback(
    async (rating: Rating) => {
      if (!card) return;
      // Move on right away; the review saves in the background.
      setCounts((c) => ({ ...c, [rating]: c[rating] + 1 }));
      // "Again" puts the card back at the end of this session.
      setQueue((q) => (q ? (rating === "again" ? [...q.slice(1), q[0]] : q.slice(1)) : q));
      setFlipped(false);
      setExplain(null);
      try {
        const { card: updated } = await api.review(id, card.id, rating);
        // Refresh the requeued copy so its button labels reflect the new schedule.
        setQueue((q) => q && q.map((c) => (c.id === updated.id ? updated : c)));
      } catch (e) {
        toast("error", `Couldn't save that review: ${(e as Error).message}`);
      }
    },
    [card, id, toast],
  );

  async function toggleFlag() {
    if (!card) return;
    const updated = await api.updateCard(id, card.id, { flagged: !card.flagged }).catch((e) => toast("error", e.message));
    if (updated) {
      setQueue((q) => q && [{ ...q[0], flagged: updated.flagged }, ...q.slice(1)]);
      toast("info", updated.flagged ? "Flagged for extra practice." : "Flag removed.");
    }
  }

  async function askExplain() {
    if (!card) return;
    setExplain({ loading: true });
    try {
      setExplain({ loading: false, data: await api.explain(id, card.id) });
    } catch (e) {
      setExplain(null);
      toast("error", (e as Error).message);
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      // Let focused buttons and links handle Space/Enter themselves.
      if ((e.key === " " || e.key === "Enter") && (t.tagName === "BUTTON" || t.tagName === "A")) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped(true);
      } else if (flipped) {
        const r = RATINGS.find((x) => x.key === e.key);
        if (r) rate(r.rating);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flipped, rate]);

  // Refresh sidebar counts when leaving.
  useEffect(() => () => refresh(), [refresh]);

  // When the session ends, find another deck with cards due so the user can keep going.
  const finished = queue !== null && queue.length === 0 && total > 0;
  useEffect(() => {
    if (!finished) return;
    refresh();
    // Small delay so the last background review has been saved.
    const t = setTimeout(() => {
      api.decks().then(
        (r) => setNextDeck([...r.decks].filter((d) => d.id !== id && d.dueCount > 0).sort((a, b) => b.dueCount - a.dueCount)[0] ?? null),
        () => {},
      );
    }, 400);
    return () => clearTimeout(t);
  }, [finished, id, refresh]);

  if (!queue) return <Skeleton height={360} />;

  const reviewed = Object.values(counts).reduce((a, b) => a + b, 0);

  if (!card) {
    const recalled = counts.hard + counts.good + counts.easy;
    return (
      <div className="session-done">
        {total === 0 ? (
          <EmptyState icon="check" title="Nothing to study here" body={mode === "flagged" ? "You haven't flagged any cards in this deck." : "No cards are due. Come back later, or practice all cards."} action={<a className="btn btn-primary" href={href(`/decks/${id}`)}>Back to deck</a>} />
        ) : (
          <section className="panel center">
            <div className="done-icon"><Icon name="check" size={28} /></div>
            <h1>Session complete</h1>
            <p className="text-muted">
              {reviewed} reviews · {reviewed ? Math.round((recalled / reviewed) * 100) : 0}% recalled
            </p>
            <div className="rating-summary">
              {RATINGS.map((r) => (
                <div key={r.rating} className={`rs ${r.rating}`}>
                  <strong>{counts[r.rating]}</strong>
                  <span>{r.label}</span>
                </div>
              ))}
            </div>
            <div className="row-center">
              <a className="btn btn-secondary" href={href(`/decks/${id}`)}>Back to deck</a>
              {nextDeck ? (
                <a className="btn btn-primary" href={href(`/decks/${nextDeck.id}/study`)}>
                  <Icon name="play" size={15} /> Next: {nextDeck.title} ({nextDeck.dueCount})
                </a>
              ) : (
                <a className="btn btn-primary" href={href(`/decks/${id}/quiz`)}><Icon name="quiz" size={15} /> Take a quiz</a>
              )}
            </div>
          </section>
        )}
      </div>
    );
  }

  const progress = total ? Math.min(100, ((total - queue.length) / total) * 100) : 0;

  return (
    <div className="study">
      <div className="study-top">
        <a className="back-link" href={href(`/decks/${id}`)}>
          <Icon name="arrowLeft" size={14} /> {title || "Deck"}
        </a>
        <span className="text-muted small">
          {MODE_LABEL[mode]} · {queue.length} left
        </span>
      </div>
      <div className="progress-bar" aria-hidden="true"><div style={{ width: `${progress}%` }} /></div>

      <div className={`flashcard ${flipped ? "flipped" : ""}`} onClick={() => setFlipped(true)} role="button" tabIndex={0} aria-label={flipped ? "Answer shown" : "Show answer"}>
        <div className="face face-front">
          <span className="face-label">Question</span>
          <p>{card.front}</p>
          <span className="face-hint">Click or press <kbd>Space</kbd> to reveal</span>
        </div>
        <div className="face face-back">
          <span className="face-label">Answer</span>
          <p>{card.back}</p>
          <span className="face-q">{card.front}</span>
        </div>
      </div>

      <div className="study-tools">
        <button className={`btn btn-ghost btn-sm ${card.flagged ? "flag-on" : ""}`} onClick={toggleFlag} aria-pressed={card.flagged}>
          <Icon name="flag" size={14} /> {card.flagged ? "Flagged" : "Flag"}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={askExplain} disabled={!health?.aiConfigured || explain?.loading} title={health?.aiConfigured ? "Ask Claude to explain this card" : "Add an API key on the server to enable"}>
          {explain?.loading ? <Spinner size={13} /> : <Icon name="bulb" size={14} />} Explain this
        </button>
      </div>

      {explain?.data && (
        <div className="explain">
          <div className="explain-head"><Icon name="sparkles" size={15} /> Explanation</div>
          <p>{explain.data.explanation}</p>
          {explain.data.example && <p><strong>Example: </strong>{explain.data.example}</p>}
          {explain.data.mnemonic && <p className="mnemonic"><strong>Remember it: </strong>{explain.data.mnemonic}</p>}
        </div>
      )}

      {flipped ? (
        <div className="ratings">
          {RATINGS.map(({ rating, label, key }) => (
            <button key={rating} className={`rate rate-${rating}`} onClick={() => rate(rating)}>
              <span className="rate-label">{label}</span>
              <span className="rate-time">{card.previews[rating]}</span>
              <kbd>{key}</kbd>
            </button>
          ))}
        </div>
      ) : (
        <button className="btn btn-primary btn-lg full" onClick={() => setFlipped(true)}>
          Show answer
        </button>
      )}
    </div>
  );
}
