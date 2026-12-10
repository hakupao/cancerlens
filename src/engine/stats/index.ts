// The numeric core of the statistics: plain arrays in, plain objects out (docs/statistical-methods.md).
export { StatsInputError, type Label, type StatsErrorCode } from './check.ts';
export {
  betaInc,
  betaIncInv,
  chiSquareSf,
  gammaInc,
  logGamma,
  normalCdf,
  normalQuantile,
  normalSf,
  tCdf,
  tSf,
  Z_975,
} from './dist.ts';
export {
  atRisk,
  kaplanMeier,
  kmMedian,
  kmQuantile,
  QUANTILE_TOL,
  survivalAt,
  type Km,
  type KmQuantile,
  type KmRow,
} from './km.ts';
export { logRank, type LogRank, type LogRankGroup, type LogRankStatus } from './logrank.ts';
export {
  cumulativeIncidence,
  grayTest,
  type Cif,
  type CifOptions,
  type CifRow,
  type Gray,
  type GrayGroup,
  type GrayOptions,
  type GrayStatus,
} from './cif.ts';
export {
  CUTPOINT_PERCENTS,
  cutpointAnalysis,
  percentile,
  type CutRow,
  type CutSide,
  type CutSideStatus,
} from './cutpoint.ts';
export {
  COX_MAX_ITER,
  coxph,
  type Cox,
  type CoxOptions,
  type CoxStatus,
  type Ties,
} from './cox.ts';
export {
  clopperPearson,
  riskDifference,
  type Proportion,
  type RiskDifference,
} from './proportions.ts';
export {
  chiSquareTest,
  FISHER_REL_TOL,
  fisherExact,
  welchT,
  wilcoxonRankSum,
  type ChiSquare,
  type RankSum,
  type WelchT,
} from './table1.ts';
