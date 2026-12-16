/**
 * Fixed-point output. Every number that leaves the generator goes through `fixedPoint`, with the
 * number of decimals declared per field here, so the serialized output (and its hash) cannot
 * depend on the last bit of a floating-point result. A numeric field missing from the table is
 * an error, not a silent pass.
 */
export const FIELD_DECIMALS: Readonly<Record<string, number>> = {
  BRTHYY: 0,
  BRTHMO: 0,
  BRTHDD: 0,
  // TRORRES is character data on the CRF; target diameters are written as whole millimetres.
  TRORRES_MM: 0,
  // LBORRES is character data on the CRF; ORV-BM1 is written in U/mL with one decimal.
  LBORRES_UML: 1,
};

export function fixedPoint(value: number, decimals: number): number {
  if (!Number.isFinite(value)) throw new Error(`fixedPoint: non-finite value ${value}`);
  const f = 10 ** decimals;
  return Math.round(value * f) / f + 0; // + 0 turns -0 into 0
}

/** The number written as text with the field's fixed decimals (for character fields such as TRORRES). */
export function fixedText(field: string, value: number): string {
  const dp = FIELD_DECIMALS[field];
  if (dp === undefined) throw new Error(`fixedText: no precision declared for ${field}`);
  return fixedPoint(value, dp).toFixed(dp);
}

type Row = Record<string, string | number | null>;

/** Apply the declared precision to every numeric field of every record, in place. */
export function applyFixedPoint(forms: Record<string, Row[]>): void {
  for (const [form, rows] of Object.entries(forms)) {
    for (const row of rows) {
      for (const [k, v] of Object.entries(row)) {
        if (typeof v !== 'number') continue;
        const dp = FIELD_DECIMALS[k];
        if (dp === undefined)
          throw new Error(`applyFixedPoint: ${form}.${k} has no declared precision`);
        row[k] = fixedPoint(v, dp);
      }
    }
  }
}
