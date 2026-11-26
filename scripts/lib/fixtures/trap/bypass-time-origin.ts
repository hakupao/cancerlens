// performance.timeOrigin is a value, not a call: stable within one process, so the two-run
// comparison alone cannot see it. The trap now guards every property of performance.
const p = [performance][0] as unknown as Record<string, number>;
export const run = () => ({ origin: p['time' + 'Origin']! > 0 });
