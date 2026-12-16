import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES } from '../../src/pipeline/conformance/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';

/**
 * The share of "new anticancer therapy before PD" that the documents and a rule description quote
 * for the published dataset, read from the texts and compared with the data (study-design §5.2,
 * data-spec §5.5 A15, CL-C023). The count is the one of CL-A014: ITT subjects with NACTDT and no
 * overall-response PD before it. The draw probability is read from the generator.
 */
type Row = Record<string, unknown>;
const { datasets } = runPipeline(PUBLISHED_SEED).adam as unknown as {
  datasets: Record<string, Row[]>;
};
const firstPd = new Map<unknown, number>();
for (const r of datasets['ADRS']!)
  if (r['PARAMCD'] === 'OVR' && r['AVALC'] === 'PD') {
    const d = r['ADT'] as number;
    const was = firstPd.get(r['USUBJID']);
    if (was === undefined || d < was) firstPd.set(r['USUBJID'], d);
  }
const itt = datasets['ADSL']!.filter((r) => r['ITTFL'] === 'Y');
const early = itt.filter((r) => {
  const nact = r['NACTDT'] as number | null;
  if (nact === null || nact === undefined) return false;
  const pd = firstPd.get(r['USUBJID']);
  return pd === undefined || nact < pd;
}).length;
const pct = Math.round((1000 * early) / itt.length) / 10;
const drawPct =
  100 *
  Number(
    /const NEW_THERAPY_BEFORE_PD = ([0-9.]+);/.exec(
      readFileSync('src/pipeline/generate/course.ts', 'utf8'),
    )?.[1],
  );

const studyDesign = readFileSync('docs/study-design.md', 'utf8');
const dataSpec = readFileSync('docs/data-spec.md', 'utf8');
const c023 = RULES.find((r) => r.id === 'CL-C023')!.description;
const line = (text: string, start: string) => text.split('\n').find((l) => l.startsWith(start))!;
const num = (re: RegExp, text: string) => {
  const m = re.exec(text);
  expect(m, `${re} in: ${text.slice(0, 120)}…`).not.toBeNull();
  return m!.slice(1).map(Number);
};

describe('the quoted share of new therapy before PD is the published dataset’s', () => {
  it('the data: a count, a share, a draw probability', () => {
    expect(itt.length).toBeGreaterThan(0);
    expect(early).toBeGreaterThan(0);
    expect(drawPct).toBeGreaterThan(0);
  });

  it('study-design §5.2: the share, the count of the randomized and the draw probability', () => {
    const row = line(studyDesign, '| New anticancer therapy before PD |');
    expect(
      num(/([0-9.]+)% of randomized subjects in the published dataset \((\d+) of (\d+)\)/, row),
    ).toEqual([pct, early, itt.length]);
    expect(num(/Drawn with probability ([0-9.]+)% per patient/, row)).toEqual([drawPct]);
  });

  it('study-design "What the published dataset does not match": the share and the draw probability', () => {
    const para = line(studyDesign, '**What the published dataset does not match.**');
    expect(
      num(/New anticancer therapy before progression occurs in ([0-9.]+)% of randomized/, para),
    ).toEqual([pct]);
    expect(num(/§5\.2: drawn with probability ([0-9.]+)% per patient/, para)).toEqual([drawPct]);
  });

  it('data-spec A15: the share of ITT and the draw probability', () => {
    const row = line(dataSpec, '| A15 |');
    expect(num(/([0-9.]+)% of ITT in the published dataset/, row)).toEqual([pct]);
    expect(num(/drawn with probability ([0-9.]+)% per patient/, row)).toEqual([drawPct]);
  });

  it('CL-C023 description: the share and the draw probability', () => {
    expect(
      num(/in the published dataset ([0-9.]+)% of randomized subjects start it/, c023),
    ).toEqual([pct]);
    expect(num(/drawn with probability ([0-9.]+)%/, c023)).toEqual([drawPct]);
  });
});
