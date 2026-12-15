/**
 * Thin left → right arrow placed above a horizontal W / D / L history: oldest result on the left, latest on the right.
 * It takes the width of its container. Decorative: the history list itself states its order in its accessible name.
 * `hidden` keeps its space, so showing it never moves anything.
 */
export function ResultDirectionArrow({ hidden = false }: { hidden?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`result-direction-arrow${hidden ? " result-direction-arrow--hidden" : ""}`}
      data-testid="recent-direction"
    />
  );
}
