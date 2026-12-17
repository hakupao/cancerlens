import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import { HashView } from './HashPanel';
import { compareHashes, type DataState } from '../data/store';

/** The column "Computed in this browser" must show what the worker computed, not the committed
 * value, and a difference must read as a mismatch. */
// children are passed as the third argument; the props type is widened to say so
const Provider = NextIntlClientProvider as ComponentType<{
  locale: string;
  messages: typeof en;
  children?: ReactNode;
}>;
const H = (c: string) => c.repeat(64);
const render = (
  checks: DataState['checks'],
  failed = false,
  shown = false,
  timing: DataState['timing'] = null,
) =>
  renderToStaticMarkup(
    createElement(
      Provider,
      { locale: 'en', messages: en },
      createElement(HashView, { checks, timing, failed, shown }),
    ),
  );
/** The data's timing before its checks are done (Step 55a): no conformance or hash stage yet. */
const DATA_TIMING = { pipeline: 200, prepare: 10, total: 500, conformance: null, hash: null };
const cell = (html: string, layer: string) =>
  new RegExp(`data-testid="hash-${layer}"[^>]*>([0-9a-f]+)<`).exec(html)?.[1];
const status = (html: string, layer: string) =>
  new RegExp(`data-testid="hash-status-${layer}" data-match="(true|false)"`).exec(html)?.[1];

describe('HashPanel', () => {
  it('shows the computed value and a mismatch when it differs from the committed one', () => {
    const actual = { cdash: H('a'), sdtm: H('b'), adam: H('c') };
    const expected = { cdash: H('a'), sdtm: H('d'), adam: H('c') };
    const html = render(compareHashes(actual, expected));
    expect(cell(html, 'cdash')).toBe(H('a'));
    expect(cell(html, 'sdtm')).toBe(H('b'));
    expect(cell(html, 'adam')).toBe(H('c'));
    expect([status(html, 'cdash'), status(html, 'sdtm'), status(html, 'adam')]).toEqual([
      'true',
      'false',
      'true',
    ]);
    expect(html).toContain('Mismatch');
    expect(html).toContain('data-testid="hash-mismatch"');
  });
  it('all equal: three reproduced layers and no alert', () => {
    const same = { cdash: H('1'), sdtm: H('2'), adam: H('3') };
    const html = render(compareHashes(same, same));
    expect(cell(html, 'adam')).toBe(H('3'));
    expect(html).not.toContain('data-testid="hash-mismatch"');
    expect(html.match(/Reproduced/g)).toHaveLength(3);
  });
  it('the data shown, its fingerprints being computed (Step 55a): each layer says checking, the generation time is there', () => {
    const html = render(null, false, true, DATA_TIMING);
    expect(
      html.match(/data-testid="hash-checking-(cdash|sdtm|adam)"[^>]*>Checking</g),
    ).toHaveLength(3);
    expect(html).not.toContain('Reproduced');
    expect(html).not.toContain('data-testid="hash-mismatch"');
    expect(html).toContain('Generated in 0.5 s');
    expect(html).not.toMatch(/NaN|Generated in 0\.0 s/);
  });
  it('the checks failed after the data was shown: dashes for the fingerprints, the generation time kept, no "checking"', () => {
    const html = render(null, true, true, DATA_TIMING);
    expect(html).not.toContain('hash-checking-');
    expect(html.match(/data-pending="failed"/g)).toHaveLength(3);
    expect(html).toContain('Generated in 0.5 s');
  });
  it('after a failure: dashes, not skeletons', () => {
    const html = render(null, true);
    expect(html).not.toContain('cl-skeleton');
    // the three fingerprints and the generation time (its line is kept while it is not there)
    expect(html.match(/data-pending="failed"/g)).toHaveLength(4);
  });
});
