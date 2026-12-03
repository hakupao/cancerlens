'use client';

/** The language and theme pieces every tile needs: labels, number format, mode and palette. */
import { requireNamespaces } from '../../i18n/scopes';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { makeFormat, type Locale } from './format';
import { makeLabels, type Labels } from './labels';
import { readPalette, type Palette, type ThemeMode } from './tokens';
import { useMode } from './useMode';

export interface ChartKit {
  labels: Labels;
  mode: ThemeMode | null;
  palette: Palette | null;
}

export function useChartKit(): ChartKit {
  const locale = useLocale() as Locale;
  const t = useTranslations('chart');
  const messages = useMessages() as Record<string, unknown>;
  const mode = useMode();
  const labels = useMemo(() => {
    requireNamespaces(messages, ['fields', 'values']);
    return makeLabels(messages, (k, v) => t(k, v), makeFormat(locale, t('nr')));
  }, [messages, t, locale]);
  // read the tokens again whenever the mode changes
  const palette = useMemo(() => (mode ? readPalette() : null), [mode]);
  return useMemo(() => ({ labels, mode, palette }), [labels, mode, palette]);
}
