import SPEC from '../../../../spec/adam.json' with { type: 'json' };
import type { AdamSpec } from '../../adam/types.ts';
import { num as n } from '../dates.ts';
import { at, define, on, perSubject } from '../finding.ts';
import type { AdamSubject, Finding, Row, RuleDef } from '../types.ts';

/**
 * ADaM rules (data-spec §5.0, §5.2-§5.5). They read the ADaM datasets only; rules that compare
 * ADaM with SDTM are in cross.ts. They never call the derivation code: each rule restates the
 * property it checks.
 */
const rule = define('ADaM', ['adam']);
const A = SPEC as unknown as AdamSpec;

const pddt = (x: AdamSubject) =>
  n(
    x
      .ds('ADRS')
      .filter((r) => r['PARAMCD'] === 'OVR' && r['AVALC'] === 'PD')
      .map((r) => r['ADT'] as number)
      .sort((a, b) => a - b)[0],
  );
const adsl = (x: AdamSubject, v: string, m: string) => at('ADSL', x.adsl, v, m);

export const ADAM_RULES: RuleDef[] = [
  rule(
    'CL-A001',
    'ERROR',
    'Every ADaM record has a USUBJID in ADSL.',
    ['data-spec §5.5 A01'],
    ['A01'],
    ({ adam }) => {
      const ids = new Set((adam.datasets['ADSL'] ?? []).map((r) => r['USUBJID']));
      return Object.entries(adam.datasets).flatMap(([d, rows]) =>
        rows
          .filter((r) => !ids.has(r['USUBJID']))
          .map((r) => at(d, r, 'USUBJID', `${d} ${String(r['USUBJID'])}`)),
      );
    },
  ),
  rule(
    'CL-A002',
    'ERROR',
    'Record keys are unique: ADSL USUBJID; ADTTE (USUBJID, PARAMCD); ADRS BOR / CBOR once per subject and OVR once per date; ADTR (USUBJID, PARAMCD, ADT, DTYPE); ADAE (USUBJID, AESEQ).',
    ['data-spec §5.0', 'data-spec §5.5 A02'],
    ['A02'],
    ({ adam }) => {
      const out: Finding[] = [];
      const uniq = (d: string, v: string, key: (r: Row) => string | null) => {
        const seen = new Set<string>();
        for (const r of adam.datasets[d] ?? []) {
          const k = key(r);
          if (k === null) continue;
          if (seen.has(k)) out.push(at(d, r, v, `${d} duplicate ${k}`));
          seen.add(k);
        }
      };
      uniq('ADSL', 'USUBJID', (r) => String(r['USUBJID']));
      uniq('ADTTE', 'PARAMCD', (r) => `${String(r['USUBJID'])}|${String(r['PARAMCD'])}`);
      uniq('ADRS', 'PARAMCD', (r) =>
        r['PARAMCD'] === 'OVR' ? null : `${String(r['USUBJID'])}|${String(r['PARAMCD'])}`,
      );
      uniq('ADAE', 'AESEQ', (r) => `${String(r['USUBJID'])}|${String(r['AESEQ'])}`);
      uniq('ADRS', 'ADT', (r) =>
        r['PARAMCD'] !== 'OVR' ? null : `${String(r['USUBJID'])}|OVR|${String(r['ADT'])}`,
      );
      uniq(
        'ADTR',
        'ADT',
        (r) =>
          `${String(r['USUBJID'])}|${String(r['PARAMCD'])}|${String(r['ADT'])}|${String(r['DTYPE'])}`,
      );
      return out;
    },
  ),
  rule(
    'CL-A003',
    'ERROR',
    'Treatment dates are in order: RANDDT <= TRTSDT <= TRTEDT <= DCUTDT; TRTSDT is empty exactly when SAFFL = N.',
    ['data-spec §5.5 A06'],
    ['A06'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const [r, t0, t1, cut] = ['RANDDT', 'TRTSDT', 'TRTEDT', 'DCUTDT'].map((k) =>
          n(x.adsl[k]),
        ) as [number | null, number | null, number | null, number | null];
        if ((t0 === null) !== (x.adsl['SAFFL'] === 'N'))
          out.push(adsl(x, 'TRTSDT', 'TRTSDT vs SAFFL'));
        if (t0 === null) return;
        if (r === null || t1 === null || cut === null || !(r <= t0 && t0 <= t1 && t1 <= cut))
          out.push(adsl(x, 'TRTEDT', 'treatment date order'));
      }),
  ),
  rule(
    'CL-A004',
    'ERROR',
    'PFS is never longer than OS (AVAL) for an ITT subject.',
    ['data-spec §5.2', 'data-spec §5.5 A07'],
    ['A07'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        if (x.adsl['ITTFL'] !== 'Y') return;
        const pfs = x.param('ADTTE', 'PFS');
        const p = n(pfs?.['AVAL']);
        const o = n(x.param('ADTTE', 'OS')?.['AVAL']);
        if (p === null || o === null || p > o) {
          const msg = `PFS ${p} OS ${o}`;
          out.push(pfs ? at('ADTTE', pfs, 'AVAL', msg) : on('ADTTE', x.u, 'PARAMCD', 'PFS', msg));
        }
      }),
  ),
  rule(
    'CL-A005',
    'ERROR',
    'Death is consistent: DTHFL = Y exactly when DTHDT is given; a PFS death is on DTHDT, as is OS; the OS event is a death.',
    ['data-spec §5.5 A08'],
    ['A08'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const dth = n(x.adsl['DTHDT']);
        if ((x.adsl['DTHFL'] === 'Y') !== (dth !== null))
          out.push(adsl(x, 'DTHFL', 'DTHFL vs DTHDT'));
        const pfs = x.param('ADTTE', 'PFS');
        const os = x.param('ADTTE', 'OS');
        if (pfs?.['EVNTDESC'] === 'DEATH' && (pfs['ADT'] !== dth || os?.['ADT'] !== dth))
          out.push(at('ADTTE', pfs, 'ADT', 'PFS death date'));
        if (os && (os['CNSR'] === 0 || os['CNSR'] === 1) && (os['CNSR'] === 0) !== (dth !== null))
          out.push(at('ADTTE', os, 'CNSR', 'OS event vs death'));
      }),
  ),
  rule(
    'CL-A006',
    'ERROR',
    'The first progression is on or before death, and no response assessment is after death.',
    ['data-spec §5.5 A09'],
    ['A09'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const dth = n(x.adsl['DTHDT']);
        if (dth === null) return;
        const pd = pddt(x);
        if (pd !== null && pd > dth) out.push(adsl(x, 'DTHDT', 'PD after death'));
        for (const r of x.ds('ADRS'))
          if ((n(r['ADT']) ?? -Infinity) > dth) out.push(at('ADRS', r, 'ADT', 'ADRS after death'));
      }),
  ),
  rule(
    'CL-A007',
    'ERROR',
    'Adverse events: ASTDT >= TRTSDT; AENDT >= ASTDT; AEOUT = FATAL exactly when AESDTH = Y, and then AENDT = DTHDT.',
    ['data-spec §5.4', 'data-spec §5.5 A10'],
    ['A10'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const t0 = n(x.adsl['TRTSDT']);
        for (const r of x.ds('ADAE')) {
          const st = n(r['ASTDT']);
          const en = n(r['AENDT']);
          if (st === null) out.push(at('ADAE', r, 'ASTDT', 'ASTDT missing'));
          else if (t0 === null || st < t0) out.push(at('ADAE', r, 'ASTDT', 'AE before first dose'));
          if (en !== null && st !== null && en < st)
            out.push(at('ADAE', r, 'AENDT', 'AE ends before start'));
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y')) out.push(at('ADAE', r, 'AESDTH', 'AEOUT vs AESDTH'));
          if (fatal && en !== x.adsl['DTHDT'])
            out.push(at('ADAE', r, 'AENDT', 'fatal AE end != DTHDT'));
        }
      }),
  ),
  rule(
    'CL-A008',
    'ERROR',
    'BOR agrees with the best % change in tumour size (ADTR DTYPE = MINIMUM) and with every qualifying scan in the BOR window.',
    ['data-spec §5.3', 'data-spec §5.5 A11'],
    ['A11'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const borRec = x.param('ADRS', 'BOR');
        const bor = borRec?.['AVALC'];
        if (!borRec || bor === undefined) return;
        const best = x.ds('ADTR').find((r) => r['DTYPE'] === 'MINIMUM');
        const p = n(best?.['PCHG']);
        const where = (m: string) =>
          best ? at('ADTR', best, 'PCHG', m) : at('ADRS', borRec, 'AVALC', m);
        if (bor === 'CR' && p !== -100) out.push(where(`CR with best ${p}`));
        if (bor === 'PR' && (p === null || p > -30)) out.push(where(`PR with best ${p}`));
        if (p === -100 && bor !== 'CR' && bor !== 'PR') out.push(where(`-100 with ${String(bor)}`));
        // PCHG <= -30 at a scan whose response is not PD, within the BOR window -> CR / PR
        const ovr = new Map(
          x
            .ds('ADRS')
            .filter((r) => r['PARAMCD'] === 'OVR')
            .map((r) => [r['ADT'], r['AVALC']]),
        );
        const pd = pddt(x) ?? Infinity;
        const nact = n(x.adsl['NACTDT']);
        const end = Math.min(pd, nact === null ? Infinity : nact);
        for (const r of x.ds('ADTR')) {
          const pc = n(r['PCHG']);
          const adt = n(r['ADT']);
          if (r['DTYPE'] !== null || pc === null || adt === null || pc > -30 || adt > end) continue;
          if (ovr.get(adt) !== 'PD' && bor !== 'CR' && bor !== 'PR')
            out.push(at('ADTR', r, 'PCHG', `PCHG ${pc} at a non-PD scan, BOR ${String(bor)}`));
        }
      }),
  ),
  rule(
    'CL-A009',
    'ERROR',
    'CNSR is 0 (event) or 1 (censored).',
    ['data-spec §5.2', 'data-spec §5.5 A13'],
    ['A13'],
    ({ adam }) =>
      (adam.datasets['ADTTE'] ?? [])
        .filter((r) => r['CNSR'] !== 0 && r['CNSR'] !== 1)
        .map((r) => at('ADTTE', r, 'CNSR', `CNSR ${String(r['CNSR'])}`)),
  ),
  rule(
    'CL-A010',
    'ERROR',
    'An event (CNSR = 0) is a DISEASE PROGRESSION or a DEATH.',
    ['data-spec §5.2', 'data-spec §5.5 A13'],
    ['A13'],
    ({ adam }) =>
      (adam.datasets['ADTTE'] ?? [])
        .filter(
          (r) =>
            r['CNSR'] === 0 && r['EVNTDESC'] !== 'DISEASE PROGRESSION' && r['EVNTDESC'] !== 'DEATH',
        )
        .map((r) => at('ADTTE', r, 'EVNTDESC', `event ${String(r['EVNTDESC'])}`)),
  ),
  rule(
    'CL-A011',
    'ERROR',
    'Time-to-event AVAL is at least 1 day.',
    ['data-spec §5.2', 'data-spec §5.5 A13'],
    ['A13'],
    ({ adam }) =>
      (adam.datasets['ADTTE'] ?? [])
        .filter((r) => (n(r['AVAL']) ?? 0) < 1)
        .map((r) => at('ADTTE', r, 'AVAL', `AVAL ${String(r['AVAL'])}`)),
  ),
  rule(
    'CL-A012',
    'ERROR',
    'A DOR record exists exactly when BOR is CR or PR, and it starts at least 42 days after randomization.',
    ['data-spec §5.2', 'data-spec §5.5 A14'],
    ['A14'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const bor = x.param('ADRS', 'BOR')?.['AVALC'];
        const dor = x.param('ADTTE', 'DOR');
        if ((bor === 'CR' || bor === 'PR') !== (dor !== undefined))
          out.push(on('ADTTE', x.u, 'PARAMCD', 'DOR', 'DOR vs BOR'));
        const r = n(x.adsl['RANDDT']);
        if (dor && (r === null || (n(dor['STARTDT']) ?? 0) < r + 42))
          out.push(at('ADTTE', dor, 'STARTDT', 'DOR start'));
      }),
  ),
  rule(
    'CL-A013',
    'ERROR',
    'New anticancer therapy starts after the last dose (after randomization when never dosed).',
    ['data-spec §5.5 A15'],
    ['A15'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        if (x.adsl['ITTFL'] !== 'Y') return;
        const nact = n(x.adsl['NACTDT']);
        if (nact === null) return;
        const after = n(x.adsl['TRTEDT']) ?? n(x.adsl['RANDDT']);
        if (after === null || nact <= after) out.push(adsl(x, 'NACTDT', 'NACTDT too early'));
      }),
  ),
  rule(
    'CL-A014',
    'WARNING',
    'At most 10% of ITT subjects start new anticancer therapy before progression.',
    ['study-design §5.2', 'data-spec §5.5 A15'],
    ['A15'],
    (_, ctx) => {
      let itt = 0;
      let early = 0;
      for (const x of ctx.adamSubjects()) {
        if (x.adsl['ITTFL'] !== 'Y') continue;
        itt += 1;
        const nact = n(x.adsl['NACTDT']);
        if (nact === null) continue;
        const pd = pddt(x);
        if (pd === null || nact < pd) early += 1;
      }
      return itt === 0 || early / itt > 0.1
        ? [on('ADSL', null, 'NACTDT', early, `${early} of ${itt} start new therapy before PD`)]
        : [];
    },
  ),
  rule(
    'CL-A015',
    'ERROR',
    'Populations nest: SAFFL = Y implies ITTFL = Y; ITTFL = RANDFL; RSEVALFL = Y implies ITTFL = Y.',
    ['data-spec §5.0', 'data-spec §5.5 A16'],
    ['A16'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const r = x.adsl;
        if (r['SAFFL'] === 'Y' && r['ITTFL'] !== 'Y') out.push(adsl(x, 'SAFFL', 'SAFFL'));
        if (r['ITTFL'] !== r['RANDFL']) out.push(adsl(x, 'ITTFL', 'ITTFL'));
        if (r['RSEVALFL'] === 'Y' && r['ITTFL'] !== 'Y') out.push(adsl(x, 'RSEVALFL', 'RSEVALFL'));
      }),
  ),
  rule(
    'CL-A016',
    'WARNING',
    'The strata as randomized agree with RASSTAT / PRIMSIDE / ECOGBL for at least 97% of ITT.',
    ['study-design §1', 'study-design §7 item 14', 'data-spec §5.5 A17'],
    ['A17'],
    ({ adam }) => {
      const itt = (adam.datasets['ADSL'] ?? []).filter((r) => r['ITTFL'] === 'Y');
      const bad = itt.filter(
        (r) =>
          r['STRAT1R'] !== `RAS ${String(r['RASSTAT'])}` ||
          r['STRAT2R'] !== r['PRIMSIDE'] ||
          r['STRAT3R'] !== String(r['ECOGBL']),
      ).length;
      return itt.length === 0 || bad / itt.length > 0.03
        ? [on('ADSL', null, 'STRAT1R', bad, `${bad} of ${itt.length} mis-stratified`)]
        : [];
    },
  ),
  rule(
    'CL-A017',
    'ERROR',
    'BRAFSTAT = MUTANT implies RASSTAT = WILD-TYPE; every ITT subject is MSS.',
    ['study-design §1.1', 'study-design §5.1', 'data-spec §5.5 A18'],
    ['A18'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const r = x.adsl;
        if (r['BRAFSTAT'] === 'MUTANT' && r['RASSTAT'] !== 'WILD-TYPE')
          out.push(adsl(x, 'BRAFSTAT', 'BRAF with RAS'));
        if (r['ITTFL'] === 'Y' && r['MSISTAT'] !== 'MSS')
          out.push(adsl(x, 'MSISTAT', 'ITT not MSS'));
      }),
  ),
  rule(
    'CL-A018',
    'ERROR',
    'Screen failures (RANDFL = N) have no planned arm or treatment and no ADTTE / ADRS / ADTR / ADAE records.',
    ['data-spec §5.5 A19'],
    ['A19'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        if (x.adsl['RANDFL'] !== 'N') return;
        if (x.adsl['TRT01P'] !== null) out.push(adsl(x, 'TRT01P', 'screen failure with TRT01P'));
        if (x.adsl['ARM'] !== null) out.push(adsl(x, 'ARM', 'screen failure with ARM'));
        for (const d of ['ADTTE', 'ADRS', 'ADTR', 'ADAE'])
          for (const r of x.ds(d)) out.push(at(d, r, null, `screen failure has ${d}`));
      }),
  ),
  rule(
    'CL-A019',
    'ERROR',
    'DCSREAS = DEATH exactly when DTHFL = Y.',
    ['data-spec §5.5 A24'],
    ['A24'],
    ({ adam }) =>
      (adam.datasets['ADSL'] ?? [])
        .filter((r) => (r['DCSREAS'] === 'DEATH') !== (r['DTHFL'] === 'Y'))
        .map((r) => at('ADSL', r, 'DCSREAS', 'DCSREAS vs DTHFL')),
  ),
  rule(
    'CL-A020',
    'ERROR',
    'The last dose is on or before death (TRTEDT <= DTHDT).',
    ['data-spec §5.5 A21'],
    ['A21'],
    ({ adam }) =>
      (adam.datasets['ADSL'] ?? [])
        .filter((r) => {
          const t = n(r['TRTEDT']);
          const d = n(r['DTHDT']);
          return t !== null && d !== null && t > d;
        })
        .map((r) => at('ADSL', r, 'TRTEDT', 'dosed after death')),
  ),
  rule(
    'CL-A021',
    'ERROR',
    'DTHCAUS = ADVERSE EVENT exactly when an ADAE record has AEOUT = FATAL.',
    ['data-spec §5.5 A23'],
    ['A23'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const fatal = x.ds('ADAE').some((r) => r['AEOUT'] === 'FATAL');
        if ((x.adsl['DTHCAUS'] === 'ADVERSE EVENT') !== fatal)
          out.push(adsl(x, 'DTHCAUS', 'DTHCAUS vs fatal AE'));
      }),
  ),
  rule(
    'CL-A022',
    'ERROR',
    'The last date known alive is given, on or before death and on or before the cut-off.',
    ['data-spec §5.0', 'data-spec §5.5 A25'],
    ['A25'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const l = n(x.adsl['LSTALVDT']);
        const dth = n(x.adsl['DTHDT']);
        if (l === null) return void out.push(adsl(x, 'LSTALVDT', 'no LSTALVDT'));
        if ((dth !== null && l > dth) || l > (n(x.adsl['DCUTDT']) ?? -Infinity))
          out.push(adsl(x, 'LSTALVDT', 'LSTALVDT late'));
      }),
  ),
  rule(
    'CL-A023',
    'ERROR',
    'Treatment stopped for ADVERSE EVENT has an ADAE record with AEACN = DRUG WITHDRAWN.',
    ['data-spec §5.5 A26'],
    ['A26'],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        if (
          x.adsl['DCTREAS'] === 'ADVERSE EVENT' &&
          !x.ds('ADAE').some((r) => r['AEACN'] === 'DRUG WITHDRAWN')
        )
          out.push(adsl(x, 'DCTREAS', 'AE discontinuation without DRUG WITHDRAWN'));
      }),
  ),
  rule(
    'CL-A024',
    'ERROR',
    'The start of new anticancer therapy is the start of the first subsequent line (NACTDT = SUBL2SDT).',
    ['data-spec §5.5 A31'],
    ['A31'],
    ({ adam }) =>
      (adam.datasets['ADSL'] ?? [])
        .filter((r) => r['NACTDT'] !== r['SUBL2SDT'])
        .map((r) => at('ADSL', r, 'NACTDT', 'NACTDT != SUBL2SDT')),
  ),
  rule(
    'CL-A025',
    'ERROR',
    'BIOLCAT = ANTI-EGFR exactly when RAS and BRAF are wild-type and the primary is left-sided (source data).',
    ['study-design §1', 'study-design §5.1', 'study-design §7 item 21', 'data-spec §5.5 A32'],
    ['A32'],
    ({ adam }) =>
      (adam.datasets['ADSL'] ?? [])
        .filter((r) => r['ITTFL'] === 'Y')
        .filter(
          (r) =>
            (r['BIOLCAT'] === 'ANTI-EGFR') !==
            (r['RASSTAT'] === 'WILD-TYPE' &&
              r['BRAFSTAT'] === 'WILD-TYPE' &&
              r['PRIMSIDE'] === 'LEFT'),
        )
        .map((r) => at('ADSL', r, 'BIOLCAT', `biologic ${String(r['BIOLOGIC'])}`)),
  ),
  rule(
    'CL-A026',
    'ERROR',
    'TRTEMFL = Y exactly when SAFFL = Y and TRTSDT <= ASTDT <= TRTEDT + 30.',
    ['data-spec §5.4'],
    [],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const t0 = n(x.adsl['TRTSDT']);
        const t1 = n(x.adsl['TRTEDT']);
        for (const r of x.ds('ADAE')) {
          const st = n(r['ASTDT']);
          const want =
            x.adsl['SAFFL'] === 'Y' &&
            t0 !== null &&
            t1 !== null &&
            st !== null &&
            st >= t0 &&
            st <= t1 + 30;
          if ((r['TRTEMFL'] === 'Y') !== want) out.push(at('ADAE', r, 'TRTEMFL', 'TRTEMFL'));
        }
      }),
  ),
  rule(
    'CL-A027',
    'ERROR',
    'Worst-grade flags: one AOCCIFL per subject, one AOCCPIFL per term and one AOCCSIFL per group, each on a TEAE record with the worst grade.',
    ['data-spec §5.4'],
    [],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const all = x.ds('ADAE');
        const te = all.filter((r) => r['TRTEMFL'] === 'Y');
        const worst = Math.max(...te.map((r) => n(r['ATOXGRN']) ?? 0));
        const fl = all.filter((r) => r['AOCCIFL'] === 'Y');
        if (fl.length !== (te.length > 0 ? 1 : 0) || (fl[0] && fl[0]['ATOXGRN'] !== worst))
          out.push(on('ADAE', x.u, 'AOCCIFL', null, 'AOCCIFL'));
        for (const [by, flag] of [
          ['AEDECOD', 'AOCCPIFL'],
          ['AEBODSYS', 'AOCCSIFL'],
        ] as const) {
          for (const g of new Set(te.map((r) => r[by]))) {
            const t = te.filter((r) => r[by] === g);
            const p = t.filter((r) => r[flag] === 'Y');
            const w = Math.max(...t.map((r) => n(r['ATOXGRN']) ?? 0));
            if (p.length !== 1 || p[0]?.['ATOXGRN'] !== w)
              out.push(on('ADAE', x.u, flag, g, `${flag} ${String(g)}`));
          }
          for (const r of all)
            if (r[flag] === 'Y' && r['TRTEMFL'] !== 'Y')
              out.push(at('ADAE', r, flag, `${flag} on a non-TEAE record`));
        }
      }),
  ),
  rule(
    'CL-A028',
    'ERROR',
    'Required ADaM variables (Core = Req) are never empty.',
    ['spec/adam.json', 'data-spec §5.0'],
    [],
    ({ adam }) => {
      const out: Finding[] = [];
      for (const r0 of A.rules) {
        if (r0.core !== 'Req') continue;
        for (const r of adam.datasets[r0.dataset] ?? [])
          if (r[r0.variable] === null || r[r0.variable] === undefined || r[r0.variable] === '')
            out.push(at(r0.dataset, r, r0.variable, `${r0.dataset}.${r0.variable} is empty`));
      }
      return out;
    },
  ),
  rule(
    'CL-A029',
    'ERROR',
    'Arms are given where the population needs them: ITT subjects have ARM and TRT01P, safety subjects ACTARM and TRT01A; a randomized subject who was never treated has no ACTARM / TRT01A, and ARMNRS gives the reason for every empty arm.',
    ['spec/adam.json', 'data-spec §5.0'],
    [],
    (_, ctx) =>
      perSubject(ctx.adamSubjects(), (x, out) => {
        const r = x.adsl;
        const has = (v: string) => r[v] !== null && r[v] !== undefined && r[v] !== '';
        if (r['ITTFL'] === 'Y')
          for (const v of ['ARM', 'TRT01P'])
            if (!has(v)) out.push(adsl(x, v, `ITT subject without ${v}`));
        if (r['SAFFL'] === 'Y') {
          for (const v of ['ACTARM', 'TRT01A'])
            if (!has(v)) out.push(adsl(x, v, `safety subject without ${v}`));
          if (has('ARMNRS')) out.push(adsl(x, 'ARMNRS', 'ARMNRS for a treated subject'));
        }
        if (r['RANDFL'] === 'Y' && r['SAFFL'] === 'N')
          for (const v of ['ACTARM', 'TRT01A'])
            if (has(v)) out.push(adsl(x, v, `${v} for a subject never treated`));
        const want =
          r['RANDFL'] === 'N'
            ? 'SCREEN FAILURE'
            : r['SAFFL'] === 'N'
              ? 'ASSIGNED, NOT TREATED'
              : null;
        if (want !== null && r['ARMNRS'] !== want)
          out.push(adsl(x, 'ARMNRS', `ARMNRS ${String(r['ARMNRS'])}, expected ${want}`));
      }),
  ),
  rule(
    'CL-A030',
    'ERROR',
    'Coded ADaM values are in their lists: PARAMCD / PARAM per dataset, response values, event and censoring descriptions, flags (Y / N), DTYPE and the biomarker statuses.',
    ['data-spec §5.0', 'data-spec §5.2', 'data-spec §5.3'],
    [],
    ({ adam }) => {
      const out: Finding[] = [];
      const params = new Map<string, Map<string, string>>();
      for (const d of A.datasets)
        for (const p of d.parameters ?? [])
          (params.get(d.dataset) ?? params.set(d.dataset, new Map()).get(d.dataset)!).set(
            String(p.PARAMCD),
            String(p.PARAM),
          );
      for (const r0 of A.rules)
        if (r0.variable === 'PARAMCD' && r0.op === 'const') {
          const name = A.rules.find((x) => x.dataset === r0.dataset && x.variable === 'PARAM');
          params.set(
            r0.dataset,
            new Map([[String(r0.params?.['value']), String(name?.params?.['value'])]]),
          );
        }
      const LISTS: Record<string, Record<string, readonly (string | null)[]>> = {
        ADSL: {
          RASSTAT: ['MUTANT', 'WILD-TYPE', null],
          BRAFSTAT: ['MUTANT', 'WILD-TYPE', null],
          MSISTAT: ['MSS', 'MSI-H', null],
        },
        ADRS: { AVALC: ['CR', 'PR', 'SD', 'PD', 'NE', 'NON-CR/NON-PD'] },
        ADTR: { DTYPE: ['MINIMUM', null] },
        ADGF: { AVALC: ['MISSENSE', 'TRUNCATING', 'AMPLIFICATION', 'NONE'] },
        ADTTE: {
          EVNTDESC: [
            'DISEASE PROGRESSION',
            'DEATH',
            'EVENT AFTER >= 2 MISSED ASSESSMENTS',
            'LAST ADEQUATE ASSESSMENT',
            'NO POST-BASELINE ASSESSMENT',
            'NEW ANTICANCER THERAPY BEFORE PD',
            'LAST KNOWN ALIVE',
          ],
          CNSDTDSC: ['LAST ADEQUATE ASSESSMENT', 'RANDOMIZATION', 'LAST KNOWN ALIVE', null],
        },
      };
      for (const [d, rows] of Object.entries(adam.datasets)) {
        const ps = params.get(d);
        for (const r of rows) {
          if (ps) {
            const name = ps.get(String(r['PARAMCD']));
            if (name === undefined)
              out.push(at(d, r, 'PARAMCD', `${d}.PARAMCD = ${String(r['PARAMCD'])}`));
            else if (r['PARAM'] !== name)
              out.push(at(d, r, 'PARAM', `${d}.PARAM = ${String(r['PARAM'])}`));
          }
          for (const [k, v] of Object.entries(r)) {
            const list = LISTS[d]?.[k];
            if (list && !list.includes(v as string | null))
              out.push(at(d, r, k, `${d}.${k} = ${String(v)}`));
            if (k.endsWith('FL') && v !== null && v !== 'Y' && v !== 'N')
              out.push(at(d, r, k, `${d}.${k} = ${String(v)}`));
          }
        }
      }
      return out;
    },
  ),
  rule(
    'CL-A031',
    'ERROR',
    'ADGF has exactly one record per panel gene for every ITT subject and none for anyone else, and agrees with ADSL: a KRAS or NRAS alteration exactly when RASSTAT = MUTANT, a BRAF alteration exactly when BRAFSTAT = MUTANT.',
    ['data-spec §5.0 ADGF', 'data-spec §5.5 A37'],
    ['A37'],
    (_, ctx) => {
      const genes = (A.datasets.find((d) => d.dataset === 'ADGF')?.parameters ?? []).map(
        (p) => p.PARAMCD,
      );
      return perSubject(ctx.adamSubjects(), (x, out) => {
        const rows = x.ds('ADGF');
        if (x.adsl['ITTFL'] !== 'Y') {
          if (rows.length > 0)
            out.push(adsl(x, 'ITTFL', `${rows.length} ADGF records outside ITT`));
          return;
        }
        for (const g of genes) {
          const n = rows.filter((r) => r['PARAMCD'] === g).length;
          if (n !== 1) out.push(on('ADGF', x.u, 'PARAMCD', g, `${g}: ${n} ADGF records`));
        }
        const altered = (g: string) =>
          rows.some((r) => r['PARAMCD'] === g && r['AVALC'] !== 'NONE' && r['AVALC'] !== null);
        const ras = altered('KRAS') || altered('NRAS');
        if ((x.adsl['RASSTAT'] === 'MUTANT') !== ras)
          out.push(
            adsl(x, 'RASSTAT', `RASSTAT ${String(x.adsl['RASSTAT'])}, ADGF RAS altered ${ras}`),
          );
        if ((x.adsl['BRAFSTAT'] === 'MUTANT') !== altered('BRAF'))
          out.push(
            adsl(
              x,
              'BRAFSTAT',
              `BRAFSTAT ${String(x.adsl['BRAFSTAT'])}, ADGF BRAF altered ${altered('BRAF')}`,
            ),
          );
      });
    },
  ),
];
