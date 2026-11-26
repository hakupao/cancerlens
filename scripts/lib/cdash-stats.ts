import { daysFromCivil, parseCrfDate } from '../../src/pipeline/generate/dates.ts';
import type { CdashData } from '../../src/pipeline/generate/index.ts';

/**
 * Distribution check of a generated CDASH dataset against the targets of study-design §5.1 and
 * §6 that can be measured on raw CDASH records. Everything is recomputed from the forms; nothing
 * is read from the generator's internal state. Quantities that need the ADaM derivations or the
 * statistics engine (HR, p, medians, PFS censoring rules) are listed as "needs ADaM / statistics engine".
 */
type Row = Record<string, string | number | null>;
export interface StatRow {
  id: string;
  metric: string;
  value: string;
  target: string;
  pass: boolean | null; // null: not judged at the CDASH layer
  note?: string;
}

const d = (s: unknown): number => {
  const v = typeof s === 'string' ? parseCrfDate(s) : null;
  if (v === null) throw new Error(`bad date ${String(s)}`);
  return v;
};
const key = (r: Row) => `${r['SITEID']}-${r['SUBJID']}`;
const pct = (n: number, of: number) => (of === 0 ? 0 : (100 * n) / of);
const f1 = (x: number) => x.toFixed(1);
const median = (xs: number[]) => {
  const a = xs.slice().sort((x, y) => x - y);
  const n = a.length;
  return n % 2 ? (a[(n - 1) / 2] as number) : ((a[n / 2 - 1] as number) + (a[n / 2] as number)) / 2;
};
const groupBy = (rows: Row[]) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
};

const RIGHT = new Set(['CECUM', 'COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE']);

/** BOR (unconfirmed) from investigator overall responses, as data-spec §5.3 describes. */
export function bestOverallResponse(
  ovr: { date: number; res: string }[],
  rand: number,
  nact: number | null,
): string {
  const pd = ovr.find((o) => o.res === 'PD')?.date ?? null;
  const limit = Math.min(pd ?? Infinity, nact === null ? Infinity : nact - 1);
  const win = ovr.filter((o) => o.date <= limit);
  if (win.some((o) => o.res === 'CR')) return 'CR';
  if (win.some((o) => o.res === 'PR')) return 'PR';
  if (win.some((o) => o.res === 'SD' && o.date - rand + 1 >= 42)) return 'SD';
  if (pd !== null && pd <= limit) return 'PD';
  return 'NE';
}

export function distribution(data: CdashData): StatRow[] {
  const F = data.forms as unknown as Record<string, Row[]>;
  const rows: StatRow[] = [];
  const add = (
    id: string,
    metric: string,
    value: number | string,
    target: string,
    lo?: number,
    hi?: number,
    note?: string,
  ) =>
    rows.push({
      id,
      metric,
      value: typeof value === 'number' ? f1(value) : value,
      target,
      pass:
        lo === undefined || typeof value !== 'number'
          ? null
          : value >= lo && value <= (hi ?? Infinity),
      ...(note ? { note } : {}),
    });

  const screened = F['F01'] as Row[];
  const rand = groupBy(F['F08'] as Row[]);
  const itt = [...rand.keys()];
  const n = itt.length;
  const arm = (k: string) => (rand.get(k) as Row[])[0]?.['ARMCD'] as string;
  const randDate = (k: string) => d((rand.get(k) as Row[])[0]?.['DSSTDAT']);
  const nKvr = itt.filter((k) => arm(k) === 'KVR').length;
  const sfRows = (F['F17'] as Row[]).filter((r) => !rand.has(key(r)));
  add('5.1', 'Screened', screened.length, '560–620', 560, 620);
  add('5.1', 'Screen-failure rate (%)', pct(sfRows.length, screened.length), '18–25', 18, 25);
  const ieFail = (F['F03'] as Row[]).filter((r) => r['IEYN'] === 'Y' && !rand.has(key(r)));
  const msi = ieFail.filter((r) => r['IETESTCD'] === 'EX01').length;
  add(
    '5.1',
    'MSI-H / dMMR screen failures (% of screened)',
    pct(msi, screened.length),
    '≈ 4–5',
    3,
    6,
  );
  const reasons = new Map<string, number>();
  for (const r of ieFail)
    reasons.set(r['IETESTCD'] as string, (reasons.get(r['IETESTCD'] as string) ?? 0) + 1);
  const wd = sfRows.filter((r) => r['DSDECOD'] === 'WITHDRAWAL BY SUBJECT').length;
  add(
    '5.1',
    'Screen-failure reasons',
    [...[...reasons].sort(), ['consent withdrawn', wd]].map(([k, v]) => `${k} ${v}`).join(', '),
    'mixture of 6 kinds',
  );
  add('T1', 'Randomized N', n, '460–472', 460, 472);
  add(
    'T2',
    'abs(n(KVR) − n(SOC))',
    Math.abs(2 * nKvr - n),
    '1–8',
    1,
    8,
    `KVR ${nKvr} / SOC ${n - nKvr}`,
  );
  const ex = groupBy(F['F12'] as Row[]);
  const treated = itt.filter((k) => ex.has(k));
  add('5.1', 'Randomized but never treated (% ITT)', pct(n - treated.length, n), '0.5–2', 0.5, 2);

  // Demographics (age as data-spec M-AGE: birth day imputed to the 1st, at consent).
  const dm = new Map(screened.map((r) => [key(r), r]));
  const consent = new Map((F['F02'] as Row[]).map((r) => [key(r), d(r['DSSTDAT'])]));
  const ages = itt.map((k) => {
    const r = dm.get(k) as Row;
    const b = daysFromCivil(r['BRTHYY'] as number, r['BRTHMO'] as number, 1);
    const c = consent.get(k) as number;
    const cy = Math.floor((c - b) / 365.2425);
    return cy;
  });
  add('5.1', 'Age median', median(ages), '61–65', 61, 65);
  add(
    '5.1',
    'Age range',
    `${Math.min(...ages)}–${Math.max(...ages)}`,
    'within 25–86',
    undefined,
    undefined,
  );
  rows[rows.length - 1]!.pass = Math.min(...ages) >= 25 && Math.max(...ages) <= 86;
  add('5.1', 'Age ≥ 65 (%)', pct(ages.filter((a) => a >= 65).length, n), '35–48', 35, 48);
  add(
    '5.1',
    'Male (%)',
    pct(itt.filter((k) => dm.get(k)?.['SEX'] === 'M').length, n),
    '52–62',
    52,
    62,
  );
  const ecog = new Map(
    (F['F06'] as Row[]).map((r) => [key(r), (r['RSORRES'] as string).startsWith('Fully') ? 0 : 1]),
  );
  add('5.1', 'ECOG 0 (%)', pct(itt.filter((k) => ecog.get(k) === 0).length, n), '50–62', 50, 62);
  add('5.1', 'ECOG 1 (%)', pct(itt.filter((k) => ecog.get(k) === 1).length, n), '38–50', 38, 50);

  const gf = groupBy(F['F07'] as Row[]);
  const has = (k: string, sym: string) =>
    (gf.get(k) ?? []).some((r) => r['GFSYM'] === sym && r['GFORRES'] === 'DETECTED');
  const mh = groupBy(F['F04'] as Row[]);
  const site = (k: string) => (mh.get(k) as Row[])[0]?.['MHLOC'] as string;
  const right = (k: string) => RIGHT.has(site(k));
  const rasMut = (k: string) => has(k, 'KRAS') || has(k, 'NRAS');
  const R = itt.filter(right);
  const Lft = itt.filter((k) => !right(k));
  add(
    '5.1',
    'RAS mutant (%)',
    pct(itt.filter(rasMut).length, n),
    '36–46',
    36,
    46,
    `left ${f1(pct(Lft.filter(rasMut).length, Lft.length))} / right ${f1(pct(R.filter(rasMut).length, R.length))} (right > left required)`,
  );
  const brafK = itt.filter((k) => has(k, 'BRAF'));
  add(
    '5.1',
    'BRAF V600E (%)',
    pct(brafK.length, n),
    '6–11',
    6,
    11,
    `left ${f1(pct(Lft.filter((k) => has(k, 'BRAF')).length, Lft.length))} / right ${f1(pct(R.filter((k) => has(k, 'BRAF')).length, R.length))}; in RAS mutant: ${brafK.filter(rasMut).length}`,
  );
  const mss = itt.filter((k) =>
    (gf.get(k) ?? []).some((r) => r['GFORRES'] === 'MSI-Stable'),
  ).length;
  add('5.1', 'MSS / pMMR among randomized (%)', pct(mss, n), '100', 100, 100);
  add('5.1', 'Right-sided primary (%)', pct(R.length, n), '22–32', 22, 32);
  add(
    '5.1',
    'Rectum (% of all)',
    pct(itt.filter((k) => site(k) === 'RECTUM').length, n),
    '25–35',
    25,
    35,
  );
  const dx = (r: Row) => {
    const s = r['MHSTDAT'] as string;
    return d(s.startsWith('UN') ? `15${s.slice(2)}` : s);
  };
  const sync = itt.filter((k) => {
    const [init, met] = mh.get(k) as Row[];
    return dx(met as Row) - dx(init as Row) <= 90;
  });
  add('5.1', 'Synchronous metastases (%)', pct(sync.length, n), '55–70', 55, 70);
  const cmPrior = groupBy(F['F14'] as Row[]);
  const meta = itt.filter((k) => !sync.includes(k));
  const adj = meta.filter((k) => (cmPrior.get(k) ?? []).some((r) => r['CMYN'] === 'Y'));
  add(
    '5.1',
    'Prior adjuvant chemotherapy (% of metachronous)',
    pct(adj.length, meta.length),
    '60–85',
    60,
    85,
  );
  const tu = groupBy((F['F09'] as Row[]).filter((r) => r['VISIT'] === 'SCREENING'));
  const organs = (k: string) => new Set((tu.get(k) ?? []).map((r) => r['TULOC'] as string));
  add(
    '5.1',
    'Liver metastases (%)',
    pct(itt.filter((k) => organs(k).has('LIVER')).length, n),
    '60–75',
    60,
    75,
  );
  add(
    '5.1',
    'Liver-only (%)',
    pct(itt.filter((k) => organs(k).has('LIVER') && organs(k).size === 1).length, n),
    '20–30',
    20,
    30,
  );
  add(
    '5.1',
    '≥ 2 metastatic organ sites (%)',
    pct(itt.filter((k) => organs(k).size >= 2).length, n),
    '45–60',
    45,
    60,
  );
  const r0 = (k: string) => (rand.get(k) as Row[])[0] as Row;
  add(
    '5.1',
    'FOLFOX (%)',
    pct(itt.filter((k) => r0(k)['CHEMOBB'] === 'FOLFOX').length, n),
    '60–75',
    60,
    75,
  );
  const egfr = itt.filter((k) => r0(k)['BIOLOGIC'] !== 'BEVACIZUMAB');
  add(
    '5.1',
    'Anti-EGFR (%)',
    pct(egfr.length, n),
    '37–49',
    37,
    49,
    `cetuximab ${egfr.filter((k) => r0(k)['BIOLOGIC'] === 'CETUXIMAB').length} : panitumumab ${egfr.filter((k) => r0(k)['BIOLOGIC'] === 'PANITUMUMAB').length}`,
  );
  add('5.1', 'Bevacizumab (%)', pct(n - egfr.length, n), '51–63', 51, 63);
  const region = new Map(data.meta.sites.map((s) => [s.SITEID, s.REGION]));
  for (const reg of ['NORTH AMERICA', 'EUROPE', 'ASIA-PACIFIC']) {
    add(
      '5.1',
      `Region ${reg} (%)`,
      pct(itt.filter((k) => region.get(k.slice(0, 3)) === reg).length, n),
      '25–40',
      25,
      40,
    );
  }
  const misStrat = itt.filter((k) => {
    const r = r0(k);
    return (
      (r['STRATRAS'] === 'RAS MUTANT') !== rasMut(k) ||
      (r['STRATSID'] === 'RIGHT') !== right(k) ||
      r['STRATECO'] !== String(ecog.get(k))
    );
  });
  add('A17', 'Mis-stratified (% ITT)', pct(misStrat.length, n), '1–3 (planned)', 1, 3);

  // Response (approximate BOR from investigator OVR; final BOR is derived in ADaM).
  const rs = groupBy((F['F11'] as Row[]).filter((r) => r['RSTEST'] === 'Overall Response'));
  const sub = groupBy(F['F15'] as Row[]);
  const nact = (k: string) => {
    const l2 = (sub.get(k) ?? []).find((r) => r['CMSCAT'] === 'LINE 2');
    return l2 ? d(l2['CMSTDAT']) : null;
  };
  const bor = new Map(
    itt.map((k) => [
      k,
      bestOverallResponse(
        (rs.get(k) ?? [])
          .map((r) => ({ date: d(r['VISDAT']), res: r['RSORRES'] as string }))
          .sort((a, b) => a.date - b.date),
        randDate(k),
        nact(k),
      ),
    ]),
  );
  const tr = groupBy((F['F10'] as Row[]).filter((r) => r['TRTEST'] === 'Longest Diameter'));
  const bestPchg = (k: string): number | null => {
    const byVisit = new Map<string, { date: number; sum: number | null }>();
    for (const r of tr.get(k) ?? []) {
      const v = r['VISIT'] as string;
      const cur = byVisit.get(v) ?? { date: d(r['VISDAT']), sum: 0 };
      cur.sum = cur.sum === null || r['TRORRES'] === null ? null : cur.sum + Number(r['TRORRES']);
      byVisit.set(v, cur);
    }
    const base = byVisit.get('SCREENING')?.sum as number;
    const pdDate = (rs.get(k) ?? []).find((r) => r['RSORRES'] === 'PD');
    const lim = Math.min(pdDate ? d(pdDate['VISDAT']) : Infinity, (nact(k) ?? Infinity) - 1);
    const post = [...byVisit.entries()].filter(
      ([v, x]) => v !== 'SCREENING' && x.sum !== null && x.date <= lim,
    );
    if (post.length === 0) return null;
    return Math.min(
      ...post.map(([, x]) => Math.round((1000 * ((x.sum as number) - base)) / base) / 10),
    );
  };
  for (const a of ['SOC', 'KVR'] as const) {
    const ks = itt.filter((k) => arm(k) === a);
    const c = (b: string) => ks.filter((k) => bor.get(k) === b).length;
    const orr = pct(c('CR') + c('PR'), ks.length);
    const T = a === 'SOC' ? ['50–62', 50, 62] : ['60–75', 60, 75];
    add(
      'T12',
      `ORR ${a} (%) [approx]`,
      orr,
      T[0] as string,
      T[1] as number,
      T[2] as number,
      'BOR rule of data-spec §5.3 applied to investigator OVR; final value from ADRS (ADaM)',
    );
    add(
      '5.3',
      `CR ${a} (%)`,
      pct(c('CR'), ks.length),
      a === 'SOC' ? '1–5' : '2–6',
      a === 'SOC' ? 1 : 2,
      a === 'SOC' ? 5 : 6,
    );
    add(
      '5.3',
      `PD as BOR ${a} (%)`,
      pct(c('PD'), ks.length),
      a === 'SOC' ? '5–12' : '4–10',
      a === 'SOC' ? 5 : 4,
      a === 'SOC' ? 12 : 10,
    );
    add('5.3', `NE ${a} (%)`, pct(c('NE'), ks.length), '3–8', 3, 8);
    const bp = ks.map(bestPchg);
    add(
      '5.3',
      `Best % change ≤ −30 ${a} (%)`,
      pct(bp.filter((x) => x !== null && x <= -30).length, ks.length),
      `≈ ORR ± 3 (${f1(orr)})`,
      orr - 3,
      orr + 3,
    );
    add(
      '5.3',
      `Best % change > +20 ${a} (%)`,
      pct(bp.filter((x) => x !== null && x > 20).length, ks.length),
      a === 'SOC' ? '3–10' : '2–8',
      a === 'SOC' ? 3 : 2,
      a === 'SOC' ? 10 : 8,
    );
  }
  const orrOf = (a: string) => {
    const ks = itt.filter((k) => arm(k) === a);
    return pct(ks.filter((k) => ['CR', 'PR'].includes(bor.get(k) as string)).length, ks.length);
  };
  add('T12', 'ORR difference (points) [approx]', orrOf('KVR') - orrOf('SOC'), '8–18', 8, 18);

  // Safety (TEAE window: first dose .. last dose + 30).
  const ae = groupBy((F['F13'] as Row[]).filter((r) => r['AEYN'] === 'Y'));
  const firstLast = (k: string) => {
    const ds = (ex.get(k) ?? []).map((r) => d(r['EXSTDAT']));
    return [Math.min(...ds), Math.max(...ds)] as const;
  };
  const teae = (k: string) => {
    const [f, l] = firstLast(k);
    return (ae.get(k) ?? []).filter((r) => d(r['AESTDAT']) >= f && d(r['AESTDAT']) <= l + 30);
  };
  const safety = (a: string) => treated.filter((k) => arm(k) === a);
  for (const a of ['SOC', 'KVR'] as const) {
    const ks = safety(a);
    add(
      'T16',
      `Any-grade TEAE ${a} (%)`,
      pct(ks.filter((k) => teae(k).length > 0).length, ks.length),
      '≥ 90',
      90,
      100,
    );
    add(
      'T17',
      `Grade ≥ 3 TEAE ${a} (%)`,
      pct(ks.filter((k) => teae(k).some((r) => Number(r['AETOXGR']) >= 3)).length, ks.length),
      a === 'SOC' ? '64–84' : '70–88',
      a === 'SOC' ? 64 : 70,
      a === 'SOC' ? 84 : 88,
    );
    add(
      '5.4',
      `Serious TEAE ${a} (%)`,
      pct(ks.filter((k) => teae(k).some((r) => r['AESER'] === 'Y')).length, ks.length),
      a === 'SOC' ? '25–40' : '30–45',
      a === 'SOC' ? 25 : 30,
      a === 'SOC' ? 40 : 45,
    );
    add(
      '5.4',
      `Fatal AE ${a} (%)`,
      pct(ks.filter((k) => teae(k).some((r) => r['AEOUT'] === 'FATAL')).length, ks.length),
      '≤ 3',
      0,
      3,
    );
    const eot = groupBy(F['F16'] as Row[]);
    add(
      '5.4',
      `Treatment stopped for AE ${a} (%)`,
      pct(
        ks.filter((k) => (eot.get(k) ?? []).some((r) => r['DSDECOD'] === 'ADVERSE EVENT')).length,
        ks.length,
      ),
      a === 'SOC' ? '6–12' : '9–16',
      a === 'SOC' ? 6 : 9,
      a === 'SOC' ? 12 : 16,
    );
  }
  const soc = safety('SOC');
  const terms = new Map<string, number>();
  for (const k of soc)
    for (const t of new Set(teae(k).map((r) => r['AETERM'] as string)))
      terms.set(t, (terms.get(t) ?? 0) + 1);
  const allTerms = new Set((F['F13'] as Row[]).map((r) => r['AETERM']).filter((x) => x !== null));
  const rates = [...allTerms].map((t) => pct(terms.get(t as string) ?? 0, soc.length));
  add('T16', 'Terms > 20% (control)', rates.filter((x) => x > 20).length, '≥ 3', 3, 99);
  add(
    'T16',
    'Terms < 5% (control, % of terms)',
    pct(rates.filter((x) => x < 5).length, 38),
    '≥ 40',
    40,
    100,
  );

  // Disposition and subsequent therapy.
  const eotRows = (F['F16'] as Row[]).filter((r) => treated.includes(key(r)));
  const disc = eotRows.length;
  for (const [reason, t, lo, hi] of [
    ['PROGRESSIVE DISEASE', '55–70', 55, 70],
    ['ADVERSE EVENT', '(see 5.4)', 0, 100],
    ['WITHDRAWAL BY SUBJECT', '3–7', 3, 7],
    ['PHYSICIAN DECISION', '3–7', 3, 7],
    ['DEATH', '1–4', 1, 4],
  ] as const) {
    add(
      '5.5',
      `EOT reason ${reason} (% of discontinuations)`,
      pct(eotRows.filter((r) => r['DSDECOD'] === reason).length, disc),
      t,
      lo,
      hi,
    );
  }
  const eotKeys = new Set(eotRows.map(key));
  add(
    '5.5',
    'Still on treatment at cut-off (% treated)',
    pct(treated.filter((k) => !eotKeys.has(k)).length, treated.length),
    '15–30 (study-design v5; was 8–20)',
    15,
    30,
  );
  const progressors = itt.filter((k) => (rs.get(k) ?? []).some((r) => r['RSORRES'] === 'PD'));
  const l2 = progressors.filter((k) => (sub.get(k) ?? []).some((r) => r['CMSCAT'] === 'LINE 2'));
  add(
    '5.5',
    'Progressors with a second line (%)',
    pct(l2.length, progressors.length),
    '55–75',
    55,
    75,
  );
  const l3 = l2.filter((k) => (sub.get(k) ?? []).some((r) => r['CMSCAT'] === 'LINE 3'));
  add(
    '5.5',
    'Second-line patients with a third line (%)',
    pct(l3.length, l2.length),
    '25–45',
    25,
    45,
  );
  const nactBeforePd = itt.filter((k) => {
    const s = nact(k);
    const pd = (rs.get(k) ?? []).find((r) => r['RSORRES'] === 'PD');
    return s !== null && (!pd || s < d(pd['VISDAT']));
  });
  add(
    '5.2',
    'New anticancer therapy before PD (% ITT)',
    pct(nactBeforePd.length, n),
    '≈ 6 (by design)',
    3,
    9,
  );

  // Events (counts that do not need the ADaM censoring rules, or are marked approximate).
  const dd = new Set((F['F19'] as Row[]).map(key));
  add('T8', 'OS deaths at DCUTDT', dd.size, '85–130', 85, 130);
  const pfsApprox = itt.filter(
    (k) => dd.has(k) || (rs.get(k) ?? []).some((r) => r['RSORRES'] === 'PD'),
  ).length;
  add(
    'T3',
    'PD or death [approx]',
    pfsApprox,
    '265–305',
    265,
    305,
    'before the censoring rules of data-spec §5.2 (new therapy, missed scans); final value needs ADaM / statistics engine',
  );
  const ltfu = (F['F17'] as Row[]).filter((r) => r['DSDECOD'] === 'LOST TO FOLLOW-UP').length;
  add(
    'T14',
    'Lost to follow-up, EOS record (% ITT) [approx]',
    pct(ltfu, n),
    '2–8',
    2,
    8,
    'final definition uses LSTALVDT (ADaM)',
  );
  for (const t of [
    'T4 PFS HR',
    'T5 PFS p',
    'T6 median PFS SOC',
    'T7 median PFS KVR',
    'T9 OS HR',
    'T10 OS p',
    'T11 median OS SOC',
    'T13 forest plot',
    'T15 median follow-up',
  ]) {
    rows.push({
      id: t.split(' ')[0] as string,
      metric: t.slice(t.indexOf(' ') + 1),
      value: '—',
      target: 'study-design §6',
      pass: null,
      note: 'needs ADaM / statistics engine',
    });
  }
  return rows;
}

export function toMarkdown(rows: StatRow[]): string {
  const lines = ['| # | Metric | Value | Target | In range | Note |', '|---|---|---|---|---|---|'];
  for (const r of rows) {
    const mark = r.pass === null ? '—' : r.pass ? 'yes' : '**no**';
    lines.push(`| ${r.id} | ${r.metric} | ${r.value} | ${r.target} | ${mark} | ${r.note ?? ''} |`);
  }
  return lines.join('\n');
}
