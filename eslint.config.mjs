import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import {
  engineImportConfig,
  generatorNoDateConfig,
  pipelineDeterminismConfig,
} from './scripts/lib/pipeline-lint.ts';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  pipelineDeterminismConfig,
  generatorNoDateConfig,
  engineImportConfig,
  globalIgnores([
    '.next/**',
    'out/**',
    'coverage/**',
    'next-env.d.ts',
    'private/**',
    '.omc/**',
    '.playwright-mcp/**',
    'scripts/lib/fixtures/**',
  ]),
]);
