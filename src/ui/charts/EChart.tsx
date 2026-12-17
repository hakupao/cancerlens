'use client';

/**
 * Mounts one ECharts instance. The runtime is imported on first use, after the page's fonts are
 * ready (labels are measured with the real font). A theme change disposes the instance and
 * creates it again with the new theme; everything else is a new option on the same
 * instance. The element is an image with a text summary for assistive technology; the tile's
 * table view carries the numbers.
 */
import { useEffect, useRef, useState } from 'react';
import { startWaiting } from '../data/store';
import type { ECharts } from './runtime';
import { echartsTheme } from './theme';
import type { Palette, ThemeMode } from './tokens';

let runtime: Promise<typeof import('./runtime')> | null = null;
const loadRuntime = () => (runtime ??= import('./runtime'));
let fonts: Promise<unknown> | null = null;
const fontsReady = () =>
  (fonts ??= (typeof document !== 'undefined' && document.fonts?.ready) || Promise.resolve());

export function EChart({
  option,
  mode,
  palette,
  height,
  label,
  onDrawn,
}: {
  option: Record<string, unknown>;
  mode: ThemeMode;
  palette: Palette;
  height: number;
  label: string;
  /** Called after each render with the instance and the time from setOption to rendered. */
  onDrawn?: (chart: ECharts, ms: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<ECharts | null>(null);
  const [gen, setGen] = useState(0);
  /** Completed renders of this element (read by the end-to-end tests). */
  const renders = useRef(0);
  const drawn = useRef(onDrawn);
  useEffect(() => {
    drawn.current = onDrawn;
  });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const rt = await loadRuntime();
      await fontsReady();
      if (!alive || !el.current) return;
      // a chart already shown and drawn again in the other theme does not fade in again (D72 M-2)
      if (el.current.hasAttribute('data-rendered')) el.current.setAttribute('data-quiet', '');
      inst.current?.dispose();
      inst.current = rt.init(el.current, echartsTheme(palette), { renderer: 'svg' });
      setGen((g) => g + 1);
    })();
    return () => {
      alive = false;
    };
    // a new instance per theme mode; the palette is read for that mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(
    () => () => {
      inst.current?.dispose();
      inst.current = null;
    },
    [],
  );

  useEffect(() => {
    const chart = inst.current;
    if (!chart || !el.current) return;
    const t0 = performance.now();
    const done = () => {
      chart.off('finished', done);
      renders.current += 1;
      // drawn while the page fades in (M-7): it fades with the page, and never on its own later
      if (renders.current === 1 && el.current?.closest('[data-entering]'))
        el.current.setAttribute('data-quiet', '');
      el.current?.setAttribute('data-rendered', String(renders.current));
      drawn.current?.(chart, performance.now() - t0);
      // a cohort page's first chart is there: the trial's worker, kept waiting, may start
      startWaiting();
    };
    chart.on('finished', done);
    chart.setOption(option, { notMerge: true });
    return () => {
      chart.off('finished', done);
    };
  }, [option, gen]);

  useEffect(() => {
    const node = el.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={el}
      className="cl-chart"
      role="img"
      aria-label={label}
      data-mode={mode}
      style={{ height }}
    />
  );
}
