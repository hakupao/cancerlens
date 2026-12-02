# CancerLens — Statistical Methods

The statistics behind the analysis requests (`docs/request-protocol.md` §4), implemented in
`src/engine/stats/` without a statistics library: the same code runs in Node, where the
published seed is chosen, and in the browser. All data is synthetic. This document gives each
definition and every convention where software packages differ. `study-design.md` §3 says which
method is used for which endpoint.

Notation: at the distinct times `t₁ < t₂ < …`, `nⱼ` subjects are at risk (time ≥ `tⱼ`), `dⱼ` have
the event and `cⱼ` are censored. `z = Φ⁻¹(0.975) = 1.959963984540054` for every 95% interval.

## 1. Kaplan-Meier

- **Estimate.** `S(t) = ∏_{tⱼ ≤ t} (1 − dⱼ / nⱼ)`, right-continuous. One row per distinct time,
  censoring-only times included.
- **Ties between an event and a censoring** at the same time: the censored subject is counted at
  risk at that time (events come first), the usual convention.
- **Greenwood variance.** `Var̂ S(t) = S(t)² Σ_{tⱼ ≤ t} dⱼ / (nⱼ (nⱼ − dⱼ))`; the standard error is
  its square root. Where `S(t) = 0` (the last subject at risk has died) the sum is infinite and the
  standard error is `null`.
- **Pointwise interval, log-log.** With `θ = ln(−ln S)` and `se(θ) = √(Σ dⱼ / (nⱼ(nⱼ − dⱼ))) / |ln S|`:
  `[S^exp(z·se(θ)), S^exp(−z·se(θ))]`. The interval is `null` where `S = 1` (no event yet) or
  `S = 0`, where it is not defined. (lifelines writes `[S, S]` there.)
- **Quantiles.** The `p`-quantile (the median is `p = 0.5`) is the smallest `t` with
  `S(t) ≤ 1 − p`, `null` if never reached. **Midpoint rule:** if `S(t)` equals `1 − p` (the curve
  is flat exactly at that level), the quantile is the midpoint between `t` and the next time where
  the curve drops; if it never drops again, it is `t`. "Equal" means within an absolute
  `√ε = 1.49 × 10⁻⁸`. Under this rule the median of an uncensored sample is the usual sample
  median. Not every package takes it: with two deaths, at 5 and 7 (the curve is 0.5 from 5 to 7),
  lifelines gives 5, statsmodels 7, the engine 6.
- **Interval of a quantile: Brookmeyer-Crowley.** The set of times whose log-log interval contains
  `1 − p`; computed as the same quantile rule applied to the lower band (the lower limit) and the
  upper band (the upper limit). Where the band is undefined (`S = 1`, `S = 0`) it does not reach
  `1 − p`, so a limit that the band never reaches before the curve drops to 0 is `null` (not
  reached): the engine does not extend the band to 0 where the log-log interval does not exist.
  lifelines and statsmodels report the time where `S` reaches 0 in that case; elsewhere the three
  agree.
- **Risk table.** `atRisk(t)` is the number with time ≥ `t`.
- **Median follow-up: reverse Kaplan-Meier.** The same estimate with the event indicator
  reversed (a censoring is the "event"); with OS this is the median follow-up of study-design
  §3. The request option `reverse: true` does the reversal; in code,
  `kaplanMeier(time, event.map((e) => 1 - e))`.

## 2. Log-rank test

For `K ≥ 2` groups, at each event time `tⱼ` (in each stratum), with `n_kj` at risk in group `k`:

- `E_k = Σⱼ n_kj dⱼ / nⱼ`, `O_k` the observed events;
- `V_kl = Σⱼ dⱼ (nⱼ − dⱼ)/(nⱼ − 1) · (n_kj / nⱼ)(δ_kl − n_lj / nⱼ)`, the hypergeometric covariance
  (the factor is 0 when `nⱼ = 1`).

`X² = (O − E)ᵀ V⁻¹ (O − E)` over the first `K − 1` groups, compared with χ² on `K − 1` degrees
of freedom; the p-value is two-sided (the upper tail of χ²). **Stratified:** `O − E` and `V` are
summed over the strata first, then the quadratic form is taken (not a sum of per-stratum
statistics). A stratum with one group or without events adds nothing. The system `V x = O − E` is
solved by Gaussian elimination with partial pivoting; a pivot below 10⁻¹² times the largest
entry is reported as `singular` (for example a group never at risk at an event time, or a
variance of 0, as when every subject dies at the same time). Statuses:
`one-group`, `no-events`, `singular`; then the statistic and p are `null`.

## 3. Cox proportional hazards (one covariate)

The partial likelihood with a single covariate `x` (the group indicator, 1 for the level compared
with the reference, or a number). Each stratum has its own risk sets and they share β.

- **Normalised covariate.** The fit runs on `x' = (x / p₀ − mean(x / p₀)) / p₁`, where `p₀` and
  `p₁` are the powers of two that put the largest `|x|` and then the largest `|x / p₀ − mean|` in
  `[1, 2)`. Dividing by a power of two is exact, so the fit on `x'` is the fit on `x`, with
  coefficient `γ = β · p₀ · p₁`; this makes the fit independent of the unit of `x` and keeps
  every intermediate quantity in the double range.
- **Newton-Raphson** on γ from 0, at most 50 iterations; when a full step lowers the log
  likelihood (by more than 10⁻¹² of its size) the step is halved, at most 40 times. **Converged**
  when the step is at most `5 × 10⁻¹³ · max(1, |γ|)`; if the cap is reached first, the last
  iterate is still accepted when `|U| / √I ≤ 10⁻⁹` (a likelihood so flat that rounding keeps the
  step from vanishing). Every accepted fit is then checked to be a stationary point,
  `|U| / √I ≤ 10⁻⁸` at the returned γ (a scale-free quantity); otherwise the status is
  `not-converged`. So `ok` guarantees that the returned β is a stationary point to within about
  10⁻⁸ of its standard error (`|U| / √I ≤ 10⁻⁸`), not a relative precision of β: in a nearly flat
  likelihood with β close to 0 the relative error of β can be much larger than 10⁻⁹.
- **Overflow.** The sums over a risk set are kept as `Σ e^{γx' − c}` with a running offset `c`,
  moved to the largest term and re-centred on its `x'` whenever a term would exceed `e^{30}`,
  and also when the first term of a stratum would be below `e^{−30}` (log-sum-exp), so the
  likelihood, score and information are finite for every finite γ.

- **Ties, Efron** (the default, study-design §3): for `d` deaths `D` at a time with risk set `R`,
  the contribution is `Σ_{i∈D} βxᵢ − Σ_{k=0}^{d−1} ln(Σ_R e^{βx} − (k/d) Σ_D e^{βx})`.
  **Breslow**: `Σ_{i∈D} βxᵢ − d ln Σ_R e^{βx}`. Without ties the two are the same.
- **Hazard ratio** `exp(β̂)`, **Wald** interval `exp(β̂ ± z·se)` with `se = I(β̂)^{−1/2}`, Wald
  `z = β̂ / se` and two-sided `p = 2(1 − Φ(|z|))`. **Score test** at β = 0: `U(0)² / I(0)` on 1
  df; without ties and strata it equals the log-rank statistic.
- **Direction.** HR = hazard of the other level ÷ hazard of the reference. The reference is
  explicit in every request; there is no default.
- **When β cannot be estimated** the result has a status and `null` estimates, never an infinite
  value or a loop: `empty`, `no-events`, `constant-covariate` (x does not vary in any risk set at an
  event: e.g. one arm only, or the covariate is constant within each stratum), and
  `monotone-likelihood`. The likelihood has a finite maximum exactly when some death has `x` below
  the largest `x` of its risk set and some death has `x` above the smallest; otherwise it increases
  without bound as β → ±∞ (for example an arm with no events), which is detected before
  iterating. The score test is still given there when `I(0) > 0` (and finite). `not-converged`:
  no stationary point was reached. `out-of-range`: the fit exists, but β, its standard error or
  `exp(β ± z·se)` is not a positive finite double (a numeric covariate on a tiny scale, or a
  maximum at a very large β); `z`, `p`, the log likelihoods and β and se where finite are given,
  the hazard ratio and its interval are `null`. A coefficient so small that it underflows (its
  true value is below the smallest positive double) is reported as 0, with hazard ratio and
  interval 1, and the status stays `ok`. (For estimates under monotone likelihood see Heinze &
  Schemper 2001; the engine does not penalise.)

## 4. Proportions

- **Clopper-Pearson** exact interval for `x` of `n`: lower = the α/2 quantile of Beta(x, n − x + 1),
  upper = the 1 − α/2 quantile of Beta(x + 1, n − x). `x = 0`: lower 0, upper `1 − (α/2)^{1/n}`;
  `x = n`: lower `(α/2)^{1/n}`, upper 1; `n = 0`: everything `null`.
- **Difference** of two proportions, other − reference: `d = p₁ − p₂`, Wald interval
  `d ± z √(p₁(1 − p₁)/n₁ + p₂(1 − p₂)/n₂)`; `null` when a denominator is 0. Descriptive, as in
  study-design §3. When each rate is 0 or 1 the root is 0 and the interval a point: the `response`
  request then reports the difference as not estimable (`out-of-range`, `request-protocol.md`
  §4.4); the statistics function itself is unchanged.

## 5. Tests of a baseline table

In a `table1` request (`request-protocol.md` §4.7) a category, ordinal or flag is tested with
Pearson χ², or with Fisher's exact test when the table is 2 × 2 with an expected count below 5, and
a number with the Wilcoxon rank-sum test; missing values take no part. Welch's t test is not used
there.

- **Pearson χ²** (r × c) without continuity correction; rows and columns with a zero total are
  left out, df = (r − 1)(c − 1) of what remains, fewer than 2 rows or columns is `degenerate`. The
  smallest expected count is returned so that the interface can warn when it is below 5. For a
  2 × 2 table χ² is the square of the pooled two-proportion z.
- **Fisher's exact test** (2 × 2), two-sided: the sum of the hypergeometric probabilities (margins
  fixed) of all tables whose probability is at most that of the observed table, the comparison
  with a relative tolerance of 10⁻⁷, so that tables of equal probability are not lost to
  rounding. An empty table gives 1.
- **Welch's t test**: `t = (x̄₁ − x̄₂) / √(s₁²/n₁ + s₂²/n₂)`, Welch-Satterthwaite df
  `(s₁²/n₁ + s₂²/n₂)² / ((s₁²/n₁)²/(n₁ − 1) + (s₂²/n₂)²/(n₂ − 1))`, two-sided p from Student's t.
  Fewer than 2 values in a group: `too-few`; both variances 0: `zero-variance`.
- **Wilcoxon rank-sum** (Mann-Whitney), normal approximation: `W` = the rank sum of the first group
  with mid-ranks for ties, `E[W] = n₁(N + 1)/2`,
  `Var W = n₁n₂/12 · (N + 1 − Σ(tᵢ³ − tᵢ)/(N(N − 1)))` over the tie groups,
  `z = sign(W − E)·max(|W − E| − ½, 0)/√Var` (continuity correction towards 0), two-sided
  `p = 2(1 − Φ(|z|))`. When `|W − E| ≤ ½` this gives `p = 1`, as scipy `mannwhitneyu`; a
  package that subtracts ½ with the sign of `W − E` gives a p slightly below 1 there. All values
  equal: `all-tied`.

## 6. Distribution functions

The normal, χ² and t distributions and the regularised incomplete beta function are written in
the engine. A small library was considered first; none of the candidates met all of
the requirements (licence, at most 10 packages, at most 15 KB gzipped, synchronous, maintained):
the WebAssembly port of Cephes is 137 KB gzipped and loads asynchronously, jStat (one 21 KB
bundle) has had no release since 2022, the stdlib packages pull in dozens of dependencies.

- `ln Γ`: Lanczos (g = 7, 9 coefficients). Regularised incomplete gamma `P(a, x)` by its series for
  `x < a + 1`, `Q(a, x)` by Legendre's continued fraction otherwise (modified Lentz). The normal
  upper tail is `½ Q(½, z²/2)`; χ² upper tail `Q(k/2, x/2)`.
- Incomplete beta `I_x(a, b)` by its continued fraction on the side of `x = (a + 1)/(a + b + 2)`
  where it converges fast. The value on that side has relative precision; the other one,
  `1 −` it, has only absolute precision (about 10⁻¹⁶), which matters when it is small. The t upper tail is
  `½ I_{ν/(ν+t²)}(ν/2, ½)` with `1 − x = t²/(ν + t²)` passed exactly.
- **Upper tails are computed directly, never as `1 − cdf`**, so a p-value of 10⁻¹² keeps its
  relative precision (the comparison with 50-digit references reaches 10⁻³⁰⁰ for the normal).
- Inverses (the normal quantile, the incomplete beta inverse for Clopper-Pearson): Newton steps on
  the logarithm of the tail inside a shrinking bracket, with bisection when a step leaves it;
  every loop has an iteration cap. The incomplete beta inverse solves on the lower tail for
  `p ≤ ½` and returns `1 −` the root of the swapped problem for `p > ½`, so for `p > ½` a small
  quantile has only absolute precision (about 10⁻¹⁶). Clopper-Pearson only asks for `p = α/2`.
- **Range.** The relative precision of 10⁻⁹ (and better than 10⁻¹² in the tests) holds for
  parameters up to about 10⁵ (degrees of freedom, `a`, `b`, `n`) and for `a`, `b` within a few
  orders of magnitude of each other; beyond that the cancellation in `ln Γ` costs digits (about
  10⁻¹¹ for χ² with 10⁵ df, 10⁻⁶ for t with 10⁹ df). The analyses here stay far inside it.

## 7. Checks against established software

`scripts/reference/` recomputes the same quantities with lifelines 0.30.3, statsmodels 0.15.0,
scipy 1.18.1 and mpmath 1.3.0 (50 digits) on synthetic inputs (seeds 1–3 and the published seed
1016 of this repository, and hand-made edge cases); the tests compare with relative tolerance 10⁻⁹ (Kaplan-Meier, test
statistics, p-values, distribution functions) and 10⁻⁶ for the Cox β and its standard error,
because the fitters stop at different points. The differences in convention listed above (the
median midpoint, an undefined band, the interval at `S = 1` and `S = 0`) are asserted as
differences. Hand-worked examples and identities (Efron = Breslow without ties, the score test =
log-rank, swapping the groups inverts the HR, invariance under a monotone change of time scale,
a constant stratum = no strata) are tested separately.

## 8. Sources

- Kaplan, E. L., Meier, P. (1958). Nonparametric estimation from incomplete observations.
  _Journal of the American Statistical Association_ 53, 457–481.
- Greenwood, M. (1926). The natural duration of cancer. _Reports on Public Health and Medical
  Subjects_ 33. London: HMSO.
- Kalbfleisch, J. D., Prentice, R. L. (2002). _The Statistical Analysis of Failure Time Data_,
  2nd ed. Wiley. (The log-log interval.)
- Brookmeyer, R., Crowley, J. (1982). A confidence interval for the median survival time.
  _Biometrics_ 38, 29–41.
- Mantel, N. (1966). Evaluation of survival data and two new rank order statistics arising in its
  consideration. _Cancer Chemotherapy Reports_ 50, 163–170.
- Peto, R., Peto, J. (1972). Asymptotically efficient rank invariant test procedures. _Journal of
  the Royal Statistical Society A_ 135, 185–207.
- Cox, D. R. (1972). Regression models and life-tables. _Journal of the Royal Statistical
  Society B_ 34, 187–220.
- Breslow, N. (1974). Covariance analysis of censored survival data. _Biometrics_ 30, 89–99.
- Efron, B. (1977). The efficiency of Cox's likelihood function for censored data. _Journal of
  the American Statistical Association_ 72, 557–565.
- Heinze, G., Schemper, M. (2001). A solution to the problem of monotone likelihood in Cox
  regression. _Biometrics_ 57, 114–119.
- Therneau, T. M., Grambsch, P. M. (2000). _Modeling Survival Data: Extending the Cox Model_.
  Springer. (The conventions of R `survival`.)
- Clopper, C. J., Pearson, E. S. (1934). The use of confidence or fiducial limits illustrated in
  the case of the binomial. _Biometrika_ 26, 404–413.
- Agresti, A. (2013). _Categorical Data Analysis_, 3rd ed. Wiley. (Pearson χ², Fisher's exact
  test.)
- Welch, B. L. (1947). The generalization of "Student's" problem when several different
  population variances are involved. _Biometrika_ 34, 28–35.
- Wilcoxon, F. (1945). Individual comparisons by ranking methods. _Biometrics Bulletin_ 1,
  80–83. Mann, H. B., Whitney, D. R. (1947). On a test of whether one of two random variables is
  stochastically larger than the other. _Annals of Mathematical Statistics_ 18, 50–60.
- Lanczos, C. (1964). A precision approximation of the gamma function. _Journal of the Society
  for Industrial and Applied Mathematics, Series B: Numerical Analysis_ 1, 86–96.
- Press, W. H., Teukolsky, S. A., Vetterling, W. T., Flannery, B. P. (2007). _Numerical Recipes_,
  3rd ed. Cambridge University Press. (§6.1–6.4: gamma, incomplete gamma and beta functions;
  §5.2: the modified Lentz method.)
- Abramowitz, M., Stegun, I. A. (1964). _Handbook of Mathematical Functions_. National Bureau of
  Standards. (26.2.23: the start value of the normal quantile.)
