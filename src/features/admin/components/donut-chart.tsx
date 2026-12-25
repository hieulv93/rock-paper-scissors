import { formatCount, formatPercent } from "../format";

export type DonutSlice = { name: string; value: number; tone: 1 | 2 | 3 };

const RADIUS = 15.915; // circumference ≈ 100, so a slice's dash length is its share in percent
const STROKE = 6;

/** Share of the total, one decimal ("68,2%"); a dash when the total is 0 (never "NaN%"). */
export function shareText(value: number, total: number): string {
  return total > 0 ? formatPercent(value / total) : "–";
}

/**
 * Donut of a few counts that add up to a whole (the validated default palette slots 1–3, fixed order). The numbers and
 * shares are always in the legend as text, and each slice has a native tooltip, so nothing depends on colour or hover.
 * No count at all shows the empty text instead of an empty ring.
 */
export function DonutChart({
  title,
  slices,
  centerLabel,
  emptyText,
}: {
  title: string;
  slices: DonutSlice[];
  centerLabel: string;
  emptyText: string;
}) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  // Start of each slice on the ring, in percent of the circle: the shares of the slices before it.
  const shares = slices.map((s) => (total > 0 ? (s.value / total) * 100 : 0));
  const starts = shares.map((_, i) => shares.slice(0, i).reduce((sum, v) => sum + v, 0));
  return (
    <figure className="admin-donut" data-testid="admin-donut">
      <figcaption className="admin-chart__title">{title}</figcaption>
      {total === 0 ? (
        <p className="admin-empty" data-testid="admin-chart-empty">
          {emptyText}
        </p>
      ) : (
        <div className="admin-donut__body">
          <svg
            viewBox="0 0 42 42"
            className="admin-donut__ring"
            role="img"
            aria-label={`${title}: ${slices.map((s) => `${s.name} ${formatCount(s.value)} (${shareText(s.value, total)})`).join(", ")}`}
          >
            <circle cx="21" cy="21" r={RADIUS} className="admin-donut__track" strokeWidth={STROKE} fill="none" />
            {slices.map((s, i) => {
              if (s.value === 0) return null;
              const share = shares[i];
              return (
                <circle
                  key={s.name}
                  cx="21"
                  cy="21"
                  r={RADIUS}
                  fill="none"
                  strokeWidth={STROKE}
                  className={`admin-donut__slice admin-stroke-${s.tone}`}
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={25 - starts[i]}
                >
                  <title>{`${s.name}: ${formatCount(s.value)} (${shareText(s.value, total)})`}</title>
                </circle>
              );
            })}
            <text x="21" y="20.5" textAnchor="middle" className="admin-donut__total">
              {formatCount(total)}
            </text>
            <text x="21" y="26" textAnchor="middle" className="admin-donut__caption">
              {centerLabel}
            </text>
          </svg>
          <ul className="admin-donut__legend">
            {slices.map((s) => (
              <li key={s.name}>
                <span className={`admin-swatch admin-tone-${s.tone}`} aria-hidden="true" />
                <span className="admin-donut__name">{s.name}</span>
                <strong>{formatCount(s.value)}</strong>
                <span className="admin-muted">{shareText(s.value, total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
