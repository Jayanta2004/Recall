import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { useHealth, useRefreshDecks } from "../App";
import { BarChart } from "../components/BarChart";
import { Icon } from "../components/Icon";
import { EmptyState, Meter, Skeleton, Spinner, useToast } from "../components/ui";
import { href, navigate } from "../router";
import type { DeckSummary, Stats } from "../types";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Dashboard() {
  const health = useHealth();
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [stats, setStats] = useState<Stats | null>(null);
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [topic, setTopic] = useState("");
  const [creating, setCreating] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    api.stats().then(setStats, () => {});
    api.decks().then((r) => setDecks(r.decks), () => setLoadError(true));
  }, []);

  const sorted = [...(decks ?? [])].sort((a, b) => b.dueCount - a.dueCount || b.updatedAt - a.updatedAt);
  const next = sorted.find((d) => d.dueCount > 0);
  const aiOn = !!health?.aiConfigured;

  async function quickCreate(e: FormEvent) {
    e.preventDefault();
    const t = topic.trim();
    if (t.length < 2 || creating) return;
    setCreating(true);
    try {
      const deck = await api.generate({ text: "", topic: t, count: 10, difficulty: "standard", focus: "" });
      toast("success", `Created "${deck.title}" with ${deck.cards.length} cards.`);
      refresh();
      navigate(`/decks/${deck.id}`);
    } catch (err) {
      toast("error", (err as Error).message);
      setCreating(false);
    }
  }

  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="dash">
      <header className="hello">
        <p className="eyebrow">{today}</p>
        <h1>{greeting()}</h1>
      </header>

      {/* Today: the one thing to do next */}
      <section className="hero glass">
        {!stats || !decks ? (
          <Skeleton height={88} />
        ) : (
          <>
            <div className="hero-main">
              <span className="hero-num">{stats.totals.dueToday}</span>
              <div>
                <strong>{stats.totals.dueToday === 1 ? "card to review" : "cards to review"}</strong>
                <span className="text-muted">
                  {next ? `Start with ${next.title}` : decks.length ? "You're all caught up for today." : "Create a deck to get started."}
                </span>
              </div>
            </div>
            <div className="hero-side">
              <dl className="hero-stats">
                <div><dt>Streak</dt><dd>{stats.streak}<small>{stats.streak === 1 ? " day" : " days"}</small></dd></div>
                <div><dt>Retention</dt><dd>{stats.retention === null ? "—" : <>{stats.retention}<small>%</small></>}</dd></div>
                <div><dt>Done today</dt><dd>{stats.reviewsToday}</dd></div>
              </dl>
              {next && (
                <a className="btn btn-primary btn-lg" href={href(`/decks/${next.id}/study`)}>
                  <Icon name="play" size={16} /> Start review
                </a>
              )}
            </div>
          </>
        )}
      </section>

      {/* Quick create */}
      <form className="quick glass" onSubmit={quickCreate}>
        <Icon name="sparkles" size={18} />
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={aiOn || !health ? "What do you want to learn? e.g. The French Revolution" : "Add ANTHROPIC_API_KEY to backend/.env to create decks with AI"}
          aria-label="Topic for a new deck"
          disabled={!aiOn || creating}
          maxLength={200}
        />
        <button className="btn btn-primary" disabled={!aiOn || creating || topic.trim().length < 2}>
          {creating ? <><Spinner size={14} /> Creating…</> : "Create 10 cards"}
        </button>
        <a className="quick-more" href={href("/generate")} title="Generate from notes or a PDF">
          From notes or PDF <Icon name="arrowRight" size={13} />
        </a>
      </form>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Your decks</h2>
            <a className="link-btn" href={href("/library")}>
              Library <Icon name="arrowRight" size={14} />
            </a>
          </div>
          {loadError ? (
            <EmptyState icon="alert" title="Couldn't load your decks" body="Your decks are safe. They'll appear here once the server is reachable again." />
          ) : !decks ? (
            <Skeleton height={140} />
          ) : decks.length === 0 ? (
            <EmptyState icon="sparkles" title="No decks yet" body="Type a topic above, or generate a deck from your notes or a PDF." />
          ) : (
            <ul className="deck-list">
              {sorted.slice(0, 6).map((d) => (
                <li key={d.id}>
                  <a className="deck-row" href={href(`/decks/${d.id}`)}>
                    <span className="deck-initial lg" aria-hidden="true">{d.title.trim().charAt(0).toUpperCase() || "?"}</span>
                    <span className="deck-row-info">
                      <span className="deck-row-title">{d.title}</span>
                      <span className="deck-row-meta">
                        <Meter value={d.mastery} />
                        <span>{d.cardCount} cards · {d.mastery}% mastered</span>
                      </span>
                    </span>
                  </a>
                  {d.dueCount > 0 ? (
                    <a className="btn btn-secondary btn-sm" href={href(`/decks/${d.id}/study`)}>Review {d.dueCount}</a>
                  ) : (
                    <span className="up-to-date"><Icon name="check" size={14} /> Up to date</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Coming up</h2>
            <span className="text-muted small">Cards due, next 7 days</span>
          </div>
          {stats ? (
            <BarChart
              title="Cards due"
              data={stats.forecast}
              unit={(n) => `${n} ${n === 1 ? "card" : "cards"} due`}
              xLabel={(date, i) => (i === 0 ? "Today" : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" }))}
            />
          ) : (
            <Skeleton height={180} />
          )}
        </section>
      </div>
    </div>
  );
}
