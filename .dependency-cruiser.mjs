/**
 * Layering rules, written as allow-lists. Data flows pipeline -> engine -> ui -> app, so an
 * import may only point "backwards" along that chain:
 *
 *   pipeline  may import: pipeline, spec .json files  (framework-free, no node: builtins, no npm)
 *   engine    may import: engine, pipeline, spec .json files (framework-free, language-free, no npm yet)
 *   ui        may import: ui, engine, pipeline, i18n
 *   app       may import: app, ui, engine, pipeline, i18n
 *   i18n      may import: i18n                    (leaf)
 *
 * Anything under src/ that is not one of those five layers (a file at the src/ root, a new
 * src/lib/ ...) cannot be imported by anyone, so it cannot be used to launder a forbidden
 * import. When engine needs a statistics library, add it to ENGINE_NPM_ALLOWED.
 */
const LAYERS = 'pipeline|engine|ui|app|i18n';
const NPM_TYPES = [
  'npm',
  'npm-dev',
  'npm-peer',
  'npm-optional',
  'npm-bundled',
  'npm-no-pkg',
  'npm-unknown',
];
const ENGINE_NPM_ALLOWED = [];

/** Forbid every target under src/ or spec/ that is not in `allowed` (a regex source).
 * spec/ is data: only its .json files may be imported, so it cannot launder code. */
const onlyImports = (name, layer, allowed, comment) => ({
  name,
  severity: 'error',
  comment,
  from: { path: `^src/${layer}/` },
  to: { path: '^(src|spec)/', pathNot: `^(${allowed})` },
});

/** @type {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular imports crash pages and hide the real layering.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment: 'Every import must resolve; a typo must not slip past the layer rules.',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'src-has-only-known-layers',
      severity: 'error',
      comment: `Code under src/ belongs to one of: ${LAYERS}. Root files and new folders are not importable.`,
      from: { path: '^src/' },
      to: { path: '^src/', pathNot: `^src/(${LAYERS})/` },
    },
    {
      name: 'src-root-files-import-nothing',
      severity: 'error',
      comment: 'A file directly under src/ belongs to no layer, so it may not import anything.',
      from: { path: '^src/[^/]+$' },
      to: {},
    },
    onlyImports(
      'pipeline-allow-list',
      'pipeline',
      'src/pipeline/|spec/.+\\.json$',
      'pipeline is the bottom layer: pipeline and spec/*.json only.',
    ),
    onlyImports(
      'engine-allow-list',
      'engine',
      'src/engine/|src/pipeline/|spec/.+\\.json$',
      'engine may import engine, pipeline and spec/*.json only (language-free: no i18n).',
    ),
    onlyImports(
      'ui-allow-list',
      'ui',
      'src/ui/|src/engine/|src/pipeline/|src/i18n/',
      'ui must not import app (or anything outside the layers).',
    ),
    onlyImports(
      'i18n-allow-list',
      'i18n',
      'src/i18n/',
      'i18n is a leaf: dictionaries and locale config only.',
    ),
    {
      name: 'pipeline-engine-no-packages',
      severity: 'error',
      comment:
        'pipeline and engine run in Node and in the browser and stay framework-free: no react, next, ' +
        'UI packages or node: builtins. Add a package to ENGINE_NPM_ALLOWED deliberately.',
      from: { path: '^src/(pipeline|engine)/' },
      to: {
        dependencyTypes: [...NPM_TYPES, 'core'],
        pathNot:
          ENGINE_NPM_ALLOWED.length > 0 ? `^node_modules/(${ENGINE_NPM_ALLOWED.join('|')})` : '^$',
      },
    },
    {
      name: 'grid-only-on-the-dashboard-page',
      severity: 'error',
      comment:
        'react-grid-layout and src/ui/dashboard/ (the grid, its keyboard steps, the fixed analysis ' +
        'views) belong to the Dashboard page only: any other module importing them puts them into ' +
        'the Charts page or another page (the Charts page shares builder/ with the dashboard).',
      // (a unit test may compare with the library: tests are not in any page)
      from: {
        path: '^src/',
        pathNot: ['^src/ui/dashboard/', '^src/ui/pages/DashboardPage[.]tsx$', '[.]test[.]ts$'],
      },
      to: { path: ['/react-grid-layout/', '^src/ui/dashboard/'] },
    },
    {
      name: 'src-imports-nothing-outside-src-and-spec',
      severity: 'error',
      comment:
        'Relative imports from src/ may not reach tooling or config (scripts/, private/, ...).',
      from: { path: '^src/' },
      to: { dependencyTypes: ['local'], pathNot: '^(src|spec)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};

export default config;
