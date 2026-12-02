# Reference values for the safety section of the analysis page, computed from
# scripts/reference/safety-inputs.json (the published seed, synthetic data, no subject ids; a
# subject is its position in the safety population). Writes safety-expected.json. The engine and
# the page's model are not used: every count is decided here from the raw ADAE records.
#
# Pinned environment (the same as response_reference.py; see README.md):
#   uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
#     --with 'scipy==1.18.1' --with 'mpmath==1.3.0' --with 'numpy==2.5.5' --with 'pandas==2.3.3' \
#     python -I scripts/reference/safety_reference.py
#
# Counting (data-spec §5.4): a subject is counted once per event term, once per organ-system group
# and once in "any event", at their worst grade, among treatment-emergent records (TRTEMFL = Y);
# "grade 3 or higher" = the worst grade is at least 3; "treatment-related" keeps only the records
# with AEREL = RELATED before taking the worst grade. The denominator is the arm's subjects (by
# TRT01A) in the group. The difference (experimental minus control) has the Wald interval of
# statsmodels (confint_proportions_2indep, wald), also computed by hand; it is not estimated when
# its standard error is 0 (both rates 0 or 1) and absent when an arm has no subject.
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
import scipy.stats
import statsmodels
from statsmodels.stats.proportion import confint_proportions_2indep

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
PINNED = {"lifelines": "0.30.3", "statsmodels": "0.15.0", "scipy": "1.18.1", "mpmath": "1.3.0",
          "numpy": "2.5.5", "pandas": "2.3.3"}
for k, v in PINNED.items():
    if VERSIONS[k] != v:
        sys.exit(f"{k} {VERSIONS[k]} is not the pinned {v}")
warnings.simplefilter("ignore")

# the share of either arm at which an event term is drawn on the butterfly plot by default
COMMON = 0.10


def groups(inp):
    """The groups the page is checked with, as sets of positions (rules on the subject columns)."""
    n = len(inp["adsl"]["TRT01A"])
    teae = {r[0] for r in inp["adae"] if r[1] == "Y"}
    return {
        "all": set(range(n)),
        "rasWildType": {i for i in range(n) if inp["adsl"]["RASSTAT"][i] == "WILD-TYPE"},
        "control": {i for i in range(n) if inp["adsl"]["TRT01P"][i] == inp["control"]},
        "first": {0},
        "noTeae": set(range(n)) - teae,
        "none": set(),
    }


def worst(inp, members, related):
    """(position, term) -> worst grade, (position, group) -> worst grade, position -> worst grade."""
    t, g, a = {}, {}, {}
    for pos, trtem, term, grp, grade, rel, _, _ in inp["adae"]:
        if pos not in members or trtem != "Y" or (related and rel != "RELATED"):
            continue
        t[(pos, term)] = max(t.get((pos, term), 0), grade)
        g[(pos, grp)] = max(g.get((pos, grp), 0), grade)
        a[pos] = max(a.get(pos, 0), grade)
    return t, g, a


def wald(x1, n1, x2, n2):
    if n1 == 0 or n2 == 0:
        return {"status": "none", "estimate": None, "lower": None, "upper": None}
    p1, p2 = x1 / n1, x2 / n2
    se = math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
    if not se > 0:
        return {"status": "not-estimable", "estimate": None, "lower": None, "upper": None}
    lo, hi = confint_proportions_2indep(x1, n1, x2, n2, method="wald", compare="diff")
    z = scipy.stats.norm.ppf(0.975)
    # the hand formula and statsmodels agree
    assert abs(lo - (p1 - p2 - z * se)) < 1e-12 and abs(hi - (p1 - p2 + z * se)) < 1e-12
    return {"status": "ok", "estimate": p1 - p2, "lower": float(lo), "upper": float(hi)}


def section(inp, members, related):
    arm = inp["adsl"]["TRT01A"]
    arms = [a for a in (inp["experimental"], inp["control"]) if any(arm[i] == a for i in members)]
    n = {a: sum(1 for i in members if arm[i] == a) for a in arms}
    t, g, a = worst(inp, members, related)

    def count(d, key, grade3):
        out = {x: 0 for x in arms}
        for (pos, k), w in d.items():
            if k == key and (w >= 3 or not grade3):
                out[arm[pos]] += 1
        return out

    any_all = {x: sum(1 for p, w in a.items() if arm[p] == x) for x in arms}
    any_g3 = {x: sum(1 for p, w in a.items() if arm[p] == x and w >= 3) for x in arms}
    group_of = {}
    for _, trtem, term, grp, *_ in inp["adae"]:
        group_of.setdefault(term, grp)
    rows_t = []
    for i, term in enumerate(inp["termOrder"]):
        c, c3 = count(t, term, False), count(t, term, True)
        tot = sum(c.values())
        if tot > 0:
            rows_t.append({"key": term, "group": group_of[term], "all": c, "g3": c3, "total": tot, "i": i})
    rows_g = []
    for i, grp in enumerate(inp["groupOrder"]):
        c, c3 = count(g, grp, False), count(g, grp, True)
        tot = sum(c.values())
        if tot > 0:
            rows_g.append({"key": grp, "all": c, "g3": c3, "total": tot, "i": i})
    order = lambda r: (-r["total"], r["i"])
    rows_t.sort(key=order)
    rows_g.sort(key=order)
    # the butterfly plot: terms by any-grade patients; by default those in >= 10% of an arm
    common = [r["key"] for r in rows_t if any(n[x] > 0 and r["all"][x] / n[x] >= COMMON for x in arms)]
    bfly = {}
    for grade in ("all", "g3"):
        out = []
        for r in rows_t:
            e, c = inp["experimental"], inp["control"]
            xe = r[grade].get(e) if e in n else None
            xc = r[grade].get(c) if c in n else None
            out.append({
                "key": r["key"],
                "exp": xe, "ctl": xc,
                "diff": wald(xe or 0, n.get(e, 0), xc or 0, n.get(c, 0)),
            })
        bfly[grade] = out
    strip = lambda r: {k: v for k, v in r.items() if k != "i"}
    return {
        "count": len(members),
        "arms": n,
        "any": {"all": any_all, "g3": any_g3},
        "groups": [strip(r) for r in rows_g],
        "terms": [strip(r) for r in rows_t],
        "butterfly": {"common": common, "all": [r["key"] for r in rows_t], "rows": bfly},
    }


def records(inp):
    """Protocol §2.8 example 6: grade >= 3 treatment-emergent records and their subjects, by arm."""
    arm = inp["adsl"]["TRT01A"]
    out = {}
    for x in (inp["experimental"], inp["control"]):
        recs = [r for r in inp["adae"] if r[1] == "Y" and r[4] >= 3 and arm[r[0]] == x]
        out[x] = {"records": len(recs), "subjects": len({r[0] for r in recs})}
    return out


def flags(inp):
    """The first-worst-occurrence flags give the same subjects as the worst grade per term and per
    group (all events); with the treatment-related filter they need not, which is why the page
    counts distinct subjects instead: the subject-terms a flag-based count would lose."""
    t, g, _ = worst(inp, set(range(len(inp["adsl"]["TRT01A"]))), False)
    tr, _, _ = worst(inp, set(range(len(inp["adsl"]["TRT01A"]))), True)
    fp = {(r[0], r[2]) for r in inp["adae"] if r[1] == "Y" and r[6] == "Y"}
    fs = {(r[0], r[3]) for r in inp["adae"] if r[1] == "Y" and r[7] == "Y"}
    fp_rel = {(r[0], r[2]) for r in inp["adae"] if r[1] == "Y" and r[6] == "Y" and r[5] == "RELATED"}
    return {
        "termFlagEqual": fp == set(t),
        "groupFlagEqual": fs == set(g),
        "relatedLostByFlag": len(set(tr) - fp_rel),
    }


def main():
    raw = (HERE / "safety-inputs.json").read_bytes()
    inp = json.loads(raw)
    gs = groups(inp)
    out = {
        "note": "Computed by scripts/reference/safety_reference.py from safety-inputs.json (synthetic data).",
        "inputsSha256": hashlib.sha256(raw).hexdigest(),
        "idsSha256": inp["idsSha256"],
        "versions": VERSIONS,
        "groups": {k: sorted(v) if len(v) <= 2 else len(v) for k, v in gs.items()},
        "sections": {
            name: {"all": section(inp, m, False), "related": section(inp, m, True)}
            for name, m in gs.items()
        },
        "records": records(inp),
        "flags": flags(inp),
    }
    (HERE / "safety-expected.json").write_text(
        json.dumps(out, allow_nan=False, separators=(", ", ": ")) + "\n")
    print("wrote", HERE / "safety-expected.json")


if __name__ == "__main__":
    main()
