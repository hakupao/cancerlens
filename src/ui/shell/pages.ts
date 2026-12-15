/** The trial's seven modules, in navigation order, with their path below the locale prefix. */
export const PAGES = [
  { key: 'home', path: '/' },
  { key: 'data', path: '/data' },
  { key: 'explore', path: '/explore' },
  { key: 'charts', path: '/charts' },
  { key: 'analysis', path: '/analysis' },
  { key: 'dashboard', path: '/dashboard' },
  { key: 'pipeline', path: '/pipeline' },
] as const;

/** The real-world cohort's pages (D78: a section of its own under `/rwd/`), in navigation order.
 * Only pages that exist are listed: the module row shows exactly these in the section. */
export const RWD_PAGES = [
  { key: 'rwd', path: '/rwd' },
  { key: 'rwdExplore', path: '/rwd/explore' },
  { key: 'rwdEndpoints', path: '/rwd/endpoints' },
] as const;

/** Every page of the site: the trial's modules, then the cohort's pages. */
export const ALL_PAGES = [...PAGES, ...RWD_PAGES] as const;

export type PageKey = (typeof ALL_PAGES)[number]['key'];

/** The two datasets of the site: the ORVANTA-301 trial and the OSKELAN-RW cohort. */
export type Section = 'trial' | 'rwd';

/** The study code shown in the tool strip for each section. */
export const STUDY_CODE: Record<Section, string> = { trial: 'ORVANTA-301', rwd: 'OSKELAN-RW' };

/** The trial's code (a `.ts` module: pages import it without pulling in the shell's components). */
export const STUDY_ID = STUDY_CODE.trial;

const clean = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

/** The page a locale-free pathname belongs to ('/data/' -> data); null when none. */
export function pageOf(pathname: string): PageKey | null {
  const p = clean(pathname);
  return ALL_PAGES.find((x) => x.path === p)?.key ?? null;
}

/** The section of a locale-free pathname: the cohort's pages are under `/rwd`. */
export function sectionOf(pathname: string): Section {
  const p = clean(pathname);
  return p === '/rwd' || p.startsWith('/rwd/') ? 'rwd' : 'trial';
}
