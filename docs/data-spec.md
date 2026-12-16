# ORVANTA-301 — Data Specification (CDASH → SDTM → ADaM)

> Synthetic data for a **fictional** trial; see [`study-design.md`](study-design.md).
> This document defines the following:
>
> | § | Content |
> |---|---|
> | 2 | What every chart needs, as a coverage matrix |
> | 3 | The CDASH forms the generator fills |
> | 4 | The SDTM domains |
> | 5 | The ADaM datasets and the mapping / derivation rules |
> | 6 | How medical dictionaries are handled |
> | 7 | The controlled-terminology subset used |
> | 8 | The three-language glossary |
>
> It is the human-readable source for the machine-readable mapping specifications `spec/sdtm.json` and `spec/adam.json`.

> ### ⚠ Dictionary decision (adopted): the AE table is by demo group / demo term, not SOC / PT
> **MedDRA and WHODrug are not used anywhere in CancerLens.** Their licences forbid publishing their
> content in open-source or publicly accessible datasets (§6). Consequences:
>
> - The AE summary is **not "by SOC / PT"**. It is by a **demo organ-system group / demo event term**: a small, self-made,
>   plain-language hierarchy, clearly labelled *"CancerLens demo AE dictionary — not MedDRA"*.
> - SDTM `AEDECOD` and `AEBODSYS` carry demo values. The MedDRA code variables stay empty (null columns).
> - Medications are recorded by generic (INN) name only; `CMDECOD` is left empty.
> - CTCAE v5.0 is used only as the **grade scale** (1–5). The CTCAE term list is not reproduced.

---

## 1. Standards, versions and how names were verified

| Layer | Standard used | Verification source | Status mark |
|---|---|---|---|
| CDASH | **CDASHIG v2.1** (2019-11-01). This is the most recent version whose full text, including metadata tables, is publicly viewable on cdisc.org. v2.2 / v2.3 need a login and could not be checked. | Public CDASHIG v2.1 HTML | ✓ = present in CDASHIG v2.1 |
| SDTM | **SDTM v2.0 / SDTMIG v3.4** | SDTMIG v3.4 domain specifications and assumptions (variable names, labels, Core, codelist references) | ✓ = present in the SDTMIG v3.4 domain spec |
| ADaM | **ADaMIG v1.3, ADaM OCCDS v1.1, ADaM BDS for Time-to-Event v1.0** | The documents themselves need a CDISC login. Names and labels were checked against public implementations that follow them: pharmaverse `{admiral}` / `{admiralonco}` 1.5.0 documentation, `{pharmaverseadam}` dataset reference, and the FDA *OCE/OOD Standard Safety Data Requests* (v1.3) | ✓2 = confirmed in public secondary sources |
| CT | **CDISC SDTM and ADaM Controlled Terminology** as published by NCI EVS (files dated 2026-09-25) | NCI EVS (public; CC BY 4.0 via NCI Thesaurus) | Codelist C-codes cited in tables |
| Response | **RECIST 1.1** (Eisenhauer et al., *Eur J Cancer* 2009) | Public NCI-hosted PDF | — |
| AE grade | **NCI CTCAE v5.0**: grade scale only | NCI DCTD | — |

**S** marks a **sponsor-defined** name. It follows the standard's naming conventions (8 characters, suffixes such as `*DT`, `*FL`), but the standard does not define it, or it could not be verified in a public source. Any name not marked S was checked; nothing was written from memory.

General conventions:
- `STUDYID = "ORVANTA-301"`.
- `USUBJID = STUDYID || "-" || SITEID || "-" || SUBJID`, e.g. `ORVANTA-301-104-0007`.
- `SITEID` is a 3-digit number (101–148); `SUBJID` is a 4-digit sequence within site.
- Dates on CRFs are collected as `DD-MON-YYYY` (CDASH recommendation). Unknown parts are written `UN`, e.g. `UN-MAR-1958`. The value is stored exactly as entered.
- Time is never collected; all SDTM `--DTC` values are dates.
- ADaM date variables (`*DT`) are numeric dates: whole days since 1970-01-01 (SAS counts from 1960-01-01; the JSON uses the JavaScript epoch). Durations are in **days**; the UI converts to months as days / 30.4375. Relative days (`ADY`, `ASTDY`, `AENDY`) count from TRTSDT like SDTM `--DY` (no day 0) and are null for subjects never treated.

---

## 2. From charts back to data

### 2.1 What each view needs

| # | View | ADaM inputs | SDTM sources | CDASH forms |
|---|---|---|---|---|
| V1 | CONSORT diagram (clickable boxes) | ADSL: `RANDFL` `ITTFL` `SAFFL` `TRT01P` `TRT01A` `SCRFREAS` `EOTSTT` `DCTREAS` `EOSSTT` `DCSREAS` | DM, DS, IE, EX | F02 F03 F08 F12 F16 F17 |
| V2 | Table 1 (baseline characteristics) | ADSL: `AGE` `AGEGR1` `SEX` `RACE` `ETHNIC` `REGION1` `ECOGBL` `RASSTAT` `BRAFSTAT` `PRIMSITE` `PRIMSIDE` `STAGEDX` `SYNMETFL` `LIVMETFL` `METORGGR` `PRADJFL` `CHEMOBB` `BIOLOGIC` `BSLD` | DM, SUPPDM, RS, GF, MH, TU, TR, CM | F01 F04 F05 F06 F07 F08 F09 F10 F14 |
| V3 | KM curve + risk table + crosshair (OS / PFS / DoR) | ADTTE: `PARAMCD` `AVAL` `CNSR` `EVNTDESC`; ADSL: `TRT01P` + any grouping variable | DS, DD, SS, RS, CM, DM | F08 F11 F15 F17 F18 F19 |
| V4 | Time-to-event summary (medians, HR, p, events) | ADTTE as V3; ADSL `STRAT1R`–`STRAT3R` | as V3, + SUPPDM | as V3 |
| V5 | Subgroup forest plot (linked to KM) | ADTTE; ADSL subgroup variables (`AGEGR1` `SEX` `REGION1` `ECOGBL` `RASSTAT` `BRAFSTAT` `PRIMSIDE` `LIVMETFL` `METORGGR` `CHEMOBB` `BIOLCAT` `PRADJFL`) | as V2 + V3 | as V2 + V3 |
| V6 | ORR summary table (n, %, Clopper–Pearson CI; confirmed toggle) | ADRS: `PARAMCD` = BOR / CBOR, `AVALC`; ADSL `RSEVALFL` `TRT01P` | RS, TR, TU | F09 F10 F11 |
| V7 | Response stacked bar (CR / PR / SD / PD / NE) | as V6 | as V6 | as V6 |
| V8 | Waterfall | ADTR: `PARAMCD` = SUMDIAM, `DTYPE` = MINIMUM, `PCHG`; ADRS BOR for colour | TR, TU, RS | F09 F10 F11 |
| V9 | Spider plot | ADTR SUMDIAM post-baseline `PCHG` `ADT`; ADSL `RANDDT` | TR | F10 |
| V10 | Swimmer plot (analysis page and data-table "Timeline" view) | ADSL `TRT01P` `RANDDT` `TRTSDT` `TRTEDT` `EOTSTT` `DTHDT` `DTHCAUS` `LSTALVDT` `SUBL2C` `SUBL2SDT` `SUBL2EDT` `SUBL3C` `SUBL3SDT` `SUBL3EDT`; ADRS OVR (`ADT` `AVALC`: the first progression) | EX, RS, DS, DD, CM, SS | F11 F12 F15 F16 F18 F19 |
| V11 | AE summary table (demo group / term; any grade, grade ≥ 3; all vs treatment-related) | ADAE: `AEBODSYS` `AEDECOD` `ATOXGRN` `TRTEMFL` `AESER` `AEREL` `AOCCPIFL` `AOCCSIFL`; ADSL `SAFFL` `TRT01A` | AE | F13 |
| V12 | AE butterfly plot (risk difference) | as V11 | AE | F13 |
| V13 | Sankey of subsequent therapy | ADSL `TRT01P` `SUBL2C` `SUBL3C` | CM | F15 |
| V14 | Overview KPI cards (N, median follow-up, PFS hazard ratio, median PFS, ORR, median OS, grade ≥ 3 AE) | ADSL; ADTTE PFS; ADTTE OS (reverse KM); ADRS BOR; ADAE `TRTEMFL` `ATOXGRN` (grade ≥ 3, safety population: ADSL `SAFFL` `TRT01A`) | — | — |
| V15 | Overview distributions (stage, primary site, biomarkers) | ADSL `STAGEDX` `PRIMSITE` `PRIMSIDE` `RASSTAT` `BRAFSTAT` | RS, MH, GF | F04 F05 F07 |
| V16 | Data table (three layers; ADSL main tab; ADTTE / ADRS / ADTR / ADAE tabs) | all ADaM | all SDTM | all CDASH |
| V17 | Explore (condition builder dimensions) | ADSL variables of V2 + V5 + `TRT01P` `ITTFL` `SAFFL` `DTHFL`; joined: BOR (ADRS), worst AE grade (ADAE). This is the minimum: the full list of searchable fields is `spec/fields.json`, and the joined values are its derived fields `DERIVED.BOR`, `DERIVED.CBOR`, `DERIVED.AEWORST`, `DERIVED.PFSEVFL`, `DERIVED.OSEVFL` (`request-protocol.md` §1.2). The explore page's "Common" fields are exactly this minimum. The full list also has one alteration class per panel gene from ADGF, `DERIVED.GFKRAS` … `DERIVED.GFERBB2` | — | — |
| V18 | Subject drawer (timeline + "case report" CRF view by visit) | ADSL; ADRS OVR (every response assessment on the timeline). Adverse events and tumour sizes are not drawn on the timeline | SV + all | all, grouped by `VISIT` |
| V19 | Pipeline page (mapping spec + conformance) | all | all | all |
| V20 | OncoPrint of the genomic panel (analysis page; descriptive) | ADGF: `PARAMCD` `AVALC` `TRTP` | GF | F07 F20 |
| V21 | Lollipop plot of one panel gene (analysis page; descriptive) | ADGF: `PARAMCD` `AVALC` `AACHG` `AAPOS` `TRTP` | GF | F07 F20 |
| V22 | Cumulative incidence with competing risks (CIF-A: progression vs death without documented progression; CIF-B: death by cause) and Gray's test | ADTTE: `PARAMCD` = PFS / OS, `AVAL` `CNSR` `EVNTDESC` `TRTP`; ADSL `DTHCAUS` `STRAT1R`–`STRAT3R` | as V4 | as V4 |
| V23 | ORV-BM1 cut-point analysis (exploratory) | ADSL `ORVBM1BL` `ITTFL` `TRT01P`; ADTTE `PARAMCD` = PFS, `AVAL` `CNSR` | LB, + as V3 | F21, + as V3 |
| V24 | Data-maturity replay (Kaplan–Meier and comparison at earlier cut-offs; study-design §5.8) | ADSL and ADTTE re-derived from the filtered data at each cut-off, read as V3 / V4 | as V3 / V4 | as V3 / V4, filtered by date |

### 2.2 Coverage matrix

● = the view reads this dataset or domain directly. ○ = it reads it only indirectly, via derived variables or provenance.

| View | ADSL | ADTTE | ADRS | ADTR | ADAE | ADGF | DM | SUPPDM | IE | DS | EX | AE | CM | MH | RS | TU | TR | GF | LB | SS | DD | SV | RELREC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| V1 CONSORT | ● | | | | |  | ○ | | ○ | ○ | ○ | | | | | | | |  | | | | |
| V2 Table 1 | ● | | | | |  | ○ | ○ | | | | | ○ | ○ | ○ | ○ | ○ | ○ |  | | | | |
| V3 KM | ● | ● | | | |  | | | | ○ | | | ○ | | ○ | | | |  | ○ | ○ | ○ | |
| V4 TTE table | ● | ● | | | |  | | ○ | | ○ | | | ○ | | ○ | | | |  | ○ | ○ | | |
| V5 Forest | ● | ● | | | |  | | | | | | | | | | | | |  | | | | |
| V6 ORR table | ● | | ● | | |  | | | | | | | | | ○ | ○ | ○ | |  | | | | ○ |
| V7 Response bar | ● | | ● | | |  | | | | | | | | | ○ | | | |  | | | | |
| V8 Waterfall | | | ● | ● | |  | | | | | | | | | | ○ | ○ | |  | | | | ○ |
| V9 Spider | ● | | | ● | |  | | | | | | | | | | | ○ | |  | | | | |
| V10 Swimmer | ● | | ● | | |  | | | | ○ | ○ | | ○ | | ○ | | | |  | ○ | ○ | | |
| V11 AE table | ● | | | | ● |  | | | | | | ○ | | | | | | |  | | | | |
| V12 AE butterfly | ● | | | | ● |  | | | | | | ○ | | | | | | |  | | | | |
| V13 Sankey | ● | | | | |  | | | | | | | ○ | | | | | |  | | | | |
| V14 KPI | ● | ● | ● | | ● |  | | | | | | | | | | | | |  | | | | |
| V15 Distributions | ● | | | | |  | | | | | | | | ○ | ○ | | | ○ |  | | | | |
| V16 Data table | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| V17 Explore | ● | | ● | | ● | ● | | | | | | | | | | | | ○ | ○ | | | | |
| V18 Drawer | ● | | ● | | |  | ● | | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| V19 Pipeline | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| V20 OncoPrint | | | | | | ● | | | | | | | | | | | | ○ | | | | | |
| V21 Lollipop | | | | | | ● | | | | | | | | | | | | ○ | | | | | |
| V22 CIF | ● | ● | | | | | | ○ | | ○ | | | ○ | | ○ | | | | | ○ | ○ | | |
| V23 Cut-point | ● | ● | | | | | | | | ○ | | | ○ | | ○ | | | | ○ | ○ | ○ | | |
| V24 Replay | ● | ● | | | | | | | | ○ | | | ○ | | ○ | | | | | ○ | ○ | | |

**Completeness check.** Every dataset and domain column except SV has at least one entry in V1–V15 and V20–V24, the analytical views. SV has no independent content: it is derived from the visit dates already collected on the other forms (rule M-SV). It is kept because it is the visit backbone for the subject drawer (V18) and the CRF-by-visit view. Every CDASH field in §3 lists at least one consumer in its "Used by" column.

No trial-design domains (TA, TE, TV, TS) are generated. EPOCH is assigned by rule M-EPOCH: by date, with CRF-structure exceptions for the randomization and end-of-treatment DS records. RELREC carries only dataset-level relationships (TU – TR – RS link variables; rule M-RELREC).

**Genomic panel and ORV-BM1.** The central tumour genomic panel ORV-Seq9 (F20, the GF records it adds, ADGF) and the exploratory serum marker ORV-BM1 (F21, LB, ADSL `ORVBM1BL`) are read by the analysis views V20, V21 and V23 and by Explore (V17: ORV-BM1 and one alteration field per gene), and shown like every other record in the data table (V16), the subject drawer (V18) and the pipeline page (V19). V20 and V21 are descriptive (the panel carries no planted effect, study-design §5.6); V23 is exploratory (statistical-methods §9).

Not generated, because no view needs them:
- vital signs (VS), ECG (EG), questionnaires (QS), and laboratory tests (LB) other than ORV-BM1;
- concomitant non-cancer medication;
- procedures (PR), protocol deviations (DV);
- per-component chemotherapy doses.

---

## 3. CDASH forms (what the generator fills)

Column conventions:
- **CT** gives the codelist C-code from CDISC CT. "S" means sponsor-defined values, listed in the cell.
- "✓" means the field name is present in CDASHIG v2.1.
- "Used by" lists the views from §2.1 that consume the field.
- Every visit-based form also carries `VISIT` and `VISDAT` ✓ (visit name and visit date). SV is derived from these (§5.1).
- Every form also carries `SITEID` and `SUBJID` (F01). `SUBJID` is unique within a site only, so a form record is identified by `SITEID` + `SUBJID`.

### F01 Demographics (DM)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| SITEID | Study Site Identifier | Char | 101–148 | ✓ | V2 V16 |
| SUBJID | Subject Identifier for the Study | Char | 4-digit | ✓ | all |
| BRTHYY | Birth year | Num | — | ✓ | V2 (AGE) |
| BRTHMO | Birth month | Num | — | ✓ | V2 (AGE) |
| BRTHDD | Birth day | Num | — | ✓ | V2 (AGE) |
| SEX | Sex | Char | C66731 (M, F) | ✓ | V2 V5 |
| RACE | Race | Char | C74457 | ✓ | V2 |
| ETHNIC | Ethnicity | Char | C66790 | ✓ | V2 |
| DMDAT | Demographics collection date | Date | — | ✓ | V18 |

`COUNTRY` is **not** a CDASH field. It comes from site metadata (site → country table) and is mapped to DM.COUNTRY.

### F02 Informed consent (DS)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| DSCAT | Category | Char | C74558: PROTOCOL MILESTONE | ✓ | V1 |
| DSDECOD | Standardized disposition term | Char | C114118: INFORMED CONSENT OBTAINED | ✓ | V1 |
| DSSTDAT | Disposition event start date | Date | — | ✓ | V1 (screened), V18 |

### F03 Eligibility (IE): only criteria **not met** are recorded

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| IEYN | Any incl/excl criteria findings | Char | C66742 | ✓ | V1 |
| IECAT | Category | Char | C66797 (INCLUSION, EXCLUSION) | ✓ | V1 |
| IETESTCD | Criterion short name | Char | S: `IN01`–`IN07`, `EX01`–`EX05` | ✓ | V1 |
| IETEST | Criterion text | Char | S (study-design §1.1) | ✓ | V1 V18 |
| IEORRES | Criterion met? | Char | C66742 (N for inclusion, Y for exclusion) | ✓ | V1 |

### F04 Primary diagnosis (MH)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| MHCAT | Category | Char | S: PRIMARY DIAGNOSIS | ✓ | V2 |
| MHTERM | Reported term | Char | S: ADENOCARCINOMA OF THE COLON / ADENOCARCINOMA OF THE RECTUM; METASTATIC COLORECTAL ADENOCARCINOMA | ✓ | V2 V18 |
| MHSTDAT | Start date (date of diagnosis) | Date | Partial allowed (day unknown) | ✓ | V2 (`SYNMETFL`) |
| MHLOC | Location (primary site) | Char | C74456: CECUM; COLON, ASCENDING; COLON, HEPATIC FLEXURE; COLON, TRANSVERSE; COLON, SPLENIC FLEXURE; COLON, DESCENDING; COLON, SIGMOID; RECTOSIGMOID JUNCTION; RECTUM | ✓ | V2 V5 V15 |

Two records per subject: the initial diagnosis of the primary cancer, and the diagnosis of metastatic disease. The dates are the same for synchronous disease.

### F05 Stage at initial diagnosis (RS, clinical classification)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| RSCAT | Category | Char | C118971: AJCC V8 (C146985) | ✓ | V2 V15 |
| RSTEST | Assessment name | Char | S: AJCC V8 Anatomic Stage Group | ✓ | V2 V15 |
| RSORRES | Result | Char | S: STAGE I, STAGE IIA–IIC, STAGE IIIA–IIIC, STAGE IVA, STAGE IVB, STAGE IVC | ✓ | V2 V15 |

**AJCC edition: 8th (decided).** The CDISC CT package (2026-09-25) has the category value "AJCC V8", but its clinical-classification test-code / test-name codelists exist only for the 7th edition (AJCC1TC C141655 / AJCC1TN C141654). Those codelists are edition-specific, so they are not reused for 8th-edition results. Instead:
- RSCAT = "AJCC V8" (CDISC CT);
- RSTESTCD = `AJCC8STG` and RSTEST = "AJCC V8 Anatomic Stage Group", both **sponsor-defined**.

The conformance check reports this sponsor extension at information level, not as an error (CL-S028: RSTESTCD, RSTEST and the stage results). They will be replaced by CDISC codes if 8th-edition codelists are published.

### F06 ECOG performance status (RS, clinical classification): screening only

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| RSCAT | Category | Char | C118971: ECOG | ✓ | V2 |
| RSTEST | Assessment name | Char | ECOG1TN (C101816): ECOG1-Performance Status | ✓ | V2 |
| RSORRES | Result (descriptor text) | Char | ECOG101 ORRES codelist (C179943) | ✓ | V2 V5 |

### F07 Tumour biomarkers (GF) — sponsor form in CDASH style

CDASHIG v2.1 has no GF form, so this form is sponsor-defined. Field names follow CDASH conventions and map to SDTMIG v3.4 GF.

| Field | Label | Type | CT / values | Used by |
|---|---|---|---|---|
| GFSYM (S) | Gene | Char | KRAS, NRAS, BRAF | V2 V5 V15 |
| GFTEST (S) | Test | Char | C181179: Single Nucleotide Variation; Microsatellite Instability | V2 |
| GFORRES (S) | Result | Char | DETECTED / NOT DETECTED (variants); MSI-High / MSI-Stable (MSI) | V1 V2 V5 V15 |
| GFDAT (S) | Result date | Date | — | V18 |

### F08 Randomization (IRT: interactive response system; DS + DM + SUPPDM)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| DSDECOD | Standardized disposition term | Char | C114118: RANDOMIZED | ✓ | V1 |
| DSSTDAT | Randomization date | Date | — | ✓ | V3 V9 V10 |
| ARMCD (S, IRT) | Assigned arm | Char | KVR, SOC | — | all |
| STRATRAS (S, IRT) | Stratum value entered at randomization: RAS status | Char | RAS WILD-TYPE / RAS MUTANT | — | V4 |
| STRATSID (S, IRT) | Stratum value entered at randomization: primary tumour side | Char | LEFT / RIGHT | — | V4 |
| STRATECO (S, IRT) | Stratum value entered at randomization: ECOG | Char | 0 / 1 | — | V4 |
| CHEMOBB (S) | Planned chemotherapy doublet | Char | FOLFOX / FOLFIRI | — | V2 V5 |
| BIOLOGIC (S) | Planned biologic, fixed before randomization | Char | BEVACIZUMAB / CETUXIMAB / PANITUMUMAB. Rule: anti-EGFR only if RAS wild-type **and** BRAF wild-type **and** left-sided; otherwise bevacizumab | — | V2 V5 V17 |

### F09 Tumour identification (TU): screening, plus new lesions at any scan

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| TULNKID | Link ID | Char | S: T01–T05; NT01–NT05; NEW01… | ✓ | V8 V18 |
| TUTEST | Tumour identification test | Char | C96783: Tumor Identification | ✓ | V6 |
| TUORRES | Result | Char | C123650: TARGET, NON-TARGET, NEW | ✓ | V2 (`METORGN` → `METORGGR`) V6 |
| TULOC | Location | Char | C74456: LIVER, LUNG, PERITONEUM, LYMPH NODE, BONE, ADRENAL GLAND | ✓ | V2 (`LIVMETFL`) |
| TUMETHOD | Method | Char | C85492: CT SCAN, MRI | ✓ | V18 |
| TUEVAL | Evaluator | Char | C78735: INVESTIGATOR | ✓ | V19 |
| TUDAT | Date | Date | — | ✓ | V18 |

### F10 Tumour measurements (TR): every scan

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| TRLNKID | Link ID | Char | = TULNKID | ✓ | V8 V9 |
| TRTEST | Test | Char | C96778: Longest Diameter (targets); Tumor State (non-target / new) | ✓ | V8 V9 |
| TRORRES | Result | Char | mm value for targets; PRESENT / ABSENT / UNEQUIVOCAL (C124309) for non-target / new | ✓ | V8 V9 |
| TRORRESU | Unit | Char | C71620: mm | ✓ | V8 |
| TRSTAT | Status | Char | C66789: NOT DONE | ✓ | V8 (missing) |
| TRDAT | Date | Date | — | ✓ | V9 V10 |

### F11 Time-point response (RS, RECIST 1.1): investigator, every scan

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| RSCAT | Category | Char | C124298: RECIST 1.1 | ✓ | V6 |
| RSTEST | Assessment | Char | C96781: Target Response; Non-target Response; New Lesion Indicator; Overall Response | ✓ | V6 V10 |
| RSORRES | Result | Char | C96785: CR, PR, SD, PD, NE, NON-CR/NON-PD; Y / N for new lesion | ✓ | V6 V7 V10 |
| RSEVAL | Evaluator | Char | C78735: INVESTIGATOR | ✓ | V19 |

### F12 Study treatment administration (EX): one form per cycle

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| EXTRT | Treatment | Char | S: KVR-3318; FOLFOX; FOLFIRI; BEVACIZUMAB; CETUXIMAB; PANITUMUMAB | ✓ | V1 V10 |
| EXSTDAT | Start date | Date | same day as EXENDAT | ✓ | V10 (`TRTSDT`) |
| EXENDAT | End date | Date | same day as EXSTDAT | ✓ | V10 (`TRTEDT`) |
| EXDSTXT | Dose description | Char | KVR-3318 "10"; bevacizumab "5"; cetuximab "500"; panitumumab "6"; chemotherapy doublet "1 CYCLE" | ✓ | V18 |
| EXDOSU | Dose unit | Char | C71620: mg/kg (KVR-3318, bevacizumab, panitumumab), mg/m2 (cetuximab); null for the doublet | ✓ | V18 |
| EXDOSFRM | Dose form | Char | C66726: INJECTION, SOLUTION | ✓ | V19 |
| EXROUTE | Route | Char | C66729: INTRAVENOUS | ✓ | V19 |
| EXDOSADJ | Dose adjusted? | Char | C66742 | ✓ | V18 |
| EXADJ | Reason for adjustment | Char | S: ADVERSE EVENT; OTHER | ✓ | V18 |

**Granularity (decided): one record per agent for KVR-3318 and the biologic, one record per cycle for the chemotherapy doublet.**

Each record is one administration on cycle day 1. Biologic doses are the usual 2-weekly label doses. Why this split:
- The biologic is a baseline / subgroup variable, so it must be identifiable in EX.
- The biologic drives its own AE profile, and it can be stopped independently of the chemotherapy.
- The chemotherapy components (oxaliplatin or irinotecan, leucovorin, fluorouracil) are not analysed anywhere in CancerLens. Splitting them would triple the EX rows without feeding any view.

Recording the doublet at regimen level is a **documented simplification**.

**Dose delays.** The planned cycles fall every 14 days (± 3) from the first dose. After an adverse event with action DRUG INTERRUPTED, the first planned cycle after its onset is skipped, and every later cycle moves with it; a grade 3–4 interruption skips two cycles with probability 0.3. Interruptions that follow each other add up. The last planned cycle is never skipped, so the first and the last dose are those of the plan without delays. `VISIT` counts the doses actually given: CYCLE 1 … CYCLE n. Documented simplifications:
- a delay is always a whole number of cycles (14 days); there is no 7-day delay;
- an interruption whose next planned cycle is the last one delays nothing (the last dose is fixed), and neither does the second skip of a two-cycle delay that would reach it;
- the delay does not depend on when the adverse event ends: a dose may be given while the interrupting event is still ongoing (as when it has eased to grade 1).

The conformance check of the cycle gap (8–20 days) accepts a longer gap when an interruption started on or after the earlier dose and before the later one, and the gap less 14 days per skipped cycle is 8–20 days.

### F13 Adverse events (AE)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| AEYN | Any AEs? | Char | C66742 | ✓ | V11 |
| AETERM | Reported term | Char | Demo dictionary term (§6.2) | ✓ | V11 V12 |
| AESTDAT | Start date | Date | — | ✓ | V10 V11 (TEAE) |
| AEENDAT | End date | Date | — | ✓ | V10 V11 (TEAE) |
| AEONGO | Ongoing? | Char | C66742 | ✓ | V18 |
| AETOXGR | Toxicity grade | Char | S: 1–5 (CTCAE v5.0 scale) | ✓ | V11 V12 |
| AESER | Serious? | Char | C66742 | ✓ | V11 |
| AEREL | Related to study treatment? | Char | S: RELATED / NOT RELATED | ✓ | V11 ("treatment-related" toggle) V18 |
| AEACN | Action taken | Char | C66767 | ✓ | V1 (DCTREAS) V18 |
| AEOUT | Outcome | Char | C66768 | ✓ | V3 (death consistency) |
| AESDTH | Results in death? | Char | C66742 | ✓ | V11 |

### F14 Prior anticancer therapy (CM)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| CMYN | Any prior therapy? | Char | C66742 | ✓ | V2 |
| CMCAT | Category | Char | S: PRIOR ANTICANCER THERAPY | ✓ | V2 |
| CMTRT | Treatment (regimen, generic names) | Char | S: CAPECITABINE + OXALIPLATIN; FLUOROURACIL + LEUCOVORIN + OXALIPLATIN; CAPECITABINE | ✓ | V2 (`PRADJFL`) |
| CMSTDAT | Start | Date | Partial allowed | ✓ | V2 V18 |
| CMENDAT | End | Date | Partial allowed | ✓ | V2 V18 |

### F15 Subsequent anticancer therapy (CM): survival follow-up

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| CMCAT | Category | Char | S: SUBSEQUENT ANTICANCER THERAPY | ✓ | V3 V13 |
| CMSCAT (S) | Line | Char | S: LINE 2, LINE 3 | — | V13 |
| CMTRT | Regimen (generic names) | Char | S (see §5.4 class table) | ✓ | V13 |
| CMSTDAT | Start | Date | — | ✓ | V3 (`NACTDT`) V10 (`SUBLx SDT`) |
| CMENDAT | End | Date | — | ✓ | V10 (`SUBLx EDT`) |
| CMONGO | Ongoing | Char | — | ✓ | V10 (`SUBLx EDT`) |

### F16 End of treatment (DS) / F17 End of study (DS)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| DSCAT | Category | Char | C74558: DISPOSITION EVENT | ✓ | V1 |
| DSSCAT | Subcategory | Char | C170443: STUDY TREATMENT (F16) / STUDY PARTICIPATION (F17) | ✓ | V1 |
| DSDECOD | Reason | Char | C66727: PROGRESSIVE DISEASE, ADVERSE EVENT, WITHDRAWAL BY SUBJECT, PHYSICIAN DECISION, DEATH, LOST TO FOLLOW-UP, SCREEN FAILURE (F17 only) | ✓ | V1 V10 |
| DSTERM | Verbatim | Char | = DSDECOD text | ✓ | V18 |
| DSSTDAT | Date | Date | — | ✓ | V1 V10 |

There is no F16/F17 record for a subject still on treatment, or still in the study, at the cut-off.

### F18 Survival follow-up (SS): sponsor form in CDASH style

| Field | Label | Type | CT / values | Used by |
|---|---|---|---|---|
| SSTEST (S) | Status test | Char | C124306: Survival Status | V3 (`LSTALVDT`) |
| SSORRES (S) | Result | Char | C124304: ALIVE, DEAD, UNKNOWN | V3 |
| SSDAT (S) | Date of contact | Date | — | V3 V14 |

### F19 Death (DD)

| Field | Label | Type | CT / values | ✓ | Used by |
|---|---|---|---|---|---|
| DTHDAT | Date of death | Date | — | ✓ | V3 V10 |
| DDTEST | Death detail | Char | C116107: Primary Cause of Death | ✓ | V1 V3 |
| DDORRES | Result | Char | S: PROGRESSIVE DISEASE; ADVERSE EVENT; OTHER | ✓ | V3 (`DTHCAUS`) |

### F20 Tumour genomic panel (GF) — sponsor form in CDASH style

The central panel **ORV-Seq9** (a fictional name) sequences nine genes from the specimen of F07: same screening visit, same result date. Only randomized subjects are tested. KRAS, NRAS and BRAF keep their F07 detection result; F20 adds the protein change of a detected variant. The other six genes have one detection record each (F20 writes NOT DETECTED explicitly), plus the protein change when a short variant is detected. A gene has at most one alteration (documented simplification). An ERBB2 amplification occurs only when KRAS, NRAS and BRAF are all not detected (a textbook-level exclusivity). Gene symbols are HGNC symbols. The panel carries no planted prognostic or predictive effect: survival is drawn without it.

| Field | Label | Type | CT / values | Used by |
|---|---|---|---|---|
| GFSYM (S) | Gene | Char | KRAS, NRAS, BRAF, APC, TP53, PIK3CA, SMAD4, FBXW7, ERBB2 | V16 V17 V18 V20 V21 |
| GFTEST (S) | Test | Char | C181179: Single Nucleotide Variation (KRAS, NRAS, BRAF); Short Variation (APC, TP53, PIK3CA, SMAD4, FBXW7); Copy Number Amplification (ERBB2) | V16 V17 V18 V20 V21 |
| GFTSTDTL (S) | Test detail | Char | C181180: DETECTION; PREDICTED AMINO ACID CHANGE | V16 V17 V18 V20 V21 |
| GFORRES (S) | Result | Char | DETECTED / NOT DETECTED (detection); a protein change (S: the candidate list in `spec/sdtm.json`, codelist S-GFRES) | V16 V17 V18 V20 V21 |
| GFDAT (S) | Result date | Date | the GFDAT of F07 | V18 |

**Protein changes (sponsor convention).** A protein change is written in a one-letter short form: `p.` + reference residue + codon + new residue for a missense change (p.G12D), `*` for a stop (p.R1450*), `fs` for a frameshift (p.E1309fs). This **departs from the HGVS recommendation**, which puts a predicted consequence in parentheses and shows three-letter amino-acid codes; the short form is this demo's sponsor convention. Codons and reference residues are those of the UniProtKB canonical sequences (§6.3); `spec/sdtm.json` (`panel`) lists the protein length of each gene and the reference residue at every codon a candidate change names, and the conformance rules check F20 against it. Short Variation is used for the six new sequenced genes because the codelist defines it as a variation of up to about 50 base pairs, which covers stops and frameshifts; Single Nucleotide Variation is kept for KRAS, NRAS and BRAF as on F07.

### F21 Exploratory serum biomarker (LB) — sponsor form in CDASH style

**ORV-BM1** ("ORVANTA exploratory biomarker 1") is a fictional serum protein; it does not stand for any real analyte. Each randomized subject has one result, from the screening visit of F07, in U/mL with one decimal. About 4% of samples give no result (LBSTAT = NOT DONE). There is no reference range. Field names follow CDASH conventions and map to SDTMIG v3.4 LB; this form was not compared with the CDASHIG v2.1 laboratory form, so its names are marked S.

| Field | Label | Type | CT / values | Used by |
|---|---|---|---|---|
| LBTEST (S) | Lab test | Char | S: ORV-BM1 Serum Level | V16 V18 |
| LBORRES (S) | Result | Char | a number with one decimal; null when not done | V16 V17 V18 V23 |
| LBORRESU (S) | Unit | Char | C71620: U/mL; null when not done | V16 V18 |
| LBSTAT (S) | Completion status | Char | C66789: NOT DONE; null when there is a result | V16 V17 V18 V23 |
| LBDAT (S) | Sample date | Date | the screening visit date | V18 |

**Screen failures** receive only F01, F02, F03, F07 (where tested) and F17.

---

## 4. SDTM domains (SDTMIG v3.4)

Core values are taken from SDTMIG v3.4: Req = Required, Exp = Expected, Perm = Permissible. Every domain carries `STUDYID` (Req), `DOMAIN` (Req) and `USUBJID` (Req); these are not repeated in the tables. Only the variables that are populated are listed. Expected variables that are not collected are kept as **null columns**, as SDTMIG §4.1.5 requires; they are listed under "Null Exp".

| Domain | Structure | Variables populated (Core) | CT | Null Exp |
|---|---|---|---|---|
| **DM** | 1 record / subject (all screened) | SUBJID (Req), RFSTDTC (Exp), RFENDTC (Exp), RFXSTDTC (Exp), RFXENDTC (Exp), RFICDTC (Exp), RFPENDTC (Exp), DTHDTC (Exp), DTHFL (Exp), SITEID (Req), BRTHDTC (Perm), AGE (Exp), AGEU (Exp), SEX (Req), RACE (Exp), ETHNIC (Perm), ARMCD (Exp), ARM (Exp), ACTARMCD (Exp), ACTARM (Exp), ARMNRS (Exp), COUNTRY (Req), DMDTC (Perm), DMDY (Perm) | DTHFL C66742; AGEU C66781 (YEARS); SEX C66731; RACE C74457; ETHNIC C66790; ARMNRS C142179 (SCREEN FAILURE; ASSIGNED, NOT TREATED) | ACTARMUD |
| **SUPPDM** | 1 record / subject / QNAM | RDOMAIN (Req) = DM, IDVAR (Exp, null at subject level), IDVARVAL (Exp, null), QNAM (Req) / QLABEL (Req) (S): `STRATRAS` "Stratum: RAS Status at Randomization", `STRATSID` "Stratum: Primary Tumor Side at Rand", `STRATECO` "Stratum: ECOG at Randomization", `CHEMOBB` "Planned Chemotherapy Doublet", `BIOLOGIC` "Planned Biologic"; QVAL (Req; no record when empty), QORIG (Req) = Collected (entered in the IRT at randomization), QEVAL (Exp, null) | RDOMAIN C66734 | — |
| **IE** | 1 record / criterion not met | IESEQ (Req), IETESTCD (Req), IETEST (Req), IECAT (Req), IEORRES (Req), IESTRESC (Req), VISITNUM (Perm), VISIT (Perm), EPOCH (Perm), IEDTC (Perm), IEDY (Perm) | IECAT C66797; IEORRES / IESTRESC C66742 | — |
| **DS** | 1 record / milestone or disposition event | DSSEQ (Req), DSTERM (Req), DSDECOD (Req), DSCAT (Exp), DSSCAT (Perm), EPOCH (Perm), DSSTDTC (Exp), DSSTDY (Exp) | DSDECOD C66727 / C114118; DSCAT C74558; DSSCAT C170443; EPOCH C99079 | — |
| **MH** | 2 records / subject | MHSEQ (Req), MHTERM (Req), MHCAT (Perm), MHEVDTYP (Perm), MHLOC (added Events-class qualifier, permitted by SDTMIG §2.5; placed after MHCAT, before the timing variables, by the SDTM v2.0 Events order of --LOC; on both records it is the primary tumour site), MHSTDTC (Perm) | MHEVDTYP C124301 (INITIAL DIAGNOSIS; DIAGNOSIS); MHLOC C74456 | — |
| **RS** | 1 record / assessment / time point | RSSEQ (Req), RSLNKGRP (Perm), RSTESTCD (Req), RSTEST (Req), RSCAT (Exp), RSORRES (Exp), RSSTRESC (Exp), RSSTRESN (Perm, ECOG only), RSEVAL (Perm), VISITNUM (Exp), VISIT (Perm), EPOCH (Perm), RSDTC (Exp), RSDY (Perm) | RSTESTCD C96782 (TRGRESP, NTRGRESP, NEWLIND, OVRLRESP) / ECOG101 (ECOG1TC) / AJCC8STG (sponsor-defined, see F05); RSCAT C124298 (RECIST 1.1) / C118971 (ECOG, AJCC V8); RSSTRESC C96785 / C179944 | — |
| **GF** | 1 record / gene / test / test detail: the local test of F07 (KRAS, NRAS, BRAF, MSI), then the panel of F20 | GFSEQ (Req), GFTESTCD (Req), GFTEST (Req), GFTSTDTL (Perm), GFORRES (Exp), GFSTRESC (Exp), GFSYM (Perm), GFGENSR (Perm), GFSPEC (Perm), GFMETHOD (Exp), VISITNUM (Exp), VISIT (Perm), GFDTC (Exp), GFDY (Perm) | GFTESTCD C181178 (SNV, SHRTVAR, CPNUMAMP, MICRISTB); GFTSTDTL C181180 (DETECTION; PREDICTED AMINO ACID CHANGE; MICROSATELLITE INSTABILITY OVERALL STATUS); GFORRES / GFSTRESC sponsor list S-GFRES (F07, F20); GFSPEC C111114 Genetic Sample Type (DNA); GFMETHOD C85492 | GFREFID |
| **LB** | 1 record / randomized subject (the screening ORV-BM1 result) | LBSEQ (Req), LBTESTCD (Req), LBTEST (Req), LBCAT (Exp), LBORRES (Exp), LBORRESU (Exp), LBSTRESC (Exp), LBSTRESN (Exp), LBSTRESU (Exp), LBSTAT (Perm), LBSPEC (Perm), LBMETHOD (Perm), LBLOBXFL (Exp), VISITNUM (Exp), VISIT (Perm), LBDTC (Exp), LBDY (Perm) | LBTESTCD ORVBM1 / LBTEST ORV-BM1 Serum Level (sponsor values; C65047 / C67154 are extensible); LBCAT EXPLORATORY BIOMARKER (S); units C71620 (U/mL); LBSTAT C66789; LBSPEC C78734 (SERUM); LBMETHOD C85492 (ELISA); LBLOBXFL C66742 | LBORNRLO, LBORNRHI, LBSTNRLO, LBSTNRHI, LBNRIND |
| **TU** | 1 record / lesion | TUSEQ (Req), TULNKID (Exp), TUTESTCD (Req), TUTEST (Req), TUORRES (Exp), TUSTRESC (Exp), TULOC (Exp), TUMETHOD (Exp), TULOBXFL (Exp), TUEVAL (Exp), VISITNUM (Exp), VISIT (Perm), EPOCH (Perm), TUDTC (Exp), TUDY (Perm) | TUTESTCD C96784 (TUMIDENT); TUSTRESC C123650; TULOC C74456; TUMETHOD C85492; TUEVAL C78735 | — |
| **TR** | 1 record / lesion / scan | TRSEQ (Req), TRLNKID (Exp), TRLNKGRP (Perm), TRTESTCD (Req), TRTEST (Req), TRORRES (Exp), TRORRESU (Exp), TRSTRESC (Exp), TRSTRESN (Exp), TRSTRESU (Exp), TRSTAT (Perm), TRMETHOD (Exp), TRLOBXFL (Exp), TREVAL (Exp), VISITNUM (Exp), VISIT (Perm), EPOCH (Perm), TRDTC (Exp), TRDY (Perm) | TRTESTCD C96779 (LDIAM, TUMSTATE); TRSTRESC C124309; units C71620 (mm) | — |
| **EX** | 1 record / treatment / cycle | EXSEQ (Req), EXTRT (Req), EXDOSE (Exp), EXDOSTXT (Perm), EXDOSU (Exp), EXDOSFRM (Exp), EXROUTE (Perm), EXADJ (Perm), EPOCH (Perm), EXSTDTC (Exp), EXENDTC (Exp), EXSTDY (Perm), EXENDY (Perm) | EXDOSU C71620; EXDOSFRM C66726; EXROUTE C66729 | — |
| **AE** | 1 record / event | AESEQ (Req), AETERM (Req), AEDECOD (Req), AEBODSYS (Exp), AESER (Exp), AEACN (Exp), AEREL (Exp), AEOUT (Perm), AESDTH (Perm), AETOXGR (Perm), EPOCH (Perm), AESTDTC (Exp), AEENDTC (Exp), AESTDY (Perm), AEENDY (Perm), AEENRTPT (Perm), AEENTPT (Perm) | AESER / AESDTH C66742; AEACN C66767; AEOUT C66768; AEENRTPT C66728; **AEDECOD / AEBODSYS: demo dictionary (§6), not MedDRA** | AELLT, AELLTCD, AEPTCD, AEHLT, AEHLTCD, AEHLGT, AEHLGTCD, AEBDSYCD, AESOC, AESOCCD |
| **CM** | 1 record / therapy | CMSEQ (Req), CMTRT (Req), CMCAT (Perm), CMSCAT (Perm), EPOCH (Perm), CMSTDTC (Perm), CMENDTC (Perm), CMENRTPT (Perm), CMENTPT (Perm) | CMENRTPT C66728; CMDECOD **not populated** (no WHODrug); CMPRESP / CMOCCUR not used (no pre-specified list) | — |
| **SS** | 1 record / survival contact | SSSEQ (Req), SSTESTCD (Req), SSTEST (Req), SSORRES (Exp), SSSTRESC (Exp), VISITNUM (Exp), VISIT (Perm), EPOCH (Perm), SSDTC (Exp), SSDY (Perm) | SSTESTCD C124305 (SURVSTAT); SSSTRESC C124304 | — |
| **DD** | 1 record / death | DDSEQ (Req), DDTESTCD (Req), DDTEST (Req), DDORRES (Exp), DDSTRESC (Exp), DDDTC (Exp; F19 has no collection date of its own, so the date of death is used), DDDY (Perm) | DDTESTCD C116108 (PRCDTH) | — |
| **SV** | 1 record / planned visit: each visit that took place, and each planned tumour assessment skipped between two that took place | VISITNUM (Req), VISIT (Perm), SVPRESP (Exp), SVOCCUR (Exp), SVSTDTC (Exp), SVENDTC (Exp), SVSTDY (Perm), SVENDY (Perm) | SVPRESP / SVOCCUR C66742 | — |
| **RELREC** | 1 record / dataset / relationship (dataset-to-dataset) | RDOMAIN (Req), USUBJID (Exp, null), IDVAR (Req), IDVARVAL (Exp, null), RELTYPE (Exp), RELID (Req): TU.TULNKID ONE ↔ TR.TRLNKID MANY (RELID TU-TR); TR.TRLNKGRP MANY ↔ RS.RSLNKGRP MANY (RELID TR-RS) | RDOMAIN C66734; RELTYPE C78737 | — |

**Visit numbering (S).**

| VISITNUM | VISIT |
|---|---|
| 10 | SCREENING |
| 100 + c | CYCLE c DAY 1 |
| 1000 + w | WEEK w TUMOR ASSESSMENT (w = 8, 16, …, 48, then 60, 72, …) |
| 8000 | END OF TREATMENT |
| 8100 | SAFETY FOLLOW-UP |
| 9000 + n | SURVIVAL FOLLOW-UP n |

---

## 5. ADaM datasets and rules

### 5.0 ADaM variable lists

**ADSL**: 1 record per screened subject. The data table shows the site's current group by default; the default group is the ITT population (`ITTFL = "Y"`), and "All records" shows every screened subject.

| Variable | Label | Derivation | Mark |
|---|---|---|---|
| STUDYID, USUBJID, SUBJID, SITEID, COUNTRY | — | DM | ✓2 |
| REGION1 | Geographic Region 1 | Country → {NORTH AMERICA, EUROPE, ASIA-PACIFIC} lookup | ✓2 |
| AGE, AGEU | Age, Age Units | DM | ✓2 |
| AGEGR1 / AGEGR1N | Pooled Age Group 1 | "<65" = 1, ">=65" = 2 | ✓2 |
| SEX, RACE, ETHNIC | — | DM | ✓2 |
| RANDFL | Randomized Flag | Y if DS RANDOMIZED exists | ✓2 |
| ITTFL | Intent-To-Treat Population Flag | = RANDFL | ✓2 |
| SAFFL | Safety Population Flag | Y if ≥ 1 EX record | ✓2 |
| RSEVALFL | Response-Evaluable Population Flag | ITTFL = Y and ≥ 1 baseline TU TARGET record; N for other ITT subjects, null for screen failures | S |
| ARM, ACTARM | Planned / actual arm | DM. Core Req in ADaMIG; this study: Cond. ARM is null exactly when RANDFL = N, ACTARM exactly when SAFFL = N (as in DM) | ✓2 |
| ARMNRS | Reason Arm and/or Actual Arm is Null | DM (SCREEN FAILURE; ASSIGNED, NOT TREATED); null for treated subjects | ✓2 |
| TRT01P / TRT01PN | Planned Treatment for Period 01 | ARM (null exactly when RANDFL = N); KVR = 1, SOC = 2 | ✓2 |
| TRT01A / TRT01AN | Actual Treatment for Period 01 | ACTARM (null exactly when SAFFL = N) | ✓2 |
| RANDDT | Date of Randomization | DS RANDOMIZED DSSTDTC | ✓2 |
| TRTSDT / TRTEDT | First / last exposure date | min EXSTDTC / max EXENDTC | ✓2 |
| TRTDURD | Total Treatment Duration (Days) | TRTEDT − TRTSDT + 1 | ✓2 |
| STRAT1R / STRAT2R / STRAT3R | Strat factor 1/2/3 value used for randomization | SUPPDM STRATRAS / STRATSID / STRATECO | ✓2 (naming pattern `STRATwR`) |
| ECOGBL | Baseline ECOG | RS ECOG101 RSSTRESN at screening | S |
| RASSTAT | RAS status | MUTANT if KRAS or NRAS DETECTED, else WILD-TYPE (the GF SNV detection results; the F20 protein changes are not read) | S |
| BRAFSTAT | BRAF V600E status | MUTANT / WILD-TYPE | S |
| MSISTAT | MSI status | MSI-H / MSS from GF MICRISTB (MSI-High / MSI-Stable); null if not tested | S |
| PRIMSITE | Primary tumour site | MH MHLOC (initial diagnosis record) | S |
| PRIMSIDE | Primary tumour side | RIGHT if PRIMSITE ∈ {CECUM; COLON, ASCENDING; COLON, HEPATIC FLEXURE; COLON, TRANSVERSE}, else LEFT | S |
| DIAGDT | Date of initial diagnosis | MH initial diagnosis MHSTDTC; day imputed to 15 if missing (imputation flag DIAGDTF = "D" when the day was imputed) | S |
| STAGEDX | Stage at initial diagnosis | RS AJCC8STG (AJCC V8) collapsed to I / II / III / IV | S |
| SYNMETFL | Synchronous metastases flag | Y if metastatic-diagnosis date − DIAGDT ≤ 90 days | S |
| LIVMETFL / LIVONLFL | Liver metastases / liver-only | From baseline TU locations (target + non-target); null when there is no baseline TU (screen failures) | S |
| METORGN / METORGGR | Number of metastatic organ sites | Distinct baseline TU TULOC; group "1" / ">=2"; null when there is no baseline TU (screen failures) | S |
| PRADJFL | Prior adjuvant chemotherapy flag | Y if CM PRIOR ANTICANCER THERAPY exists, else N; null for screen failures (F14 not collected) | S |
| CHEMOBB | Chemotherapy doublet | SUPPDM CHEMOBB | S |
| BIOLOGIC / BIOLCAT | Planned biologic / class | SUPPDM BIOLOGIC; BIOLCAT = ANTI-EGFR for cetuximab / panitumumab, ANTI-VEGF for bevacizumab. The planned value follows the rule RAS wild-type and BRAF wild-type and left-sided → anti-EGFR (checked by A32) | S |
| BSLD | Baseline sum of diameters (mm) | ADTR SUMDIAM BASE | S |
| SCRFREAS | Screen-failure reason | First failed IE criterion, or DS reason, for RANDFL ≠ Y | S |
| EOTSTT / DCTREAS | End of treatment status / reason | DISCONTINUED with the DS STUDY TREATMENT record, ONGOING if none; null if never treated | ✓2 (SBJTSTAT C124296) |
| EOSSTT / DCSREAS | End of study status / reason | DS STUDY PARTICIPATION; ONGOING if none | ✓2 |
| DTHFL / DTHDT / DTHCAUS | Death flag / date / cause | DM DTHFL; DM DTHDTC; DD PRCDTH | ✓2 |
| LSTALVDT | Date Last Known Alive | If dead on or before DCUTDT: DTHDT. Otherwise the max, ≤ DCUTDT, of dates that **prove the subject was alive**: RANDDT, EX dates, TR / RS dates with a result (not NOT DONE), AE start / end dates, DS dates other than DEATH and LOST TO FOLLOW-UP, and SS dates with SSSTRESC = ALIVE. **SS = UNKNOWN contacts and SV are not used**: a failed contact attempt is not evidence of survival | ✓2 |
| NACTDT | Start of first subsequent anticancer therapy | min CM SUBSEQUENT CMSTDTC | S |
| SUBL2C / SUBL3C | Line-2 / line-3 regimen class | CM LINE 2 / LINE 3 → class lookup (§5.4); "NONE" if that line is absent and the subject has a PD (RS OVRLRESP = PD); null otherwise | S |
| SUBL2SDT / SUBL2EDT / SUBL3SDT / SUBL3EDT | Line-2 / line-3 start and end dates | CM LINE 2 / LINE 3 CMSTDTC / CMENDTC; end date null when CMENRTPT = ONGOING (the swimmer bar then runs to DTHDT or, without one, LSTALVDT; to its own start date when that is later). LSTALVDT does not use CM dates, so a line can start or end after it: the bars keep the recorded dates | S |
| DCUTDT | Data cut-off date | Constant 2024-12-05 | S. Defined for this demo (it was not found in public ADaMIG material). It is needed because every censoring rule, the LSTALVDT cap and the A04 check refer to the cut-off, and the pipeline page shows it as a data attribute rather than a hidden constant |
| ORVBM1BL | Baseline ORV-BM1 (U/mL) | LB LBSTRESN of LBTESTCD ORVBM1 (screening); null when the test was not done or the subject was not randomized | S |

**ADTTE** (BDS-TTE): 1 record per subject per parameter.

| PARAMCD | PARAM | PARAMN | Records |
|---|---|---|---|
| PFS | Progression-Free Survival (days) | 1 | ITT |
| OS | Overall Survival (days) | 2 | ITT |
| DOR | Duration of Response (days) | 3 | BOR ∈ {CR, PR} |

Variables:
- `STUDYID`, `USUBJID`, `PARAMCD`, `PARAM`, `PARAMN`: ✓2.
- `STARTDT` (Time-to-Event Origin Date for Subject), `ADT`, `AVAL` (= ADT − STARTDT + 1), `CNSR` (0 = event, 1 = censored), `EVNTDESC`, `CNSDTDSC`, `SRCDOM`, `SRCVAR`, `SRCSEQ`: ✓2.
- `TRTP` = TRT01P (✓2, standard BDS treatment variable), `STRAT1R`–`STRAT3R`: carried for stratified analysis.
- `CNSDTDSC`: LAST ADEQUATE ASSESSMENT, RANDOMIZATION (PFS with no qualifying assessment), FIRST RESPONSE (DoR, only in data that break the conformance rules: §5.2) or LAST KNOWN ALIVE (OS). `EVNTDESC` for an OS censoring: LAST KNOWN ALIVE.
- T14 (study design §6) counts ITT subjects with DCSREAS = LOST TO FOLLOW-UP whose OS is censored (at LSTALVDT).

**Subgroup variables are joined from ADSL by `USUBJID` at runtime** rather than duplicated (decided). ADaM convention would carry them physically into each BDS dataset. CancerLens keeps them only in ADSL to keep the static JSON small. The data table can show the ADSL fields of the field registry (`spec/fields.json`; all but `USUBJID`) on ADTTE, ADRS, ADTR and ADAE as joined columns, marked "from ADSL" (`ADSL.<name>` in variable-name mode and in the CSV); none is shown until it is switched on. In a request a joined field keeps its ADSL id (`request-protocol.md` §2.1).

**ADRS** (BDS): investigator time-point and derived responses.

| PARAMCD | PARAM | Source |
|---|---|---|
| OVR | Overall Response by Investigator | RS OVRLRESP, 1 record / scan |
| BOR | Best Overall Response (unconfirmed) | Derived, 1 / subject in RSEVALFL |
| CBOR | Best Overall Response (confirmed) | Derived |

Variables:
- `PARAMN` (OVR = 1, BOR = 2, CBOR = 3).
- `AVALC` takes CR / PR / SD / PD / NE; `AVAL` = 1–5 in that order.
- `ADT`, `ADY`, `AVISIT`, `AVISITN`, `ANL01FL` (Y for OVR records on or before min(first PD, NACTDT, DCUTDT), the end of the BOR window), `SRCDOM`, `SRCVAR`, `SRCSEQ`: ✓2.
- `TRTP`.

**ADTR** (BDS): `PARAMCD = SUMDIAM`, "Sum of Diameters of Target Lesions (mm)".

Variables:
- `AVAL`, `BASE`, `CHG`, `PCHG`, `ABLFL`, `ADT`, `ADY`, `AVISIT`, `AVISITN`, `ANL01FL`, `DTYPE` (C81224: MINIMUM for the derived best-response record): ✓2.
- `NADIR` (S): lowest previous AVAL, including baseline. It is carried on every post-baseline record, including a scan whose AVAL is null (NOT DONE); CHG, PCHG and PCHGNAD are null on such a record.
- `PCHGNAD` (S): % change from nadir.
- `CHG` / `PCHG` / `NADIR` / `PCHGNAD` only on post-baseline records; the `DTYPE = MINIMUM` record keeps the ADT of the scan it comes from and has null AVISIT.
- `TRTP`.

**ADAE** (OCCDS): 1 record per AE.

Variables:
- Carried from SDTM: `AESEQ`, `AETERM`, `AEDECOD`, `AEBODSYS`, `AESER`, `AEREL`, `AEACN`, `AEOUT`, `AESDTH`, `AETOXGR`.
- `TRTA` = TRT01A (✓2), `ASTDT`, `ASTDY`, `AENDT`, `AENDY`, `ADURN`, `ADURU`, `TRTEMFL`, `AOCCIFL` (1st max severity / intensity occurrence flag): ✓2.
- `ATOXGR` (✓2) and `ATOXGRN` (S). **ATOXGRN** is defined for this demo: the numeric form of ATOXGR. It is needed because the AE table filters "grade ≥ 3" and picks the worst grade with a numeric comparison, and a character grade would sort wrongly if a grade ever had two digits or a text value.
- `AOCCPIFL` and `AOCCSIFL` (S). These are defined for this demo, following the flag pattern seen in public admiral examples; no public normative source was found. They mark the first maximum-grade occurrence within an event term / organ-system group. They are needed so that the AE table counts each subject **once per term and once per group at the worst grade**. Without them every row would have to recompute the subject-level maximum, and the counts could not be traced to a single ADAE record in the Inspector. Both flags are set among TEAEs only; ties on the maximum grade take the earliest start date, then the lowest AESEQ.

**ADGF** (BDS): 1 record per ITT subject per gene of the panel F20, built on the gene's GF record: the protein change when there is one, else the detection result.

| PARAMCD | PARAM | PARAMN |
|---|---|---|
| KRAS, NRAS, BRAF, APC, TP53, PIK3CA, SMAD4, FBXW7, ERBB2 | "<gene> Alteration" | 1–9 (panel order) |

Variables:
- `STUDYID`, `USUBJID`, `PARAMCD`, `PARAM`, `PARAMN`, `TRTP` (= TRT01P): ✓2.
- `AVALC` (✓2; the values are S): MISSENSE (a protein change p.X123Y), TRUNCATING (a change that ends in `*` or `fs`), AMPLIFICATION (the ERBB2 copy number DETECTED) or NONE (not detected). CT has no such classes, so the classification exists only in ADaM.
- `AACHG` (S, Amino Acid Change): the protein change, e.g. p.G12D; null for NONE and AMPLIFICATION.
- `AAPOS` (S, Amino Acid Position): the codon of that change (p.G12D: 12); null when there is no protein change.
- `SRCDOM` (GF), `SRCVAR` (the standardized result variable of GF), `SRCSEQ` (the GF sequence number of the record behind the value): ✓2.
- Subgroups are joined from ADSL at run time, as for the other datasets. The field registry offers each gene's AVALC as a subject-level field (`spec/fields.json`: derived fields GFKRAS … GFERBB2).

### 5.1 CDASH → SDTM rules

| Rule | Applies to | Specification |
|---|---|---|
| M-DTC | All `--DAT` → `--DTC` | `DD-MON-YYYY` → ISO 8601 `YYYY-MM-DD`. Partial: `UN-MON-YYYY` → `YYYY-MM`; `UN-UNK-YYYY` → `YYYY`; `DD-UNK-YYYY` → `YYYY---DD` (SDTMIG §4.4.2); `UN-UNK-UNKN` → null. **No imputation in SDTM.** Invalid dates are a conformance failure, not silently fixed: the collected text is kept, so the ISO 8601 rule (A04, CL-S004) reports it. |
| M-USUBJID | All | `STUDYID-SITEID-SUBJID` |
| M-SEQ | All general-observation domains | `--SEQ` = 1..n within USUBJID after sorting by the domain key: DS (DSSTDTC, DSCAT; end of treatment before end of study on the same day); EX (EXSTDTC, EXTRT); AE (AESTDTC, AETERM); TR (VISITNUM, TRLNKID, TRTESTCD); RS (VISITNUM, RSLNKGRP, RSTESTCD); GF (source form F07 before F20, then GFDTC, GFTESTCD, GFSYM, GFTSTDTL: the F07 records keep their numbers); LB (LBDTC, LBTESTCD); TU (TUDTC, TULNKID); others (date, test code or topic). Nulls sort last; remaining ties keep CRF order. Contiguous, no gaps. |
| M-DY | All `--DY`, `--STDY`, `--ENDY` | SDTMIG §4.4.4: date − RFSTDTC + 1 if on or after RFSTDTC, else date − RFSTDTC. No day 0. Null if the date is partial or RFSTDTC is null. |
| M-RFSTDTC | DM | RFSTDTC = RFXSTDTC (first dose). Null for subjects never dosed, randomized or not (SDTMIG DM assumption 9); their `--DY` values are therefore null as well. |
| M-RF other | DM | RFXSTDTC / RFXENDTC = min / max EX dates. RFICDTC = consent date. RFENDTC = end-of-study DS date, or the last contact date ≤ cut-off if ongoing (the latest of all CDASH dates on or before the cut-off); a contact attempt with SS = UNKNOWN is not a contact. RFENDTC is null for screen failures (SDTMIG DM). RFPENDTC = max of all subject dates. DTHDTC / DTHFL from DD / F19. |
| M-ARM | DM | ARMCD / ARM from IRT. ACTARMCD: KVR if any KVR-3318 EX record, SOC if EX contains chemotherapy + biologic records but no KVR-3318 record, null with ARMNRS = "ASSIGNED, NOT TREATED" if no EX. Screen failures: ARM and ACTARM null, ARMNRS = "SCREEN FAILURE". |
| M-AGE | DM | AGE = whole years from the birth date to the consent date: the year difference, minus 1 if the consent (month, day) comes before the birth (month, day), so someone born on 29 February turns a year older on 1 March in a common year. BRTHDTC = `YYYY-MM-DD`. If the birth year, month or day is missing, BRTHDTC and AGE are left empty (no part is imputed), and conformance rule CL-C003 reports the missing part. |
| M-EPOCH | All with EPOCH | Based on `--DTC` (Findings) or `--STDTC` (Events / Interventions), per SDTMIG §4.1.3.1. **SCREENING**: consent ≤ date < RFXSTDTC (for not-treated subjects: < randomization). **TREATMENT**: RFXSTDTC ≤ date ≤ RFXENDTC. **FOLLOW-UP**: date > RFXENDTC (or > randomization for not treated). Screen failures: **SCREENING** for every date ≥ consent. By CRF structure (SDTMIG DS example 1): the DS RANDOMIZED record is always SCREENING and the end-of-treatment DS record (F16) is TREATMENT. Null before consent (prior CM), for a partial date, and for any record dated on the randomization day of a subject never dosed, except the two DS records fixed by CRF structure (RANDOMIZED, end of treatment). |
| M-TESTCD | TU, TR, RS, GF, LB, SS, DD, IE | `--TESTCD` is looked up from the collected `--TEST` through the CT pair (e.g. "Longest Diameter" → LDIAM). CDASH collects `--TEST`, not `--TESTCD`. |
| M-STRES | TR, RS, GF, LB, SS, DD | `--STRESC` = standardized value; for TR LDIAM, `--STRESN` = numeric mm; for LB, `--STRESN` = the ORV-BM1 result in U/mL. RS ECOG: RSSTRESC "0"–"4" via C179944; RSSTRESN numeric. |
| M-EX | EX | EXDOSE = numeric(EXDSTXT) when numeric, else EXDOSTXT. EXSTDTC = EXENDTC (single-day infusion; the fluorouracil infusion pump of the doublet is not modelled). One record per agent for KVR-3318 and the biologic; one record per cycle for the doublet. |
| M-AE | AE | AEDECOD / AEBODSYS by exact lookup of AETERM in the demo dictionary (§6.2). AEONGO = Y → AEENDTC null, AEENRTPT = "ONGOING", AEENTPT = DCUTDT (ISO). |
| M-CM | CM | CMSCAT from line (F15). CMONGO = Y → CMENRTPT = "ONGOING", CMENTPT = DCUTDT. |
| M-MH | MH | MHEVDTYP = INITIAL DIAGNOSIS (primary) / DIAGNOSIS (metastatic). |
| M-GF | GF | Local test (F07): GFTESTCD = SNV, GFTSTDTL = DETECTION, GFSYM = gene, GFGENSR = "EXONS 2-4" (RAS) or "V600" (BRAF). MSI: GFTESTCD = MICRISTB, GFTSTDTL = MICROSATELLITE INSTABILITY OVERALL STATUS. Panel (F20): GFTESTCD from the test name (SNV, SHRTVAR, CPNUMAMP), GFTSTDTL as collected (DETECTION, PREDICTED AMINO ACID CHANGE), GFGENSR = "EXONS 2-4" / "V600" as above, "CODING REGION" for APC, TP53, PIK3CA, SMAD4, FBXW7 and "WHOLE GENE" for the ERBB2 copy number. GFSPEC = DNA; GFMETHOD = TARGETED GENOME SEQUENCING. |
| M-LB | LB | One record per F21 row: LBTESTCD = ORVBM1 from the test name, LBCAT = EXPLORATORY BIOMARKER, LBSPEC = SERUM, LBMETHOD = ELISA. LBSTRESC = LBORRES, LBSTRESN its number, LBSTRESU = LBORRESU (the standard unit is the collected U/mL); all null when LBSTAT = NOT DONE. LBLOBXFL = "Y" on the screening result (on or before RFXSTDTC; randomization for not-treated subjects). No reference range: the range and indicator variables are null columns. |
| M-TRLNK | TR, RS | TRLNKGRP = RSLNKGRP = "A" + scan index (A1 = screening). This links each scan's measurements to its responses (SDTMIG RS assumption 4); the relationship itself is declared in RELREC (M-RELREC). |
| M-SV | SV | One record per distinct (VISITNUM, VISDAT) across all forms, with SVPRESP = SVOCCUR = "Y". SVSTDTC = SVENDTC = VISDAT. A survival follow-up whose only record is SS = UNKNOWN (contact attempted, not reached) creates no SV record. A planned tumour assessment (WEEK w, w = 8, 16, …, 48, then 60, 72, …) that is missing between two post-baseline (WEEK w) assessments that took place (the screening scan does not count as the earlier one) gets one record with SVPRESP = "Y", SVOCCUR = "N" and null dates; a miss after the last assessment cannot be told apart from the end of follow-up and is not recorded. |
| M-SUPP | SUPPDM | IDVAR null (subject level); QORIG = "Collected" (strata and planned regimen are entered in the IRT at randomization); QEVAL null. |
| M-RELREC | RELREC | Dataset-to-dataset relationships (SDTMIG §8.3): TU.TULNKID (ONE) – TR.TRLNKID (MANY); TR.TRLNKGRP (MANY) – RS.RSLNKGRP (MANY). USUBJID and IDVARVAL null. Conformance (CL-S025): every TRLNKID has a TULNKID and every RSLNKGRP has a TRLNKGRP in the same subject; TULNKID is unique per subject. |
| M-DSTERM | DS | DSTERM = the collected verbatim where the CRF has it (F16, F17); for INFORMED CONSENT OBTAINED (F02) and RANDOMIZED (F08), where the CRF collects only the date, DSTERM = the DSDECOD text. DSCAT = PROTOCOL MILESTONE for F02 and F08 (C114118 values), DISPOSITION EVENT for F16 and F17. |
| M-TRDER | TR, TU | TRMETHOD and TREVAL are copied from the linked TU record (same TULNKID). The CDASHIG v2.1 TR form has no method field. TULOBXFL / TRLOBXFL = "Y" on the last non-missing record per lesion and test on or before RFXSTDTC (randomization for not-treated subjects). |

### 5.2 SDTM → ADaM: time-to-event

Notation:
- **adequate assessment**: an ADRS OVR record with AVALC ∈ {CR, PR, SD, PD}, ADT ≤ DCUTDT.
- **PDDT**: date of the first OVR = PD.
- **LAAD(d)**: date of the last adequate assessment on or before d.
- **Planned assessment days** (from randomization, day 1 = RANDDT): 56, 112, 168, 224, 280, 336 (weeks 8–48), then 420, 504, 588, … (every 84 days, weeks 60, 72, 84, …).
- **Slot of an assessment**: the planned day nearest to its study day; RANDDT is slot 0. Edge cases:
  - **Tie**: a day exactly half-way between two planned days takes the earlier slot. (With this schedule the half-way day is always ≥ 28 days from both planned days, so the unscheduled rule below applies first; the tie rule only matters if the schedule changes.)
  - **Unscheduled assessment** (more than 14 days from every planned day): takes the slot of the **last planned day before it** (floor). It therefore never moves the gap limit later than the schedule would.
  - **Two adequate assessments in the same slot**: the slot counts once, and the later date is the LAAD.

  The generator produces no unscheduled scans, but the rule is specified so the derivation (and the dirty-data demo) behaves deterministically.
- **Gap limit for an event E**: let k be the slot of LAAD(E − 1), or 0 if there is none. E is "after ≥ 2 missed assessments" if its study day > planned day of slot k + 2, plus 7 days (window). This is computed on the **protocol schedule**, so it is correct across the week-48 switch from q8w to q12w.

**PFS** (STARTDT = RANDDT). The rules apply in this order; the first that fits wins.

| Order | Situation | ADT | CNSR | EVNTDESC / CNSDTDSC (EVNTDESC names the rule; for a censored record CNSDTDSC names the date source: LAST ADEQUATE ASSESSMENT, RANDOMIZATION or FIRST RESPONSE) |
|---|---|---|---|---|
| 1 | NACTDT exists and NACTDT < min(PDDT, DTHDT) | LAAD(NACTDT), or RANDDT if none (an assessment on the day new therapy starts still counts) | 1 | "NEW ANTICANCER THERAPY BEFORE PD" |
| 2 | Event E = min(PDDT, DTHDT ≤ DCUTDT) exists and is after the gap limit | LAAD(E − 1), or RANDDT | 1 | "EVENT AFTER >= 2 MISSED ASSESSMENTS" (ASCII, as stored) |
| 3 | PDDT exists and PDDT ≤ DTHDT (or no death) | PDDT | 0 | "DISEASE PROGRESSION" |
| 4 | Death ≤ DCUTDT without prior PD | DTHDT | 0 | "DEATH" |
| 5 | ≥ 1 adequate post-baseline assessment, no event | LAAD(DCUTDT) | 1 | "LAST ADEQUATE ASSESSMENT" |
| 6 | No adequate post-baseline assessment, no event | RANDDT | 1 | "NO POST-BASELINE ASSESSMENT" |

AVAL = ADT − STARTDT + 1, so AVAL ≥ 1. SRCDOM / SRCVAR / SRCSEQ point to the RS, DD or ADSL record used.

Rule 2 applies to death with no scans too. With no adequate assessment k = 0, so the limit is day 112 + 7 = 119: a death on day ≤ 119 counts as an event; a later death with no assessment at all is censored at RANDDT.

**Worked examples for rule 2** (these become derivation unit tests):

| Case | Assessments | Slot k of LAAD | Limit (slot k + 2, + 7) | Event day | Result |
|---|---|---|---|---|---|
| A | Adequate at wk 40 (day 280); wk 48 missed; PD at wk 60 (day 420) | wk 40 | wk 60 = day 420 + 7 = 427 | 420 | **Event** (only 1 missed) |
| B | Adequate at wk 48 (day 336); wk 60 missed; PD at wk 72 (day 504) | wk 48 | wk 72 = 504 + 7 = 511 | 504 | **Event** (only 1 missed) |
| C | Adequate at wk 40; wk 48 and wk 60 missed; PD at wk 72 (day 504) | wk 40 | 427 | 504 | **Censored** at the wk 40 date (2 missed) |
| D | Adequate at wk 16 (day 112); wk 24 and wk 32 missed; death on day 230 | wk 16 | wk 32 = 224 + 7 = 231 | 230 | **Event** (death within the window of the second missed slot) |

A fixed-day gap ("126 days if ≤ week 48") would wrongly censor cases A and B.

**OS** (STARTDT = RANDDT):
- Event if DTHDT ≤ DCUTDT, with ADT = DTHDT, CNSR = 0, EVNTDESC "DEATH".
- Otherwise censored at LSTALVDT, with CNSR = 1 and CNSDTDSC "LAST KNOWN ALIVE". LSTALVDT is already capped at DCUTDT.

**DoR** (BOR ∈ {CR, PR}): STARTDT = date of the first OVR ∈ {CR, PR}. Event and censoring follow the PFS rules 1–5 above, evaluated after STARTDT. Rule 6 cannot occur here. LAAD considers only assessments on or after STARTDT, and the first-response scan is itself an adequate assessment on STARTDT. A death on the day of that scan is therefore an event (ADT = STARTDT, AVAL = 1): no assessment has been missed, so rule 2 does not apply. The fallback of rule 2 when LAAD(E − 1) finds no assessment (ADT = STARTDT, CNSDTDSC = FIRST RESPONSE) remains only for data that break the ADaM conformance rules: a death before the first response (CL-A006) or a PD on the day of the first response, that is a second overall response on that date (CL-A002); CL-A030 also reports the value.

**Median follow-up** (KPI): reverse KM on OS, i.e. censoring is the event: use CNSR itself as the event indicator (an ordinary KM uses 1 − CNSR). It is computed in the engine; there is no extra parameter.

### 5.3 SDTM → ADaM: response (RECIST 1.1)

**Time-point response.** The generator writes the investigator's OVRLRESP from the RECIST 1.1 table: target × non-target × new lesion → overall. The mapping copies it to ADRS OVR. Conformance rules re-derive it from TR/TU and flag disagreements (CL-C019 on the CRF, CL-S012 in SDTM).

| Target | Non-target | New lesion | Overall |
|---|---|---|---|
| CR | CR (absent) | N | CR |
| CR | NON-CR/NON-PD | N | PR |
| CR | NE (not all evaluated) | N | PR |
| PR | non-PD or NE | N | PR |
| SD | non-PD or NE | N | SD |
| any | any | Y | PD |
| PD | any | any | PD |
| any | PD (UNEQUIVOCAL) | any | PD |
| NE (any target NOT DONE) | non-PD | N | NE |

The engine implements RECIST 1.1 Table 1 (patients with target disease) in full. The rows above are that table, with "non-PD" meaning CR or NON-CR/NON-PD.

Target response, from SLD of target lesions:
- **CR**: all targets have a longest diameter of 0 mm.
- **PR**: PCHG ≤ −30% from baseline.
- **PD**: ≥ 20% increase from nadir **and** ≥ 5 mm absolute increase from nadir.
- **SD**: otherwise.

All target lesions are non-nodal, so the nodal short-axis rule does not apply.

**BOR (unconfirmed, primary).** Consider OVR records with ADT ≤ min(PDDT, NACTDT, DCUTDT) (an assessment on the day new therapy starts still counts; the same end is used for ANL01FL, the best % change and PFS rule 1):
1. CR if any CR;
2. else PR if any PR;
3. else SD if any SD with ADT − RANDDT + 1 ≥ 42;
4. else PD if PDDT exists within the window;
5. else NE.

If the first scan is PD and new therapy starts the same day, PFS is a PD event and BOR is PD.

An SD before day 42 followed only by PD gives PD; followed by nothing, NE.

Confirmation is not required, because this is a randomized trial with PFS as the primary endpoint (RECIST 1.1 §4.6.1).

**CBOR (confirmed, sensitivity).** A CR (PR) counts only if a later OVR of CR (CR or PR), ≥ 28 days later, follows with no PD in between. Unconfirmed CR / PR is downgraded to SD if the SD minimum is met, otherwise to PD / NE as above (RECIST 1.1 Table 3). The confirming scan must itself lie inside the BOR window. A CR followed ≥ 28 days later by a PR confirms PR. An SD between the two scans does not break the confirmation.

**ORR** = n(BOR ∈ {CR, PR}) / n(RSEVALFL = Y), with a Clopper–Pearson exact 95% CI.

**ADTR SUMDIAM.**
- AVAL = Σ TR LDIAM of all baseline targets at a scan; null if any target is NOT DONE (then ANL01FL is null: ADaM analysis flags are Y or null).
- New lesions are not added to the SLD.
- ABLFL = Y on the last non-null value on or before the **same reference date as SDTM `--LOBXFL`**: TRTSDT, or RANDDT for subjects who were never treated. The generator puts first dose 0–3 days after randomization and never schedules a scan in that gap, so the screening scan is the baseline under either date (assertion A28).
- CHG = AVAL − BASE; PCHG = 100 × CHG / BASE, rounded to 0.1 (a value exactly half-way rounds away from zero).
- **Best % change** (waterfall): one derived record per subject with `DTYPE = "MINIMUM"`. It holds the minimum PCHG over post-baseline records with ANL01FL = Y and ADT ≤ min(PDDT, NACTDT, DCUTDT).
- No post-baseline value → no derived record (no waterfall bar).

### 5.4 SDTM → ADaM: safety, baseline and other

- **TEAE flag**: TRTEMFL = "Y" if SAFFL = Y and TRTSDT ≤ ASTDT ≤ TRTEDT + 30. The generator never produces pre-treatment AEs, so the "worsening" branch is not needed. ASTDT = AESTDTC; no imputation is needed because the generator produces full AE dates.
- **ATOXGRN** = numeric(AETOXGR).
- **AE table counts.** A subject is counted once per term (and once per group) at the worst grade. The table always counts distinct subjects among the selected events. Without the treatment-related filter this equals the subjects AOCCPIFL / AOCCSIFL mark; with it, it does not, because the flags mark the worst event of any relatedness. Denominator = SAFFL by TRTA.
- **Table 1 variables**: AGE (median, range), AGEGR1, SEX, RACE, ETHNIC, REGION1, ECOGBL, RASSTAT, BRAFSTAT, PRIMSIDE, PRIMSITE, STAGEDX, SYNMETFL, LIVMETFL, METORGGR, PRADJFL, CHEMOBB, BIOLOGIC, BSLD (median, range). All are from ADSL, on the ITT population, by TRT01P. Categorical rows show n (%); continuous rows show median (min–max).
- **Subsequent-therapy class** (for SUBL2C / SUBL3C):

  | CMTRT pattern (generic names) | Class |
  |---|---|
  | FOLFIRI / FOLFOX / CAPOX ± BEVACIZUMAB | DOUBLET CHEMOTHERAPY ± ANTI-VEGF |
  | … + CETUXIMAB / PANITUMUMAB | ANTI-EGFR-CONTAINING (RAS wild-type only; not given if line 1 already contained an anti-EGFR) |
  | TRIFLURIDINE/TIPIRACIL; REGORAFENIB | ORAL LATER-LINE AGENT |
  | INVESTIGATIONAL AGENT | CLINICAL TRIAL |
  | no record after PD | NONE |

### 5.5 Consistency assertions (derivation tests and conformance checks)

Each assertion is implemented by one or more conformance rules (ids CL-<layer><nnn>; the table of which rule implements which assertion is in `src/pipeline/README.md`). A20 and A30 are properties of the code, not of one output: they are checked by the golden hash tests and the derivation tests, not by a rule.

| ID | Assertion | Expression (informal) |
|---|---|---|
| A01 | Every domain record maps to DM | ∀ domain d, ∀ r ∈ d: r.USUBJID ∈ DM.USUBJID; ∀ ADaM r: r.USUBJID ∈ ADSL |
| A02 | Unique keys | DM: USUBJID; others: (USUBJID, --SEQ); ADTTE: (USUBJID, PARAMCD); ADRS BOR: (USUBJID, PARAMCD); ADRS OVR: (USUBJID, PARAMCD, ADT); ADTR: (USUBJID, PARAMCD, ADT, DTYPE) |
| A03 | `--SEQ` contiguous | per (USUBJID, domain): sorted SEQ = 1..n |
| A04 | ISO 8601 and cut-off | every `--DTC` matches ISO 8601 (date or partial) and ≤ DCUTDT |
| A05 | CT membership | every CT-controlled variable value ∈ its codelist subset (§7) |
| A06 | Treatment dates | RANDDT ≤ TRTSDT ≤ TRTEDT ≤ DCUTDT; TRTSDT null ⇔ SAFFL = N |
| A07 | PFS ≤ OS | ADTTE PFS.AVAL ≤ OS.AVAL for every ITT subject |
| A08 | Death consistency | PFS EVNTDESC = DEATH ⇒ PFS.ADT = OS.ADT = DTHDT; DTHFL = Y ⇔ DTHDT not null ⇔ DD record exists; ADSL DTHFL / DTHDT equal DM DTHFL / DTHDTC (CL-X004). DTHDTC is compared at its own precision (a partial DTHDTC such as 2023-04 matches any DTHDT in that month) |
| A09 | PD before death | PDDT ≤ DTHDT; no TR / RS / EX record after DTHDT |
| A10 | AE timing | ASTDT ≥ TRTSDT; AENDT ≥ ASTDT; AEOUT = FATAL ⇔ AESDTH = Y ⇒ AENDT = DTHDT |
| A11 | BOR vs % change | BOR = CR ⇒ best PCHG = −100; BOR = PR ⇒ best PCHG ≤ −30; best PCHG = −100 ⇒ BOR ∈ {CR, PR} (−100 with PR happens when non-target disease persists); PCHG ≤ −30 at a scan whose OVR ≠ PD and ADT within the BOR window ⇒ BOR ∈ {CR, PR} (unconfirmed BOR). The PD scan itself may show PCHG ≤ −30 when PD comes from a new lesion. |
| A12 | Investigator = algorithm | RS OVRLRESP = RECIST(TR, TU) at every scan (CL-C019, CL-S012) |
| A13 | CNSR domain | CNSR ∈ {0, 1}; CNSR = 0 ⇒ EVNTDESC ∈ {DISEASE PROGRESSION, DEATH}; AVAL ≥ 1 |
| A14 | DoR scope | DOR record ⇔ BOR ∈ {CR, PR}; DOR.STARTDT ≥ RANDDT + 42 |
| A15 | Subsequent therapy timing | NACTDT > TRTEDT (or > RANDDT if not treated); NACTDT ≥ PDDT except for the "new therapy before PD" subjects (drawn with probability 6% per patient, `study-design.md` §5.2; 3.6% of ITT in the published dataset and 4.9% on average over seeds 1–200; above 10% of ITT the conformance rules CL-C023 / CL-A014 report a WARNING, and the test suite fails) |
| A16 | Populations | SAFFL = Y ⇒ ITTFL = Y; ITTFL = Y ⇔ RANDFL = Y; RSEVALFL = Y ⇒ ITTFL = Y |
| A17 | Strata | STRAT1R–STRAT3R agree with RASSTAT / PRIMSIDE / ECOGBL for ≥ 97% of ITT (each subject is mis-stratified with probability 2%; when the agreement falls below 97% the conformance rules CL-C012 / CL-S014 / CL-A016 report a WARNING, and such a dataset is not accepted as the published one) |
| A18 | Biomarker exclusivity | BRAFSTAT = MUTANT ⇒ RASSTAT = WILD-TYPE; ITT ⇒ MSISTAT = MSS |
| A19 | Screen failures | RANDFL ≠ Y ⇒ DM.ARMNRS = SCREEN FAILURE and no EX / TR / RS (except screening) / AE records; in ADSL, ARM and TRT01P are null and ARMNRS = SCREEN FAILURE (CL-A018, CL-A029) |
| A20 | Determinism | the same seed gives byte-identical CDASH, SDTM and ADaM (hash check) |
| A21 | Treatment before death | TRTEDT ≤ DTHDT |
| A22 | Dosing before end of treatment | every EXSTDTC ≤ DSSTDTC of the STUDY TREATMENT disposition record, when it exists |
| A23 | AE death cause | DTHCAUS = ADVERSE EVENT ⇔ ≥ 1 AE with AEOUT = FATAL |
| A24 | Death in DS | DS DSDECOD = DEATH (STUDY PARTICIPATION) ⇔ DTHFL = Y |
| A25 | Alive date | LSTALVDT ≤ DTHDT when dead; LSTALVDT ≤ DCUTDT |
| A26 | AE discontinuation | DCTREAS = ADVERSE EVENT ⇒ ≥ 1 AE with AEACN = DRUG WITHDRAWN |
| A27 | After birth | every full `--DTC` ≥ BRTHDTC (compared at the precision of BRTHDTC) |
| A28 | Single baseline | the ADTR ABLFL record and the TR TRLOBXFL records come from the same scan |
| A29 | Alive-date support | LSTALVDT has ≥ 1 supporting record on that date from the list in §5.0 (never SS = UNKNOWN alone) |
| A30 | Gap rule | PFS rule 2 reproduces worked examples A–D in §5.2 |
| A31 | First subsequent line | NACTDT = SUBL2SDT. This holds by construction: study treatment is line 1, so the earliest subsequent therapy is always LINE 2, including for the "new therapy before PD" subjects |
| A32 | Biologic rule | BIOLCAT = ANTI-EGFR ⇔ RASSTAT = WILD-TYPE and BRAFSTAT = WILD-TYPE and PRIMSIDE = LEFT (source data, not the IRT entry); EX biologic records match BIOLOGIC |
| A33 | Panel agrees with the local test | F07 KRAS / NRAS / BRAF DETECTED ⇔ exactly one F20 protein change for that gene; BRAF = p.V600E; KRAS / NRAS at codon 12, 13, 61 or 146; for the other sequenced genes, DETECTED ⇔ exactly one protein change |
| A34 | Protein change well formed | every F20 protein change matches p.<residue><codon><residue, * or fs>; the codon is within the protein and the reference residue is the one in `spec/sdtm.json` (`panel`) |
| A35 | ERBB2 exclusivity | ERBB2 amplified ⇒ KRAS, NRAS and BRAF NOT DETECTED |
| A36 | Panel and ORV-BM1 complete | randomized ⇔ one detection record per panel-tested gene (5 short-variation genes and the ERBB2 copy number) and one ORV-BM1 record, in F20 / F21 and in GF / LB; ORV-BM1 > 0 in U/mL, or no result with LBSTAT = NOT DONE; the F07 records keep GFSEQ before the panel records |
| A37 | ADGF structure | one ADGF record per ITT subject per panel gene, none outside ITT; KRAS or NRAS AVALC ≠ NONE ⇔ RASSTAT = MUTANT; BRAF AVALC ≠ NONE ⇔ BRAFSTAT = MUTANT |
| A38 | ORV-BM1 in ADSL | ORVBM1BL = LB LBSTRESN of ORVBM1; null when LBSTAT = NOT DONE or there is no LB record |

---

## 6. Medical dictionaries: licensing findings

| Dictionary | Verdict for a public repository and site | Evidence (official sources) |
|---|---|---|
| **MedDRA** | **NOT ALLOWED** | MedDRA subscription terms §2: "Subscriber shall not grant any sublicense, publish, or otherwise distribute MedDRA Terminology to a third party." The MSSO *Statement on MedDRA Data Sharing* (2026) adds that using MedDRA content in "open-source platforms, publicly accessible datasets, or any environment where MedDRA content could be exposed to unlicensed MedDRA users" is a licence violation. The free non-profit tier is subject to the same terms. A "< 1,000 terms" allowance applies to examples in *publications by subscribers*; it does not cover a public dataset with codes and hierarchy. |
| **WHODrug Global** | **NOT ALLOWED** (inferred) | The licence text is not public. The UMC states that an organisation may not provide WHODrug data "or parts thereof" to another party before a valid licence is confirmed. |
| **CTCAE v5.0** | **CONDITIONAL** | NCI products are free of copyright unless indicated, and a 2010 NCI governance document states that CTCAE "is in the public domain". However, every CTCAE term *is* a MedDRA LLT, the file carries MedDRA codes, and its groups are MedDRA SOCs. No statement was found from NCI or the MSSO allowing CTCAE terms to be published without a MedDRA licence. |
| **AJCC staging** | **ALLOWED (low risk)** | The CT entries for AJCC carry the AJCC copyright notice ("No part of the AJCC V7 may be reproduced…"; the AJCC V8 category entry is treated the same way). CancerLens uses only the stage-group **labels** (STAGE I … STAGE IVC) as factual category values. It does not reproduce staging rules, TNM definitions or tables. |
| **CDISC CT** | **ALLOWED** | NCI: "You can use CDISC Terminology for free, without licensing restrictions"; NCI Thesaurus is CC BY 4.0. MedDRA-referencing parts are excluded from this. |

### 6.1 Decision (alternatives in order of safety)

1. **Chosen: self-made demo hierarchy, clearly labelled.** 12 plain-language organ-system groups and 38 event terms, written for lay readers in three languages, with own codes (`ORV-AE-001`…). The hierarchy is **not derived from MedDRA**: no MedDRA codes, no MedDRA hierarchy, and no MedDRA file was used. A few everyday words (e.g. "Nausea", "Anaemia") inevitably coincide with ordinary medical vocabulary. The group names are deliberately worded differently from MedDRA SOC names, e.g. "Digestive system" or "Blood counts".
2. Not chosen: CTCAE term names with MedDRA codes removed. This is legally unresolved (see the table above).
3. Rejected: MedDRA SOC / PT names with codes.

**CTCAE usage.** Only the general 1–5 grade scale is used, and it is cited as "NCI CTCAE v5.0":

| Grade | Meaning |
|---|---|
| 1 | Mild |
| 2 | Moderate |
| 3 | Severe |
| 4 | Life-threatening |
| 5 | Death related to AE |

Term-specific grading criteria are not reproduced.

**UI wording** (all three languages): "AE summary by organ-system group and event term (CancerLens demo dictionary — not MedDRA)". The planned "AE summary (SOC / PT)" is therefore implemented as "AE summary (demo group / demo term)". The table *shape* (hierarchy, expand / collapse, any grade vs grade ≥ 3) is unchanged.

### 6.2 Demo AE dictionary

Rates are for the **control arm**; the KVR-3318 arm multiplies them by the RR column. Weighted rates use the 70 / 30 FOLFOX / FOLFIRI and 57 / 43 bevacizumab / anti-EGFR mixes. This table and the simulation script use the same values.

| Code | Group (EN / 中 / 日) | Term (EN) | 中文 | 日本語 | Any-grade rate, control | Weighted | Grade ≥ 3 share | KVR RR |
|---|---|---|---|---|---|---|---|---|
| ORV-AE-001 | Digestive system / 消化系统 / 消化器 | Diarrhoea | 腹泻 | 下痢 | 35% | 35.0% | 40% | 1.5 |
| ORV-AE-002 | Digestive system / 消化系统 / 消化器 | Nausea | 恶心 | 悪心 | 40% | 40.0% | 12% | 1.2 |
| ORV-AE-003 | Digestive system / 消化系统 / 消化器 | Vomiting | 呕吐 | 嘔吐 | 20% | 20.0% | 12% | 1 |
| ORV-AE-004 | Digestive system / 消化系统 / 消化器 | Constipation | 便秘 | 便秘 | 20% | 20.0% | 5% | 1 |
| ORV-AE-005 | Digestive system / 消化系统 / 消化器 | Mouth sores | 口腔溃疡 | 口内炎 | 15% | 15.0% | 10% | 1 |
| ORV-AE-006 | Digestive system / 消化系统 / 消化器 | Abdominal pain | 腹痛 | 腹痛 | 12% | 12.0% | 10% | 1 |
| ORV-AE-007 | Blood counts / 血细胞计数 / 血球数 | Low neutrophil count | 中性粒细胞减少 | 好中球減少 | 65% | 65.0% | 70% | 1.2 |
| ORV-AE-008 | Blood counts / 血细胞计数 / 血球数 | Low neutrophil count with fever | 发热性中性粒细胞减少 | 発熱性好中球減少 | 3% | 3.0% | 100% | 1 |
| ORV-AE-009 | Blood counts / 血细胞计数 / 血球数 | Low platelet count | 血小板减少 | 血小板減少 | 12% | 12.0% | 15% | 1.5 |
| ORV-AE-010 | Blood counts / 血细胞计数 / 血球数 | Anaemia | 贫血 | 貧血 | 18% | 18.0% | 10% | 1 |
| ORV-AE-011 | Whole body / 全身 / 全身 | Tiredness | 乏力 | 疲労 | 45% | 45.0% | 18% | 1.2 |
| ORV-AE-012 | Whole body / 全身 / 全身 | Fever | 发热 | 発熱 | 3% | 3.0% | 5% | 1 |
| ORV-AE-013 | Whole body / 全身 / 全身 | Swelling of the legs or arms | 四肢水肿 | 手足のむくみ | 2.5% | 2.5% | 5% | 1 |
| ORV-AE-014 | Nerves / 神经 / 神経 | Tingling or numbness in hands and feet | 手足麻木或刺痛 | 手足のしびれ | 50% FOLFOX / 4% FOLFIRI | 36.2% | 35% | 1 |
| ORV-AE-015 | Nerves / 神经 / 神経 | Change in taste | 味觉改变 | 味覚の変化 | 3% | 3.0% | 0% | 1 |
| ORV-AE-016 | Nerves / 神经 / 神経 | Headache | 头痛 | 頭痛 | 3% | 3.0% | 5% | 1 |
| ORV-AE-017 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Skin rash (other) | 皮疹（其他） | 発疹（その他） | 2.5% | 2.5% | 10% | 1 |
| ORV-AE-018 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Hair loss | 脱发 | 脱毛 | 4% FOLFOX / 20% FOLFIRI | 8.8% | 0% | 1 |
| ORV-AE-019 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Hand–foot skin reaction | 手足皮肤反应 | 手足皮膚反応 | 2.5% | 2.5% | 10% | 1 |
| ORV-AE-020 | Appetite and metabolism / 食欲与代谢 / 食欲・代謝 | Decreased appetite | 食欲下降 | 食欲減退 | 22% | 22.0% | 8% | 1.3 |
| ORV-AE-021 | Appetite and metabolism / 食欲与代谢 / 食欲・代謝 | Weight loss | 体重下降 | 体重減少 | 3% | 3.0% | 5% | 1 |
| ORV-AE-022 | Appetite and metabolism / 食欲与代谢 / 食欲・代謝 | Low blood potassium | 低钾血症 | 低カリウム血症 | 3% | 3.0% | 30% | 1 |
| ORV-AE-023 | Infections / 感染 / 感染 | Infection | 感染 | 感染 | 3% | 3.0% | 30% | 1 |
| ORV-AE-024 | Infections / 感染 / 感染 | Urinary infection | 尿路感染 | 尿路感染 | 2% | 2.0% | 20% | 1 |
| ORV-AE-025 | Liver tests / 肝功能检查 / 肝機能検査 | Raised liver enzyme (ALT) | 丙氨酸转氨酶升高 | ALT 上昇 | 3% | 3.0% | 15% | 2 |
| ORV-AE-026 | Heart and blood vessels / 心脏与血管 / 心臓・血管 | High blood pressure | 高血压 | 高血圧 | 20% bevacizumab / 3% anti-EGFR | 12.7% | 30% | 1 |
| ORV-AE-027 | Heart and blood vessels / 心脏与血管 / 心臓・血管 | Blood clot in a vein | 静脉血栓 | 静脈血栓 | 5% bevacizumab / 3% anti-EGFR | 4.1% | 40% | 1 |
| ORV-AE-028 | Breathing / 呼吸 / 呼吸 | Shortness of breath | 呼吸困难 | 息切れ | 3% | 3.0% | 10% | 1 |
| ORV-AE-029 | Breathing / 呼吸 / 呼吸 | Nosebleed | 鼻出血 | 鼻出血 | 20% bevacizumab / 3% anti-EGFR | 12.7% | 0% | 1 |
| ORV-AE-030 | Breathing / 呼吸 / 呼吸 | Cough | 咳嗽 | 咳 | 3% | 3.0% | 0% | 1 |
| ORV-AE-031 | Muscles and joints / 肌肉与关节 / 筋肉・関節 | Back pain | 背痛 | 背部痛 | 3% | 3.0% | 5% | 1 |
| ORV-AE-032 | Muscles and joints / 肌肉与关节 / 筋肉・関節 | Joint pain | 关节痛 | 関節痛 | 2.5% | 2.5% | 5% | 1 |
| ORV-AE-033 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Acne-like rash | 痤疮样皮疹 | ざ瘡様皮疹 | 1% bevacizumab / 75% anti-EGFR | 32.8% | 15% | 1 |
| ORV-AE-034 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Inflamed skin around the nails | 甲沟炎 | 爪囲炎 | 0.5% bevacizumab / 20% anti-EGFR | 8.9% | 5% | 1 |
| ORV-AE-035 | Appetite and metabolism / 食欲与代谢 / 食欲・代謝 | Low blood magnesium | 低镁血症 | 低マグネシウム血症 | 2% bevacizumab / 25% anti-EGFR | 11.9% | 5% | 1 |
| ORV-AE-036 | Skin and hair / 皮肤和毛发 / 皮膚・毛髪 | Dry, itchy skin | 皮肤干燥瘙痒 | 皮膚乾燥・そう痒 | 3% bevacizumab / 20% anti-EGFR | 10.3% | 0% | 1 |
| ORV-AE-037 | Kidney and urine / 肾脏与泌尿 / 腎臓・尿 | Protein in urine | 蛋白尿 | 蛋白尿 | 15% bevacizumab / 1% anti-EGFR | 9.0% | 10% | 1 |
| ORV-AE-038 | Whole body / 全身 / 全身 | Infusion reaction | 输液反应 | インフュージョンリアクション | 2% bevacizumab / 5% anti-EGFR | 3.3% | 10% | 3 |

Two mechanisms add AE records on top of these rates. A treatment discontinuation caused by an AE adds one AE with action DRUG WITHDRAWN, drawn from all terms with weight rate × RR × max(grade ≥ 3 share, 0.05). When the subject dies of that AE, the added record is instead a fatal grade 5 AE drawn from five terms (ORV-AE-001, -008, -023, -027, -028). Observed any-grade rates are therefore slightly above the table. In the control arm (means over seeds 1–200) the largest differences are about 1.3 points for low neutrophil count (ORV-AE-007), about 0.9 for diarrhoea and about 0.3–0.5 for the four rare terms among those five; for the other terms the difference is mostly within sampling noise (about ± 0.3 points).

How the table meets the safety targets in `study-design.md` §6 (control arm, weighted true rates):

- **Terms > 20%:** 7, plus 2 at exactly 20% (vomiting, constipation).
- **Terms < 5%:** 18 of 38 (47%). The biologic-specific terms are common within their own subgroup, so their weighted rates are mostly ≥ 5%. That is why T16 requires ≥ 40%. Rare terms are set at 2–3% so that sampling noise at n ≈ 225 rarely pushes them over 5%. Simulated T16 pass rate: 97% (4,000 replicates).
- **Grade 3–4 anchors** (labels [S5] in `study-design.md`):

  | Event | Calculation | Grade 3–4 | Label magnitude |
  |---|---|---|---|
  | Neutrophils | 65% × 70% | ≈ 46% | 40–55% |
  | Diarrhoea | 35% × 40% | ≈ 14% | 12–15% |
  | Neuropathy on FOLFOX | 50% × 35% | ≈ 18% | ≈ 19% |
  | Acne-like rash on anti-EGFR | 75% × 15% | ≈ 11% | 10–15% |
  | High blood pressure on bevacizumab | 20% × 30% | ≈ 6% | 5–18% |

- **Any grade ≥ 3 TEAE:** simulated median 74% in the control arm and 81% on KVR-3318. T17 pass rate: 96% (4,000 replicates).

Base rates and grade shares are design choices. The three-language names above are the source for the i18n keys `values.ADAE_AEDECOD.<term>` and `values.ADAE_AEBODSYS.<group>` (keyed by the English name).

### 6.3 Gene symbols, variant names and protein sequences

The genomic panel (F20) uses public naming systems only; none of them is a licensed dictionary.

| Source | Used for | Licence |
|---|---|---|
| HGNC gene symbols (genenames.org) | the nine gene symbols of F20 | "all data is released under the Creative Commons Public Domain (CC0) License" (genenames.org/about/license) |
| HGVS nomenclature (hgvs-nomenclature.org) | the form of a protein change (`p.` + residue + codon + new residue, `*`, `fs`), in this demo's one-letter short form (F20) | the text describing the nomenclature is released under CC0 1.0 Universal |
| UniProtKB (UniProt Consortium) | checking the protein length and the reference residue of every candidate change, against the canonical sequences of P01116 (KRAS), P01111 (NRAS), P15056 (BRAF), P25054 (APC), P04637 (TP53), P42336 (PIK3CA), Q13485 (SMAD4), Q969H0 (FBXW7) and P04626 (ERBB2) | Creative Commons Attribution 4.0 International (CC BY 4.0) (rest.uniprot.org/help/license). Attribution: UniProt Consortium, UniProt: the Universal Protein Knowledgebase, uniprot.org |

The candidate changes were written by hand from textbook-level knowledge of colorectal cancer genes; none was exported from a variant database, and no frequency comes from a study, registry or database. Variant databases with usage restrictions are not used.

---

## 7. Controlled-terminology subset used

| Codelist | C-code | Values used |
|---|---|---|
| No Yes Response | C66742 | N, Y |
| Sex | C66731 | F, M |
| Race | C74457 (CT 2025-09-26; retired in CT 2026-03-27) | ASIAN, BLACK OR AFRICAN AMERICAN, WHITE, OTHER, NOT REPORTED. Still bound by the SDTMIG v3.4 DM table; conformance reports this codelist at information level (CL-S027), not as an error; a value outside the frozen list is an error (CL-S006). |
| Ethnic Group | C66790 (CT 2025-09-26; retired in CT 2026-03-27) | HISPANIC OR LATINO, NOT HISPANIC OR LATINO, NOT REPORTED. Still bound by the SDTMIG v3.4 DM table; conformance reports this codelist at information level (CL-S027), not as an error; a value outside the frozen list is an error (CL-S006). |
| Age Unit | C66781 | YEARS |
| Arm Null Reason | C142179 | SCREEN FAILURE; ASSIGNED, NOT TREATED |
| Category of Disposition Event | C74558 | DISPOSITION EVENT, PROTOCOL MILESTONE |
| Subcategory for Disposition Event | C170443 | STUDY PARTICIPATION, STUDY TREATMENT |
| Protocol Milestone | C114118 | INFORMED CONSENT OBTAINED, RANDOMIZED |
| Completion / Reason for Non-Completion | C66727 | ADVERSE EVENT, DEATH, LOST TO FOLLOW-UP, PHYSICIAN DECISION, PROGRESSIVE DISEASE, SCREEN FAILURE, WITHDRAWAL BY SUBJECT |
| Category of Inclusion / Exclusion | C66797 | INCLUSION, EXCLUSION |
| Epoch | C99079 | SCREENING, TREATMENT, FOLLOW-UP |
| Medical History Event Date Type | C124301 | INITIAL DIAGNOSIS, DIAGNOSIS |
| Anatomical Location | C74456 | CECUM; COLON, ASCENDING; COLON, HEPATIC FLEXURE; COLON, TRANSVERSE; COLON, SPLENIC FLEXURE; COLON, DESCENDING; COLON, SIGMOID; RECTOSIGMOID JUNCTION; RECTUM; LIVER; LUNG; PERITONEUM; LYMPH NODE; BONE; ADRENAL GLAND |
| Category of Clinical Classification | C118971 | ECOG, AJCC V8 |
| ECOG1 TC / TN | C101815 / C101816 | ECOG101 / ECOG1-Performance Status |
| ECOG101 ORRES / STRESC | C179943 / C179944 | the 5 descriptors / 0–4 |
| (AJCC V8 stage test) | — | Sponsor-defined AJCC8STG / "AJCC V8 Anatomic Stage Group" (see F05) |
| Category of Oncology Response Assessment | C124298 | RECIST 1.1 |
| Oncology Response Assessment Test Code / Name | C96782 / C96781 | TRGRESP, NTRGRESP, NEWLIND, OVRLRESP |
| Oncology Response Assessment Result | C96785 | CR, PR, SD, PD, NE, NON-CR/NON-PD |
| Tumor or Lesion Identification Test Code / Name | C96784 / C96783 | TUMIDENT / Tumor Identification |
| Tumor or Lesion Identification Test Results | C123650 | TARGET, NON-TARGET, NEW |
| Tumor or Lesion Properties Test Code / Name | C96779 / C96778 | LDIAM, TUMSTATE |
| Tumor or Lesion Properties Test Result | C124309 | PRESENT, ABSENT, UNEQUIVOCAL |
| Method | C85492 | CT SCAN, MRI, TARGETED GENOME SEQUENCING, ELISA |
| Evaluator | C78735 | INVESTIGATOR |
| Genomic Findings Test Code / Name | C181178 / C181179 | SNV, SHRTVAR, CPNUMAMP, MICRISTB / Single Nucleotide Variation, Short Variation, Copy Number Amplification, Microsatellite Instability |
| Genomic Findings Test Detail | C181180 | DETECTION, PREDICTED AMINO ACID CHANGE, MICROSATELLITE INSTABILITY OVERALL STATUS |
| Genetic Sample Type | C111114 | DNA |
| Unit | C71620 | mm, mg/kg, mg/m2, %, U/mL |
| Specimen Type | C78734 | SERUM |
| Laboratory Test Code / Name | C65047 / C67154 (extensible) | sponsor values ORVBM1 / ORV-BM1 Serum Level (F21) |
| Pharmaceutical Dosage Form | C66726 | INJECTION, SOLUTION |
| Route of Administration | C66729 | INTRAVENOUS |
| Action Taken with Study Treatment | C66767 | DOSE NOT CHANGED, DOSE REDUCED, DRUG INTERRUPTED, DRUG WITHDRAWN, NOT APPLICABLE |
| Outcome of Event | C66768 | RECOVERED/RESOLVED, RECOVERING/RESOLVING, NOT RECOVERED/NOT RESOLVED, RECOVERED/RESOLVED WITH SEQUELAE, FATAL |
| Relation to Reference Period | C66728 | ONGOING |
| Subject Status Test Code / Response | C124305 / C124304 | SURVSTAT / ALIVE, DEAD, UNKNOWN |
| Death Details Test Code | C116108 | PRCDTH |
| Not Done | C66789 | NOT DONE |
| Subject Status Test Name | C124306 | Survival Status |
| Death Details Test Name | C116107 | Primary Cause of Death |
| SDTM Domain Abbreviation | C66734 | DM, RS, TR, TU (SUPPDM / RELREC RDOMAIN) |
| Relationship Type | C78737 | ONE, MANY |
| ADaM Subject Trial Status | C124296 | COMPLETED, DISCONTINUED, ONGOING. COMPLETED is in the codelist but is not derived: EOTSTT / EOSSTT take DISCONTINUED or ONGOING only (§5.0) |
| ADaM Derivation Type | C81224 | MINIMUM |

All values were checked against the NCI EVS SDTM / ADaM terminology files dated 2026-09-25. These include C114118 RANDOMIZED (C114209) and INFORMED CONSENT OBTAINED (C16735), which some partial CT extracts omit; both C-codes were re-confirmed against the EVS file when the machine-readable SDTM mapping specification was built. Exception: Race C74457 and Ethnic Group C66790 are not in the 2026-09-25 package; they are cited from CT 2025-09-26 (see those two rows).

---

## 8. Glossary (zh-Hans / ja / en)

The UI dictionary keys are `term.<key>`. One-line hover definitions are written later, in all three languages, when the UI strings are built.

**Patient and subject.** Text written for readers (page titles, captions, explanations) says *patients* / 患者 / 患者, and counts people with 例 in Japanese and Chinese (467 例). The data layer (datasets, variable names, specifications, the Inspector) keeps *subject* / 受试者 / 被験者. The first module of the site is called Overview / 概览 / 概要.

| Key | 中文（简体） | 日本語 | English |
|---|---|---|---|
| synthetic | 合成数据 | 合成データ | Synthetic data |
| study | 研究 / 临床试验 | 試験 / 臨床試験 | Study / clinical trial |
| rct | 随机对照试验 | ランダム化比較試験 | Randomized controlled trial |
| phase3 | III 期 | 第 III 相 | Phase III |
| randomization | 随机化 | ランダム化（無作為化） | Randomization |
| stratification | 分层因素 | 層別因子 | Stratification factor |
| arm | 治疗组 | 治療群 | Treatment arm |
| control | 对照组 | 対照群 | Control arm |
| soc | 标准治疗 | 標準治療 | Standard of care |
| investigational | 研究药物 | 治験薬 | Investigational drug |
| backbone | 基础化疗方案 | 併用化学療法（バックボーン） | Backbone chemotherapy |
| first_line | 一线治疗 | 一次治療 | First-line therapy |
| line | 治疗线 | 治療ライン | Line of therapy |
| subsequent | 后续治疗 | 後治療 | Subsequent therapy |
| subject | 受试者 | 被験者 | Subject |
| patient | 患者 | 患者 | Patient |
| visit | 访视 | 来院（ビジット） | Visit |
| baseline | 基线 | ベースライン | Baseline |
| data_cutoff | 数据截止日 | データカットオフ日 | Data cut-off date |
| itt | 意向性治疗人群（ITT） | ITT 集団 | Intention-to-treat (ITT) population |
| safety_pop | 安全性分析人群 | 安全性解析対象集団 | Safety population |
| screen_failure | 筛选失败 | スクリーニング脱落 | Screen failure |
| consort | CONSORT 流程图 | CONSORT フロー図 | CONSORT flow diagram |
| table1 | 基线特征表 | 患者背景表 | Baseline characteristics (Table 1) |
| primary_ep | 主要终点 | 主要評価項目 | Primary endpoint |
| secondary_ep | 次要终点 | 副次評価項目 | Secondary endpoint |
| os | 总生存期（OS） | 全生存期間（OS） | Overall survival (OS) |
| pfs | 无进展生存期（PFS） | 無増悪生存期間（PFS） | Progression-free survival (PFS) |
| orr | 客观缓解率（ORR） | 奏効率（ORR） | Objective response rate (ORR) |
| dor | 缓解持续时间（DoR） | 奏効期間（DoR） | Duration of response (DoR) |
| bor | 最佳总体疗效（BOR） | 最良総合効果（BOR） | Best overall response (BOR) |
| cr | 完全缓解（CR） | 完全奏効（CR） | Complete response (CR) |
| pr | 部分缓解（PR） | 部分奏効（PR） | Partial response (PR) |
| sd | 疾病稳定（SD） | 安定（SD） | Stable disease (SD) |
| pd | 疾病进展（PD） | 進行（PD） | Progressive disease (PD) |
| ne | 无法评估（NE） | 評価不能（NE） | Not evaluable (NE) |
| recist | RECIST 1.1 实体瘤疗效评价标准 | RECIST 1.1（固形がんの治療効果判定基準） | RECIST 1.1 |
| target_lesion | 靶病灶 | 標的病変 | Target lesion |
| nontarget_lesion | 非靶病灶 | 非標的病変 | Non-target lesion |
| new_lesion | 新病灶 | 新病変 | New lesion |
| sld | 靶病灶直径总和 | 標的病変の径和 | Sum of diameters (SLD) |
| pchg | 较基线变化百分比 | ベースラインからの変化率 | Percent change from baseline |
| nadir | 最低值（谷值） | 最小値（ナディア） | Nadir |
| km | Kaplan–Meier 生存曲线 | カプラン・マイヤー曲線 | Kaplan–Meier curve |
| at_risk | 风险人数 | リスク集合の人数（at risk 数） | Number at risk |
| censor | 删失 | 打ち切り | Censored |
| median | 中位数 | 中央値 | Median |
| median_fu | 中位随访时间 | 追跡期間中央値 | Median follow-up |
| not_reached | 未达到 | 未到達 | Not reached |
| hr | 风险比（HR） | ハザード比（HR） | Hazard ratio (HR) |
| ci | 95% 置信区间 | 95% 信頼区間 | 95% confidence interval |
| p_value | P 值 | p 値 | p-value |
| logrank | log-rank 检验 | ログランク検定 | Log-rank test |
| cox | Cox 比例风险模型 | Cox 比例ハザードモデル | Cox proportional hazards model |
| subgroup | 亚组 | サブグループ | Subgroup |
| forest | 森林图 | フォレストプロット | Forest plot |
| waterfall | 瀑布图 | ウォーターフォールプロット | Waterfall plot |
| spider | 蜘蛛图 | スパイダープロット | Spider plot |
| swimmer | 泳道图 | スイマープロット | Swimmer plot |
| sankey | 桑基图 | サンキー図 | Sankey diagram |
| butterfly | 蝶形图 | バタフライプロット | Butterfly plot |
| oncoprint | OncoPrint（基因改变矩阵图） | OncoPrint（遺伝子変化のマトリックス図） | OncoPrint |
| lollipop | 棒棒糖图 | ロリポップ図 | Lollipop plot |
| competing_risk | 竞争风险 | 競合リスク | Competing risk |
| cif | 累积发生率（CIF） | 累積発生率（CIF） | Cumulative incidence (CIF) |
| cut_point | 切点 | カットポイント | Cut-point |
| data_maturity | 数据成熟度（回放） | データの成熟（リプレイ） | Data maturity (replay) |
| ae | 不良事件（AE） | 有害事象（AE） | Adverse event (AE) |
| teae | 治疗期间出现的不良事件（TEAE） | 治療下で発現した有害事象（TEAE） | Treatment-emergent adverse event (TEAE) |
| sae | 严重不良事件（SAE） | 重篤な有害事象（SAE） | Serious adverse event (SAE) |
| grade | 严重程度分级（CTCAE） | グレード（CTCAE） | Grade (CTCAE) |
| ae_group | 器官系统分组（演示用，非 MedDRA） | 器官系グループ（デモ用・MedDRA ではない） | Organ-system group (demo, not MedDRA) |
| ae_term | 事件术语（演示用） | 事象名（デモ用） | Event term (demo) |
| risk_diff | 风险差 | リスク差 | Risk difference |
| ecog | ECOG 体能状态 | ECOG パフォーマンスステータス（PS） | ECOG performance status |
| primary_site | 原发部位 | 原発部位 | Primary tumour site |
| right_side | 右半结肠 | 右側結腸 | Right-sided |
| left_side | 左半结直肠 | 左側結腸・直腸 | Left-sided |
| synchronous | 同时性转移 | 同時性転移 | Synchronous metastases |
| metachronous | 异时性转移 | 異時性転移 | Metachronous metastases |
| liver_mets | 肝转移 | 肝転移 | Liver metastases |
| stage | 初诊分期 | 初診時病期 | Stage at initial diagnosis |
| ras | RAS 突变 | RAS 遺伝子変異 | RAS mutation |
| wild_type | 野生型 | 野生型 | Wild-type |
| braf | BRAF V600E 突变 | BRAF V600E 変異 | BRAF V600E mutation |
| msi | 微卫星高度不稳定 / 错配修复缺陷 | 高頻度マイクロサテライト不安定性 / ミスマッチ修復機能欠損 | MSI-high / dMMR |
| missense | 错义 | ミスセンス | Missense |
| truncating | 截短 | トランケーティング | Truncating (stop or frameshift) |
| amplification | 扩增 | 増幅 | Amplification |
| codon | 密码子 | コドン | Codon |
| protein_change | 蛋白质改变（p. 简写） | タンパク質の変化（p. 表記） | Protein change (p. notation) |
| adjuvant | 辅助化疗 | 術後補助化学療法 | Adjuvant chemotherapy |
| discontinuation | 停止治疗原因 | 投与中止理由 | Reason for discontinuation |
| ltfu | 失访 | 追跡不能 | Lost to follow-up |
| withdrawal | 受试者撤出 | 被験者による中止 | Withdrawal by subject |
| group | 组 | グループ | Group (saved filter) |
| cohort | 队列 | コホート | Cohort (patient group defined by study design; not used for saved filters) |
| cdash | CDASH（数据采集） | CDASH（データ収集） | CDASH (collection) |
| sdtm | SDTM（数据制表） | SDTM（データ集積） | SDTM (tabulation) |
| adam | ADaM（分析数据集） | ADaM（解析データセット） | ADaM (analysis) |
| conformance | 合规检查 | 適合性チェック | Conformance check |

`group` and `cohort` must not be mixed: a saved search condition is a **group** / グループ / 组, never a cohort.

---

## 9. Open questions

**Decided and closed:**
- AE table by demo dictionary (§6).
- AJCC 8th edition with sponsor test code (F05).
- Chemotherapy doublet at regimen level (F12).
- No nodal target lesions (a simplification; see `study-design.md` §5.3).
- Single data cut-off.
- ADaM subgroup variables joined from ADSL at runtime (§5.0).
- ORR targets as a design choice.

**Still open:**
1. **CDASH version.** CDASHIG v2.1 is the latest publicly verifiable version. If a CDISC account becomes available, re-check the forms against v2.3. GF and SS have no CDASH form in v2.1, so F07, F18 and F20 are sponsor forms. F21 (LB) is written in CDASH style but was not compared with the CDASHIG v2.1 laboratory form; its field names are marked S.
2. **ADaM verification.** ADaMIG v1.3, OCCDS v1.1 and ADTTE v1.0 were verified only through public secondary sources (✓2). `DCUTDT`, `ATOXGRN`, `AOCCPIFL` / `AOCCSIFL` and the ADSL handling of screen failures remain sponsor choices, marked S. No public source states the ADaMIG Core (Req / Cond / Perm) of a variable; the Core values in `spec/adam-meta.json` are unverified readings. Labels not found verbatim in public sources: RANDFL, STRAT1R–STRAT3R, EOTSTT, DCTREAS, DCSREAS. NADIR and PCHGNAD are sponsor variables whose labels follow pharmaverseadam adtr_onco (NADIR; Percent Change from NADIR).
3. **AJCC stage result values.** The STAGE I … STAGE IVC strings and the AJCC8STG test code are sponsor values. Replace them if CDISC publishes 8th-edition codelists.
