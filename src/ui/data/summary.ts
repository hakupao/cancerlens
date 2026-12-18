/**
 * The summary of SDTM and CDASH that the data worker sends with ADaM (protocol.ts `LayerSummary`):
 * a few small objects, so the pages that open without those layers need not wait for them.
 */
import type { PipelineResult } from '../../pipeline/index.ts';
import type { LayerSummary } from './protocol.ts';

type Tables = Record<string, readonly object[]>;

/** Each table's columns: the keys of its first row (every row has the same keys). */
export const columnsOf = (tables: Tables): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(tables).map(([k, rows]) => [k, rows[0] ? Object.keys(rows[0]) : []]),
  );

const recordsOf = (tables: Tables): Record<string, number> =>
  Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.length]));

export function summarize(data: PipelineResult): LayerSummary {
  const sdtm = data.sdtm.domains as unknown as Record<string, Record<string, unknown>[]>;
  const cdash = data.cdash.forms as unknown as Tables;
  const visits = new Map<string, number>();
  for (const r of sdtm['SV'] ?? [])
    if (
      typeof r['VISIT'] === 'string' &&
      typeof r['VISITNUM'] === 'number' &&
      !visits.has(r['VISIT'])
    )
      visits.set(r['VISIT'], r['VISITNUM']);
  return {
    subjects: (sdtm['DM'] ?? []).flatMap((r) =>
      typeof r['USUBJID'] === 'string' ? [r['USUBJID']] : [],
    ),
    visits: [...visits],
    columns: { cdash: columnsOf(cdash), sdtm: columnsOf(sdtm) },
    records: { cdash: recordsOf(cdash), sdtm: recordsOf(sdtm) },
    cdashMeta: data.cdash.meta,
  };
}
