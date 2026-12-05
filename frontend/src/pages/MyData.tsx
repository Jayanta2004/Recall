import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { useRefreshDecks } from "../App";
import { Icon } from "../components/Icon";
import { PageHeader, Skeleton, Spinner, useToast } from "../components/ui";
import { navigate } from "../router";

/** Private storage without a login: show this browser's key, or open data from another device. */
export function MyData() {
  const toast = useToast();
  const refresh = useRefreshDecks();
  const [me, setMe] = useState<{ key: string; deckCount: number; aiDailyLimit: number } | null>(null);
  const [shown, setShown] = useState(false);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.me().then(setMe, (e) => toast("error", e.message));
  }, [toast]);

  async function copy() {
    if (!me) return;
    try {
      await navigator.clipboard.writeText(me.key);
      toast("success", "Key copied. Keep it somewhere private.");
    } catch {
      setShown(true);
      toast("info", "Couldn't copy automatically. Select the key and copy it.");
    }
  }

  async function useKey(e: FormEvent) {
    e.preventDefault();
    if (!other.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.switchKey(other.trim());
      toast("success", `Opened your data: ${r.deckCount} ${r.deckCount === 1 ? "deck" : "decks"}.`);
      setOther("");
      refresh();
      navigate("/");
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mydata">
      <PageHeader title="Your data" subtitle="Recall needs no account. Your decks are stored privately for this browser, and nobody else can see them." />

      <section className="panel">
        <div className="panel-head">
          <h2>Your private key</h2>
          {me && <span className="text-muted small">{me.deckCount} {me.deckCount === 1 ? "deck" : "decks"}</span>}
        </div>
        <p className="text-muted">
          This key unlocks your decks. Save it to open them on another device, or to get them back if you clear your browser data.
        </p>
        {!me ? (
          <Skeleton height={46} />
        ) : (
          <div className="key-row">
            <code className="key-box" aria-label="Your private key">
              {shown ? me.key : me.key.replace(/[0-9a-f]/g, "•")}
            </code>
            <button className="btn btn-secondary" onClick={() => setShown((s) => !s)} aria-pressed={shown}>
              <Icon name="eye" size={15} /> {shown ? "Hide" : "Show"}
            </button>
            <button className="btn btn-primary" onClick={copy}>
              <Icon name="copy" size={15} /> Copy
            </button>
          </div>
        )}
        <p className="help key-warning">
          <Icon name="lock" size={13} /> Treat it like a password: anyone who has it can see and change your decks.
        </p>
      </section>

      <section className="panel">
        <h2>Open your decks from another device</h2>
        <p className="text-muted">Paste the key you saved on your other device. This browser will then use those decks.</p>
        <form className="key-row" onSubmit={useKey}>
          <input
            className="input"
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            aria-label="Key from another device"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn btn-primary" disabled={!other.trim() || busy}>
            {busy ? <Spinner size={14} /> : <Icon name="key" size={15} />} Use this key
          </button>
        </form>
        <p className="help">The decks this browser has now stay saved under its current key. Copy that key first if you want to come back to them.</p>
      </section>

      {me && me.aiDailyLimit > 0 && (
        <p className="text-muted small center">AI features are limited to {me.aiDailyLimit} requests per day for each visitor.</p>
      )}
    </div>
  );
}
