import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useRefreshDecks } from "../App";
import { Icon } from "../components/Icon";
import { EmptyState, Meter, Modal, PageHeader, Skeleton, timeAgo, useConfirm, useToast } from "../components/ui";
import { href, navigate } from "../router";
import type { DeckSummary } from "../types";

type Sort = "recent" | "due" | "mastery" | "name";

export function Library() {
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [subject, setSubject] = useState("All");
  const [sort, setSort] = useState<Sort>("recent");
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [confirm, confirmDialog] = useConfirm();

  const load = () => api.decks().then((r) => setDecks(r.decks), (e) => toast("error", e.message));
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const subjects = useMemo(() => ["All", ...Array.from(new Set((decks ?? []).map((d) => d.subject))).sort()], [decks]);

  const shown = useMemo(() => {
    let list = (decks ?? []).filter((d) => (subject === "All" || d.subject === subject) && d.title.toLowerCase().includes(filter.toLowerCase()));
    list = [...list].sort((a, b) =>
      sort === "due" ? b.dueCount - a.dueCount : sort === "mastery" ? b.mastery - a.mastery : sort === "name" ? a.title.localeCompare(b.title) : b.updatedAt - a.updatedAt,
    );
    return list;
  }, [decks, subject, sort, filter]);

  function askDelete(d: DeckSummary) {
    confirm({
      title: "Delete deck?",
      body: `"${d.title}" and its ${d.cardCount} ${d.cardCount === 1 ? "card" : "cards"} and review history will be permanently deleted.`,
      action: "Delete deck",
      onConfirm: () =>
        api.deleteDeck(d.id).then(
          () => {
            toast("success", "Deck deleted.");
            setDecks((list) => list && list.filter((x) => x.id !== d.id));
            refresh();
          },
          (e) => toast("error", e.message),
        ),
    });
  }

  async function importFile(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data.title !== "string" || !Array.isArray(data.cards)) throw new Error("bad");
      const deck = await api.createDeck({
        title: data.title,
        subject: typeof data.subject === "string" ? data.subject : "General",
        description: typeof data.description === "string" ? data.description : "",
        source: `Imported from ${file.name}`,
        cards: data.cards.filter((c: { front?: unknown; back?: unknown }) => typeof c?.front === "string" && typeof c?.back === "string" && c.front.trim() && c.back.trim()),
      });
      toast("success", `Imported "${deck.title}" with ${deck.cards.length} cards.`);
      refresh();
      navigate(`/decks/${deck.id}`);
    } catch (e) {
      toast("error", (e as Error).message === "bad" || e instanceof SyntaxError ? "That file isn't a Recall deck export (.json)." : (e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Library"
        subtitle={decks ? `${decks.length} ${decks.length === 1 ? "deck" : "decks"} · ${decks.reduce((s, d) => s + d.cardCount, 0)} cards` : " "}
        actions={
          <>
            <button className="btn btn-secondary" onClick={() => fileRef.current?.click()}>
              <Icon name="upload" size={16} /> Import
            </button>
            <button className="btn btn-secondary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} /> Blank deck
            </button>
            <a className="btn btn-primary" href={href("/generate")}>
              <Icon name="sparkles" size={16} /> Generate
            </a>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importFile(f);
                e.target.value = "";
              }}
            />
          </>
        }
      />

      <div className="toolbar">
        <div className="chips" role="tablist" aria-label="Filter by subject">
          {subjects.map((s) => (
            <button key={s} role="tab" aria-selected={subject === s} className={`chip ${subject === s ? "active" : ""}`} onClick={() => setSubject(s)}>
              {s}
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <input className="input input-sm" placeholder="Filter decks" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter decks by title" />
          <select className="input input-sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort decks">
            <option value="recent">Recently updated</option>
            <option value="due">Most due</option>
            <option value="mastery">Most mastered</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>

      {!decks ? (
        <div className="deck-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="deck-tile">
              <Skeleton height={18} width="70%" />
              <Skeleton height={12} />
              <Skeleton height={60} />
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon="library"
          title={decks.length ? "No decks match" : "Your library is empty"}
          body={decks.length ? "Try a different subject or filter." : "Generate a deck with AI, start a blank one, or import a deck a classmate shared."}
          action={!decks.length && <a className="btn btn-primary" href={href("/generate")}>Generate a deck</a>}
        />
      ) : (
        <div className="deck-grid">
          {shown.map((d) => (
            <div key={d.id} className="deck-tile-wrap">
            <a className="deck-tile" href={href(`/decks/${d.id}`)}>
              <div className="deck-tile-top">
                <span className="tag">{d.subject}</span>
                {d.dueCount > 0 ? <span className="pill pill-accent">{d.dueCount} due</span> : <span className="pill">Up to date</span>}
              </div>
              <h3>{d.title}</h3>
              <p className="text-muted small clamp-2">{d.description || d.source}</p>
              <div className="deck-tile-stats">
                <div>
                  <strong>{d.cardCount}</strong>
                  <span>cards</span>
                </div>
                <div>
                  <strong>{d.newCount}</strong>
                  <span>new</span>
                </div>
                <div>
                  <strong>{d.mastery}%</strong>
                  <span>mastered</span>
                </div>
              </div>
              <Meter value={d.mastery} />
              <span className="text-muted small">Updated {timeAgo(d.updatedAt)}</span>
            </a>
            <button className="icon-btn tile-delete" onClick={() => askDelete(d)} aria-label={`Delete ${d.title}`} title="Delete deck">
              <Icon name="trash" size={16} />
            </button>
            </div>
          ))}
        </div>
      )}

      {creating && <CreateDeckModal onClose={() => setCreating(false)} />}
      {confirmDialog}
    </>
  );
}

function CreateDeckModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const refresh = useRefreshDecks();

  async function create() {
    setBusy(true);
    try {
      const deck = await api.createDeck({ title, subject: subject || "General" });
      refresh();
      navigate(`/decks/${deck.id}`);
    } catch (e) {
      toast("error", (e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New blank deck"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!title.trim() || busy} onClick={create}>Create deck</button>
        </>
      }
    >
      <label className="field">
        <span>Title</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="e.g. Organic Chemistry: Reactions" />
      </label>
      <label className="field">
        <span>Subject</span>
        <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Chemistry" />
      </label>
    </Modal>
  );
}
