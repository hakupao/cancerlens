import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import {
  generatorNoDateConfig,
  pipelineDeterminismConfig,
  pipelineWorkerConfig,
} from './scripts/lib/pipeline-lint.ts';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  pipelineDeterminismConfig,
  pipelineWorkerConfig,
  generatorNoDateConfig,
  globalIgnores([
    '.next/**',
    'out/**',
    '.cloudflare/**',
    'coverage/**',
    'next-env.d.ts',
    'private/**',
    '.omc/**',
    '.playwright-mcp/**',
    'test-results/**',
    'playwright-report/**',
    'scripts/lib/fixtures/**',
  ]),
]);
