/**
 * Response algorithms, written for the conformance rules independently of the derivation code
 * (adam/tte.ts): RECIST 1.1 at one scan, and the best overall response.
 */

/** RECIST 1.1 evaluation of one scan (data-spec §5.3 table). */
export function recist(
  targets: (number | null)[],
  baseline: number,
  nadir: number,
  nonTargets: string[],
  newLesion: boolean,
): { target: string; nonTarget: string | null; overall: string } {
  let target: string;
  if (targets.some((t) => t === null)) target = 'NE';
  else {
    const sld = (targets as number[]).reduce((a, b) => a + b, 0);
    const pct = baseline > 0 ? (sld - baseline) / baseline : 0;
    if (sld >= nadir * 1.2 && sld - nadir >= 5) target = 'PD';
    else if (sld === 0) target = 'CR';
    else if (pct <= -0.3) target = 'PR';
    else target = 'SD';
  }
  const nonTarget =
    nonTargets.length === 0
      ? null
      : nonTargets.includes('UNEQUIVOCAL')
        ? 'PD'
        : nonTargets.every((x) => x === 'ABSENT')
          ? 'CR'
          : 'NON-CR/NON-PD';
  let overall: string;
  if (newLesion || target === 'PD' || nonTarget === 'PD') overall = 'PD';
  else if (target === 'NE') overall = 'NE';
  else if (target === 'CR') overall = nonTarget === null || nonTarget === 'CR' ? 'CR' : 'PR';
  else overall = target;
  return { target, nonTarget, overall };
}

/** BOR (unconfirmed) from investigator overall responses, as data-spec §5.3 describes. */
export function bestOverallResponse(
  ovr: { date: number; res: string }[],
  rand: number,
  nact: number | null,
): string {
  const pd = ovr.find((o) => o.res === 'PD')?.date ?? null;
  const limit = Math.min(pd ?? Infinity, nact === null ? Infinity : nact);
  const win = ovr.filter((o) => o.date <= limit);
  if (win.some((o) => o.res === 'CR')) return 'CR';
  if (win.some((o) => o.res === 'PR')) return 'PR';
  if (win.some((o) => o.res === 'SD' && o.date - rand + 1 >= 42)) return 'SD';
  if (pd !== null && pd <= limit) return 'PD';
  return 'NE';
}
