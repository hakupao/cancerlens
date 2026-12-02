import { describe, expect, it } from 'vitest';
import type { Group } from '../../engine/query/index.ts';
import { compose } from '../views/registry.ts';
import { aeBody, forestBody, kmBody, responseBody } from '../pages/requests.ts';
import type { ViewRef } from '../builder/dashboard.ts';
import { analysisHref, ANY_TERMS, viewBody, viewScope } from './views.ts';

const km = (ep: 'PFS' | 'OS'): ViewRef => ({ id: 'k', kind: 'view', view: 'km', params: { ep } });
const bfly = (g3: boolean): ViewRef => ({
  id: 'b',
  kind: 'view',
  view: 'aebutterfly',
  params: { g3 },
});
const GROUPS = [
  { v: 1, population: 'ITT', where: { and: [] } },
  { v: 1, population: 'SCREENED', where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } },
  { v: 1, population: 'RSEVAL', where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] } },
] as unknown as Group[];

describe('the fixed views as tiles', () => {
  it('the butterfly plot runs in the safety population under the group’s own conditions', () => {
    for (const g of GROUPS) {
      const s = viewScope(bfly(false), g)!;
      expect(s.kind).toBe('safety');
      expect(s.group).toEqual({ ...g, population: 'SAF' });
      // the request it runs is the analysis page's, in that group
      expect(compose(viewBody(bfly(true)), s.group)).toEqual(
        compose(aeBody('term', true, false), { ...g, population: 'SAF' } as Group),
      );
    }
    // the other views run in the current group itself
    for (const t of [km('PFS'), { ...km('OS'), view: 'forest' } as ViewRef])
      expect(viewScope(t, GROUPS[1]!)).toBeNull();
  });

  it('the requests are the analysis page’s, with the tile’s parameters', () => {
    expect(viewBody(km('OS'))).toEqual(kmBody('OS'));
    expect(viewBody({ id: 'f', kind: 'view', view: 'forest', params: { ep: 'OS' } })).toEqual(
      forestBody('OS'),
    );
    expect(viewBody({ id: 'r', kind: 'view', view: 'borbar', params: { cbor: true } })).toEqual(
      responseBody('CBOR'),
    );
    expect(viewBody(bfly(false))).toEqual(aeBody('term', false, false));
    expect(ANY_TERMS).toEqual(aeBody('term', false, false));
  });

  it('the Analysis page’s address carries the parameters', () => {
    expect(analysisHref(km('PFS'))).toBe('/analysis');
    expect(analysisHref(km('OS'))).toEqual({ pathname: '/analysis', query: { ep: 'OS' } });
    expect(analysisHref(bfly(true))).toEqual({ pathname: '/analysis', query: { aeg3: '1' } });
    expect(analysisHref({ id: 'r', kind: 'view', view: 'borbar', params: { cbor: true } })).toEqual(
      { pathname: '/analysis', query: { cbor: '1' } },
    );
  });
});
