# Reference values for the competing-risk and cut-point functions of the statistics engine
# (src/engine/stats/cif.ts, cutpoint.ts), computed with established libraries from
# scripts/reference/cif-inputs.json (synthetic data only). Writes cif-expected.json.
#
# Pinned environment (see README.md):
#   uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
#     --with 'scipy==1.18.1' --with 'mpmath==1.3.0' --with 'numpy==2.5.5' --with 'pandas==2.3.3' \
#     python -I scripts/reference/cif_reference.py
#
# statsmodels 0.15.0 CumIncidenceRight: the Aalen-Johansen cumulative incidence and its
#   delta-method standard error (handles tied times of different causes).
# lifelines 0.30.3 AalenJohansenFitter: the same estimate and its log(-log) interval, only on data
#   where no two events of different causes share a time (otherwise it jitters the times at random).
# numpy 2.5.5 quantile(method="inverted_cdf"): the percentile of the cut.
# lifelines CoxPHFitter and statsmodels PHReg (Efron), lifelines logrank_test and statsmodels
#   survdiff: the arm comparison above and below each cut.
# Gray's test is not in these libraries: scripts/reference/cif_gray_reference.R computes its
# reference with R cmprsk.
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
from lifelines import AalenJohansenFitter, CoxPHFitter
from lifelines.statistics import logrank_test
from scipy import stats
from statsmodels.duration.hazard_regression import PHReg
from statsmodels.duration.survfunc import CumIncidenceRight, survdiff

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
PINNED = {
    "lifelines": "0.30.3",
    "statsmodels": "0.15.0",
    "scipy": "1.18.1",
    "mpmath": "1.3.0",
    "numpy": "2.5.5",
    "pandas": "2.3.3",
}
for k, v in PINNED.items():
    if VERSIONS[k] != v:
        sys.exit(f"{k} {VERSIONS[k]} is not the pinned {v}")

warnings.simplefilter("ignore")
Z = float(stats.norm.ppf(0.975))


def num(x):
    """A float for JSON, or None for NaN / inf / None."""
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def cross_ties(t, s):
    """Do two events of different causes share a time?"""
    seen = {}
    for ti, si in zip(t.tolist(), s.tolist()):
        if si == 0:
            continue
        if ti in seen and seen[ti] != si:
            return True
        seen.setdefault(ti, si)
    return False


def cif_curve(t, s, cause):
    out = {"n": int(len(t)), "events": int((s == cause).sum()), "competing": int(((s > 0) & (s != cause)).sum())}
    if out["events"] == 0:
        return out  # statsmodels has no curve for a cause that never occurs
    ci = CumIncidenceRight(t, s)
    out["statsmodels"] = [
        {"t": float(a), "cif": float(b), "se": num(c)}
        for a, b, c in zip(ci.times, ci.cinc[cause - 1], ci.cinc_se[cause - 1])
    ]
    if not cross_ties(t, s):
        aj = AalenJohansenFitter(calculate_variance=True).fit(t, s, event_of_interest=cause)
        cd = aj.cumulative_density_.iloc[:, 0]
        bounds = aj.confidence_interval_
        rows = []
        for tt in np.unique(t):
            lo, hi = bounds.loc[tt].iloc[0], bounds.loc[tt].iloc[1]
            rows.append(
                {
                    "t": float(tt),
                    "cif": float(cd.loc[tt]),
                    # lifelines labels the bounds the other way round: take min and max
                    "lower": num(min(lo, hi)) if math.isfinite(lo) and math.isfinite(hi) else None,
                    "upper": num(max(lo, hi)) if math.isfinite(lo) and math.isfinite(hi) else None,
                    "se": num(math.sqrt(aj.variance_.loc[tt])) if math.isfinite(aj.variance_.loc[tt]) else None,
                }
            )
        out["lifelines"] = rows
    return out


def cif_reference(d):
    t = np.asarray(d["time"], dtype=float)
    s = np.asarray(d["status"], dtype=int)
    g = np.asarray(d["group"], dtype=int)
    cause = d["cause"]
    curves = {"all": cif_curve(t, s, cause)}
    for lev in sorted(set(g.tolist())):
        curves[str(lev)] = cif_curve(t[g == lev], s[g == lev], cause)
    return {"id": d["id"], "crossTies": cross_ties(t, s), "curves": curves}


def side(t, e, a):
    out = {"n": int(len(t)), "events": int(e.sum()), "n1": int(a.sum()), "n0": int(len(a) - a.sum())}
    df = pd.DataFrame({"T": t, "E": e, "x": a.astype(float)})
    f = CoxPHFitter().fit(df, "T", "E", fit_options={"precision": 1e-14, "max_steps": 500})
    m = PHReg(t, a.astype(float)[:, None], status=e, ties="efron")
    r = m.fit(method="newton", maxiter=200, gtol=1e-13, disp=False)
    out["cox_lifelines"] = {"beta": float(f.params_["x"]), "se": float(f.standard_errors_["x"])}
    out["cox_statsmodels"] = {"beta": float(r.params[0]), "se": float(r.bse[0])}
    lr = logrank_test(t[a == 1], t[a == 0], e[a == 1], e[a == 0])
    out["logrank_lifelines"] = {"statistic": float(lr.test_statistic), "p": float(lr.p_value)}
    chi, p = survdiff(t, e, a)
    out["logrank_statsmodels"] = {"statistic": float(chi), "p": float(p)}
    return out


def cutpoint_reference(d):
    v = np.asarray(d["value"], dtype=float)
    t = np.asarray(d["time"], dtype=float)
    e = np.asarray(d["event"], dtype=int)
    a = np.asarray(d["arm"], dtype=int)
    n = len(v)
    srt = np.sort(v)
    rows = []
    for P in d["percents"]:
        k = (P * n + 99) // 100  # ceil(P n / 100) in integers
        cut = float(srt[k - 1])
        cut_numpy = float(np.quantile(v, P / 100, method="inverted_cdf"))
        if cut != cut_numpy:
            sys.exit(f"{d['id']} P{P}: integer rank gives {cut}, numpy inverted_cdf {cut_numpy}")
        hi = v >= cut
        high = side(t[hi], e[hi], a[hi])
        low = side(t[~hi], e[~hi], a[~hi])
        b1, s1 = high["cox_statsmodels"]["beta"], high["cox_statsmodels"]["se"]
        b0, s0 = low["cox_statsmodels"]["beta"], low["cox_statsmodels"]["se"]
        z = (b1 - b0) / math.sqrt(s1 * s1 + s0 * s0)
        rows.append(
            {
                "percent": P,
                "cut": cut,
                "high": high,
                "low": low,
                "interaction": {"z": z, "p": float(2 * stats.norm.sf(abs(z)))},
            }
        )
    return {"id": d["id"], "rows": rows}


def main():
    raw = (HERE / "cif-inputs.json").read_bytes()
    inp = json.loads(raw)
    out = {
        "note": "Computed by scripts/reference/cif_reference.py from cif-inputs.json (synthetic data).",
        "inputsSha256": hashlib.sha256(raw).hexdigest(),
        "versions": VERSIONS,
        "z": Z,
        "cif": [cif_reference(d) for d in inp["cif"]],
        "cutpoint": [cutpoint_reference(d) for d in inp["cutpoint"]],
    }
    (HERE / "cif-expected.json").write_text(json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n")
    print("wrote", HERE / "cif-expected.json")


if __name__ == "__main__":
    main()
