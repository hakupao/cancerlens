import type { Row } from '../../src/pipeline/adam/types.ts';
import { engineFixture, id } from './engine-fixture.ts';

/**
 * The query fixture (engine-fixture.ts, unchanged values) with a few more ADSL variables for the
 * aggregation and flow tests. Every expected bucket in engine-aggregate.test.ts and
 * engine-flow.test.ts is worked out by hand from this table and the one in engine-fixture.ts.
 *
 * X = "KVR-3318 + Chemotherapy + Biologic", C = "Chemotherapy + Biologic";
 * D = "DOUBLET CHEMOTHERAPY ± ANTI-VEGF", E = "ANTI-EGFR-CONTAINING", O = "ORAL LATER-LINE AGENT",
 * N = "NONE"; - = null.
 *
 * | id  | TRT01P | TRT01A | SUBL2C | SUBL3C | TRTDURD |
 * | T01 | X      | X      | D      | O      | -2.5    |
 * | T02 | C      | C      | E      | N      | 0       |
 * | T03 | X      | X      | -      | -      | 0.1     |
 * | T04 | X      | -      | D      | -      | -       |
 * | T05 | C      | C      | -      | O      | 0.3     |
 * | T06 | C      | C      | N      | N      | 10      |
 * | T07 | -      | -      | -      | -      | -       |
 * | T08 | -      | -      | -      | -      | -       |
 * | T09 | X      | X      | D      | O      | -0.5    |
 * | T10 | C      | C      | E      | -      | 2       |
 *
 * T04 was never dosed (TRT01A null, not in SAF). T05 has no line 2 but a line 3: the flow's
 * `drop` case. T06 is in SAF and has no AE: the denominator case. TRTDURD is not a realistic
 * duration: it carries negative and decimal values for the bin tests.
 */
export const X = 'KVR-3318 + Chemotherapy + Biologic';
export const C = 'Chemotherapy + Biologic';
export const D = 'DOUBLET CHEMOTHERAPY ± ANTI-VEGF';
export const E = 'ANTI-EGFR-CONTAINING';
export const O = 'ORAL LATER-LINE AGENT';
export const N = 'NONE';

const MORE: Record<string, Row> = {
  [id(1)]: { TRT01P: X, TRT01A: X, SUBL2C: D, SUBL3C: O, TRTDURD: -2.5 },
  [id(2)]: { TRT01P: C, TRT01A: C, SUBL2C: E, SUBL3C: N, TRTDURD: 0 },
  [id(3)]: { TRT01P: X, TRT01A: X, SUBL2C: null, SUBL3C: null, TRTDURD: 0.1 },
  [id(4)]: { TRT01P: X, TRT01A: null, SUBL2C: D, SUBL3C: null, TRTDURD: null },
  [id(5)]: { TRT01P: C, TRT01A: C, SUBL2C: null, SUBL3C: O, TRTDURD: 0.3 },
  [id(6)]: { TRT01P: C, TRT01A: C, SUBL2C: N, SUBL3C: N, TRTDURD: 10 },
  [id(9)]: { TRT01P: X, TRT01A: X, SUBL2C: D, SUBL3C: O, TRTDURD: -0.5 },
  [id(10)]: { TRT01P: C, TRT01A: C, SUBL2C: E, SUBL3C: null, TRTDURD: 2 },
};

export function aggFixture(): { datasets: Record<string, Row[]> } {
  const data = engineFixture();
  data.datasets['ADSL'] = data.datasets['ADSL']!.map((r) => ({
    ...r,
    ...(MORE[r['USUBJID'] as string] ?? {}),
  }));
  return data;
}
