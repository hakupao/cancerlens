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

The competing-risk and cut-point functions (§8, §9) have their own reference,
`scripts/reference/cif_reference.py` (the same pinned versions, with numpy 2.5.5 and pandas 2.3.3),
on the CIF-A and CIF-B codings of seeds 1–3 and 1016, hand-made edge cases and the ORV-BM1
cut-point data of the same seeds. Tolerances (relative): the cumulative incidence, its standard
error and interval, and the log-rank test 10⁻⁹ (statsmodels `CumIncidenceRight` for the estimate
and standard error; lifelines `AalenJohansenFitter` for the estimate and interval, only on curves
where no two events of different causes share a time, because it randomly jitters such times);
the Cox β and its standard error 10⁻⁶ against statsmodels. lifelines stops earlier when β is close
to 0 (seed 1016, P30, below the cut: β = 0.0029, off by 7 × 10⁻⁶), so its β is compared in units of
the standard error, within 10⁻⁴ se. The cut itself is compared exactly with numpy
`quantile(method="inverted_cdf")`. Gray's test (§8.2) is compared with the R package cmprsk 2.2.12
(`cuminc`, R 4.6.2; `scripts/reference/cif_gray_reference.R`), unstratified and stratified, on
the same datasets and on further made-up sets (three and four groups, a stratum without one group,
a negative tie factor, a singular and a negative statistic): the statistics agree to about 10⁻¹⁴
relative, and the test allows 10⁻⁹ relative or 10⁻¹² absolute, whichever is wider. The p-values
differ more where p is small (4.8 × 10⁻⁹ relative at p = 7.05 × 10⁻⁹, 2.5 × 10⁻¹⁵ absolute)
because R's χ² tail keeps fewer digits there; the engine's value agrees with a 40-digit
computation. The statuses agree too: cmprsk writes −1 where the engine reports `singular`, and a
statistic below 0 with p = 1 where the engine reports `negative-statistic`.
It is also tested with a hand-worked example and identities (without censoring, before any group
runs out of subjects, the score is the log-rank observed − expected with competing events kept at
risk; the same statistic whichever group is left out; invariance under a monotone change of time;
strata add up).

## 8. Competing risks

Status codes: 0 = censored, a positive integer = the cause of the event. One cause is of
interest; every other positive code is a competing event. Notation as in §1, with `d₁ⱼ` events of
the cause of interest and `dⱼ` events of any cause at `tⱼ`, and `S` the all-cause Kaplan-Meier.

### 8.1 Cumulative incidence (Aalen-Johansen)

- **Estimate.** `F(t) = Σ_{tⱼ ≤ t} S(tⱼ−) d₁ⱼ / nⱼ`, right-continuous, one row per distinct time
  (censoring-only times included). An event and a censoring at the same time: the censored subject
  is at risk at that time (as §1). Without competing events `F = 1 − S`; the incidences of all
  causes and `S` add up to 1.
- **Variance, delta method** (Marubini & Valsecchi 1995; Dinse & Larson 1986; statsmodels,
  lifelines and SAS `ERROR=DELTA` use the same):
  `Var̂ F(t) = Σ_{tⱼ ≤ t} [F(t) − F(tⱼ)]² dⱼ / (nⱼ(nⱼ − dⱼ)) + Σ_{tⱼ ≤ t} S(tⱼ−)² d₁ⱼ (nⱼ − d₁ⱼ) / nⱼ³
− 2 Σ_{tⱼ ≤ t} [F(t) − F(tⱼ)] S(tⱼ−) d₁ⱼ / nⱼ²`. Without competing events it is Greenwood's
  (§1). Where every subject at risk at a time has an event then (`nⱼ = dⱼ`, the last time of the
  curve) the first sum is 0 · ∞: the standard error is `null` there (the libraries give NaN). The
  Aalen-type variance (SAS's default) is not used.
- **Pointwise interval, log(−log).** With `θ = ln(−ln F)` and `se(θ) = se(F) / (F |ln F|)`:
  `[F^exp(z·se(θ)), F^exp(−z·se(θ))]`, inside (0, 1) (lifelines uses the same transformation and
  labels the two bounds the other way round). `null` where `F = 0`, `F = 1` or the standard error
  is `null`.

### 8.2 Gray's test

Gray's K-sample test (1988) of equal cumulative incidence of the cause of interest, with the
weight `K_k(t) = R_k(t)` (ρ = 0 in Gray's family, the usual default). The engine gives the same
statistic and p-value as the R package cmprsk (`cuminc`), to a relative 10⁻⁹ on every reference
dataset (§7). Per group `k`, at each distinct time `t` with an event of any cause, with `Y_k` at
risk, `S_k(t−)` the group's all-cause Kaplan-Meier and `F₁ₖ(t−)` its cumulative incidence just
before `t`, `d₁ₖ` and `d₂ₖ` its events of the cause of interest and of other causes:

- **Weights.** `R_k = Y_k (1 − F₁ₖ(t−)) / S_k(t−)` and `h_k = Y_k / S_k(t−)` (both 0 once group `k`
  has no one at risk); a dot is the sum over the groups.
- **Score.** `z_k = Σ_t (d₁ₖ − R_k d₁. / R.)`: observed minus expected events of the cause, with
  `d₁. / R.` the pooled subdistribution hazard (Gray's (2.5)). The scores add up to 0. Without
  censoring, before any group runs out of subjects, `z_k` is the log-rank observed − expected with
  competing events kept at risk.
- **Null incidence.** `F⁰(t) = Σ_{s ≤ t} d₁.(s) / h.(s)` (Gray's (2.11)), `G⁰ = 1 − F⁰`, and its
  hazard `dΛ⁰(t) = dF⁰(t) / G⁰(t−)` (0 where `G⁰(t−) = 0`).
- **Covariance**, Gray's (2.10) with the limits estimated as follows:
  `σ_kk' = Σ_r Σ_t [a_kr a_k'r dF⁰ f₁ᵣ + b_kr b_k'r dF₂ᵣ f₂ᵣ] / h_r` over the times where
  `h_r > 0`, where `dF₂ᵣ = S_r(t−) d₂ᵣ / Y_r` is the jump of group `r`'s incidence of the other
  causes, and
  - `d_kr = h_k (δ_kr − h_r / h.)` (the weight `K_k / G⁰` is estimated by `h_k`; under the null
    `R_k / h_k = 1 − F₁ₖ(t−)` estimates `G⁰(t−)`);
  - `C_kr(t) = Σ_{s > t} d_kr(s) dΛ⁰(s)`, the part of the score that later times owe to an event at
    `t`;
  - `a_kr = d_kr + (1 − G⁰(t) / S_r(t)) C_kr(t)` and `b_kr = −(G⁰(t) / S_r(t)) C_kr(t)`, with
    `G⁰(t)` and `S_r(t)` just after the events at `t` (0 when `C_kr(t) = 0`).

  Since `Σ_k d_kr = 0`, the rows of `σ` add up to 0 like the scores, and the statistic does not
  depend on which group is left out of the quadratic form.

- **Tied events** (correction factors, 1 without ties): for the cause of interest
  `f₁ᵣ = 1 − (d₁. − 1) / (h. S_r(t−) − 1)` when `d₁. > 1`, which is the hypergeometric factor
  `(Y. − d₁.) / (Y. − 1)` of the log-rank test (§2) when no group has had an event yet; for the
  other causes `f₂ᵣ = (Y_r − d₂ᵣ) / (Y_r − 1)` when `d₂ᵣ > 1`. `f₁ᵣ` is below 0 when group `r`
  has few subjects left and a small `S_r(t−)` while the tie is large (cmprsk gives the same); the
  covariance estimate is then not always positive definite. In seeded simulations under the null
  (150 subjects, 2000 replicates each; continuous times, and times rounded up to whole units so that
  about 30 distinct times carry heavy ties; with and without censoring and strata) the mean
  statistic was 1.02–1.04 for 1 df and 2.15–2.18 for 2 df, with 4.9–6.3 % rejected at the 5 %
  level: close to nominal, slightly liberal under heavy ties.
- **Statistic.** `X² = zᵀ σ⁻¹ z` over the first `K − 1` groups in label order, χ² on `K − 1` df.
  **Stratified:** the scores and covariances are summed over the strata before the quadratic form
  (Gray 1988, §2). Statuses `one-group` (fewer than two groups), `no-events` (no event of the cause
  of interest; cmprsk gives no test then) and `singular` (the covariance cannot be inverted, as in
  §2, or is not finite; cmprsk writes −1); then the statistic and p are `null`.
  `negative-statistic`: the quadratic form is below 0 (possible only with ties, see above); the
  statistic is given as computed and p is 1, as cmprsk reports it, but the test has no meaning.

### 8.3 CIF-A and CIF-B of the trial data

Derived at run time from ADTTE and ADSL; no ADaM variable or parameter is added.

| Analysis                                                   | Source                                            | Coding                                                                                                                             | Time   |
| ---------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------ |
| CIF-A: progression vs death without documented progression | ADTTE `PARAMCD = PFS`                             | `CNSR = 0` and `EVNTDESC = DISEASE PROGRESSION` → 1; `CNSR = 0` and `EVNTDESC = DEATH` → 2; `CNSR = 1` → 0                         | `AVAL` |
| CIF-B: death by cause                                      | ADTTE `PARAMCD = OS`, ADSL `DTHCAUS` by `USUBJID` | death of the chosen cause (default PROGRESSIVE DISEASE; also ADVERSE EVENT, OTHER) → 1; death of another cause → 2; `CNSR = 1` → 0 | `AVAL` |

CIF-A's competing event is **death without documented progression**, not "death without
progression": the PFS rules count a death after a progression that no scan recorded as a PFS death
(data-spec §5.2). In CIF-B, OTHER holds both deaths before progression not caused by an adverse
event and the deaths after progression that the data give the cause OTHER.

## 9. Cut-point analysis

For a continuous baseline marker (ORV-BM1, ADSL `ORVBM1BL`), in the ITT subjects with a value:

- **The cut** at percentile `P` (an integer) inverts the empirical distribution function: sort the
  `n` values and take the `k`-th smallest, `k = ⌈P · n / 100⌉`, computed in integers
  (`⌊(P · n + 99) / 100⌋`, so that no rounding of `P / 100` can move it). This is type 1 of Hyndman
  & Fan (1996), numpy `quantile(method="inverted_cdf")`; the cut is always an observed value.
- **Groups.** High: value ≥ cut; low: value < cut. Ties at the cut go to the high group, so the
  high group can be larger than `(100 − P) %`.
- **Percentiles** 20, 25, …, 80 (13 steps of 5): without many ties at the cut the smaller group
  is still about 20 % of the subjects at the ends; ties at the cut make the low group smaller, and
  it can be empty.
- **A side that cannot be compared** has a status: `empty` (no subject), `one-arm` (one arm only)
  or `no-events`; its Cox fit and log-rank test then carry their own statuses (§2, §3), and the
  difference between the sides is not computed.
- **Per group**: the experimental arm vs the reference, unstratified Cox (§3, Efron ties) with its
  Wald interval, and the unstratified log-rank test (§2).
- **Difference between the groups**, descriptive: `z = (β_high − β_low) / √(se_high² + se_low²)`,
  two-sided normal p (only when both fits are `ok`). The cut is chosen after looking at the data and
  every cut is a separate test, so neither p is adjusted for multiplicity: both are exploratory.

## 10. Sources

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
- Gray, R. J. (1988). A class of K-sample tests for comparing the cumulative incidence of a
  competing risk. _Annals of Statistics_ 16, 1141–1154.
- Marubini, E., Valsecchi, M. G. (1995). _Analysing Survival Data from Clinical Trials and
  Observational Studies_. Wiley. (The delta-method variance of the cumulative incidence.)
- Dinse, G. E., Larson, M. G. (1986). A note on semi-Markov models for partially censored data.
  _Biometrika_ 73, 379–386.
- Aalen, O. O., Johansen, S. (1978). An empirical transition matrix for non-homogeneous Markov
  chains based on censored observations. _Scandinavian Journal of Statistics_ 5, 141–150.
- Hyndman, R. J., Fan, Y. (1996). Sample quantiles in statistical packages. _The American
  Statistician_ 50, 361–365.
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
