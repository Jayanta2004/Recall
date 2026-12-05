import { useRef, useState } from "react";
import { api, type GenerateRequest } from "../api";
import { useHealth, useRefreshDecks } from "../App";
import { Icon } from "../components/Icon";
import { PageHeader, Spinner, useToast } from "../components/ui";
import { navigate } from "../router";

type Source = "notes" | "pdf" | "topic";
const MAX_PDF = 30 * 1024 * 1024;

const SOURCES: { id: Source; label: string; hint: string }[] = [
  { id: "notes", label: "Notes", hint: "Paste or drop text" },
  { id: "pdf", label: "PDF", hint: "Slides or a chapter" },
  { id: "topic", label: "Topic", hint: "Just name it" },
];

const STEPS = ["Reading your material", "Picking the key ideas", "Writing questions and answers", "Adding quiz options"];

async function toBase64(file: File) {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return url.slice(url.indexOf(",") + 1);
}

export function Generate() {
  const health = useHealth();
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [source, setSource] = useState<Source>("notes");
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(15);
  const [difficulty, setDifficulty] = useState<GenerateRequest["difficulty"]>("standard");
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const aiOff = health !== null && !health.aiConfigured;
  const ready = source === "notes" ? text.trim().length >= 20 : source === "pdf" ? !!pdf : topic.trim().length >= 2;

  async function takeFile(file: File) {
    setError("");
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      if (file.size > MAX_PDF) return setError("That PDF is over 30 MB. Try a smaller file or split it.");
      setPdf(file);
      setSource("pdf");
    } else {
      const contents = await file.text();
      setText((t) => (t ? `${t}\n\n` : "") + contents);
      setSource("notes");
    }
  }

  async function generate() {
    setBusy(true);
    setError("");
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 7000);
    try {
      const deck = await api.generate({
        text: source === "notes" ? text : "",
        topic: source === "topic" ? topic : "",
        pdf: source === "pdf" && pdf ? { name: pdf.name, base64: await toBase64(pdf) } : undefined,
        count,
        difficulty,
        focus,
      });
      toast("success", `Created "${deck.title}" with ${deck.cards.length} cards.`);
      refresh();
      navigate(`/decks/${deck.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Generate a deck" subtitle="Claude reads your material and writes flashcards with quiz options. It usually takes under a minute." />

      {aiOff && (
        <div className="banner warn">
          <Icon name="alert" size={16} />
          <div>
            <strong>AI generation is turned off.</strong> Add <code>ANTHROPIC_API_KEY</code> to <code>backend/.env</code> and restart the backend. You can still create and study decks by hand.
          </div>
        </div>
      )}

      <div className="generate-layout">
        <section className="panel">
          <div className="segmented" role="tablist" aria-label="Source">
            {SOURCES.map((s) => (
              <button key={s.id} role="tab" aria-selected={source === s.id} className={source === s.id ? "active" : ""} onClick={() => setSource(s.id)} disabled={busy}>
                <strong>{s.label}</strong>
                <span>{s.hint}</span>
              </button>
            ))}
          </div>

          {source === "notes" && (
            <label className="field">
              <span>Your notes</span>
              <textarea
                className={`input notes ${dragging ? "dragging" : ""}`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={14}
                disabled={busy}
                placeholder="Paste lecture notes, a textbook section or a summary. You can also drop a .txt, .md or .pdf file here."
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files[0];
                  if (f) takeFile(f);
                }}
              />
              <span className="help">{text.trim() ? `${text.trim().split(/\s+/).length.toLocaleString()} words` : "At least a few sentences works best."}</span>
            </label>
          )}

          {source === "pdf" && (
            <div
              className={`dropzone ${dragging ? "dragging" : ""}`}
              onClick={() => !busy && fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) takeFile(f);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
            >
              {pdf ? (
                <div className="file-row">
                  <Icon name="file" size={22} />
                  <div>
                    <strong>{pdf.name}</strong>
                    <span className="text-muted small">{(pdf.size / 1024 / 1024).toFixed(1)} MB</span>
                  </div>
                  <button
                    className="icon-btn"
                    aria-label="Remove file"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPdf(null);
                    }}
                    disabled={busy}
                  >
                    <Icon name="x" />
                  </button>
                </div>
              ) : (
                <>
                  <Icon name="upload" size={26} />
                  <strong>Drop a PDF here or click to browse</strong>
                  <span className="text-muted small">Lecture slides, a chapter or a handout, up to 30 MB</span>
                </>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) takeFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          {source === "topic" && (
            <label className="field">
              <span>Topic</span>
              <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} disabled={busy} placeholder="e.g. Bayes' theorem, The French Revolution, TCP vs UDP" />
              <span className="help">Claude writes cards from general knowledge. For your exact syllabus, use notes or a PDF.</span>
            </label>
          )}
        </section>

        <aside className="panel options">
          <h2>Options</h2>
          <label className="field">
            <span>
              Number of cards <strong className="value">{count}</strong>
            </span>
            <input type="range" min={5} max={50} value={count} onChange={(e) => setCount(+e.target.value)} disabled={busy} />
          </label>
          <div className="field">
            <span>Difficulty</span>
            <div className="radio-row">
              {(["intro", "standard", "advanced"] as const).map((d) => (
                <button key={d} className={`chip ${difficulty === d ? "active" : ""}`} onClick={() => setDifficulty(d)} disabled={busy} aria-pressed={difficulty === d}>
                  {d === "intro" ? "Intro" : d === "standard" ? "Standard" : "Advanced"}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>Focus (optional)</span>
            <input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} disabled={busy} placeholder="e.g. formulas, chapter 3, definitions" />
          </label>

          {error && (
            <div className="banner error">
              <Icon name="alert" size={16} /> {error}
            </div>
          )}

          <button className="btn btn-primary btn-lg full" disabled={!ready || busy || aiOff} onClick={generate}>
            {busy ? (
              <>
                <Spinner /> Generating…
              </>
            ) : (
              <>
                <Icon name="sparkles" size={16} /> Generate {count} cards
              </>
            )}
          </button>

          {busy && (
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s} className={i < step ? "done" : i === step ? "current" : ""}>
                  {i < step ? <Icon name="check" size={14} /> : i === step ? <Spinner size={12} /> : <span className="step-dot" />}
                  {s}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </>
  );
}
