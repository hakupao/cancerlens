import { ISO_DATE, isoDays, num as n, sameAtPrecision } from '../dates.ts';
import { at, define, on, perSubject } from '../finding.ts';
import type { Row, RuleDef } from '../types.ts';

/** Rules that compare two layers: ADaM against the SDTM it was derived from. */
const rule = define('CROSS', ['sdtm', 'adam']);

export const CROSS_RULES: RuleDef[] = [
  rule(
    'CL-X001',
    'ERROR',
    'ADSL has exactly one record per DM subject, and no other.',
    ['data-spec §5.0', 'data-spec §5.5 A01'],
    ['A01'],
    ({ sdtm, adam }) => {
      const dm = new Set((sdtm.domains['DM'] ?? []).map((r) => String(r['USUBJID'])));
      const out = [];
      const seen = new Set<string>();
      for (const r of adam.datasets['ADSL'] ?? []) {
        const u = String(r['USUBJID']);
        if (!dm.has(u)) out.push(at('ADSL', r, 'USUBJID', `ADSL subject ${u} is not in DM`));
        seen.add(u);
      }
      for (const u of dm)
        if (!seen.has(u))
          out.push(on('ADSL', u, 'USUBJID', u, `DM subject ${u} has no ADSL record`));
      return out;
    },
  ),
  rule(
    'CL-X002',
    'ERROR',
    'For a subject alive at the cut-off, LSTALVDT is the date of an SDTM record that shows the subject alive (data-spec §5.0 list; never SS = UNKNOWN alone).',
    ['data-spec §5.0 LSTALVDT', 'data-spec §5.5 A29'],
    ['A29'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const l = n(x.adsl['LSTALVDT']);
        if (l === null || n(x.adsl['DTHDT']) !== null) return;
        const seen = (d: string, vars: string[], ok: (r: Row) => boolean) =>
          x.sd(d).some((r) => ok(r) && vars.some((v) => isoDays(r[v]) === l));
        const backed =
          n(x.adsl['RANDDT']) === l ||
          seen('EX', ['EXSTDTC', 'EXENDTC'], () => true) ||
          seen('TR', ['TRDTC'], (r) => r['TRSTAT'] !== 'NOT DONE') ||
          seen('RS', ['RSDTC'], (r) => r['RSORRES'] !== null) ||
          seen('AE', ['AESTDTC', 'AEENDTC'], () => true) ||
          seen(
            'DS',
            ['DSSTDTC'],
            (r) => r['DSDECOD'] !== 'DEATH' && r['DSDECOD'] !== 'LOST TO FOLLOW-UP',
          ) ||
          seen('SS', ['SSDTC'], (r) => r['SSSTRESC'] === 'ALIVE');
        if (!backed) out.push(at('ADSL', x.adsl, 'LSTALVDT', 'LSTALVDT not backed by a record'));
      }),
  ),
  rule(
    'CL-X003',
    'ERROR',
    'There is one tumour baseline: the ADTR ABLFL record is the scan of the TR baseline flags, and ADSL BSLD equals its value.',
    ['data-spec §5.3', 'data-spec §5.5 A28'],
    ['A28'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const bl = x.ds('ADTR').filter((r) => r['ABLFL'] === 'Y');
        const tr = new Set(
          x
            .sd('TR')
            .filter((r) => r['TRLOBXFL'] === 'Y')
            .map((r) => isoDays(r['TRDTC'])),
        );
        for (const r of bl.slice(1))
          out.push(at('ADTR', r, 'ABLFL', `${bl.length} baseline records`));
        const b = bl[0];
        if (b && (tr.size !== 1 || !tr.has(n(b['ADT']))))
          out.push(at('ADTR', b, 'ADT', 'ADTR baseline != TR baseline'));
        if ((b ? n(b['AVAL']) : null) !== n(x.adsl['BSLD']))
          out.push(at('ADSL', x.adsl, 'BSLD', 'BSLD != ADTR BASE'));
      }),
  ),
  rule(
    'CL-X004',
    'ERROR',
    'Death agrees between ADSL and SDTM: DTHFL and DTHDT match DM (DTHFL, DTHDTC, compared at the precision of DTHDTC), and a DD record exists exactly when DTHDT is given.',
    ['data-spec §5.0', 'data-spec §5.5 A08'],
    ['A08'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const dm = x.sd('DM')[0];
        if (!dm) return; // CL-X001
        const dth = n(x.adsl['DTHDT']);
        if ((x.adsl['DTHFL'] ?? null) !== (dm['DTHFL'] ?? null))
          out.push(
            at(
              'ADSL',
              x.adsl,
              'DTHFL',
              `DTHFL ${String(x.adsl['DTHFL'])} vs DM ${String(dm['DTHFL'])}`,
            ),
          );
        // DTHDTC may be partial (YYYY-MM): compare at its precision. A DTHDTC that is not ISO
        // 8601 is CL-S004's finding.
        const dtc = dm['DTHDTC'];
        const agree =
          dtc === null || dtc === undefined
            ? dth === null
            : typeof dtc === 'string' && !ISO_DATE.test(dtc)
              ? true
              : dth !== null && sameAtPrecision(dth, String(dtc));
        if (!agree)
          out.push(
            at(
              'ADSL',
              x.adsl,
              'DTHDT',
              `DTHDT ${String(dth)} vs DM.DTHDTC ${String(dm['DTHDTC'])}`,
            ),
          );
        if ((dth !== null) !== x.sd('DD').length > 0)
          out.push(at('ADSL', x.adsl, 'DTHDT', 'DTHDT vs DD record'));
      }),
  ),
  rule(
    'CL-X005',
    'ERROR',
    'ADSL.ORVBM1BL equals the LB ORV-BM1 result (LBSTRESN), and is null when the test was not done or there is no LB record.',
    ['data-spec §5.0 ORVBM1BL', 'data-spec §5.5 A38'],
    ['A38'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const lb = x.sd('LB').find((r) => r['LBTESTCD'] === 'ORVBM1');
        const want = lb && lb['LBSTAT'] !== 'NOT DONE' ? (lb['LBSTRESN'] ?? null) : null;
        if ((x.adsl['ORVBM1BL'] ?? null) !== want)
          out.push(
            at(
              'ADSL',
              x.adsl,
              'ORVBM1BL',
              `ORVBM1BL ${String(x.adsl['ORVBM1BL'])}, LB ${String(want)}`,
            ),
          );
      }),
  ),
];
