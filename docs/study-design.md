# ORVANTA-301 — Study Design (fictional)

> **Everything in this document is fictional.** ORVANTA-301 is not a real trial, and KVR-3318 is not a real drug.
> They exist only to give CancerLens a realistic, fully **synthetic** dataset. No real patients, sites,
> investigators or sponsors are involved. All data come from a fixed-seed generator and can be reproduced exactly.
>
> The design uses only general, textbook-level elements of a phase III oncology trial. It is not modelled
> on any single published trial. Every number below is either (a) taken from the public sources listed in
> [§9](#9-sources) as an order of magnitude, or (b) marked **design choice**: a value we picked because a
> real trial must pick one, with no external anchor implied.
>
> The treatment backbone, doublet chemotherapy plus a biologic chosen by RAS status and tumour side, is the generic
> first-line standard-of-care pattern found in clinical guidelines. Adding a fictional agent on top of it is a generic
> phase III design. Eligibility, stratification, schedule, endpoints and sample size were derived independently, not
> taken from any published trial of a new agent combined with chemotherapy and a biologic.

Companion document: [`data-spec.md`](data-spec.md) covers the CDASH → SDTM → ADaM specification, the mapping and derivation rules, dictionary licensing and the three-language glossary.

---

## 1. Synopsis

| Item | Value |
|---|---|
| Study code | **ORVANTA-301** (`STUDYID = "ORVANTA-301"`) |
| Title | A randomized, open-label, phase III study of KVR-3318 plus doublet chemotherapy and a biologic versus doublet chemotherapy and a biologic alone, as first-line treatment for metastatic colorectal cancer |
| Investigational product | **KVR-3318**: fictional IV agent, 2-weekly on day 1 of each 14-day cycle. No mechanism is claimed. |
| Comparator / backbone | **Doublet chemotherapy + biologic**, both fixed before randomization, 14-day cycles. Chemotherapy: investigator's choice of **FOLFOX** or **FOLFIRI**. Biologic, chosen by a fixed clinical rule: RAS wild-type **and** BRAF wild-type **and** left-sided primary → anti-EGFR antibody (**cetuximab** or **panitumumab**, investigator's choice); all other patients, including BRAF V600E-mutant tumours, → **bevacizumab** |
| Arms (ARMCD / ARM) | `KVR` / "KVR-3318 + Chemotherapy + Biologic"; `SOC` / "Chemotherapy + Biologic" |
| Randomization | 1:1, stratified permuted blocks (block size 4) within 8 strata |
| Stratification factors | RAS status (wild-type vs mutant); primary tumour side (left vs right); ECOG PS (0 vs 1). The biologic is **not** a separate factor. It is a deterministic function of RAS × BRAF × side. RAS and side are already stratified, and BRAF V600E affects only ≈ 7% of patients, so the arms are balanced on the biologic almost exactly without a fourth factor (which would double the strata to 16). It is recorded as a baseline variable |
| Blinding | Open-label, investigator-assessed tumour response (RECIST 1.1) |
| Planned sample size | **N = 460** randomized (see [§4](#4-sample-size-and-timing)) |
| Primary endpoint | Progression-free survival (PFS), investigator-assessed, RECIST 1.1 |
| Key secondary endpoint | Overall survival (OS), tested hierarchically only if PFS is significant |
| Other secondary endpoints | Objective response rate (ORR), duration of response (DoR), safety (TEAEs graded by CTCAE v5.0) |
| Data cut-off | **2024-12-05** (constant `DCUTDT`; event-driven PFS analysis). **Only one cut-off is generated** (design decision); OS is shown as an immature interim look. Earlier cut-offs are not generated: the data-maturity replay obtains them by filtering the published data ([§5.8](#58-data-maturity-replay)) |
| Analysis populations | ITT (all randomized, analysed by randomized arm); Safety (all who received ≥ 1 dose of any study treatment, analysed by actual treatment); Response-evaluable (ITT with measurable disease at baseline) |

### 1.1 Key eligibility (summary)

**Inclusion**
- Age ≥ 18 years.
- Histologically confirmed adenocarcinoma of the colon or rectum. Metastatic disease, either at diagnosis (synchronous) or as recurrence (metachronous). Not amenable to curative resection.
- No prior systemic therapy for metastatic disease. Prior adjuvant chemotherapy is allowed if it was completed > 6 months before the metastatic recurrence.
- ≥ 1 measurable lesion per RECIST 1.1.
- ECOG performance status 0 or 1.
- Known RAS (KRAS / NRAS) and BRAF V600E status, plus MMR / MSI status, from tumour testing.
- Adequate organ function.

**Exclusion**
- dMMR / MSI-H tumour. For these patients first-line immunotherapy is standard, so they are referred elsewhere.
- Active brain metastases.
- Major surgery within 4 weeks.
- Uncontrolled hypertension or other significant uncontrolled illness.
- Prior treatment with any agent of the same (fictional) class.

These criteria are condensed from the generic structure used across phase III oncology protocols. They are not copied from any one protocol. Screening outcomes ([§5.1](#51-population-and-baseline-targets)) are generated against them, so the CONSORT diagram has realistic exclusion reasons.

### 1.2 Schedule of assessments (summary)

| Period | Visit | Timing | Key assessments |
|---|---|---|---|
| Screening | SCREENING | Day −28 to −1 | Consent, eligibility, demographics, primary diagnosis, biomarkers, ECOG, baseline tumour imaging (TU / TR) |
| Treatment | CYCLE n DAY 1 | Every 14 days (±3 d) on a grid counted from cycle 1 day 1. After a dose interruption the next planned cycle is skipped and later cycles move with it, by whole cycles of 14 days; the first and the last dose stay on the grid (a simplification, `data-spec.md` F12). Cycle 1 day 1 (first dose) is 0–3 days after randomization | Dosing (EX), AEs (continuous) |
| Treatment / follow-up | WEEK w TUMOR ASSESSMENT | Every 8 weeks (±7 d) from randomization up to week 48, then every 12 weeks, until PD, **regardless of treatment delays or discontinuation** | TR / RS (RECIST 1.1) |
| End of treatment | END OF TREATMENT | Within 7 days after the decision to stop | Disposition (treatment) |
| Safety follow-up | SAFETY FOLLOW-UP | 30 days (+7) after last dose | AEs; end of TEAE window |
| Survival follow-up | SURVIVAL FOLLOW-UP n | Every 12 weeks after EOT until death, withdrawal, loss to follow-up or data cut-off | Survival status (SS), subsequent anticancer therapy (CM) |

Treatment continues until progression, unacceptable toxicity, withdrawal or physician decision.

Visit names in this table are the exact `VISIT` values used in the data (see `data-spec.md` §4). Data values and CDISC terminology keep US spelling (TUMOR); the prose of this document uses British spelling.

---

## 2. Endpoint definitions

Full variable-level rules are in `data-spec.md` §5.2. In summary:

| Endpoint | Event | Origin | Censoring (summary) |
|---|---|---|---|
| **PFS** | Radiological PD (RECIST 1.1) or death from any cause, whichever comes first | Randomization date | No baseline or post-baseline assessment and no death → censor at randomization. No event → censor at last adequate assessment (date of the last overall response other than NE). New anticancer therapy before PD → censor at last adequate assessment before the new therapy starts. PD or death after ≥ 2 consecutive missed **scheduled** assessments → censor at last adequate assessment before the gap. "Missed" is counted on the protocol schedule, so it stays correct across the week-48 switch from 8- to 12-weekly scans (worked examples in `data-spec.md` §5.2). |
| **OS** | Death from any cause | Randomization date | Alive at cut-off → censor at min(last known alive date, DCUTDT). Lost to follow-up → censor at last known alive date. "Last known alive" uses only contacts that confirm the subject was alive; an unsuccessful contact attempt (survival status UNKNOWN) does not count. |
| **ORR** | BOR of CR or PR (RECIST 1.1) | Response-evaluable population | Confirmation not required for the primary ORR. A confirmed-BOR sensitivity (≥ 28 days) is also derived. |
| **DoR** | PD or death | Date of first CR / PR | Responders only; same censoring rules as PFS |
| **Safety** | TEAE | — | Treatment-emergent: onset ≥ first dose and ≤ last dose + 30 days |

**Confirmation of response.** RECIST 1.1 requires confirmation in non-randomized trials where response is the primary endpoint. In randomized trials it is not required, because the control arm is the comparator. ORVANTA-301 is randomized with PFS as primary endpoint. So the primary ORR uses unconfirmed BOR, and confirmed BOR is reported as a sensitivity analysis ([S3]).

**Minimum SD duration.** SD counts as BOR only if it is observed ≥ 42 days after randomization. The first scheduled scan, at week 8 ± 7 days, always satisfies this.

---

## 3. Statistical methods (summary)

- **PFS / OS.** Kaplan–Meier estimates with Greenwood 95% CI (log-log transformation). Stratified log-rank test (the 3 stratification factors as randomized), two-sided α = 0.05. HR and 95% CI from a Cox model stratified the same way, ties handled by Efron.
- **Hierarchy.** OS is tested only if PFS is significant. At this cut-off OS is an **interim**, immature look (≈ 21% of ITT patients have died). No efficacy boundary is claimed for it in the demo, and OS p-values are shown as descriptive.
- **ORR.** Proportion with Clopper–Pearson exact 95% CI per arm. Difference with Wald 95% CI, as a descriptive measure.
- **Subgroups (forest plot).** Unstratified Cox HR per level of: age group, sex, region, ECOG, RAS, BRAF, primary side, liver metastases, number of metastatic organ sites, backbone chemotherapy, biologic, prior adjuvant therapy. These are exploratory, with no multiplicity adjustment.
- **Median follow-up.** Reverse Kaplan–Meier on OS: censoring is treated as the event.
- **Safety.** Counts and percentages by organ-system group / event term (demo hierarchy, see `data-spec.md` §6) and worst CTCAE grade, with the Safety population as denominator.

---

## 4. Sample size and timing

### 4.1 Event count (Schoenfeld)

Required number of PFS events for a two-sided log-rank test with 1:1 allocation ([S6]):

$$D = \frac{(z_{1-\alpha/2} + z_{1-\beta})^2}{p(1-p)\,(\ln \mathrm{HR})^2}, \qquad p = 0.5 \Rightarrow D = \frac{4\,(z_{1-\alpha/2} + z_{1-\beta})^2}{(\ln \mathrm{HR})^2}$$

Design assumptions:
- α = 0.05 two-sided, so z = 1.9600.
- Power 85%, so z = 1.0364.
- Design HR = 0.70.

$$D = \frac{4 \times (1.9600 + 1.0364)^2}{(\ln 0.70)^2} = \frac{4 \times 8.9784}{0.12722} = 282.3 \;\Rightarrow\; \mathbf{283\ PFS\ events}$$

Alternatives considered, with the same α:

| Design HR | Power | D |
|---|---|---|
| 0.70 | 85% | **283** (chosen) |
| 0.70 | 90% | 331 |
| 0.72 | 90% | 390 |
| 0.75 | 85% | 434 |

D = 283 keeps the trial at "a few hundred patients" while still reaching a mature PFS analysis about 2.2 years after the first randomization.

### 4.2 Accrual, cut-off and N

- **Accrual: 18 months**, with a ramp-up. The cumulative fraction enrolled by month t is (t/18)^1.35, so enrolment is slower in the first months while sites open (**design choice**).
- **N = 460**, so 283 events correspond to ≈ 62% PFS maturity.
- First randomization: **2022-09-12**. Last randomization ≈ 2024-03.
- **Data cut-off DCUTDT = 2024-12-05**, ≈ 26.8 months after the first randomization. The cut-off is fixed as a constant. Because the data are synthetic, it is the event count that varies by seed, not the date. The target window for the observed count is given in §6.

Event counts at the cut-off, 5th / 50th / 95th percentiles. Both sources count PFS events as `data-spec.md` §5.2 rule 4 specifies (a death after latent progression and before the next scan is an event). **The generator is the reference.**

| Source | PFS events | OS deaths |
|---|---|---|
| Generator, seeds 1–200 | 265 / 284 / 303 | 85 / 98 / 113 |
| Simplified simulation, 300 replicates | 263 / 278 / 294 | 82 / 97 / 109 |

The simplified simulation uses N = 460, 1:1 coin-flip allocation instead of stratified blocks, unstratified log-rank and Cox (Breslow ties), cut at 26.8 months. It gives about 5 fewer PFS events than the generator. This is the net of three differences: the generator randomizes ≈ 467 subjects (slight over-enrolment, §5.1), and in the generator loss to follow-up only happens after the end of treatment, both of which add events; withdrawal from the study censors some events that the simulation would count, which removes events.

The script and its run command are kept with the project's process records. Run as-is, it reproduces every simulated number in this document.

### 4.3 Why the HR and p-value targets are compatible

At the analysis, the log-rank statistic is approximately $z \approx |\ln \widehat{\mathrm{HR}}|\sqrt{D/4}$. With D = 283, $\sqrt{D/4} = 8.411$. The target p-window 0.001–0.04 corresponds to z between 2.054 and 3.291, so:

$$\widehat{\mathrm{HR}} \in [e^{-3.291/8.411},\, e^{-2.054/8.411}] = [0.676,\ 0.783]$$

This interval lies inside the "positive but not exaggerated" band 0.65–0.85. **Both targets can therefore hold at the same time at N = 460 / D ≈ 283.**

**Generator truth vs design.** The generator's true PFS HR is set to **0.74**, which is slightly less favourable than the design HR of 0.70. Trials often over-estimate their effect at the design stage. Two features of the data then pull the observed HR a little further toward 1:
- interval-censored progression on an 8- or 12-week scan grid;
- censoring at new anticancer therapy.

In the 300-replicate simplified simulation (seeds 9000–9299; cut at 26.8 months; PFS events counted per rule 4):
- median observed HR was 0.76;
- 46% of seeds had a p-value inside 0.001–0.04;
- 40% met T3–T5 together;
- 27% met all time-to-event targets T3–T11;
- 26% met T3–T11 and the forest-plot target T13.

**Actual power under the generator truth.** The design power of 85% assumes HR 0.70. Under the generator's true HR of 0.74, plus the attenuation described above, only **67%** of replicates of the simplified simulation reach p < 0.05. This is deliberate realism (trials often over-estimate the effect), and it is the reason for the seed-selection statement in §6. Among seeds whose p-value fell in the window, the observed HR ranged 0.666–0.779, matching the analytic interval above.

---

## 5. Generator model (what the seed controls)

The generator works in dependency order: subject → randomization → dosing → tumour measurements → response → progression / death → follow-up.

**Timing conventions.**
- The baseline scan is done during screening, before randomization.
- First dose is 0–3 days after randomization.
- No scan is scheduled between randomization and first dose.

The screening scan is therefore the baseline whether it is anchored to randomization or to first dose. This is checked by assertion A28 in `data-spec.md`. Every random draw comes from a seeded PRNG (mulberry32). `Date.now` and `Math.random` are not used anywhere in the generation path.

### 5.1 Population and baseline targets

| Quantity | Target (range for verification) | Basis |
|---|---|---|
| Screened | 560–620 | Design choice (screen-failure rate 18–25%) |
| Screen-failure reasons | Mixture of: MSI-H / dMMR; no measurable disease; ECOG ≥ 2; organ function; consent withdrawn; other | Design choice. The MSI-H share is anchored to the ≈ 4–5% dMMR / MSI-H prevalence in stage IV CRC [S2]/[S4] |
| Randomized (ITT) | 460–472. Slight over-enrolment is allowed for patients already in screening when the cap is reached | Design choice |
| Arm split | n(KVR) ≠ n(SOC); 1 ≤ \|difference\| ≤ 8 | Consequence of stratified blocks of 4 with incomplete final blocks |
| Randomized but never treated | 0.5–2% of ITT | Design choice |
| Age | Median 61–65 years; range within 25–86; ≥ 65 years 35–48% | Registry median age at diagnosis is 66 years [S1]; trial populations are somewhat younger (design choice) |
| Sex (male) | 52–62% | Male excess consistent with registry incidence [S1] |
| ECOG 0 / 1 | 50–62% / 38–50% | Design choice |
| RAS mutant (KRAS or NRAS) | 36–46%; higher in right-sided than left-sided primaries | ≈ 35–40% overall; ≈ 32% left vs ≈ 41% right [S2] |
| BRAF V600E | 6–11%, **only in RAS wild-type** (mutual exclusivity); enriched in right-sided | ≈ 5–10% [S2]/[S4]; ≈ 4% left vs ≈ 16% right [S2] |
| MSI status of randomized patients | 100% MSS / pMMR | Eligibility |
| Right-sided primary | 22–32% | ≈ 26% in pooled first-line trial populations [S2] |
| Primary site | Right: cecum, ascending, hepatic flexure, transverse. Left: splenic flexure, descending, sigmoid, rectosigmoid, rectum. Rectum 25–35% of all | Anatomical convention; design choice for shares |
| Synchronous metastases | 55–70% (the rest metachronous, with stage I–III at initial diagnosis) | Design choice |
| Prior adjuvant chemotherapy | 60–85% of metachronous patients | Design choice |
| Liver metastases | 60–75%; liver-only 20–30% | Design choice (liver is the most common metastatic site) |
| ≥ 2 metastatic organ sites | 45–60% | Design choice |
| Backbone FOLFOX / FOLFIRI | 60–75% / 25–40% | Design choice |
| Biologic anti-EGFR / bevacizumab | 37–49% / 51–63%. Anti-EGFR only in RAS wild-type, BRAF wild-type, left-sided patients; cetuximab : panitumumab ≈ 1 : 1 | Follows from the RAS × BRAF × side rule and the targets above (simulated ≈ 43%) |
| Region | Three regions: North America, Europe, Asia-Pacific. Shares 25–40% each. 10 countries, 48 sites (counted over screened subjects). Site IDs are 3-digit numbers with no names | Design choice |

### 5.2 Time-to-event model

| Component | Distribution | Parameters |
|---|---|---|
| Latent progression time P | **Weibull**, shape k = 1.3 | Control median 9.5 months. KVR scale chosen so that the true HR = 0.74, i.e. median × (1/0.74)^(1/1.3) ≈ 12.0 months. The same HR is used for both biologic groups and in every baseline subgroup. The one planted interaction of the study is with the fictional serum marker ORV-BM1 (`data-spec.md` F21): in the KVR-3318 arm its value is partly linked to the subject's own P; P itself is drawn as above and is not changed by the marker. Observed medians are ≈ 0.5–1 month later, because PD is only seen at the next scan |
| Death before progression | Exponential | Median 150 months, so 4–8% of PFS events are deaths without prior PD |
| Post-progression survival | **Weibull**, shape k = 1.2 | Median 20 months; KVR effect on post-progression survival HR 0.95 (almost none) |
| OS | min(death before progression, P + post-progression survival) | Guarantees PFS ≤ OS by construction |
| Lost to follow-up | Exponential, rate 0.004 per month | ≈ 3–8% of ITT censored as LTFU by the cut-off |
| New anticancer therapy before PD | Drawn with probability 6% per patient, at a uniform time before P. It is kept only when all of these hold: the patient is treated; latent progression is later than 1.5 months; treatment is not first stopped by progression or death (another reason, such as an adverse event, may stop it first); and the new therapy starts after the last dose, before the cut-off and while the patient is still followed (before death, loss to follow-up or withdrawal from the study). So it occurs less often: 3.6% of randomized subjects in the published dataset (17 of 467), 4.9% on average over seeds 1–200 | Exercises the PFS censoring rule |
| Assessment dates | Scheduled grid ± uniform 7 days, drawn per subject and visit | Removes artificial ties; PD is detected at the first scan on or after P |
| Administrative censoring | Fixed DCUTDT | Produces natural censoring "steps" at the tail |

Two shape parameters different from 1 avoid the "too smooth" exponential look. Control magnitudes are anchored to public pooled analyses and reviews [S2]. For modern first-line therapy they give a median PFS of about 10 months and a median OS of about 30 months, against 16–20 months OS for chemotherapy alone. The ORVANTA-301 control arm receives chemotherapy + biologic, so it is set at that level: simulated median PFS ≈ 10.8 months. Median OS is ≈ 26 months in the replicates where it is reached by the cut-off; in most replicates it is **not reached**, because OS is immature.

### 5.3 Tumour and response model

- **Target lesions.** 1–5 per subject, at most 2 per organ. Non-nodal only (liver, lung, peritoneum, other); nodal disease appears as non-target only. This is a **deliberate simplification**: the RECIST short-axis rules for nodal targets are not exercised. Baseline SLD is log-normal with median 70 mm, truncated to 10–300 mm.
- **Trajectory.** Per subject, a depth of best response is drawn from an arm-specific mixture. SLD falls toward that depth over 1–3 scans and then plateaus. If and when latent progression P is reached, regrowth begins.
- **Progression.** At the first scan on or after P, PD is expressed in one of three ways:
  - target growth ≥ 20% from nadir **and** ≥ 5 mm absolute (≈ 60% of PDs);
  - new lesion (≈ 30%);
  - unequivocal non-target progression (≈ 10%).

  Before P, no scan may meet PD criteria. This keeps radiology consistent with PFS.
- **Response.** Time-point overall response follows the RECIST 1.1 target / non-target / new-lesion table. BOR is **derived** from the time-point responses, never drawn independently. So BOR and best % change always agree.

| Response target | Control (SOC) | KVR-3318 | Basis |
|---|---|---|---|
| ORR (CR + PR), unconfirmed | 50–62% | 60–75% | **Design choice.** No general (non-trial-specific) public range was found, so no external anchor is claimed |
| ORR difference | — | +8 to +18 percentage points | Inside the 10–25-point "plausible" band; deliberately modest |
| CR | 1–5% | 2–6% | CR is uncommon in mCRC |
| PD as BOR | 5–12% | 4–10% | Design choice |
| NE (no adequate post-baseline scan) | 3–8% | 3–8% | Early death / withdrawal |
| Best % change ≤ −30% | ≈ ORR (± 3 points) | ≈ ORR (± 3 points) | Consistency |
| Best % change > +20% | 3–10% | 2–8% | Design choice |
| Best % change at −100% | BOR = CR, or BOR = PR when non-target disease persists | same | RECIST consistency |

### 5.4 Safety model

- **Approach.** A long-tailed base-rate table per event term: a few common events with any-grade incidence > 20%, most events < 5%. 90–99% of the Safety population have ≥ 1 TEAE.
- **Biologic-specific events.** Some rates depend on the biologic the subject received, so the AE table looks right for a mixed chemotherapy + biologic population:
  - anti-EGFR: acne-like rash, nail-fold inflammation, low magnesium, dry skin;
  - bevacizumab: high blood pressure, nosebleed, protein in urine, venous clot.

  Magnitudes follow the public labels [S5], e.g. acneiform rash ≈ 80% with ≈ 10–15% severe, and grade 3–4 hypertension 5–18%.
- **Relative risk on KVR-3318.** 1.2–1.5 for common chemotherapy AEs: diarrhoea 1.5, low platelet count 1.5, decreased appetite 1.3, tiredness 1.2, low neutrophil count 1.2, nausea 1.2. Plus 2 fictional "drug-specific" signals: raised liver enzyme (RR 2.0) and infusion reaction (RR 3.0). The values per term are in `data-spec.md` §6.2. AE **onset is never before the first dose**.
- **Grade.** The grade ≥ 3 share is set per term in `data-spec.md` §6.2, mostly 0–30%. Higher shares match the label magnitudes in [S5]: low neutrophil count 70%, diarrhoea 40%, neuropathy 35%, venous clot 40%, febrile neutropenia 100%, high blood pressure 30%.
- **Serious and fatal.** SAE incidence 25–40% (control) and 30–45% (KVR). Fatal AEs ≤ 3% per arm.
- **Discontinuation of study treatment due to AE.** 6–12% (SOC) and 9–16% (KVR).

All AE incidences are generated per event term. Grade ≥ 3 magnitudes are anchored to US prescribing information [S5]. Oxaliplatin and irinotecan: grade 3–4 neutropenia ≈ 40–55%, diarrhoea ≈ 12–15%, neuropathy (FOLFOX) ≈ 19%, fatigue ≈ 7–9%. Biologics: as above. **Term names and grouping do not use MedDRA**; they follow the dictionary decision in `data-spec.md` §6.

### 5.5 Disposition and subsequent therapy

- **End-of-treatment reasons** (multinomial, per arm): progressive disease 55–70% of discontinuations; adverse event as above; withdrawal by subject 3–7%; physician decision 3–7%; death 1–4%. 15–30% of treated subjects are still on treatment at the cut-off. These disposition shares are calibration references for the generator; they are not seed-selection targets (T18 covers §5.1 only).
- **Subsequent anticancer therapy** after PD:
  - 55–75% of progressors receive a second line;
  - 25–45% of those receive a third line before the cut-off.

  Categories are generic regimen classes: switch doublet chemotherapy ± anti-VEGF; anti-EGFR-containing (RAS wild-type only, and only if no anti-EGFR in first line); oral later-line agent; other / clinical trial; best supportive care (no therapy). These feed the Sankey diagram.
- **Line numbering.** Study treatment is line 1, so the first subsequent therapy is always line 2. Its start date equals NACTDT (assertion A31).

### 5.6 Tumour genomic panel (ORV-Seq9)

The central panel ORV-Seq9 (a fictional name; `data-spec.md` F20, GF, ADGF) sequences nine genes in the screening specimen of **randomized subjects only**. Each subject, and each gene within a subject, has a random stream of its own, so the panel draws do not move any other draw of the generator.

- **KRAS, NRAS and BRAF** keep the status of the local test (F07); it is never redrawn. A detected KRAS or NRAS variant receives a protein change from a short candidate list; a detected BRAF variant is always p.V600E.
- **The other six genes** are drawn with the probabilities below. Every probability is a **design choice** taken from four fictional tiers, **0.65 / 0.50 / 0.15 / 0.05**, ordered by the textbook-level ranking APC > TP53 ≫ PIK3CA ≈ SMAD4 > FBXW7, ERBB2. A qualitative textbook relation halves a tier; its size is not taken from any source. No frequency comes from a study, registry or variant database.

| Gene | P(alteration) | Type | Basis |
|---|---|---|---|
| APC | 0.65; 0.325 with a BRAF variant | truncating 0.9 / missense 0.1 | Tier 1; halved with BRAF (textbook: fewer APC alterations in BRAF-mutant tumours) |
| TP53 | 0.50 | missense 0.75 / truncating 0.25 | Tier 2 |
| PIK3CA | 0.15 with a RAS variant; 0.075 otherwise | missense | Tier 3; halved without RAS (textbook: more frequent with RAS) |
| SMAD4 | 0.15 | missense or truncating, by candidate weight | Tier 3 |
| FBXW7 | 0.05 | missense | Tier 4 |
| ERBB2 | 0.05 if KRAS, NRAS and BRAF are all not detected; 0 otherwise | amplification | Tier 4; textbook exclusivity with the MAPK-pathway variants |

- **Candidate protein changes** have weight 2 (called the most common hotspot in textbooks) or 1 (other); there is no per-variant frequency. Their codons and reference residues were checked against the UniProtKB canonical sequences [S10] (`data-spec.md` §6.3).
- **Documented simplifications.** At most one alteration per gene and subject; screen failures are not tested.
- **No planted effect.** Survival is drawn without the panel, so any association between the panel and PFS or OS in the data is sampling noise.

Published seed: alterations in KRAS 166, NRAS 15, BRAF 37, APC 309, TP53 235, SMAD4 82, PIK3CA 44, FBXW7 23, ERBB2 15 of the 467 randomized subjects.

### 5.7 Exploratory serum marker ORV-BM1

ORV-BM1 (`data-spec.md` F21, LB, ADSL `ORVBM1BL`) is a fictional serum protein measured once at screening in randomized subjects. It does not stand for any real analyte. It carries the **one planted interaction of the study**: it is predictive in the KVR-3318 arm and neither predictive nor prognostic in the control arm.

Each subject has a stream of its own with three draws in a fixed order (u, ε, not done), in both arms:

```text
W = KVR-3318 arm: k · ln(P / scale)   (P = the subject's own latent progression time, §5.2; k = 1.3)
    control arm:  ln(−ln(1 − u))      (the same distribution, unrelated to the outcome)
z = (W + γ) / (π / √6)                (W is standard Gumbel (minimum); γ = Euler's constant)
S = ρ · z + √(1 − ρ²) · ε,  ρ = 0.2,  ε ~ N(0, 1)
ORV-BM1 = 100 · exp(0.5 · S) U/mL, one decimal; no result (LBSTAT = NOT DONE) with probability 0.04
```

- **What it changes.** Nothing in the survival model: P is read, never redrawn, so PFS and OS are the same as without the marker. Both arms have the same marginal distribution of ORV-BM1. In the KVR-3318 arm a higher value goes with a later latent progression; the overall hazard ratio is unchanged, so the larger benefit above a cut-point is balanced by a smaller one below it.
- **Values (design choices).** Median 100 U/mL and log-scale spread 0.5 are round fictional values, chosen away from the usual thresholds of real serum markers; 4% not done demonstrates a missing result. ρ = 0.2 was chosen on development seeds 1–40: from P20 to P80 the median high-group HR of KVR-3318 vs control is about 0.6–0.7 and the low-group HR about 0.8–1.0. ρ = 0.4 was rejected because it made the upper-quartile HR 0.28–0.44. The results of the published seed were also seen when ρ was chosen (§6, revision 7).
- **Published seed.** 449 subjects have a value and 18 are not done; minimum 25.4, quartiles 70.7 / 100.4 / 138.7, maximum 423.4 U/mL. The cut-point results are in §6.

### 5.8 Data-maturity replay

The generator writes one dataset, at DCUTDT. The analysis page shows how the survival results built up over time by **replaying** earlier cut-offs: quarterly from 2023-06-05 to 2024-09-05, plus DCUTDT itself (`spec/adam.json`, `replay.cutoffs`). For a cut-off c the published CDASH data are filtered, and the result goes through the same SDTM mapping and ADaM derivation, with only DCUTDT replaced by c:

- only subjects randomized on or before c are kept;
- records dated after c are removed;
- adverse events and subsequent therapies that started on or before c but ended after it become ongoing; a fatal adverse event whose death falls after c loses its fatal outcome;
- survival contacts and deaths after c are removed.

Only ADSL (ITT subjects) and ADTTE are shown. A replay frame is **not** the dataset that would have been generated at c: grades and actions of adverse events can carry information from after c, which is why no safety table is replayed; a loss to follow-up declared after c is still in follow-up at c; subjects still in screening at c are left out. The frames are not checked for conformance and were not part of the seed selection. The last frame equals the published ADSL (ITT rows) and ADTTE byte for byte (a test checks this), and the ITT count and the PFS event count never decrease from one frame to the next.

---

## 6. Numeric targets for seed verification

**How the published seed was chosen (disclosure).** The target intervals below were written down **before** the generator was built, and they are now **frozen**. Any change after the first seed scan must be added to the revision record at the end of this section, with the date and the reason. The published dataset uses the **first seed, in a sequential scan from a fixed starting value, that satisfies every row**. The scan starts at seed 1001. Seeds 1–200 were used for dry runs while the generator and the checks were being developed, so the scan range does not overlap with them. The scan range and the number of seeds tried are shown on the data-pipeline page.

**Scan result (2026-11-27).** The scan tried 16 seeds, 1001 to 1016, and stopped at **1016**, which is the published seed. It was run again for revisions 7 and 8 of the revision record below, and both times it stopped at 1016 after the same 16 seeds. The record of every seed tried, with each value and the checks it failed, is `spec/seed-scan.json`; a test repeats the scan and compares it with the record.

**What the published dataset does not match.** §5.2–§5.5 and the Basis columns of the tables in §5 give the design values the generator was built around. They are not acceptance conditions: those are the rows of the table below and a clean conformance report. In the published dataset the following descriptive figures differ visibly from what §5 and §7 state. Screen failures for MSI-H / dMMR are 3.6% of screened subjects (§5.1 anchors them to ≈ 4–5%). New anticancer therapy before progression occurs in 3.6% of randomized subjects (§5.2: drawn with probability 6% per patient; mean over seeds 1–200: 4.9%). Serious TEAE incidence is 44.3% in the control arm and 48.3% in the KVR-3318 arm (§5.4: 25–40% and 30–45%; means over seeds 1–200: 35.7% and 41.5%). Progressive disease accounts for 70.5% of treatment discontinuations (§5.5: 55–70%). 0.9% of randomized subjects are mis-stratified (§7, item 14: each subject with probability 2%). `node scripts/report-distribution.ts` prints these figures: it marks the serious-TEAE and progressive-disease rows as out of range, accepts the two approximate anchors within a tolerance and only reports the mis-stratification rate. Nothing was changed after the scan to bring them inside.

The ORV-BM1 marker (§5.7) has no target row; its cut-point analysis (`statistical-methods.md` §9: PFS, KVR-3318 vs control, unstratified Cox, in the 449 subjects with a value) is reported here as it came out. At P20 the hazard ratio is 0.65 [95% CI 0.50, 0.85] in the high group (n 360) and 0.94 [0.56, 1.59] in the low group (n 89); at P50, 0.59 [0.42, 0.83] (n 225) and 0.82 [0.58, 1.15] (n 224); at P80, 0.41 [0.23, 0.70] (n 91) and 0.81 [0.62, 1.06] (n 358). The P80 high group is below the 0.45 that T13 and §6.1 use for subgroups (ORV-BM1 is not a T13 subgroup: the note of T13 that no interaction is planted is about its own subgroups). The medians over development seeds 1–40 are 0.63 and 0.81 at P80. At the ends of the range the smaller group holds about 90 subjects, and the extreme values there are mostly sampling noise, not the size of the planted effect. The descriptive interaction p-value is below 0.05 at 5 of the 13 cut-points (P25, P30, P55, P75, P80), without correction for multiplicity.

**After the scan (2026-11-27).** No target and no acceptance rule has changed. One derivation rule was added: for duration of response, a death on the day of the first-response scan is an event (`data-spec.md` §5.2). No subject of the published dataset, of seeds 1–200 or of the scanned seeds has that pattern, so this rule left the golden hashes and the scan record unchanged. Revision 8 (2026-12-16) later changed the age derivation; it changed the golden hashes and the scan record, and is described in the revision record.

Readers should know what this means. Under the generator truth, the trial has about 67% power (§4.3, simplified simulation), and the joint pass rate of all targets is low (estimated below). So the published dataset is a deliberately chosen "positive trial". It is not a random draw from the model.

The data-pipeline page lets readers regenerate the data with another seed. That demo carries the note: *"With a different seed the result may not be significant — that is sampling variability, which the published seed was selected to avoid."*

**Estimated pass rates.** Time-to-event rows come from the simplified simulation (cut at 26.8 months, rule-4 event counting); T16 / T17 come from the AE simulation, which does not depend on the cut-off:

| Targets | Pass rate | Replicates |
|---|---|---|
| T3–T5 | 40% | 300 |
| T9 alone | 73% | 300 |
| T3–T11 | 27% | 300 |
| T13 alone | 88% | 300 |
| T3–T11 and T13 | 26% | 300 |
| T16 | 97% | 4,000 |
| T17 | 96% | 4,000 |

T12 (≈ 75%) is a rough estimate from an earlier simplified model and was not re-simulated. It multiplies on top of these, as do the ≈ 20 baseline marginals in T18. The expected joint pass rate for all of T1–T18 is therefore of the order of **5–15%**, so a sequential scan of a few dozen to a few hundred seeds is expected. The exact figure is whatever the scan records.

A seed is accepted only if **every** row holds and the conformance checks (§7) report no error and no warning on its datasets. Values are compared as computed, without rounding: counts, proportions and medians in days are compared exactly; a hazard ratio or p-value closer than 10⁻⁹ (relative) to a bound stops the scan for review instead of being accepted or skipped. All values are computed on the ITT population unless stated.

| # | Metric | Target interval |
|---|---|---|
| T1 | Randomized N | 460–472 |
| T2 | \|n(KVR) − n(SOC)\| | 1–8 |
| T3 | PFS events at DCUTDT | 265–305 |
| T4 | PFS HR (stratified Cox) | **0.68–0.80** |
| T5 | PFS p (stratified log-rank, two-sided) | **0.001–0.04** |
| T6 | Median PFS, SOC | 8.5–12.5 months |
| T7 | Median PFS, KVR | 10.5–16.0 months, and > SOC |
| T8 | OS deaths at DCUTDT | 85–130 |
| T9 | OS HR | 0.65–1.00 (OS is descriptive; ≈ 104 deaths give SE(log HR) ≈ 0.20) |
| T10 | OS p (descriptive) | > 0.001 (OS must not look "more significant" than PFS) |
| T11 | Median OS, SOC | ≥ 22 months, or not reached |
| T12 | ORR SOC / KVR | 50–62% / 60–75%; difference 8–18 points |
| T13 | Forest plot | ≥ 1 subgroup CI crosses 1. No subgroup HR < 0.45 or > 1.40 with n ≥ 40. Point estimates are not all within ± 0.03 of the overall HR. The biologic subgroup is largely collinear with RAS × side; it is included in the simulated pass rate (88%) and no interaction is planted |
| T14 | LTFU (OS censored at last known alive date before the cut-off, alive status confirmed) | 2–8% |
| T15 | Median follow-up (reverse KM, OS) | 13–21 months |
| T16 | Any-grade TEAE incidence | ≥ 90% both arms; ≥ 3 terms > 20%; ≥ 40% of terms < 5% in the control arm |
| T17 | Grade ≥ 3 TEAE incidence | 64–84% SOC; 70–88% KVR, and KVR > SOC |
| T18 | Baseline marginals | All rows of §5.1 inside their intervals |

**Revision record of the targets.** Versions 1–6 were made before the selection scan. Versions 7 and 8 change only how the data are made: version 7 the generator, version 8 the generator and the age derivation. The scan was run again after each of them.

| Version | Date | Change | Reason |
|---|---|---|---|
| 1 | 2026-11-26 | First version | — |
| 2 | 2026-11-26 | T9 widened to 0.65–1.00; T16 / T17 thresholds changed; rare AE base rates lowered | Too strict for a descriptive OS HR; noise margin for rare AEs |
| 3 | 2026-11-26 | Backbone changed to chemotherapy + biologic: T6–T8, T11, T12, T15–T17 re-derived; DCUTDT moved to 2025-01-20 | Design decision: modern first-line standard of care |
| 4 | 2026-11-26 | Planned N 450 → 460 (T1 460–472); DCUTDT moved to 2025-01-02 so that the event target is unchanged; biologic rule adds BRAF wild-type; T13 simulated with the biologic subgroup | Design decisions; T13 now covers the collinear biologic subgroup |
| 5 | 2026-11-27 | PFS events are counted as `data-spec.md` §5.2 rule 4 specifies (a death after latent progression and before the next scan is an event), and the sizing simulation now does the same. DCUTDT moved from 2025-01-02 to 2024-12-05 so that the expected number of PFS events stays ≈ 283; T3 unchanged. §5.5 "still on treatment at the cut-off" widened from 8–20% to 15–30%; §5.5 disposition shares are calibration references, not seed-selection targets | Found while building the generator: the first simulation censored deaths between latent progression and the next scan (≈ 6–7 fewer events per trial). Together with the generator's other differences, the expected count at the old cut-off was ≈ 294 |
| 6 | 2026-11-27 | Acceptance now also requires a clean conformance report (no error, no warning). "10 countries, 48 sites" is counted over screened subjects. §6.1 said "ORR difference 8–20 points" while T12 said 8–18: §6.1 corrected, T12 unchanged. The comparison rule (no rounding) and the scan start (1001) are written down. No interval of T1–T18 changed. | Found in dry runs on seeds 1–200, before the selection scan: about one dataset in ten exceeds 3% mis-stratification and raises a conformance warning (§7, item 14); the site count had no stated counting rule; the two ORR figures contradicted each other. |
| 7 | 2026-12-10 | Generator only: T1–T18, their intervals and the acceptance rule are unchanged, and the selection scan of seeds 1001–1016 was run again with the same values for every seed. New in the data: dose delays by whole cycles after an interruption, with the first and the last dose fixed (`data-spec.md` F12); the central genomic panel ORV-Seq9 (F20, GF, ADGF), which carries no planted effect; the fictional serum marker ORV-BM1 (F21, LB, ADSL `ORVBM1BL`). ORV-BM1 is the one planted interaction of the study: in the KVR-3318 arm its value shares a Gaussian copula (ρ = 0.2) with the subject's own latent progression time; in the control arm it is unrelated to the outcome; no survival draw changed. ρ was chosen on development seeds 1–40 (median subgroup hazard ratios across cut-points); the cut-point results of the published seed 1016 were also looked at when ρ was chosen. They are reported descriptively, not as a selection target | Data for new views (an oncoprint and lollipop plot of the panel, a cut-point analysis of a continuous marker) and a more realistic dosing schedule, added so that every existing analysis value of the published seed stays as it was (ADSL gains one column, `ORVBM1BL`, and ADGF is a new dataset; the other ADaM datasets are unchanged) |
| 8 | 2026-12-16 | Generator and age derivation only. This is data v3, made by generator version 4 (`GENERATOR_VERSION` in the source); data v1 was generator versions 1–2, and data v2, of revision 7, generator version 3: T1–T18, their intervals and the acceptance rule are unchanged. The CRF now collects the day of birth (`data-spec.md` F01 `BRTHDD`); BRTHDTC is a full date, and AGE is counted in whole years from the full birth date to informed consent (`data-spec.md` M-AGE). Before, the birth day was taken as the 1st of the month, so a subject consented in the birth month before the birthday was counted one year older. No random draw changed: the generator already drew the birth date to the day. For the published seed 1016, AGE is one year lower for 22 of 591 screened subjects (18 of 467 randomized), 2 of whom move from 65 or over to under 65. In the published dataset, compared with revision 7, this change alters the rows of three datasets only (F01 gains `BRTHDD`; DM `BRTHDTC` and `AGE`; ADSL `AGE`, `AGEGR1` and `AGEGR1N`); the rows of every other dataset are unchanged. The selection scan of seeds 1001–1016 was run again: the T18 age values of 7 seeds changed, every seed fails the same checks as before, and the scan stopped at 1016 again | AGE is now exact for every subject. Results that use AGE or its 65-year groups (the age rows of the forest plot and of Table 1) change with it; the three T13 checks of the published seed keep their values |

### 6.1 Anti-fake rules (why the data should not look fabricated)

| Risk | Rule in this design |
|---|---|
| Effect too large | HR targets 0.68–0.80; ORR difference 8–18 points; OS effect weaker than PFS |
| KM curves too smooth | Weibull shapes 1.3 / 1.2 (≠ 1); staggered accrual; administrative + LTFU censoring; scan-grid jitter |
| Subgroups identical | Natural sampling noise only in the baseline subgroups; the one planted interaction is ORV-BM1 × treatment (§5.2), which is not a T13 subgroup; T13 requires ≥ 1 CI crossing 1 |
| Waterfall unnatural | Mixture of depths; PD bars exist; −100% only for CR (or PR with persisting non-target disease); BOR derived from measurements |
| Internal inconsistency | Dependency-ordered generation plus the assertions in §7 |
| AE rates flat or inverted | Long-tailed base rates (18 of 38 terms < 5%); RR ≥ 1.2 for common AEs; biologic-specific events; label-anchored grade ≥ 3 shares |
| Sample sizes too tidy | Over-enrolment window; block randomization with incomplete blocks; multinomial disposition |
| All p-values tiny | Only PFS is designed to be significant; OS is an interim look; subgroups are exploratory |
| Reproducibility | Fixed seed, mulberry32, constant cut-off date; no `Date.now` / `Math.random` |
| Mistaken for real | "Synthetic data — fictional study" label on every page and chart. Fictional codes: no hits in ClinicalTrials.gov or the EU Clinical Trials Register; jRCT and CTIS are **pending manual check** before first public release |

---

## 7. Consistency assertions (summary)

These must hold on every generated dataset, except item 14, which is a rate. The derivation tests and the in-browser conformance checks implement them. The full list with variable-level expressions is in `data-spec.md` §5.5.

1. Every record in every SDTM domain has a `USUBJID` present in DM; every ADaM record has a `USUBJID` in ADSL.
2. `--SEQ` is unique within `USUBJID` per domain; keys are unique.
3. All `--DTC` values are valid ISO 8601 and ≤ DCUTDT.
4. Randomization ≤ first dose ≤ last dose; treatment dates are null for never-treated subjects.
5. **PFS ≤ OS** (same subject, in days); a PFS event of type "death" has the same date as the OS event.
6. **Progression date ≤ death date**; no tumour assessment after the death date.
7. **AE start ≥ first dose** for all generated AEs; AE end ≥ AE start; an AE with outcome FATAL implies death on the AE end date.
8. **BOR agrees with % change**: BOR = CR ⇒ best % change = −100%; BOR = PR ⇒ best % change ≤ −30%; −100% ⇒ BOR ∈ {CR, PR}; % change ≤ −30% at a scan that is not itself PD ⇒ BOR ∈ {CR, PR}.
9. The time-point response recorded by the "investigator" equals the RECIST 1.1 algorithm applied to TR / TU at that visit.
10. `CNSR` ∈ {0, 1}; CNSR = 0 ⇔ an event date exists; AVAL ≥ 1 day.
11. DoR exists only for responders, and DoR start ≥ randomization + first scan.
12. Subsequent therapy starts after the end of study treatment, and the first subsequent line starts on or after the PD date, except for the "new therapy before PD" subjects (§5.2).
13. ITT ⊇ Safety ∪ {never treated}; Safety = subjects with ≥ 1 EX record.
14. Stratum as randomized equals stratum derived from source data for most subjects: each subject is mis-stratified with probability 2% on purpose, as happens in real IRT entry. The conformance checks warn when the agreement falls below 97%. The published dataset is above that level (a clean conformance report is an acceptance condition, §6); with another seed about one dataset in ten falls below it and shows the warning.
15. KPI counts on any page equal the independent count from ADSL for the same group (site-wide consistency script).
16. Treatment ends on or before death; no dosing after the end-of-treatment date; a cause of death of "adverse event" matches a fatal AE; death in disposition matches the death flag.
17. The last-known-alive date is never later than death or the cut-off, and is always backed by a contact that confirmed the subject was alive.
18. An AE-driven treatment discontinuation has at least one AE with action "drug withdrawn"; no date precedes the birth date.
19. Baseline tumour measurement is the same scan in SDTM and ADaM; the PFS missed-assessment rule reproduces the worked examples in `data-spec.md` §5.2.
20. The first subsequent therapy is line 2, and its start date equals NACTDT.
21. The biologic received matches the rule: anti-EGFR ⇔ RAS wild-type, BRAF wild-type and left-sided, unless the subject was mis-stratified (then the rule follows the source data, not the IRT entry).
22. The genomic panel agrees with the local test: KRAS, NRAS and BRAF are detected on the panel exactly when F07 detected them, BRAF is always p.V600E, and every other sequenced gene has a protein change exactly when it is detected (A33).
23. Every protein change is well formed and names the reference residue of the canonical protein at its codon; an ERBB2 amplification never occurs with a KRAS, NRAS or BRAF variant (A34, A35).
24. Every randomized subject, and no one else, has one panel record for each gene tested only by the panel (the five other sequenced genes and the ERBB2 copy number) and one ORV-BM1 record; ORV-BM1 is positive or not done (A36).
25. ADGF has one record per ITT subject and panel gene and agrees with the RAS and BRAF status of ADSL; ADSL `ORVBM1BL` equals the LB result (A37, A38).
26. Dosing follows the 14-day grid (each gap 8–20 days), moved only by whole skipped cycles after a dose interruption (`data-spec.md` F12, conformance rule on the cycle gap).

---

## 8. Open questions and decisions

**Decided (closed):**
- **Backbone.** Chemotherapy doublet + biologic by the RAS × BRAF × side rule; see §1.
- **Cut-off.** A single data cut-off; no later "final OS" cut. Earlier cut-offs are replayed by filtering the published data, not generated (§5.8).
- **Planted effects.** Besides the treatment effect, exactly one: ORV-BM1 × treatment (§5.7). The genomic panel and the baseline subgroups carry none.
- **Nodal target lesions.** None; this is a simplification (§5.3).
- **Chemotherapy dosing.** Recorded at regimen level; see `data-spec.md` F12.
- **Staging.** AJCC 8th edition; see `data-spec.md` F05.
- **ORR.** The ORR targets are a design choice.
- **ADaM subgroup variables.** Joined from ADSL at runtime.
- **AE table.** Uses the demo dictionary (`data-spec.md` §6).

**Still open:**
1. **Region and country list.** Fixed at 3 regions and 10 countries. Should the list be adjusted for the trilingual audience?
2. **Registry check of the codes.** jRCT and CTIS: **pending manual check** before first public release. Automated search was blocked.

---

## 9. Sources

All sources are public and general: registry statistics, reviews, pooled analyses, standards and labels. None is used as the template for the design. Numbers taken from them are used as **orders of magnitude only**.

| ID | Source | Used for |
|---|---|---|
| S1 | NCI SEER Cancer Stat Facts: Colorectal Cancer — https://seer.cancer.gov/statfacts/html/colorect.html (SEER 21, 2016–2022 / 2019–2023) | Median age at diagnosis 66 years; 23% diagnosed at distant stage; 5-year relative survival for distant stage ≈ 17% |
| S2 | Public reviews and pooled analyses of metastatic CRC: Biller LH, Schrag D. *JAMA* 2021 (PMID 33591350) — RAS ≈ 35–40%, BRAF 5–10%, dMMR ≈ 5%. Pooled analysis of 12 first-line randomized trials, *JNCI* 2021 (PMID 34061178) — right-sided 26%; median PFS 7.5–8.6 months. *JNCI Cancer Spectrum* 2025 (PMC12159729) — "median overall survival of 30 months and a median PFS of 10 months". *Gut* 2025 review (PMC12703343) — OS 16–20 months for FOLFOX / FOLFIRI in trials. *Cancer Med* 2020 meta-analysis (PMC6997095) — RAS / BRAF by side | Biomarker and sidedness prevalence; control PFS / OS magnitude (≈ 10 / ≈ 30 months for modern first-line therapy) |
| S3 | Eisenhauer EA et al. New response evaluation criteria in solid tumours: revised RECIST guideline (version 1.1). *Eur J Cancer* 2009;45:228–247 — public copy: https://dctd.cancer.gov/research/ctep-trials/for-sites/recist-guidelines-v11.pdf | PR ≥ 30% decrease from baseline; PD ≥ 20% and ≥ 5 mm increase from nadir, or new lesion; confirmation not required in randomized trials (§4.6.1); minimum SD interval "in general not less than 6–8 weeks" |
| S4 | NCI PDQ® Colon Cancer Treatment (Health Professional Version) — https://www.cancer.gov/types/colorectal/hp/colon-treatment-pdq | BRAF V600E ≈ 10% of metastatic CRC; ≈ 4% of stage IV CRC dMMR |
| S5 | US prescribing information (openFDA drug label API, `https://api.fda.gov/drug/label.json?search=openfda.generic_name:<name>&limit=1`) for oxaliplatin, irinotecan, bevacizumab, cetuximab and panitumumab | Grade 3–4 AE magnitude for doublet chemotherapy. Biologic-specific events: bevacizumab grade 3–4 hypertension 5–18%, proteinuria ≈ 20%; cetuximab acneiform rash 82% (severe 10%); panitumumab dermatologic toxicity 90% (severe 15%), infusion reactions ≈ 4% |
| S6 | Schoenfeld DA. Sample-size formula for the proportional-hazards regression model. *Biometrics* 1983;39:499–503 (PMID 6354290). Formula as restated in the Stata [PSS-2] *power logrank* manual, "Methods and formulas" | Required number of events |
| S7 | NCI CTCAE v5.0 — https://dctd.cancer.gov/research/ctep-trials/trial-development | AE grade scale 1–5 |
| S8 | HGNC, the HUGO Gene Nomenclature Committee — https://www.genenames.org (CC0) | The nine gene symbols of the panel (§5.6) |
| S9 | HGVS nomenclature — https://hgvs-nomenclature.org (CC0) | The form of a protein change, written in this demo's one-letter short form (`data-spec.md` F20) |
| S10 | UniProtKB, UniProt Consortium — https://www.uniprot.org (CC BY 4.0): canonical sequences of the nine panel genes, accessions in `data-spec.md` §6.3 | Protein lengths and the reference residue of every candidate change (§5.6). No frequency is taken from it |
