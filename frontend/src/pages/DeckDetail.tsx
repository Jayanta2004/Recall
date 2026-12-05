import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useRefreshDecks } from "../App";
import { Icon } from "../components/Icon";
import { dueLabel, EmptyState, Meter, Modal, PageHeader, Skeleton, timeAgo, useConfirm, useToast } from "../components/ui";
import { href, navigate } from "../router";
import type { Card, Deck } from "../types";

type Filter = "all" | "due" | "new" | "flagged";

export function DeckDetail({ id }: { id: string }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [missing, setMissing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [editingCard, setEditingCard] = useState<Card | "new" | null>(null);
  const [editingMeta, setEditingMeta] = useState(false);
  const [menu, setMenu] = useState(false);
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [confirm, confirmDialog] = useConfirm();

  const load = () =>
    api.deck(id).then(setDeck, (e) => {
      if (e.status === 404) setMissing(true);
      else toast("error", e.message);
    });
  useEffect(() => void load(), [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = useMemo(() => {
    if (!deck) return [];
    const now = Date.now();
    const needle = q.toLowerCase();
    return deck.cards.filter(
      (c) =>
        (filter === "all" || (filter === "due" && c.due <= now) || (filter === "new" && c.lastReviewed === null) || (filter === "flagged" && c.flagged)) &&
        (!needle || c.front.toLowerCase().includes(needle) || c.back.toLowerCase().includes(needle)),
    );
  }, [deck, filter, q]);

  if (missing) return <EmptyState icon="library" title="Deck not found" body="It may have been deleted." action={<a className="btn btn-primary" href={href("/library")}>Back to library</a>} />;
  if (!deck)
    return (
      <>
        <Skeleton height={32} width="40%" />
        <div style={{ height: 16 }} />
        <Skeleton height={300} />
      </>
    );

  const s = deck.summary;
  const quizzable = deck.cards.filter((c) => c.distractors.length >= 2).length;

  async function toggleFlag(c: Card) {
    const updated = await api.updateCard(deck!.id, c.id, { flagged: !c.flagged }).catch((e) => toast("error", e.message));
    if (updated) load();
  }

  async function reschedule(mode: "cram" | "reset") {
    setMenu(false);
    await api.reschedule(deck!.id, mode).then(
      () => {
        toast("success", mode === "cram" ? "Every card is due now. Good luck!" : "Progress reset. All cards are new again.");
        load();
        refresh();
      },
      (e) => toast("error", e.message),
    );
  }

  return (
    <>
      <PageHeader
        back={{ label: "Library", to: "/library" }}
        title={deck.title}
        subtitle={
          <>
            <span className="tag">{deck.subject}</span> {deck.description || deck.source} · Updated {timeAgo(deck.updatedAt)}
          </>
        }
        actions={
          <>
            {s.dueCount > 0 ? (
              <a className="btn btn-primary" href={href(`/decks/${deck.id}/study`)}>
                <Icon name="play" size={15} /> Study {s.dueCount} due
              </a>
            ) : (
              // Nothing due: offer a practice run instead of a dead button.
              <a className={`btn btn-primary ${deck.cards.length ? "" : "disabled"}`} href={deck.cards.length ? href(`/decks/${deck.id}/study?mode=all`) : undefined} aria-disabled={!deck.cards.length}>
                <Icon name="play" size={15} /> Practice all
              </a>
            )}
            <a className={`btn btn-secondary ${quizzable ? "" : "disabled"}`} href={quizzable ? href(`/decks/${deck.id}/quiz`) : undefined} aria-disabled={!quizzable}>
              <Icon name="quiz" size={15} /> Quiz
            </a>
            <a className={`btn btn-secondary ${deck.cards.length ? "" : "disabled"}`} href={deck.cards.length ? href(`/decks/${deck.id}/write`) : undefined} aria-disabled={!deck.cards.length}>
              <Icon name="pen" size={15} /> Write
            </a>
            <div className="menu-wrap">
              <button className="btn btn-secondary btn-icon" onClick={() => setMenu((m) => !m)} aria-label="More actions" aria-expanded={menu}>
                <Icon name="dots" />
              </button>
              {menu && (
                <>
                  <div className="menu-scrim" onClick={() => setMenu(false)} />
                  <div className="menu" role="menu">
                    <button role="menuitem" onClick={() => { setMenu(false); setEditingMeta(true); }}>
                      <Icon name="pen" size={15} /> Edit details
                    </button>
                    <a role="menuitem" href={href(`/decks/${deck.id}/study?mode=all`)}>
                      <Icon name="layers" size={15} /> Practice all cards
                    </a>
                    <a role="menuitem" className={s.flaggedCount ? "" : "disabled"} href={s.flaggedCount ? href(`/decks/${deck.id}/study?mode=flagged`) : undefined}>
                      <Icon name="flag" size={15} /> Practice flagged ({s.flaggedCount})
                    </a>
                    <hr />
                    <button role="menuitem" onClick={() => reschedule("cram")}>
                      <Icon name="bolt" size={15} /> Cram: make all due
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(false);
                        confirm({ title: "Reset progress?", body: "Every card goes back to new and its review history is kept. This can't be undone.", action: "Reset progress", onConfirm: () => reschedule("reset") });
                      }}
                    >
                      <Icon name="refresh" size={15} /> Reset progress
                    </button>
                    <hr />
                    <a role="menuitem" href={api.exportUrl(deck.id, "json")} download onClick={() => setMenu(false)}>
                      <Icon name="download" size={15} /> Export (Recall JSON)
                    </a>
                    <a role="menuitem" href={api.exportUrl(deck.id, "csv")} download onClick={() => setMenu(false)}>
                      <Icon name="download" size={15} /> Export for Anki / Quizlet
                    </a>
                    <hr />
                    <button
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenu(false);
                        confirm({
                          title: "Delete deck?",
                          body: `"${deck.title}" and its ${deck.cards.length} cards and review history will be permanently deleted.`,
                          action: "Delete deck",
                          onConfirm: () =>
                            api.deleteDeck(deck.id).then(
                              () => {
                                toast("success", "Deck deleted.");
                                refresh();
                                navigate("/library");
                              },
                              (e) => toast("error", e.message),
                            ),
                        });
                      }}
                    >
                      <Icon name="trash" size={15} /> Delete deck
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        }
      />

      <section className="kpi-strip">
        <div><span>Cards</span><strong>{s.cardCount}</strong></div>
        <div><span>Due now</span><strong>{s.dueCount}</strong></div>
        <div><span>New</span><strong>{s.newCount}</strong></div>
        <div><span>Flagged</span><strong>{s.flaggedCount}</strong></div>
        <div className="kpi-wide">
          <span>Mastery</span>
          <div className="kpi-meter"><Meter value={s.mastery} /><strong>{s.mastery}%</strong></div>
        </div>
      </section>

      <section className="panel flush">
        <div className="table-toolbar">
          <div className="tabs" role="tablist">
            {(["all", "due", "new", "flagged"] as Filter[]).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
                {f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <div className="toolbar-right">
            <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter cards" aria-label="Filter cards" />
            <button className="btn btn-primary btn-sm" onClick={() => setEditingCard("new")}>
              <Icon name="plus" size={14} /> Add card
            </button>
          </div>
        </div>

        {cards.length === 0 ? (
          <EmptyState icon="layers" title={deck.cards.length ? "No cards match" : "No cards yet"} body={deck.cards.length ? "Try a different filter." : "Add your first card, or generate a deck with AI."} />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 36 }} aria-label="Flag" />
                <th>Question</th>
                <th className="cell-a">Answer</th>
                <th className="nowrap">Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {cards.map((c) => (
                <tr key={c.id}>
                  <td>
                    <button className={`flag-btn ${c.flagged ? "on" : ""}`} onClick={() => toggleFlag(c)} aria-label={c.flagged ? "Unflag card" : "Flag card"} aria-pressed={c.flagged}>
                      <Icon name="flag" size={15} />
                    </button>
                  </td>
                  <td className="cell-q">{c.front}</td>
                  <td className="cell-a">{c.back}</td>
                  <td className="nowrap">
                    <span className={`status ${c.lastReviewed === null ? "new" : c.due <= Date.now() ? "due" : "ok"}`}>{dueLabel(c.due, c.lastReviewed)}</span>
                  </td>
                  <td className="row-actions">
                    <button className="icon-btn" onClick={() => setEditingCard(c)} aria-label="Edit card">
                      <Icon name="pen" size={15} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="Delete card"
                      onClick={() =>
                        confirm({
                          title: "Delete card?",
                          body: `"${c.front.slice(0, 80)}" will be permanently deleted.`,
                          action: "Delete",
                          onConfirm: () => api.deleteCard(deck.id, c.id).then(() => { load(); refresh(); }, (e) => toast("error", e.message)),
                        })
                      }
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editingCard && (
        <CardEditor
          deckId={deck.id}
          card={editingCard === "new" ? null : editingCard}
          onClose={() => setEditingCard(null)}
          onSaved={() => {
            setEditingCard(null);
            load();
            refresh();
          }}
        />
      )}
      {editingMeta && (
        <MetaEditor
          deck={deck}
          onClose={() => setEditingMeta(false)}
          onSaved={() => {
            setEditingMeta(false);
            load();
            refresh();
          }}
        />
      )}
      {confirmDialog}
    </>
  );
}

function CardEditor({ deckId, card, onClose, onSaved }: { deckId: string; card: Card | null; onClose: () => void; onSaved: () => void }) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [wrong, setWrong] = useState((card?.distractors ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function save() {
    setBusy(true);
    const body = { front, back, distractors: wrong.split("\n").map((s) => s.trim()).filter(Boolean) };
    try {
      if (card) await api.updateCard(deckId, card.id, body);
      else await api.addCard(deckId, body);
      toast("success", card ? "Card updated." : "Card added.");
      onSaved();
    } catch (e) {
      toast("error", (e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={card ? "Edit card" : "Add card"}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!front.trim() || !back.trim() || busy} onClick={save}>
            {card ? "Save changes" : "Add card"}
          </button>
        </>
      }
    >
      <label className="field">
        <span>Question</span>
        <textarea className="input" rows={3} value={front} onChange={(e) => setFront(e.target.value)} autoFocus />
      </label>
      <label className="field">
        <span>Answer</span>
        <textarea className="input" rows={3} value={back} onChange={(e) => setBack(e.target.value)} />
      </label>
      <label className="field">
        <span>Wrong answers for quizzes</span>
        <textarea className="input" rows={3} value={wrong} onChange={(e) => setWrong(e.target.value)} placeholder="One per line, up to 3" />
        <span className="help">Cards need at least 2 wrong answers to appear in quiz mode.</span>
      </label>
    </Modal>
  );
}

function MetaEditor({ deck, onClose, onSaved }: { deck: Deck; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(deck.title);
  const [subject, setSubject] = useState(deck.subject);
  const [description, setDescription] = useState(deck.description);
  const toast = useToast();
  return (
    <Modal
      title="Edit deck details"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            disabled={!title.trim()}
            onClick={() => api.updateDeck(deck.id, { title, subject: subject || "General", description }).then(onSaved, (e) => toast("error", e.message))}
          >
            Save
          </button>
        </>
      }
    >
      <label className="field"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
      <label className="field"><span>Subject</span><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="field"><span>Description</span><textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
    </Modal>
  );
}
