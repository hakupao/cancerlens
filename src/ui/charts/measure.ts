/** Text width in px with the page's font (for label columns that must fit their longest text). */
let ctx: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, px: number, weight: number, font: string): number {
  if (typeof document === 'undefined') return 0;
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return 0;
  ctx.font = `${weight} ${px}px ${font}`;
  return ctx.measureText(text).width;
}
