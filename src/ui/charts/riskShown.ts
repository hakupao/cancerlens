/**
 * Which numbers at risk a phone shows (`RiskTable`, below 600 px, where each row's numbers sit on
 * a line of their own under its name): every k-th risk time from the first, k a stride that keeps
 * a row to at most PHONE_MAX_NUMBERS numbers and, once the chart has placed them, at least
 * RISK_MIN_GAP px of air between neighbours (the widest number of the table taken for every
 * number). Among the strides that fit, the smallest whose step is a whole number of half years
 * (6, 12, 18, 24 … months) comes first, so the numbers fall on round months; when none fits, the
 * smallest that does. The Table view has them all. With the trial's times (every 3 months through
 * about two years) this is every 6 months, as the phone showed before; with the cohort's (every 12
 * months through 8 years) every 24 months, or 36 where the plot is too narrow for that. Pure: the
 * positions are passed in.
 */
export const PHONE_MAX_NUMBERS = 5;
export const RISK_MIN_GAP = 8;
/** Days per month (the engine's), and the round step preferred: half a year. */
const MONTH = 30.4375;
const ROUND_MONTHS = 6;

export function phoneTimes(
  times: readonly number[],
  x: (t: number) => number | null,
  widest: number,
): number[] {
  const fits: number[][] = [];
  for (let k = 1; k <= times.length; k++) {
    const shown = times.filter((_, i) => i % k === 0);
    if (shown.length > PHONE_MAX_NUMBERS) continue;
    const px = shown.map(x);
    // not placed yet (the chart is not drawn): the count alone decides
    if (
      px.some((p) => p === null) ||
      px.every((p, i) => i === 0 || p! - px[i - 1]! >= widest + RISK_MIN_GAP)
    )
      fits.push(shown);
  }
  if (fits.length === 0) return times.slice(0, 1);
  // a step of whole half years between every shown time (and from 0 to the first)
  const round = (shown: number[]) =>
    shown.every((t) => {
      const halves = t / MONTH / ROUND_MONTHS;
      return Math.abs(halves - Math.round(halves)) < 0.01;
    }) &&
    (shown.length < 2 || shown[1]! - shown[0]! >= ROUND_MONTHS * MONTH - 0.5);
  return fits.find(round) ?? fits[0]!;
}
