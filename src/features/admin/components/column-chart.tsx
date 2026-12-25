"use client";

import { useId, useState } from "react";
import { formatCount } from "../format";

export type ChartSeries = { name: string; tone: 1 | 2 | 3 };
export type ChartPoint = { label: string; values: number[] };

/**
 * Round the scale up to 1, 2 or 4 × 10^n (at least 2), so the top gridline is a readable number and the middle one,
 * at half of it, is still a whole count.
 */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 10].find((s) => s * power >= value) ?? 10;
  return step * power;
}

/**
 * Column chart over time: one series, or a stack of up to three (the validated default palette slots 1–3, fixed order).
 * Each column is a focusable hit target the full height of the plot; hover or focus shows every series of that bucket
 * in the readout above the plot. The same numbers are in the table view, so nothing depends on colour or hover alone.
 */
export function ColumnChart({
  title,
  series,
  points,
  emptyText,
}: {
  title: string;
  series: ChartSeries[];
  points: ChartPoint[];
  emptyText: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const totals = points.map((p) => p.values.reduce((sum, v) => sum + v, 0));
  const max = niceMax(Math.max(0, ...totals));
  const empty = totals.every((t) => t === 0);
  const current = active === null ? null : points[active];
  const labelIndexes = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);

  return (
    <figure className="admin-chart" aria-labelledby={`${id}-title`}>
      <figcaption className="admin-chart__head">
        <span id={`${id}-title`} className="admin-chart__title">
          {title}
        </span>
        {series.length > 1 ? (
          <span className="admin-legend">
            {series.map((s) => (
              <span key={s.name} className="admin-legend__item">
                <span className={`admin-swatch admin-tone-${s.tone}`} aria-hidden="true" />
                {s.name}
              </span>
            ))}
          </span>
        ) : null}
      </figcaption>

      {empty ? (
        <p className="admin-empty" data-testid="admin-chart-empty">
          {emptyText}
        </p>
      ) : (
        <>
          <p className="admin-chart__readout" aria-live="polite" data-testid="admin-chart-readout">
            {current ? (
              <>
                <strong>{current.label}</strong>
                {series.map((s, i) => (
                  <span key={s.name} className="admin-chart__reading">
                    <span className={`admin-key admin-tone-${s.tone}`} aria-hidden="true" />
                    <strong>{formatCount(current.values[i] ?? 0)}</strong> {s.name}
                  </span>
                ))}
              </>
            ) : (
              <span className="admin-muted">Rê chuột hoặc chọn một cột để xem số liệu.</span>
            )}
          </p>
          <div className="admin-chart__plot">
            <div className="admin-chart__grid" aria-hidden="true">
              <span style={{ bottom: "100%" }}>{formatCount(max)}</span>
              <span style={{ bottom: "50%" }}>{formatCount(max / 2)}</span>
              <span style={{ bottom: "0%" }}>0</span>
            </div>
            <div className="admin-chart__columns">
              {points.map((point, index) => (
                <button
                  key={`${point.label}-${index}`}
                  type="button"
                  className="admin-chart__slot"
                  data-active={active === index || undefined}
                  aria-label={`${point.label}: ${series.map((s, i) => `${formatCount(point.values[i] ?? 0)} ${s.name}`).join(", ")}`}
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                >
                  <span className="admin-chart__column">
                    {series.map((s, i) => {
                      const value = point.values[i] ?? 0;
                      return value > 0 ? (
                        <span
                          key={s.name}
                          className={`admin-chart__segment admin-tone-${s.tone}`}
                          style={{ height: `${(value / max) * 100}%` }}
                        />
                      ) : null;
                    })}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="admin-chart__axis" aria-hidden="true">
            {points.map((point, index) => (
              <span key={`${point.label}-${index}`}>{labelIndexes.has(index) ? point.label : ""}</span>
            ))}
          </div>
        </>
      )}

      <details className="admin-table-view">
        <summary>Xem dạng bảng</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Thời gian</th>
              {series.map((s) => (
                <th key={s.name} scope="col">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={`${point.label}-${index}`}>
                <th scope="row">{point.label}</th>
                {series.map((s, i) => (
                  <td key={s.name}>{formatCount(point.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
