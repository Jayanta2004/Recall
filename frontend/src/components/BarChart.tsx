import { useState } from "react";

interface Props {
  data: { date: string; count: number }[];
  /** Formats the x label under a bar; return "" to skip it. */
  xLabel: (date: string, index: number) => string;
  /** Text for the tooltip / table, e.g. "12 reviews". */
  unit: (count: number) => string;
  height?: number;
  title: string;
}

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** A single-series column chart: one hue, rounded data ends, recessive grid, hover tooltip. */
export function BarChart({ data, xLabel, unit, height = 160, title }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.count));
  // A "nice" top for the y axis.
  const step = max <= 4 ? 1 : max <= 10 ? 2 : max <= 50 ? 10 : max <= 100 ? 20 : Math.ceil(max / 5 / 50) * 50;
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);

  return (
    <div className="chart">
      <div className="chart-plot" style={{ height }}>
        <div className="chart-y">
          {[...ticks].reverse().map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className="chart-area" onMouseLeave={() => setHover(null)} role="img" aria-label={`${title}. Use the table view for exact values.`}>
          {ticks.map((t) => (
            <div key={t} className="chart-grid" style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
          <div className="chart-bars">
            {data.map((d, i) => (
              <div key={d.date} className={`chart-col ${hover === i ? "active" : ""}`} onMouseEnter={() => setHover(i)}>
                <div className="chart-bar" style={{ height: d.count ? `max(3px, ${(d.count / top) * 100}%)` : 0 }} />
              </div>
            ))}
          </div>
          {hover !== null && (
            <div className="chart-tip" style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>
              <strong>{unit(data[hover].count)}</strong>
              <span>{fmtDate(data[hover].date)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="chart-x">
        {data.map((d, i) => (
          <span key={d.date}>{xLabel(d.date, i)}</span>
        ))}
      </div>
      <button className="link-btn small" onClick={() => setShowTable((s) => !s)}>
        {showTable ? "Hide table" : "View as table"}
      </button>
      {showTable && (
        <table className="data-table compact">
          <thead>
            <tr>
              <th>Date</th>
              <th className="num">{title}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.date}>
                <td>{fmtDate(d.date)}</td>
                <td className="num">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
