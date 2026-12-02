# Reference values for the response section of the analysis page, computed from
# scripts/reference/response-inputs.json (the published seed, synthetic data, no subject ids; a
# subject is its position). Writes response-expected.json. The engine and the page's model are not
# used: the waterfall's window, the percentage change and its rounding, the spider's points, the
# swimmer's days and the Sankey's counts are decided here from the raw records.
#
# Pinned environment (the same as reference.py; see README.md):
#   uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
#     --with 'scipy==1.18.1' --with 'mpmath==1.3.0' --with 'numpy==2.5.5' --with 'pandas==2.3.3' \
#     python -I scripts/reference/response_reference.py
#
# statsmodels: Clopper-Pearson interval (proportion_confint, beta) and the Wald interval of the
# difference (confint_proportions_2indep, wald). Python's decimal: rounding half away from zero.
import hashlib
import json
import sys
import warnings
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import lifelines
import mpmath as mp
import numpy as np
import pandas as pd
import scipy
import statsmodels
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
PINNED = {"lifelines": "0.30.3", "statsmodels": "0.15.0", "scipy": "1.18.1", "mpmath": "1.3.0",
          "numpy": "2.5.5", "pandas": "2.3.3"}
for k, v in PINNED.items():
    if VERSIONS[k] != v:
        sys.exit(f"{k} {VERSIONS[k]} is not the pinned {v}")
warnings.simplefilter("ignore")

CATS = ["CR", "PR", "SD", "PD", "NE"]


def pct1(aval, base):
    """100 * (aval - base) / base, rounded to 0.1 half away from zero (data-spec §5.3), computed
    in decimal from the integer-millimetre sums."""
    q = Decimal(100) * (Decimal(aval) - Decimal(base)) / Decimal(base)
    s = -1 if q < 0 else 1
    return float(s * abs(q).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def orr(inp, key):
    arms = sorted(set(a for a in inp["adsl"]["TRT01P"] if a is not None), key=lambda a: (a == inp["control"], a))
    out = {}
    for a in arms:
        idx = [i for i, x in enumerate(inp["adsl"]["TRT01P"]) if x == a]
        c = Counter(inp[key][i] if inp[key][i] in CATS else "missing" for i in idx)
        x = c["CR"] + c["PR"]
        n = len(idx)
        lo, hi = proportion_confint(x, n, alpha=0.05, method="beta")
        out[a] = {"n": n, "counts": {k: c[k] for k in CATS + ["missing"]}, "x": x,
                  "estimate": x / n, "lower": float(lo), "upper": float(hi)}
    other = [a for a in arms if a != inp["control"]][0]
    o, r = out[other], out[inp["control"]]
    p1, p2 = o["x"] / o["n"], r["x"] / r["n"]
    if p1 * (1 - p1) + p2 * (1 - p2) == 0:
        diff = {"status": "out-of-range", "estimate": None, "lower": None, "upper": None}
    else:
        lo, hi = confint_proportions_2indep(o["x"], o["n"], r["x"], r["n"], method="wald",
                                            compare="diff", alpha=0.05)
        diff = {"status": "ok", "estimate": p1 - p2, "lower": float(lo), "upper": float(hi)}
    return {"arms": out, "other": other, "difference": diff}


def first(recs, values):
    days = [r[0] for r in recs if r[1] in values and r[0] is not None]
    return min(days) if days else None


def waterfall(inp):
    """Best % change within the BOR window: post-baseline sums with ANL01FL = Y and a date on or
    before min(first PD, NACTDT, DCUTDT)."""
    a = inp["adsl"]
    bars, nobar = [], []
    for i in range(len(a["TRT01P"])):
        pd_day = first(inp["ovr"][i], {"PD"})
        end = min(x for x in [pd_day, a["NACTDT"][i], inp["dcutdt"]] if x is not None)
        vals = [pct1(r[4], r[5]) for r in inp["sumdiam"][i]
                if r[0] != "Y" and r[2] is None and r[1] == "Y" and r[4] is not None
                and r[5] not in (None, 0) and r[3] is not None and r[3] <= end]
        if vals:
            bars.append({"pos": i, "pchg": min(vals), "bor": inp["bor"][i], "cbor": inp["cbor"][i]})
        else:
            nobar.append({"pos": i, "bor": inp["bor"][i], "cbor": inp["cbor"][i]})
    bars.sort(key=lambda b: (-b["pchg"], b["pos"]))
    return bars, nobar


def spider(inp):
    a = inp["adsl"]
    out = []
    for i in range(len(a["TRT01P"])):
        pts = sorted((r[3] - a["RANDDT"][i] + 1, pct1(r[4], r[5])) for r in inp["sumdiam"][i]
                     if r[0] != "Y" and r[2] is None and r[1] == "Y" and r[4] is not None
                     and r[5] not in (None, 0) and r[3] is not None)
        if pts:
            out.append({"pos": i, "points": len(pts) + 1, "firstDay": pts[0][0],
                        "last": [pts[-1][0], pts[-1][1]], "min": min(p[1] for p in pts)})
    return out


def swimmer(inp, key):
    a = inp["adsl"]
    out = []
    for i in range(len(a["TRT01P"])):
        r = a["RANDDT"][i]
        if r is None:
            continue
        day = lambda d: d - r + 1  # noqa: E731
        end_date = a["DTHDT"][i] if a["DTHDT"][i] is not None else a["LSTALVDT"][i]
        bars = []
        if a["TRTSDT"][i] is not None:
            bars.append(["trt", day(a["TRTSDT"][i]), day(a["TRTEDT"][i]), a["EOTSTT"][i] == "ONGOING"])
        for n in (2, 3):
            s, e = a[f"SUBL{n}SDT"][i], a[f"SUBL{n}EDT"][i]
            if s is not None:
                bars.append([f"line{n}", day(s), day(e if e is not None else max(s, end_date)), e is None])
        pd_day = first(inp["ovr"][i], {"PD"})
        resp = first(inp["ovr"][i], {"CR", "PR"}) if inp[key][i] in ("CR", "PR") else None
        out.append({"pos": i, "end": day(end_date), "death": a["DTHDT"][i] is not None, "bars": bars,
                    "pd": None if pd_day is None else day(pd_day),
                    "response": None if resp is None else day(resp)})
    return out


def sankey(inp):
    a = inp["adsl"]
    steps = [a["TRT01P"], a["SUBL2C"], a["SUBL3C"]]
    n = len(a["TRT01P"])
    nodes = [dict(Counter(s[i] for i in range(n))) for s in steps]
    links = [Counter((steps[k][i], steps[k + 1][i]) for i in range(n)) for k in range(2)]
    key = lambda v: "null" if v is None else v  # noqa: E731
    return {
        "nodes": [{key(k): v for k, v in c.items()} for c in nodes],
        "links": [[[key(f), key(t), v] for (f, t), v in sorted(c.items(), key=lambda x: (key(x[0][0]), key(x[0][1])))]
                  for c in links],
    }


def main():
    raw = (HERE / "response-inputs.json").read_bytes()
    inp = json.loads(raw)
    bars, nobar = waterfall(inp)
    out = {
        "note": "Computed by scripts/reference/response_reference.py from response-inputs.json (synthetic data).",
        "inputsSha256": hashlib.sha256(raw).hexdigest(),
        "idsSha256": inp["idsSha256"],
        "versions": VERSIONS,
        "orr": {"BOR": orr(inp, "bor"), "CBOR": orr(inp, "cbor")},
        "waterfall": {"bars": bars, "noBar": nobar},
        "spider": spider(inp),
        "swimmer": {"BOR": swimmer(inp, "bor"), "CBOR": swimmer(inp, "cbor")},
        "sankey": sankey(inp),
    }
    (HERE / "response-expected.json").write_text(
        json.dumps(out, allow_nan=False, separators=(", ", ": ")) + "\n")
    print("wrote", HERE / "response-expected.json")


if __name__ == "__main__":
    main()
