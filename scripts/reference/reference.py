# Reference values for the statistics engine (src/engine/stats), computed with established
# libraries from scripts/reference/inputs.json (synthetic data only). Writes expected.json.
#
# Pinned environment (see README.md):
#   uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
#     --with 'scipy==1.18.1' --with 'mpmath==1.3.0' python -I scripts/reference/reference.py
#
# lifelines 0.30.3: Kaplan-Meier with the log-log ("exponential Greenwood") interval, medians,
#   Cox (Efron), the unstratified log-rank test.
# statsmodels 0.15.0: Greenwood standard errors, the Brookmeyer-Crowley median interval
#   (cloglog), the stratified log-rank test, Cox (Efron and Breslow, strata), the score test,
#   Clopper-Pearson, the Wald difference of proportions.
# scipy 1.18.1: chi-square, Fisher, Welch, Mann-Whitney, Clopper-Pearson; mpmath 1.3.0 (50 digits)
#   for the distribution functions, scipy alongside as a cross-check.
import hashlib
import json
import math
import sys
import warnings
from pathlib import Path

import lifelines
import mpmath as mp
import numpy as np
import pandas as pd
import scipy
import statsmodels
from lifelines import CoxPHFitter, KaplanMeierFitter
from lifelines.statistics import multivariate_logrank_test
from scipy import stats
from statsmodels.duration.hazard_regression import PHReg
from statsmodels.duration.survfunc import SurvfuncRight, survdiff
from statsmodels.stats.proportion import confint_proportions_2indep, proportion_confint

HERE = Path(__file__).resolve().parent
VERSIONS = {
    "python": sys.version.split()[0],
    "lifelines": lifelines.__version__,
    "statsmodels": statsmodels.__version__,
    "scipy": scipy.__version__,
    "numpy": np.__version__,
    "pandas": pd.__version__,
    "mpmath": mp.__version__,
}
PINNED = {"lifelines": "0.30.3", "statsmodels": "0.15.0", "scipy": "1.18.1", "mpmath": "1.3.0"}
for k, v in PINNED.items():
    if VERSIONS[k] != v:
        sys.exit(f"{k} {VERSIONS[k]} is not the pinned {v}")

warnings.simplefilter("ignore")
mp.mp.dps = 50


def num(x):
    """A float for JSON, or None for NaN / inf / None."""
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def km_reference(time, event):
    t = np.asarray(time, dtype=float)
    e = np.asarray(event, dtype=int)
    kmf = KaplanMeierFitter().fit(t, e, alpha=0.05)
    sf = kmf.survival_function_.iloc[:, 0]
    ci = kmf.confidence_interval_
    et = kmf.event_table
    rows = []
    for tt in et.index:
        if tt == 0 and et.loc[tt, "removed"] == 0:
            continue  # lifelines adds t = 0 to the timeline
        rows.append(
            {
                "t": float(tt),
                "nRisk": int(et.loc[tt, "at_risk"]),
                "nEvent": int(et.loc[tt, "observed"]),
                "nCensor": int(et.loc[tt, "censored"]),
                "surv": float(sf.loc[tt]),
                "lower": num(ci.loc[tt].iloc[0]),
                "upper": num(ci.loc[tt].iloc[1]),
            }
        )
    out = {"rows": rows, "median_lifelines": num(kmf.median_survival_time_)}
    if e.sum() > 0:
        med_ci = lifelines.utils.median_survival_times(kmf.confidence_interval_)
        out["median_ci_lifelines"] = [num(med_ci.iloc[0, 0]), num(med_ci.iloc[0, 1])]
        s = SurvfuncRight(t, e)
        out["greenwood_statsmodels"] = [
            {"t": float(a), "se": num(b)} for a, b in zip(s.surv_times, s.surv_prob_se)
        ]
        out["median_statsmodels"] = num(s.quantile(0.5))
        lo, hi = s.quantile_ci(0.5, alpha=0.05, method="cloglog")
        out["median_ci_statsmodels"] = [num(lo), num(hi)]
    return out


def cox_statsmodels(t, e, x, strata, ties):
    m = PHReg(t, x[:, None], status=e, strata=strata, ties=ties)
    r = m.fit(method="newton", maxiter=200, gtol=1e-13, disp=False)
    u = float(m.score(np.zeros(1))[0])
    h = float(-m.hessian(np.zeros(1))[0, 0])
    return {
        "beta": float(r.params[0]),
        "se": float(r.bse[0]),
        "logLik": float(r.llf),
        "logLik0": float(m.loglike(np.zeros(1))),
        "score": u * u / h,
    }


def cox_lifelines(t, e, x, strata):
    df = pd.DataFrame({"T": t, "E": e, "x": x})
    kw = {}
    if strata is not None:
        df["s"] = strata
        kw["strata"] = ["s"]
    f = CoxPHFitter().fit(
        df, "T", "E", fit_options={"precision": 1e-14, "max_steps": 500}, **kw
    )
    return {
        "beta": float(f.params_["x"]),
        "se": float(f.standard_errors_["x"]),
        "logLik": float(f.log_likelihood_),
    }


def survival_reference(d):
    t = np.asarray(d["time"], dtype=float)
    e = np.asarray(d["event"], dtype=int)
    g = np.asarray(d["group"], dtype=int)
    s = np.asarray(d["strata"])
    out = {"id": d["id"], "km": {}}
    if not d["id"].endswith("-region"):  # the region datasets are the PFS data regrouped
        for lev in sorted(set(g.tolist())):
            out["km"][str(lev)] = km_reference(t[g == lev], e[g == lev])
        out["km"]["all"] = km_reference(t, e)
    if len(set(g.tolist())) >= 2 and e.sum() > 0:
        mv = multivariate_logrank_test(t, g, e)
        out["logrank_lifelines"] = {"statistic": float(mv.test_statistic), "p": float(mv.p_value)}
        chi, p = survdiff(t, e, g)
        out["logrank_statsmodels"] = {"statistic": float(chi), "p": float(p)}
        chi, p = survdiff(t, e, g, strata=s)
        out["logrank_stratified_statsmodels"] = {"statistic": float(chi), "p": float(p)}
    if d["cox"]:
        x = g.astype(float)
        out["cox"] = {
            "efron": cox_statsmodels(t, e, x, None, "efron"),
            "breslow": cox_statsmodels(t, e, x, None, "breslow"),
            "efron_strata": cox_statsmodels(t, e, x, s, "efron"),
            "breslow_strata": cox_statsmodels(t, e, x, s, "breslow"),
            "efron_lifelines": cox_lifelines(t, e, x, None),
            "efron_strata_lifelines": cox_lifelines(t, e, x, s),
        }
    return out


def proportions_reference(items):
    out = []
    for it in items:
        x, n = it["x"], it["n"]
        lo, hi = proportion_confint(x, n, alpha=0.05, method="beta")
        ci = stats.binomtest(x, n).proportion_ci(confidence_level=0.95, method="exact")
        out.append(
            {
                "x": x,
                "n": n,
                "statsmodels": [num(lo), num(hi)],
                "scipy": [num(ci.low), num(ci.high)],
            }
        )
    return out


def differences_reference(items):
    out = []
    for it in items:
        lo, hi = confint_proportions_2indep(
            it["x1"], it["n1"], it["x2"], it["n2"], method="wald", compare="diff", alpha=0.05
        )
        out.append({**it, "estimate": it["x1"] / it["n1"] - it["x2"] / it["n2"], "ci": [num(lo), num(hi)]})
    return out


def chisq_reference(tables):
    out = []
    for tab in tables:
        a = np.asarray(tab)
        a = a[a.sum(axis=1) > 0][:, a.sum(axis=0) > 0]
        r = stats.chi2_contingency(a, correction=False)
        out.append(
            {
                "table": tab,
                "statistic": float(r.statistic),
                "p": float(r.pvalue),
                "df": int(r.dof),
                "minExpected": float(r.expected_freq.min()),
            }
        )
    return out


def fisher_reference(tables):
    return [{"table": tab, "p": float(stats.fisher_exact(tab).pvalue)} for tab in tables]


def samples_reference(items):
    out = []
    for it in items:
        a, b = np.asarray(it["a"], float), np.asarray(it["b"], float)
        w = stats.ttest_ind(a, b, equal_var=False)
        u = stats.mannwhitneyu(a, b, use_continuity=True, alternative="two-sided", method="asymptotic")
        out.append(
            {
                "id": it["id"],
                "welch": {"t": float(w.statistic), "df": float(w.df), "p": float(w.pvalue)},
                "ranksum": {"w": float(u.statistic) + len(a) * (len(a) + 1) / 2, "p": float(u.pvalue)},
            }
        )
    return out


def rel(a, b):
    return abs(a - b) / max(abs(b), 1e-300)


def dist_reference(dd):
    sq2 = mp.sqrt(2)
    sf = lambda z: mp.erfc(mp.mpf(z) / sq2) / 2
    out = {"normal": [], "normalQuantile": [], "chisq": [], "t": [], "beta": [], "betaInv": []}
    scipy_vs_mpmath = 0.0
    for z in dd["normal"]:
        v = sf(z)
        c = 1 - v
        out["normal"].append({"z": z, "sf": float(v), "cdf": float(c)})
        if float(v) > 0:
            scipy_vs_mpmath = max(scipy_vs_mpmath, rel(stats.norm.sf(z), float(v)))
    for p in dd["normalQuantile"]:
        pm = mp.mpf(p)
        z = mp.findroot(lambda z: mp.erfc(-z / sq2) / 2 - pm, mp.mpf(stats.norm.ppf(p)))
        out["normalQuantile"].append({"p": p, "z": float(z)})
        scipy_vs_mpmath = max(scipy_vs_mpmath, rel(stats.norm.ppf(p), float(z)))
    for x, df in dd["chisq"]:
        v = mp.gammainc(mp.mpf(df) / 2, mp.mpf(x) / 2, mp.inf, regularized=True)
        out["chisq"].append({"x": x, "df": df, "sf": float(v)})
        scipy_vs_mpmath = max(scipy_vs_mpmath, rel(stats.chi2.sf(x, df), float(v)))
    for t, df in dd["t"]:
        tt, nu = mp.mpf(t), mp.mpf(df)
        up = mp.betainc(nu / 2, mp.mpf(1) / 2, 0, nu / (nu + tt * tt), regularized=True) / 2
        v = up if t >= 0 else 1 - up
        out["t"].append({"t": t, "df": df, "sf": float(v), "cdf": float(1 - v)})
        scipy_vs_mpmath = max(scipy_vs_mpmath, rel(stats.t.sf(t, df), float(v)))
    for x, a, b in dd["beta"]:
        v = mp.betainc(a, b, 0, x, regularized=True)
        c = mp.betainc(a, b, x, 1, regularized=True)  # the complement directly, not 1 - v
        out["beta"].append({"x": x, "a": a, "b": b, "i": float(v), "c": float(c)})
        scipy_vs_mpmath = max(scipy_vs_mpmath, rel(scipy.special.betainc(a, b, x), float(v)))
    for p, a, b in dd["betaInv"]:
        x0 = mp.mpf(scipy.special.betaincinv(a, b, p))
        x = mp.findroot(lambda x: mp.betainc(a, b, 0, x, regularized=True) - p, x0)
        out["betaInv"].append({"p": p, "a": a, "b": b, "x": float(x)})
        scipy_vs_mpmath = max(scipy_vs_mpmath, rel(scipy.special.betaincinv(a, b, p), float(x)))
    out["scipyVsMpmathMaxRel"] = scipy_vs_mpmath
    return out


def main():
    raw = (HERE / "inputs.json").read_bytes()
    inp = json.loads(raw)
    out = {
        "note": "Computed by scripts/reference/reference.py from inputs.json (synthetic data).",
        "inputsSha256": hashlib.sha256(raw).hexdigest(),
        "versions": VERSIONS,
        "survival": [survival_reference(d) for d in inp["survival"]],
        "proportions": proportions_reference(inp["proportions"]),
        "differences": differences_reference(inp["differences"]),
        "chisq": chisq_reference(inp["chisq"]),
        "fisher": fisher_reference(inp["fisher"]),
        "samples": samples_reference(inp["samples"]),
        "dist": dist_reference(inp["dist"]),
    }
    (HERE / "expected.json").write_text(json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n")
    print("wrote", HERE / "expected.json", "scipy vs mpmath max rel", out["dist"]["scipyVsMpmathMaxRel"])


if __name__ == "__main__":
    main()
