/**
 * The ECharts theme, generated from the resolved tokens of the current mode. No
 * colour is written here: everything comes from the palette read off the CSS variables.
 */
import type { Palette } from './tokens.ts';

export function echartsTheme(p: Palette): Record<string, unknown> {
  const axis = {
    axisLine: { show: true, lineStyle: { color: p['line-axis'], width: 1 } },
    axisTick: { show: true, lineStyle: { color: p['line-axis'] }, length: 4 },
    axisLabel: { color: p['ink-2'], fontSize: 12, fontFamily: p.font },
    splitLine: { show: true, lineStyle: { color: p['line-grid'], width: 1, type: 'solid' } },
    nameTextStyle: { color: p['ink-2'], fontSize: 14, fontFamily: p.font },
  };
  return {
    color: [p['data-1'], p['data-2'], p['data-3'], p['data-4']],
    backgroundColor: 'transparent',
    textStyle: { fontFamily: p.font, color: p['ink-2'], fontSize: 14 },
    animation: false,
    line: { symbol: 'none', lineStyle: { width: 2, cap: 'round', join: 'round' } },
    bar: { barMaxWidth: 24 },
    categoryAxis: { ...axis, splitLine: { show: false } },
    valueAxis: { ...axis, axisLine: { show: false }, axisTick: { show: false } },
    logAxis: { ...axis, axisTick: { show: false } },
    timeAxis: { ...axis, splitLine: { show: false } },
    tooltip: {
      backgroundColor: p['surface-raised'],
      borderColor: p['line-rule'],
      borderWidth: 1,
      padding: [8, 10],
      // no sliding: the tooltip appears in place (and nothing moves under reduced motion)
      transitionDuration: 0,
      textStyle: { color: p['ink-1'], fontSize: 14, fontFamily: p.font },
      extraCssText: 'box-shadow: var(--cl-shadow-float); border-radius: 2px; z-index: 60;',
    },
    axisPointer: { lineStyle: { color: p['line-axis'] }, crossStyle: { color: p['line-axis'] } },
  };
}
