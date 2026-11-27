/**
 * The ECharts runtime, loaded on demand (dynamic import from ./EChart.tsx), so the shell's first
 * load carries none of it. Only the chart types, components and renderer the site uses are
 * registered. The renderer is SVG: the charts have few elements, their text stays sharp at any
 * zoom, it is real text in the DOM (readable by tests and assistive tools), and the output is
 * stable for screenshot comparison.
 */
import { init, use as register, type ECharts } from 'echarts/core';
import {
  BarChart,
  CustomChart,
  LineChart,
  PieChart,
  SankeyChart,
  ScatterChart,
} from 'echarts/charts';
import {
  GraphicComponent,
  GridComponent,
  MarkLineComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

register([
  BarChart,
  CustomChart,
  LineChart,
  PieChart,
  SankeyChart,
  ScatterChart,
  GraphicComponent,
  GridComponent,
  MarkLineComponent,
  TitleComponent,
  TooltipComponent,
  SVGRenderer,
]);

export { init, type ECharts };
