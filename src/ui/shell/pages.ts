/** The seven modules, in navigation order, with their path below the locale prefix. */
export const PAGES = [
  { key: 'home', path: '/' },
  { key: 'data', path: '/data' },
  { key: 'explore', path: '/explore' },
  { key: 'charts', path: '/charts' },
  { key: 'analysis', path: '/analysis' },
  { key: 'dashboard', path: '/dashboard' },
  { key: 'pipeline', path: '/pipeline' },
] as const;

export type PageKey = (typeof PAGES)[number]['key'];

/** The page a locale-free pathname belongs to ('/data/' -> data); null when none. */
export function pageOf(pathname: string): PageKey | null {
  const p = pathname.replace(/\/+$/, '') || '/';
  return PAGES.find((x) => x.path === p)?.key ?? null;
}
