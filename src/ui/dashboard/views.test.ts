import { describe, expect, it } from 'vitest';
import type { Group } from '../../engine/query/index.ts';
import { compose } from '../views/registry.ts';
import {
  AGE_BINS,
  aeBody,
  ENROLMENT,
  forestBody,
  kmBody,
  RESPONSE,
  responseBody,
  SUBSEQUENT,
  tteBody,
} from '../pages/requests.ts';
import type { ViewRef } from '../builder/dashboard.ts';
import { ANY_TERMS, viewBody, viewHref, viewScope } from './views.ts';

const km = (ep: 'PFS' | 'OS'): ViewRef => ({
  id: 'k',
  dataset: 'trial',
  view: 'km',
  params: { ep },
});
const bfly = (g3: boolean): ViewRef => ({
  id: 'b',
  dataset: 'trial',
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
      expect(compose(viewBody(bfly(true))!, s.group)).toEqual(
        compose(aeBody('term', true, false), { ...g, population: 'SAF' } as Group),
      );
    }
    // the other views run in the current group itself
    for (const t of [km('PFS'), { ...km('OS'), view: 'forest' } as ViewRef])
      expect(viewScope(t, GROUPS[1]!)).toBeNull();
  });

  it('the requests are the analysis page’s, with the tile’s parameters', () => {
    expect(viewBody(km('OS'))).toEqual(kmBody('OS'));
    expect(viewBody({ id: 'f', dataset: 'trial', view: 'forest', params: { ep: 'OS' } })).toEqual(
      forestBody('OS'),
    );
    expect(viewBody({ id: 'r', dataset: 'trial', view: 'borbar', params: { cbor: true } })).toEqual(
      responseBody('CBOR'),
    );
    expect(viewBody(bfly(false))).toEqual(aeBody('term', false, false));
    expect(ANY_TERMS).toEqual(aeBody('term', false, false));
  });

  it('the page’s address carries the parameters, at the view’s tile', () => {
    const h = (hash: string, query?: Record<string, string>) =>
      query ? { pathname: '/analysis', query, hash } : { pathname: '/analysis', hash };
    expect(viewHref(km('PFS'))).toEqual(h('analysis-km-title'));
    expect(viewHref(km('OS'))).toEqual(h('analysis-km-title', { ep: 'OS' }));
    expect(viewHref(bfly(true))).toEqual(h('analysis-aebutterfly-title', { aeg3: '1' }));
    const v = (view: string, params: unknown) =>
      viewHref({ id: 'r', dataset: 'trial', view, params } as ViewRef);
    expect(v('borbar', { cbor: true })).toEqual(h('analysis-borbar-title', { cbor: '1' }));
    expect(v('tte', { ep: 'OS' })).toEqual(h('analysis-tte-title', { ep: 'OS' }));
    expect(v('cif', { cif: 'ae' })).toEqual(h('analysis-cif-title', { cif: 'ae' }));
    expect(v('cutpoint', { cut: 50 })).toEqual(h('analysis-cutpoint-title'));
    expect(v('cutpoint', { cut: 65 })).toEqual(h('analysis-cutpoint-title', { cut: '65' }));
    expect(v('lollipop', { gene: 'TP53' })).toEqual(h('analysis-lollipop-title', { gene: 'TP53' }));
    expect(v('oncoprint', {})).toEqual(h('analysis-oncoprint-title'));
    expect(v('flow', {})).toEqual(h('analysis-flow-title'));
    // the Charts page's examples open their chart in the builder
    expect(v('age', {})).toEqual({
      pathname: '/charts',
      query: { d1: 'ADSL.AGE', d1w: '5', form: 'histogram' },
    });
    expect(v('enrolment', {})).toEqual({
      pathname: '/charts',
      query: { d1: 'ADSL.RANDDT', form: 'line' },
    });
  });

  it('the views drawn from requests take their page’s; the others none', () => {
    const v = (view: string, params: unknown) =>
      viewBody({ id: 'r', dataset: 'trial', view, params } as ViewRef);
    expect(v('tte', { ep: 'OS' })).toEqual(tteBody('OS'));
    expect(v('response', {})).toEqual(RESPONSE);
    expect(v('flow', {})).toEqual(SUBSEQUENT);
    expect(v('age', {})).toEqual(AGE_BINS);
    expect(v('enrolment', {})).toEqual(ENROLMENT);
    for (const [view, params] of [
      ['cif', { cif: 'pfs' }],
      ['cutpoint', { cut: 50 }],
      ['oncoprint', {}],
      ['lollipop', { gene: 'KRAS' }],
    ] as const)
      expect(v(view, params)).toBeNull();
  });
});
