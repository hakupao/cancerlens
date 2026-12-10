import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  RWD_PUBLISHED_SEED,
  RWD_SPEC,
  runRwd,
  type RwdData,
} from '../../src/pipeline/rwd/index.ts';
import { CANCERS, RWD_CONCEPTS } from '../../src/pipeline/rwd/design.ts';
import { readRwdGolden } from '../lib/rwd-golden.ts';
import { formatRwdRecord, scanRwdSeeds, type RwdScanRecord } from '../lib/rwd-seed-scan.ts';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('spec/rwd.json: the demo vocabulary', () => {
  // shared concepts, and each cancer's components and regimen classes
  const concepts = RWD_CONCEPTS;
  it('ids are unique and in the local range above 2,000,000,000 (32-bit signed)', () => {
    const ids = concepts.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(2_000_000_000);
      expect(id).toBeLessThanOrEqual(2_147_483_647);
    }
  });
  it('codes are unique OSK- codes with a label', () => {
    const codes = concepts.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of concepts) {
      expect(c.code).toMatch(/^OSK-[A-Z0-9-_]+$/);
      expect(c.label.length).toBeGreaterThan(2);
    }
  });
  it('every code the spec refers to is a concept', () => {
    const codes = new Set(concepts.map((c) => c.code));
    const refs: string[] = [];
    for (const ct of CANCERS) {
      for (const c of RWD_SPEC.cancers[ct].components) refs.push(c.code);
      for (const r of RWD_SPEC.cancers[ct].regimens) refs.push(r.concept, ...r.components);
    }
    for (const [name, systems] of Object.entries(RWD_SPEC.mapping.values))
      for (const table of Object.values(systems))
        for (const v of Object.values(table ?? {}))
          if (typeof v === 'string' && !['stage'].includes(name) && v.startsWith('OSK-'))
            refs.push(v);
    for (const r of refs) expect(codes.has(r), r).toBe(true);
  });
  it('no drug component or regimen class sits in the shared list: they live under their cancer', () => {
    for (const c of RWD_SPEC.vocabulary.concepts)
      expect(
        ['Drug', 'Regimen'].includes(c.domain) && c.code !== 'OSK-REG-UNCLASSIFIED',
        c.code,
      ).toBe(false);
    expect(concepts.length).toBe(122);
  });
  it('regimen classes are grouped by cancer; within a cancer no two share a component set', () => {
    for (const ct of CANCERS) {
      const sets = RWD_SPEC.cancers[ct].regimens.map((r) => [...r.components].sort().join('+'));
      expect(new Set(sets).size, ct).toBe(sets.length);
    }
  });
});

describe('the output matches the declared columns (spec/rwd.json src, cdm, anl)', () => {
  let d: RwdData;
  beforeAll(() => {
    d = runRwd(RWD_PUBLISHED_SEED);
  }, 60_000);
  it('SRC: every table of both systems has exactly the declared columns', () => {
    for (const sys of ['A', 'B'] as const) {
      const tables = d.src[sys] as unknown as Record<string, Record<string, unknown>[]>;
      expect(Object.keys(tables)).toEqual(Object.keys(RWD_SPEC.src[sys].tables));
      for (const [name, cols] of Object.entries(RWD_SPEC.src[sys].tables))
        for (const r of tables[name]!) expect(Object.keys(r), `${sys}.${name}`).toEqual(cols);
    }
  });
  it('CDM: only the declared columns, each filled somewhere (no always-empty OMOP column)', () => {
    const tables = d.cdm.tables as unknown as Record<string, Record<string, unknown>[]>;
    expect(Object.keys(tables)).toEqual(Object.keys(RWD_SPEC.cdm.tables));
    for (const [name, cols] of Object.entries(RWD_SPEC.cdm.tables)) {
      const filled = new Set<string>();
      for (const r of tables[name]!) {
        expect(Object.keys(r), name).toEqual(cols);
        for (const c of cols) if (r[c] !== null) filled.add(c);
      }
      expect([...filled].sort(), name).toEqual([...cols].sort());
    }
  });
  it('ANL: the declared variables with their types', () => {
    const sets = d.anl.datasets as unknown as Record<string, Record<string, unknown>[]>;
    for (const [name, vars] of Object.entries(RWD_SPEC.anl.datasets))
      for (const r of sets[name]!) {
        expect(Object.keys(r), name).toEqual(vars.map((v) => v.variable));
        for (const v of vars) {
          const x = r[v.variable];
          if (x !== null)
            expect(typeof x, `${name}.${v.variable}`).toBe(v.type === 'Num' ? 'number' : 'string');
        }
      }
  });
});

describe('spec/rwd-seed-scan.json and the published seed', () => {
  const RECORD = JSON.parse(read('spec/rwd-seed-scan.json')) as RwdScanRecord;
  it('the published seed is the one the scan selected; its ANL hash is the golden one', () => {
    expect(RECORD.outcome).toBe('selected');
    expect(RECORD.seed).toBe(RWD_PUBLISHED_SEED);
    expect(RECORD.anlSha256).toBe(readRwdGolden('anl').sha256);
    expect(RECORD.versions.targetsSha256).toBe(
      createHash('sha256')
        .update(readFileSync(new URL('../../spec/rwd-targets.json', import.meta.url)))
        .digest('hex'),
    );
  });
  it('today’s code repeats the scan byte for byte', () => {
    const now = scanRwdSeeds(RECORD.from, RWD_PUBLISHED_SEED);
    expect(formatRwdRecord(now)).toBe(read('spec/rwd-seed-scan.json'));
  }, 120_000);
});
