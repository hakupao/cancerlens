import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import { compareHashes, type DataState } from '../data/store';
import { FingerprintsView } from './Footer';

/** The footer's fingerprint state follows the same checks as the overview's fingerprint panel:
 * being checked, all reproduced, a mismatch, not checked. */
const Provider = NextIntlClientProvider as ComponentType<{
  locale: string;
  messages: typeof en;
  children?: ReactNode;
}>;
const H = (c: string) => c.repeat(64);
const render = (checks: DataState['checks'], failed = false, shown = false) =>
  renderToStaticMarkup(
    createElement(
      Provider,
      { locale: 'en', messages: en },
      createElement(FingerprintsView, { checks, failed, shown }),
    ),
  );
const state = (html: string) => /data-state="([a-z]+)"/.exec(html)?.[1];
/** The visible state, without the hidden copy that keeps the room. */
const shown = (html: string) => html.replace(/<span class="cl-foot__room[\s\S]*?<\/span>/, '');

describe('footer fingerprints', () => {
  const same = { cdash: H('1'), sdtm: H('2'), adam: H('3') };
  it('while the data is generated: a skeleton, announced as being checked', () => {
    const html = render(null);
    expect(state(html)).toBe('pending');
    expect(shown(html)).toContain('cl-skeleton');
    expect(shown(html)).toContain('Fingerprints being checked');
  });
  it('all three reproduced', () => {
    const html = render(compareHashes(same, same));
    expect(state(html)).toBe('reproduced');
    expect(shown(html)).toContain('cl-status--good');
    expect(shown(html)).toContain('Fingerprints 3 of 3 reproduced');
  });
  it('a mismatch: the count of the layers that match, marked bad', () => {
    const html = render(compareHashes(same, { ...same, sdtm: H('9') }));
    expect(state(html)).toBe('mismatch');
    expect(shown(html)).toContain('cl-status--bad');
    expect(shown(html)).toContain('Fingerprints 2 of 3 reproduced');
  });
  it('the data shown, its checks running (Step 55a): "being checked" in words, no skeleton', () => {
    const html = render(null, false, true);
    expect(state(html)).toBe('pending');
    expect(shown(html)).not.toContain('cl-skeleton');
    expect(shown(html)).not.toContain('cl-sr-only');
    expect(shown(html)).toContain('Fingerprints being checked');
    expect(shown(html)).not.toContain('reproduced');
  });
  it('the checks failed after the data was shown: not checked, never "being checked"', () => {
    const html = render(null, true, true);
    expect(state(html)).toBe('failed');
    expect(shown(html)).toContain('Fingerprints not checked');
    expect(shown(html)).not.toContain('being checked');
  });
  it('after a failure: not checked, no skeleton', () => {
    const html = render(null, true);
    expect(state(html)).toBe('failed');
    expect(shown(html)).not.toContain('cl-skeleton');
    expect(shown(html)).toContain('Fingerprints not checked');
  });
  it('keeps the room of "3 of 3 reproduced" in every state, hidden from screen readers', () => {
    const same3 = compareHashes(same, same);
    const two = compareHashes(same, { ...same, adam: H('9') });
    for (const html of [
      render(null),
      render(same3),
      render(two),
      render(null, true),
      render(null, false, true),
    ])
      expect(html).toMatch(
        /<span class="cl-foot__room cl-status" aria-hidden="true">[\s\S]*Fingerprints 3 of 3 reproduced<\/span>/,
      );
  });
});
