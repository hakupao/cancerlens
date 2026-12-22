import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RWD_ALL, useRwdGroup, type RwdGroup } from '../data/rwd-group.ts';
import { SAVED_KEY } from '../explore/saved.ts';
import { SAVED_MAX, type SavedGroup, type Store } from '../explore/savedList.ts';
import {
  draftOf,
  RWD_SAVED,
  RWD_SAVED_KEY,
  RWD_SAVED_LIST,
  useRwdExplore,
} from './exploreStore.ts';

/**
 * The cohort's saved groups (Step 60): the trial's rules (`explore/saved.test.ts`) with the
 * cohort's key, check and canonical form, and the cohort page's code kept apart from the trial's.
 */
const L = RWD_SAVED_LIST;
const g = (where: unknown) => ({ v: 1, where }) as RwdGroup;
const leaf = (field: string, value: unknown, op = 'in') => ({ field: `ADSL.${field}`, op, value });
const WOMEN = g(leaf('SEX', ['F']));
const LUNG = g(leaf('CANCTYPE', ['NSCLC']));
const NOBODY = g(leaf('AGE', 200, 'gt'));
const item = (id: string, name: string, group = WOMEN): SavedGroup<RwdGroup> => ({
  id,
  name,
  group,
});
const quota = () => Object.assign(new Error('full'), { name: 'QuotaExceededError' });

function memory(value: string | null = null) {
  const s = { value, fail: null as null | 'get' | 'quota' | 'set' };
  const put = (v: string | null) => {
    if (s.fail === 'quota') throw quota();
    if (s.fail === 'set') throw new Error('blocked');
    s.value = v;
  };
  const store: Store = {
    get: () => {
      if (s.fail === 'get') throw new Error('blocked');
      return s.value;
    },
    set: put,
    remove: () => put(null),
  };
  return { s, store };
}

describe('the stored list', () => {
  it('has a key of its own, never the trial list', () => {
    expect(RWD_SAVED_KEY).toBe('cl-rwd-saved-groups');
    expect(L.key).toBe(RWD_SAVED_KEY);
    expect(L.key).not.toBe(SAVED_KEY);
  });

  it('another version (0, 2), not JSON or another shape: discarded as a whole and removed', () => {
    const groups = [item('a', 'Women')];
    for (const raw of [
      '{',
      'null',
      '[]',
      JSON.stringify({ version: 0, groups }),
      JSON.stringify({ version: 2, groups }),
      JSON.stringify({ version: 1, groups, extra: 1 }),
      JSON.stringify({ version: 1, groups: { 0: groups[0] } }),
      // the shape of `cl-rwd-group`
      JSON.stringify({ state: { group: WOMEN }, version: 1 }),
    ]) {
      const { s, store } = memory(raw);
      expect(L.load(store), raw).toEqual({
        list: [],
        problem: { kind: 'discarded' },
        failure: null,
      });
      expect(s.value, raw).toBeNull();
    }
  });

  it('an entry of the trial, or on a field the cohort does not register: dropped, the others kept', () => {
    const kept = [item('a', 'Women'), item('z', 'Lung', LUNG)];
    const { s, store } = memory(
      JSON.stringify({
        version: 1,
        groups: [
          kept[0],
          { id: 'b', name: 'Trial', group: { ...LUNG, population: 'ITT' } },
          { id: 'c', name: 'Own population', group: { ...LUNG, population: 'ALL' } },
          { id: 'd', name: 'Trial field', group: g(leaf('ITTFL', 'Y', 'is')) },
          { id: 'e', name: 'Not registered', group: g(leaf('NLOT', 1, 'gt')) },
          kept[1],
        ],
      }),
    );
    expect(L.load(store)).toEqual({
      list: kept,
      problem: { kind: 'dropped', count: 4 },
      failure: null,
    });
    expect(JSON.parse(s.value!)).toEqual({ version: 1, groups: kept });
  });
});

describe('changes', () => {
  it('saves, updates, renames and removes; a group of nobody and every patient can be saved', () => {
    const { s, store } = memory();
    expect(L.create(store, 'a', ' Women ', WOMEN).ok).toBe(true);
    expect(L.create(store, 'b', 'Nobody', NOBODY).ok).toBe(true);
    expect(L.create(store, 'c', 'All', RWD_ALL).ok).toBe(true);
    expect(JSON.parse(s.value!)).toEqual({
      version: 1,
      groups: [
        { id: 'a', name: 'Women', group: { v: 1, where: WOMEN.where } },
        { id: 'b', name: 'Nobody', group: { v: 1, where: NOBODY.where } },
        { id: 'c', name: 'All', group: { v: 1, where: { and: [] } } },
      ],
    });
    expect(L.update(store, 'b', LUNG).list[1]!.group).toEqual(LUNG);
    expect(L.rename(store, 'b', 'Lung').list[1]!.name).toBe('Lung');
    expect(L.remove(store, 'a').list.map((x) => x.id)).toEqual(['b', 'c']);
  });

  it('refuses the same conditions written another way, a name taken or too long, an unfinished or a trial group, a 51st', () => {
    const { store } = memory(L.serialize([item('a', 'Women')]));
    const again = { where: { value: ['F'], op: 'in', field: 'ADSL.SEX' }, v: 1 };
    expect(L.create(store, 'x', 'Again', again)).toMatchObject({
      error: 'duplicate',
      name: 'Women',
    });
    expect(L.create(store, 'x', 'WOMEN', LUNG)).toMatchObject({ error: 'nameTaken' });
    expect(L.create(store, 'x', 'x'.repeat(81), LUNG)).toMatchObject({ error: 'nameLong' });
    const unfinished = g({ and: [{}] });
    expect(L.create(store, 'x', 'Half', unfinished)).toMatchObject({ error: 'invalid' });
    expect(L.update(store, 'a', unfinished)).toMatchObject({ error: 'invalid' });
    expect(L.create(store, 'x', 'Trial', { ...LUNG, population: 'ITT' })).toMatchObject({
      error: 'invalid',
    });
    const many = Array.from({ length: SAVED_MAX }, (_, i) =>
      item(`i${i}`, `Over ${i}`, g(leaf('AGE', i, 'gt'))),
    );
    expect(L.create(memory(L.serialize(many)).store, 'x', 'More', LUNG)).toMatchObject({
      error: 'full',
    });
  });

  it('a write refused (quota, blocked) changes nothing', () => {
    const before = L.serialize([item('a', 'Women')]);
    for (const fail of ['quota', 'set'] as const) {
      const { s, store } = memory(before);
      s.fail = fail;
      expect(L.create(store, 'b', 'Lung', LUNG)).toEqual({
        ok: false,
        list: [item('a', 'Women')],
        error: fail === 'quota' ? 'quota' : 'unavailable',
      });
      expect(s.value).toBe(before);
    }
  });
});

describe('the page state', () => {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  beforeEach(() => {
    data.clear();
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Use makes the saved group the cohort current group and drops the draft', () => {
    data.set(RWD_SAVED_KEY, L.serialize([item('a', 'Women')]));
    RWD_SAVED.read();
    useRwdExplore.setState({ draft: draftOf(LUNG) });
    const { saved } = useRwdExplore.getState();
    expect(RWD_SAVED.apply(saved[0]!)).toBe(true);
    expect(useRwdGroup.getState().group).toEqual(WOMEN);
    expect(JSON.parse(data.get('cl-rwd-group')!)).toEqual({ state: { group: WOMEN }, version: 1 });
    expect(useRwdExplore.getState()).toMatchObject({
      draft: null,
      notice: { kind: 'done', what: 'used', name: 'Women' },
    });
    useRwdGroup.getState().resetGroup();
  });

  it('a change writes the cohort key only', () => {
    data.set(SAVED_KEY, 'trial list');
    data.set('cl-group', 'trial group');
    const made = RWD_SAVED.create('Women', WOMEN);
    RWD_SAVED.update(made.list[0]!, LUNG);
    RWD_SAVED.rename(made.list[0]!, 'Lung');
    RWD_SAVED.remove(made.list[0]!);
    expect(Object.fromEntries(data)).toEqual({
      [SAVED_KEY]: 'trial list',
      'cl-group': 'trial group',
      [RWD_SAVED_KEY]: '{"version":1,"groups":[]}',
    });
  });
});

/** The modules a source names in its imports (types left out, as `i18n/scopes.test.ts`). Fails
 * closed: an `import()` of anything but one plain '…' cannot be followed, so it is an error. */
function specs(source: string, file: string): string[] {
  const src = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (/\bimport\s*\((?!\s*'[^']+'\s*,?\s*\))/.test(src))
    throw new Error(`${file}: an import() the walk cannot follow`);
  return [
    ...src.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/gm,
    ),
  ].map((m) => (m[1] ?? m[2] ?? m[3])!);
}

/** Every module the file imports, with the files that import each. */
function importers(entry: string): Map<string, string[]> {
  const root = resolve(import.meta.dirname, '../../..');
  const rel = (f: string) => relative(root, f);
  const found = new Map<string, string[]>([[entry, []]]);
  const stack = [resolve(root, entry)];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (!/\.tsx?$/.test(file)) continue;
    for (const spec of specs(readFileSync(file, 'utf8'), rel(file))) {
      if (!/^(\.|@\/)/.test(spec)) continue; // a package
      const base = spec.startsWith('@/')
        ? resolve(root, 'src', spec.slice(2))
        : resolve(dirname(file), spec);
      const to = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
        (c) => existsSync(c) && statSync(c).isFile(),
      );
      if (!to) throw new Error(`cannot resolve ${spec} from ${rel(file)}`);
      const by = found.get(rel(to));
      if (by) by.push(rel(file));
      else {
        found.set(rel(to), [rel(file)]);
        stack.push(to);
      }
    }
  }
  return found;
}

describe('the search page code', () => {
  it('the walk reads an import() over several lines and stops at one it cannot follow', () => {
    expect(specs("const a = () => import(\n  './a.ts',\n);\nimport './b.ts';", 'x')).toEqual([
      './a.ts',
      './b.ts',
    ]);
    for (const bad of [
      'import(`./a.ts`)',
      'import(`./${name}.ts`)',
      'import(name)',
      'import("./a.ts")',
      'import(\n  name,\n)',
      "import('./a' + ext)",
    ])
      expect(() => specs(`const m = ${bad};`, 'x'), bad).toThrow('cannot follow');
  });

  it('never reaches the trial explore page state, nor its saved list', () => {
    const found = importers('src/ui/rwd/RwdExplorePage.tsx');
    // the walk works: it sees the shared panel and the shared rules
    expect(found.has('src/ui/explore/SavedPanel.tsx')).toBe(true);
    expect(found.has('src/ui/explore/savedList.ts')).toBe(true);
    // store.ts subscribes to the trial's group as soon as it is loaded
    expect(found.get('src/ui/explore/store.ts')).toBeUndefined();
    expect(found.get('src/ui/explore/saved.ts')).toBeUndefined();
    // the trial's group: only through the dashboard's list ("Add to dashboard", its default
    // group), never through the builder or the saved groups
    expect(found.get('src/ui/data/group.ts')).toEqual(['src/ui/builder/dashboard.ts']);
  });
});
