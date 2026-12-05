import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Icon, type IconName } from "./components/Icon";
import { Dashboard } from "./pages/Dashboard";
import { DeckDetail } from "./pages/DeckDetail";
import { Generate } from "./pages/Generate";
import { Library } from "./pages/Library";
import { MyData } from "./pages/MyData";
import { Quiz } from "./pages/Quiz";
import { SearchPage } from "./pages/Search";
import { Study } from "./pages/Study";
import { Write } from "./pages/Write";
import { href, navigate, useRoute } from "./router";
import type { DeckSummary, Health } from "./types";

const HealthContext = createContext<Health | null>(null);
export const useHealth = () => useContext(HealthContext);

/** Bumped whenever decks change, so the sidebar list refreshes. */
const RefreshContext = createContext<() => void>(() => {});
export const useRefreshDecks = () => useContext(RefreshContext);

type Theme = "light" | "dark";
function initialTheme(): Theme {
  const saved = localStorage.getItem("recall.theme");
  if (saved === "light" || saved === "dark") return saved;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

const NAV: { to: string; label: string; icon: IconName; match: (p: string[]) => boolean }[] = [
  { to: "/", label: "Dashboard", icon: "dashboard", match: (p) => p.length === 0 },
  { to: "/library", label: "Library", icon: "library", match: (p) => p[0] === "library" || p[0] === "decks" },
  { to: "/generate", label: "Generate", icon: "sparkles", match: (p) => p[0] === "generate" },
  { to: "/my-data", label: "Your data", icon: "key", match: (p) => p[0] === "my-data" },
];

export default function App() {
  const route = useRoute();
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [version, setVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("recall.sidebar") === "collapsed");
  const toggleCollapsed = useCallback(() => setCollapsed((c) => !c), []);

  useEffect(() => {
    localStorage.setItem("recall.sidebar", collapsed ? "collapsed" : "expanded");
  }, [collapsed]);
  // Stable identity: pages use this in effect dependencies.
  const refreshDecks = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("recall.theme", theme);
  }, [theme]);

  // Check the server now, then keep checking while it's offline or AI is off,
  // so the app recovers on its own after the backend restarts or a key is added.
  const needsPoll = offline || !health?.aiConfigured;
  const wasOffline = useRef(false);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const check = () =>
      api.health().then(
        (h) => {
          setHealth(h);
          setOffline(false);
          // Back online: remount the page so it reloads its data.
          if (wasOffline.current) setEpoch((e) => e + 1);
          wasOffline.current = false;
        },
        () => {
          setOffline(true);
          wasOffline.current = true;
        },
      );
    if (!health) check();
    if (!needsPoll) return;
    const timer = setInterval(check, 10000);
    return () => clearInterval(timer);
  }, [needsPoll]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.decks().then((r) => setDecks(r.decks), () => {});
  }, [version, route.path, offline]);

  useEffect(() => setNavOpen(false), [route.path]);

  // "/" focuses search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      if (e.key === "/") {
        e.preventDefault();
        document.getElementById("global-search")?.focus();
      } else if (e.key === "[" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  const [p0, id, sub] = route.parts;
  let page;
  if (!p0) page = <Dashboard />;
  else if (p0 === "library") page = <Library />;
  else if (p0 === "generate") page = <Generate />;
  else if (p0 === "my-data") page = <MyData />;
  else if (p0 === "search") page = <SearchPage q={route.query.get("q") ?? ""} />;
  else if (p0 === "decks" && id && !sub) page = <DeckDetail id={id} />;
  else if (p0 === "decks" && id && sub === "study") page = <Study id={id} mode={(route.query.get("mode") as "due" | "all" | "flagged") ?? "due"} />;
  else if (p0 === "decks" && id && sub === "quiz") page = <Quiz id={id} />;
  else if (p0 === "decks" && id && sub === "write") page = <Write id={id} />;
  else page = <div className="empty"><h3>Page not found</h3><a href={href("/")}>Go to the dashboard</a></div>;

  const dueTotal = decks.reduce((s, d) => s + d.dueCount, 0);

  return (
    <HealthContext.Provider value={health}>
      <RefreshContext.Provider value={refreshDecks}>
        <div className={`shell ${navOpen ? "nav-open" : ""} ${collapsed ? "collapsed" : ""}`}>
          <aside className="sidebar">
            <div className="sidebar-head">
              <a className="logo" href={href("/")} title="Recall">
                <span className="logo-mark">
                  <Icon name="layers" size={18} />
                </span>
                <span className="nav-label">Recall</span>
              </a>
              <button className="collapse-btn" onClick={toggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar  [" : "Collapse sidebar  ["}>
                <Icon name={collapsed ? "chevronsRight" : "chevronsLeft"} size={16} />
              </button>
            </div>
            <nav className="nav">
              {NAV.map((n) => (
                <a key={n.to} href={href(n.to)} className={`nav-item ${n.match(route.parts) ? "active" : ""}`} title={collapsed ? n.label : undefined}>
                  <Icon name={n.icon} />
                  <span className="nav-label">{n.label}</span>
                  {n.to === "/" && dueTotal > 0 && <span className="nav-badge">{dueTotal}</span>}
                </a>
              ))}
            </nav>
            <div className="nav-section">
              <span className="nav-label">Recent decks</span>
            </div>
            <div className="nav-decks">
              {decks.slice(0, 8).map((d) => (
                <a key={d.id} href={href(`/decks/${d.id}`)} className={`nav-deck ${id === d.id ? "active" : ""}`} title={collapsed ? d.title : undefined}>
                  <span className="deck-initial" aria-hidden="true">{d.title.trim().charAt(0).toUpperCase() || "?"}</span>
                  <span className="nav-label truncate">{d.title}</span>
                  {d.dueCount > 0 && <span className="nav-count">{d.dueCount}</span>}
                </a>
              ))}
              {decks.length === 0 && !offline && health && <span className="nav-empty nav-label">No decks yet</span>}
            </div>
            <div className="sidebar-foot">
              <div className={`ai-status ${health?.aiConfigured ? "on" : "off"}`} title={offline ? "Server offline" : health?.aiConfigured ? "AI ready" : "AI not configured"}>
                <span className="dot" />
                <span className="nav-label">{offline ? "Server offline" : !health ? "Connecting…" : health.aiConfigured ? "AI ready" : "AI not configured"}</span>
              </div>
            </div>
          </aside>

          <div className="main">
            <header className="topbar">
              <button className="icon-btn menu-btn" onClick={() => setNavOpen((o) => !o)} aria-label="Menu">
                <Icon name="menu" />
              </button>
              <form
                className="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`);
                }}
              >
                <Icon name="search" size={16} />
                <input id="global-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search all cards…" aria-label="Search all cards" />
                <kbd>/</kbd>
              </form>
              <div className="topbar-actions">
                <button className="icon-btn" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
                  <Icon name={theme === "dark" ? "sun" : "moon"} />
                </button>
                <a className="btn btn-primary" href={href("/generate")}>
                  <Icon name="sparkles" size={16} /> New deck
                </a>
              </div>
            </header>
            {offline && (
              <div className="banner error">
                <Icon name="alert" size={16} />
                {["localhost", "127.0.0.1"].includes(location.hostname) ? (
                  <span>
                    Can't reach the Recall server. Start it with <code>npm run dev</code> in the <code>Recall</code> folder. This page reconnects on its own.
                  </span>
                ) : (
                  <span>Can't reach the Recall server. It may be waking up, which can take a minute. This page reconnects on its own.</span>
                )}
              </div>
            )}
            <main className="content" key={epoch}>{page}</main>
          </div>
          <div className="scrim" onClick={() => setNavOpen(false)} />
        </div>
      </RefreshContext.Provider>
    </HealthContext.Provider>
  );
}
