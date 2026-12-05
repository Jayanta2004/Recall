import { useEffect, useState } from "react";
import { api } from "../api";
import { EmptyState, PageHeader, Skeleton } from "../components/ui";
import { href } from "../router";
import type { SearchResult } from "../types";

function highlight(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0 || !q) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function SearchPage({ q }: { q: string }) {
  const [results, setResults] = useState<SearchResult[] | null>(null);

  useEffect(() => {
    setResults(null);
    api.search(q).then((r) => setResults(r.results), () => setResults([]));
  }, [q]);

  return (
    <>
      <PageHeader title="Search" subtitle={q ? `Results for "${q}"` : "Type in the search box above."} />
      {!results ? (
        <Skeleton height={200} />
      ) : results.length === 0 ? (
        <EmptyState icon="search" title="No matching cards" body={q.length < 2 ? "Type at least 2 characters." : "Try a different word."} />
      ) : (
        <section className="panel flush">
          <table className="data-table">
            <thead>
              <tr>
                <th>Question</th>
                <th className="cell-a">Answer</th>
                <th>Deck</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.cardId}>
                  <td className="cell-q">{highlight(r.front, q)}</td>
                  <td className="cell-a">{highlight(r.back, q)}</td>
                  <td><a href={href(`/decks/${r.deckId}`)}>{r.deckTitle}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
          {results.length === 50 && <p className="text-muted small pad">Showing the first 50 matches.</p>}
        </section>
      )}
    </>
  );
}
