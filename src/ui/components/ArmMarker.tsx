import type { ArmStyle } from '../charts/tokens';

/** The arm marker: the same shapes as the charts (square: KVR-3318 arm, triangle: control). */
export function ArmMarker({ style: s }: { style: ArmStyle | undefined }) {
  if (!s) return null;
  return (
    <svg
      className="cl-cell__mark"
      viewBox="0 0 10 10"
      aria-hidden="true"
      style={{ fill: `var(--cl-${s.token})` }}
    >
      {s.symbol === 'rect' ? (
        <rect x="1" y="1" width="8" height="8" />
      ) : (
        <path d="M5 1 9.2 9H.8z" />
      )}
    </svg>
  );
}
