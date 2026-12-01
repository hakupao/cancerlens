# Reference values for the numbers of the analysis page, computed with established libraries
# from scripts/reference/page-inputs.json (the published seed, synthetic data, no subject ids).
# Writes page-expected.json. The engine is not used: every subject set, level order and test choice
# is decided here, from the columns.
#
# Pinned environment (the same as reference.py; see README.md):
#   uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
#     --with 'scipy==1.18.1' --with 'mpmath==1.3.0' python -I scripts/reference/page_reference.py
#
# lifelines: Kaplan-Meier (log-log interval), medians. statsmodels: Brookmeyer-Crowley median
# interval (cloglog), Cox (Efron; with strata), the (stratified) log-rank test. scipy: chi-square,
# Fisher, Mann-Whitney.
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
from lifelines import KaplanMeierFitter
from scipy import stats
from statsmodels.duration.hazard_regression import PHReg
from statsmodels.duration.survfunc import SurvfuncRight, survdiff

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

DAYS_PER_MONTH = 30.4375
Z = 1.959963984540054
CONTROL = "Chemotherapy + Biologic"
SUBGROUPS = ["AGEGR1", "SEX", "REGION1", "ECOGBL", "RASSTAT", "BRAFSTAT", "PRIMSIDE",
             "LIVMETFL", "METORGGR", "CHEMOBB", "BIOLCAT", "PRADJFL"]
TABLE1 = ["AGE", "AGEGR1", "SEX", "RACE", "ETHNIC", "REGION1", "ECOGBL", "RASSTAT", "BRAFSTAT",
          "PRIMSITE", "PRIMSIDE", "STAGEDX", "SYNMETFL", "LIVMETFL", "METORGGR", "PRADJFL",
          "CHEMOBB", "BIOLOGIC", "BSLD"]
NUMBERS = {"AGE", "BSLD"}
KM_BY = ["TRT01P", "SEX", "ECOGBL"]


def num(x):
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def key(v):
    """A level as a JSON key: the value's own JSON (so 1 and "1" differ), null for missing."""
    return json.dumps(v)


def quartile(sorted_vals, k):
    """SAS QNTLDEF=5 / R type 2, written out (request-protocol §2.4)."""
    n = len(sorted_vals)
    nk = n * k
    j = nk // 4
    return (sorted_vals[j - 1] + sorted_vals[j]) / 2 if nk % 4 == 0 else sorted_vals[j]


# the worked examples of request-protocol §2.4
assert [quartile([1, 2, 3, 4], k) for k in (1, 2, 3)] == [1.5, 2.5, 3.5]
assert [quartile([1, 2, 3, 4, 5], k) for k in (1, 2, 3)] == [2, 3, 4]


def levels_of(var, values, inp):
    """The levels in the page's order: listed values (always), values outside the list that occur,
    then missing when it occurs. A Y / null flag: null is N."""
    listed = inp["levels"].get(var, [])
    ynull = var in inp["yNullFlags"]
    vals = ["N" if (ynull and v is None) else v for v in values]
    out = list(listed)
    for v in vals:
        if v is not None and v not in out:
            out.append(v)
    if any(v is None for v in vals):
        out.append(None)
    return out, vals


def summary(vals):
    v = sorted(x for x in vals if x is not None)
    n = len(v)
    miss = sum(1 for x in vals if x is None)
    if n == 0:
        return {"n": 0, "missing": miss, "mean": None, "sd": None, "median": None,
                "q1": None, "q3": None, "min": None, "max": None}
    a = np.asarray(v, dtype=float)
    return {
        "n": n, "missing": miss, "mean": float(a.mean()),
        "sd": float(a.std(ddof=1)) if n > 1 else None,
        "median": float(quartile(v, 2)), "q1": float(quartile(v, 1)), "q3": float(quartile(v, 3)),
        "min": float(v[0]), "max": float(v[-1]),
    }


# ---------------------------------------------------------------- Kaplan-Meier
def km_curve(t, e, risk_times):
    out = {"n": int(len(t)), "events": int(e.sum()),
           "atRisk": [int((t >= rt).sum()) for rt in risk_times]}
    if len(t) == 0:
        return out
    kmf = KaplanMeierFitter().fit(t, e, alpha=0.05)
    sf = kmf.survival_function_.iloc[:, 0]
    ci = kmf.confidence_interval_
    out["median_lifelines"] = num(kmf.median_survival_time_)

    def at(x):
        idx = sf.index[sf.index <= x]
        tt = idx.max()
        return {"t": float(x), "surv": float(sf.loc[tt]),
                "lower": num(ci.loc[tt].iloc[0]), "upper": num(ci.loc[tt].iloc[1])}

    out["survAt"] = [at(rt) for rt in risk_times]
    if e.sum() > 0:
        s = SurvfuncRight(t, e)
        out["median_statsmodels"] = num(s.quantile(0.5))
        lo, hi = s.quantile_ci(0.5, alpha=0.05, method="cloglog")
        out["median_ci_statsmodels"] = [num(lo), num(hi)]
    return out


def km_reference(inp):
    out = {}
    for ep in ("PFS", "OS", "DOR"):
        tt = inp["tte"][ep]
        have = [i for i, x in enumerate(tt["time"]) if x is not None]
        t = np.asarray([tt["time"][i] for i in have], dtype=float)
        e = np.asarray([tt["event"][i] for i in have], dtype=int)
        last = float(t.max())
        risk_times = []
        k = 0
        while k * 3 * DAYS_PER_MONTH <= last and k < 100:
            risk_times.append(k * 3 * DAYS_PER_MONTH)
            k += 1
        for by in KM_BY:
            levels, vals = levels_of(by, [inp["itt"][by][i] for i in have], inp)
            listed = inp["levels"].get(by, [])
            curves = []
            for lv in levels:
                m = np.asarray([v == lv for v in vals])
                if not m.any() and lv not in listed:
                    continue
                curves.append({"key": lv, **km_curve(t[m], e[m], risk_times)})
            out[f"{ep}|{by}"] = {"riskTimes": risk_times, "excludedNoRecord": len(tt["time"]) - len(have),
                                 "curves": curves}
    return out


# ---------------------------------------------------------------- Cox / log-rank
def cox(t, e, x, strata=None):
    m = PHReg(t, x[:, None], status=e, strata=strata, ties="efron")
    r = m.fit(method="newton", maxiter=200, gtol=1e-13, disp=False)
    b, se = float(r.params[0]), float(r.bse[0])
    return {"beta": b, "se": se, "hr": math.exp(b), "lower": math.exp(b - Z * se),
            "upper": math.exp(b + Z * se)}


def arm_status(n1, n0, d1, d0):
    """Whether a Cox ratio of the two arms exists, decided from counts alone."""
    if n1 + n0 == 0:
        return "empty"
    if d1 + d0 == 0:
        return "no-events"
    if n1 == 0 or n0 == 0:
        return "constant-covariate"
    if d1 == 0 or d0 == 0:
        return "monotone-likelihood"
    return "ok"


def ep_data(inp, ep):
    tt = inp["tte"][ep]
    have = [i for i, x in enumerate(tt["time"]) if x is not None and inp["itt"]["TRT01P"][i] is not None]
    t = np.asarray([tt["time"][i] for i in have], dtype=float)
    e = np.asarray([tt["event"][i] for i in have], dtype=int)
    g = np.asarray([0 if inp["itt"]["TRT01P"][i] == CONTROL else 1 for i in have], dtype=int)
    s = np.asarray(["/".join(str(inp["itt"][f"STRAT{j}R"][i]) for j in (1, 2, 3)) for i in have])
    return have, t, e, g, s


def tte_reference(inp):
    out = {}
    for ep in ("PFS", "OS", "DOR"):
        have, t, e, g, s = ep_data(inp, ep)
        arms = []
        for a in (1, 0):
            m = g == a
            c = km_curve(t[m], e[m], [])
            arms.append({"arm": a, "n": c["n"], "events": c["events"],
                         "median_lifelines": c.get("median_lifelines"),
                         "median_statsmodels": c.get("median_statsmodels"),
                         "median_ci_statsmodels": c.get("median_ci_statsmodels")})
        chi, p = survdiff(t, e, g, strata=s)
        chi_u, p_u = survdiff(t, e, g)
        out[ep] = {
            "arms": arms,
            "strata": int(len(set(s.tolist()))),
            "stratified": {**cox(t, e, g.astype(float), s), "logrank": float(chi), "p": float(p)},
            "unstratified": {**cox(t, e, g.astype(float)), "logrank": float(chi_u), "p": float(p_u)},
        }
    return out


def forest_reference(inp):
    out = {}
    for ep in ("PFS", "OS", "DOR"):
        have, t, e, g, _ = ep_data(inp, ep)
        rows = []

        def row(field, lv, m):
            n1, n0 = int((m & (g == 1)).sum()), int((m & (g == 0)).sum())
            d1, d0 = int(e[m & (g == 1)].sum()), int(e[m & (g == 0)].sum())
            st = arm_status(n1, n0, d1, d0)
            r = {"field": field, "key": lv, "n": n1 + n0,
                 "arms": {"1": [n1, d1], "0": [n0, d0]}, "status": st}
            if st == "ok":
                c = cox(t[m], e[m], g[m].astype(float))
                r.update({"hr": c["hr"], "lower": c["lower"], "upper": c["upper"], "beta": c["beta"], "se": c["se"]})
            return r

        rows.append(row(None, None, np.ones(len(have), dtype=bool)))
        for f in SUBGROUPS:
            levels, vals = levels_of(f, [inp["itt"][f][i] for i in have], inp)
            listed = inp["levels"].get(f, [])
            for lv in levels:
                m = np.asarray([v == lv for v in vals])
                if not m.any() and lv not in listed:
                    continue
                rows.append(row(f, lv, m))
        out[ep] = rows
    return out


# ---------------------------------------------------------------- Table 1
def table1_reference(inp):
    arm = inp["itt"]["TRT01P"]
    arms = [a for a in inp["levels"]["TRT01P"] if any(x == a for x in arm)]
    rows = []
    for f in TABLE1:
        col = inp["itt"][f]
        if f in NUMBERS:
            per = [[v for v, a in zip(col, arm) if a == lv] for lv in arms]
            groups = [[v for v in p if v is not None] for p in per]
            u = stats.mannwhitneyu(groups[0], groups[1], use_continuity=True,
                                   alternative="two-sided", method="asymptotic")
            n1 = len(groups[0])
            rows.append({"field": f, "kind": "number",
                         "summaries": [summary(p) for p in per] + [summary(col)],
                         "test": {"name": "wilcoxon", "statistic": float(u.statistic) + n1 * (n1 + 1) / 2,
                                  "p": float(u.pvalue)}})
            continue
        levels, vals = levels_of(f, col, inp)
        lev = []
        for lv in levels:
            if lv is None:
                continue
            counts = [sum(1 for v, a in zip(vals, arm) if v == lv and a == x) for x in arms]
            lev.append({"key": lv, "counts": counts + [sum(1 for v in vals if v == lv)]})
        miss = [sum(1 for v, a in zip(vals, arm) if v is None and a == x) for x in arms]
        miss.append(sum(1 for v in vals if v is None))
        tab = np.asarray([l["counts"][:-1] for l in lev], dtype=float)
        tab = tab[tab.sum(axis=1) > 0][:, tab.sum(axis=0) > 0]
        test = {"name": "chisq", "status": "degenerate"}
        if tab.shape[0] >= 2 and tab.shape[1] >= 2:
            r = stats.chi2_contingency(tab, correction=False)
            mine = float(r.expected_freq.min())
            if tab.shape == (2, 2) and mine < 5:
                test = {"name": "fisher", "status": "ok", "p": float(stats.fisher_exact(tab).pvalue),
                        "minExpected": mine}
            else:
                test = {"name": "chisq", "status": "ok", "statistic": float(r.statistic),
                        "df": int(r.dof), "p": float(r.pvalue), "minExpected": mine}
        rows.append({"field": f, "kind": "category", "levels": lev, "missing": miss, "test": test})
    return {"arms": arms, "n": [sum(1 for a in arm if a == x) for x in arms] + [len(arm)], "rows": rows}


# ---------------------------------------------------------------- CONSORT
def consort_reference(inp):
    s = inp["screened"]
    n = len(s["RANDFL"])
    idx = range(n)

    def count(pred):
        return sum(1 for i in idx if pred(i))

    def tally(var, pred):
        out = {}
        for i in idx:
            if pred(i) and s[var][i] is not None:
                out[key(s[var][i])] = out.get(key(s[var][i]), 0) + 1
        return out

    arms = []
    for a in inp["levels"]["TRT01P"]:
        if not any(x == a for x in s["TRT01P"]):
            continue
        mine = lambda i, a=a: s["TRT01P"][i] == a  # noqa: E731
        received = {}
        for i in idx:
            if mine(i):
                received[key(s["TRT01A"][i])] = received.get(key(s["TRT01A"][i]), 0) + 1
        arms.append({
            "arm": a,
            "allocated": count(mine),
            "received": received,
            "treatment": tally("EOTSTT", mine),
            "treatmentReasons": tally("DCTREAS", mine),
            "study": tally("EOSSTT", mine),
            "studyReasons": tally("DCSREAS", mine),
            "itt": count(lambda i, a=a: s["TRT01P"][i] == a and s["ITTFL"][i] == "Y"),
            "saf": count(lambda i, a=a: s["TRT01A"][i] == a and s["SAFFL"][i] == "Y"),
            "rseval": count(lambda i, a=a: s["TRT01P"][i] == a and s["RSEVALFL"][i] == "Y"),
        })
    return {
        "screened": n,
        "excluded": count(lambda i: s["RANDFL"][i] == "N"),
        "excludedReasons": tally("SCRFREAS", lambda i: s["RANDFL"][i] == "N"),
        "randomized": count(lambda i: s["RANDFL"][i] == "Y"),
        "arms": arms,
    }


def main():
    raw = (HERE / "page-inputs.json").read_bytes()
    inp = json.loads(raw)
    out = {
        "note": "Computed by scripts/reference/page_reference.py from page-inputs.json (synthetic data).",
        "inputsSha256": hashlib.sha256(raw).hexdigest(),
        "versions": VERSIONS,
        "km": km_reference(inp),
        "tte": tte_reference(inp),
        "forest": forest_reference(inp),
        "table1": table1_reference(inp),
        "consort": consort_reference(inp),
    }
    (HERE / "page-expected.json").write_text(
        json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n")
    print("wrote", HERE / "page-expected.json")


if __name__ == "__main__":
    main()
