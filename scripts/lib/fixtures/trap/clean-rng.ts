const D = Date;
let s = 42;
export const run = () => ({
  d: new D(0).toISOString(),
  x: (s = (s * 1103515245 + 12345) % 2147483648),
});
