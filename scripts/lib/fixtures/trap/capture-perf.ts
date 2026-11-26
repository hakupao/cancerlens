const pnow = performance.now.bind(performance);
export const run = () => ({ t: pnow() });
