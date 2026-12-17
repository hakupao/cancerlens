# OSKELAN-RW — Real-World Cohort Data Specification (SRC → CDM → ANL)

The **OSKELAN Real-World Oncology Cohort** (`OSKELAN-RW`) is a fictional observational cohort with
fully **synthetic data**: 2,600 patients with advanced lung, breast, prostate or kidney cancer,
recorded by two fictional hospital systems from the date of advanced diagnosis to a fixed data
cut-off. No real patient, hospital, clinician, study or database is behind it. Every number below
is a design choice of this project: rounded values chosen to look plausible, not taken from any
publication, registry or population. No treatment is built to be better than another; differences
between cancers and subgroups are descriptive only.

The data is generated from a fixed seed and is fully reproducible. It is kept apart from the
ORVANTA-301 trial ([`data-spec.md`](data-spec.md)): its own generator, seed, random streams,
golden fingerprints and conformance rules, under `src/pipeline/rwd/`.

| Layer   | What it is                                                                             | Code                           |
| ------- | -------------------------------------------------------------------------------------- | ------------------------------ |
| **SRC** | The flat exports of hospital system A and hospital system B, each in its own format    | `src/pipeline/rwd/generate.ts` |
| **CDM** | OMOP-style tables with this project's own demo concept ids; treatment lines derived    | `src/pipeline/rwd/cdm.ts`      |
| **ANL** | Analysis datasets in the shape of ADaM: `ADSL`, `ADTTE` (rwOS, rwTTNT, rwTTD), `ADLOT` | `src/pipeline/rwd/analysis.ts` |

The machine-readable part (demo vocabulary, regimen classes, columns of every table, value maps,
mapping rules, analysis variables) is [`spec/rwd.json`](../spec/rwd.json).

## 1. Cohort

| Item         | Value                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N            | 2,600 (a constant: the generator creates patients who already meet the entry rule)                                                                                     |
| Cancers      | Non-small cell lung cancer (NSCLC) 35% (910), breast 25% (650), prostate 20% (520), renal cell (kidney) 20% (520)                                                      |
| Index date   | The date of the advanced (metastatic or unresectable) diagnosis                                                                                                        |
| Index window | 2017-01-01 to 2023-12-31; yearly weights 2017→2023: 8, 10, 12, 14, 16, 18, 22 (%)                                                                                      |
| Entry rule   | Age 18 or over; an advanced diagnosis in a hospital system; at least one visit on the index date or in the 75 days before it. Nothing is required after the index date |
| Data cut-off | 2025-06-30 (a constant)                                                                                                                                                |
| Sources      | Hospital system A (55%), hospital system B (45%); no names, no places                                                                                                  |

Nothing after the index date is a condition of entry, so no patient has to survive or come back to
be included.

## 2. Patients and disease

All values are design choices.

**Age at index**: median 68 (NSCLC), 60 (breast), 72 (prostate), 64 (kidney); normal, SD 10;
the true age is limited to 30–89. System A exports the birth year only, set to 1 July for the
age (ADSL `AGEIMPFL = Y`, §9), so the derived `AGE` can differ from the true age by one year
either way (30–90 on the published seed). **Sex**: male 60% (NSCLC), 1% (breast), 100% (prostate), 65% (kidney).
**Birth date**: system A gives the birth year only, system B the full date.

**Smoking history**: NSCLC current 25%, former 50%, never 15%, not recorded 10%; the other cancers
current 15%, former 30%, never 25%, not recorded 30%.

**Stage group at initial diagnosis** (share of the cancer's patients; the sources add a sub-stage
letter to about half of the stage groups, which the CDM drops):

| Cancer   | I   | II  | III | IV  | Not recorded |
| -------- | --- | --- | --- | --- | ------------ |
| NSCLC    | 10% | 7%  | 18% | 55% | 10%          |
| Breast   | 18% | 27% | 15% | 30% | 10%          |
| Prostate | 8%  | 22% | 20% | 40% | 10%          |
| Kidney   | 18% | 7%  | 25% | 40% | 10%          |

A stage IV diagnosis is the index date itself. A third of NSCLC stage III
(6 points of the 18) is unresectable at diagnosis, so its index date is the initial diagnosis too.
Every other stage I–III patient reaches the advanced diagnosis 180–1,460 days after the initial
one. When the stage is not recorded, half of the initial diagnoses fall on the index date.

**Histology**: NSCLC adenocarcinoma 65%, squamous 25%, other or not specified 10%; breast ductal
80%, lobular 15%, other 5%; prostate adenocarcinoma 100%; kidney clear cell 80%, papillary 10%,
other 10%.

**Metastasis sites recorded at the index date** (each site independently): NSCLC brain 25%, bone
40%, liver 20%, adrenal 20%; breast bone 60%, liver 30%, lung 30%; prostate bone 60%, distant
lymph nodes 40%, liver 20%; kidney lung 50%, bone 30%, liver 20%, brain 20%. Used for
distributions only.

**Markers** (whether a test was done and its result; "not tested" is never the same as
"negative"). Gene names are plain HGNC symbols; there is no variant-level data.

| Cancer   | Marker                                                                  | Tested                          | Result among the tested                                                                                  |
| -------- | ----------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| NSCLC    | EGFR, ALK (one sample)                                                  | 70% (2017) rising to 90% (2023) | EGFR positive 15% overall (adenocarcinoma 20%, squamous 2%, other 15%); ALK positive 5%, never with EGFR |
| NSCLC    | PD-L1 band                                                              | 60% (2017) rising to 90% (2023) | below 1% 35%, 1–49% 35%, 50% or more 30% (bands only)                                                    |
| Breast   | Receptor subtype                                                        | 95%                             | HR-positive/HER2-negative 65%, HER2-positive 20%, triple-negative 15%                                    |
| Prostate | Hormone status at index                                                 | 100% (clinical assessment)      | hormone-sensitive 60%, castration-resistant 40%                                                          |
| Prostate | Homologous recombination repair genes                                   | 20% (2017) rising to 50% (2023) | alteration found 20%                                                                                     |
| Kidney   | Prognostic group (three-level label of this project, not a named score) | recorded 80%                    | favourable 25%, intermediate 55%, poor 20%                                                               |

**ECOG performance status at index**: not recorded 35%; recorded 0 / 1 / 2 / 3 or more = 30 / 45
/ 18 / 7%.

## 3. Outcome model

| Item           | Model                                                                                                                                                                                                                                                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Death          | Weibull from the index date. Median in months: NSCLC with EGFR or ALK 30, other NSCLC 14; breast HR-positive 48, HER2-positive 50, triple-negative 18; prostate hormone-sensitive 54, castration-resistant 30; kidney favourable 48, intermediate 30, poor 12 (not recorded: intermediate). Shape 1.1 (NSCLC), 1.2 (breast), 1.3 (prostate), 1.0 (kidney) |
| Recorded death | 90% of deaths reach a hospital record; 10% never do. The records of those patients simply stop, so rwOS is censored at their last record and looks better than the truth                                                                                                                                                                                  |
| Transfer out   | Exponential, 6% a year: after it neither system has any record                                                                                                                                                                                                                                                                                            |

## 4. Treatment

Regimens are **classes** grouped by cancer; no medicine is named. Each class is a set of demo
components (`OSK-RX-…`), and each administration is written to the sources as one record per
component. The lines are not stored anywhere in the sources: the CDM derives them (§8).

Share of patients with a first line: NSCLC 85%, breast 95%, prostate 95%, kidney 85%. Probability
of a next line (line 1→2 / 2→3 / 3→4): NSCLC 50/40/30%, breast 60/50/40%, prostate 55/40/25%,
kidney 60/45/30%. At most four lines are planned. Line 1 starts 7–45 days after the index date;
the next line 14–60 days after the planned end of the one before (its last administration can be
up to a cycle earlier, or up to 5 days later because of the visit delay). A line lasts a Weibull time
(shape 1.2) with the class median below, at least one cycle, and is cut by death, transfer or the
cut-off.

**NSCLC** — first line: EGFR-positive → EGFR-targeted therapy; ALK-positive → ALK-targeted
therapy; PD-L1 50% or more (no driver) → immunotherapy alone 50% / chemotherapy with immunotherapy
50%; all others → chemotherapy with immunotherapy 70%, platinum doublet 20%, immunotherapy alone
10%. Later lines (classes not used before; weights renormalised): with EGFR or ALK →
next-generation targeted therapy 50, platinum doublet 30, single-agent chemotherapy 10, other 10;
without → platinum doublet 40, single-agent chemotherapy 40, other 20.

**Breast** — first line: HR-positive/HER2-negative → CDK4/6 inhibitor with endocrine therapy 70%,
endocrine therapy alone 20%, chemotherapy 10%; HER2-positive → anti-HER2 therapy with chemotherapy
90%, other 10%; triple-negative → chemotherapy with immunotherapy. Later lines: HR-positive →
endocrine therapy alone 30, change of endocrine agent 25, antibody–drug conjugate 20,
chemotherapy 20, other 5; HER2-positive → antibody–drug conjugate 50, chemotherapy 35, other 15;
triple-negative → antibody–drug conjugate 45, chemotherapy 40, other 15.

**Prostate** — first line: hormone-sensitive → androgen deprivation with a receptor pathway
inhibitor 60%, androgen deprivation alone 30%, androgen deprivation with taxane chemotherapy 10%;
castration-resistant → receptor pathway inhibitor 50%, taxane chemotherapy 40%, other 10%. Later
lines: with an HRR alteration → PARP inhibitor 30, taxane chemotherapy 30, receptor pathway
inhibitor 20, change of receptor pathway inhibitor 15, other 5; without → taxane chemotherapy 40,
receptor pathway inhibitor 25, change of receptor pathway inhibitor 25, other 10.

**Kidney** — first line: favourable → anti-angiogenic targeted therapy 40%, immunotherapy with
anti-angiogenic therapy 60%; intermediate, poor or not recorded → dual immunotherapy 35%,
immunotherapy with anti-angiogenic therapy 55%, anti-angiogenic targeted therapy 10%. Later lines:
another anti-angiogenic agent 55, mTOR-pathway inhibitor 25, other 20.

The components, cycle length (21 or 28 days) and median duration (3–18 months) of every class are
in `spec/rwd.json` under `cancers.<cancer>.regimens`. Some later classes use only components of an
earlier class (for example endocrine therapy alone after a CDK4/6 inhibitor with endocrine
therapy): the line rules must still see a new line there (§8, R4).

## 5. Follow-up and deliberate data-quality features

| Item                 | Rule                                                                                                                                                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visits on treatment  | One per cycle (21 or 28 days), 0–5 days late; 5% of planned cycles after the first do not happen                                                                                                                                                               |
| Visits off treatment | Every 60–120 days                                                                                                                                                                                                                                              |
| Dose                 | 10% of administrations at 80% of the full dose (not a new line)                                                                                                                                                                                                |
| Long gaps            | One stretch of 181–400 days without any record, inside the follow-up: it starts at least 90 days after the index date and ends at least 30 days before the last record. 13% of the patients followed for 301 days or more have one (about 10% of all patients) |
| Entry visit          | One visit 0–75 days before the index date, and one on an earlier initial diagnosis date                                                                                                                                                                        |

| #   | Feature                                   | Amount                | Where it is handled                                                                                            |
| --- | ----------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Q1  | ECOG not recorded                         | 35%                   | Kept as missing                                                                                                |
| Q2  | Stage at initial diagnosis not recorded   | 10%                   | Kept as missing                                                                                                |
| Q3  | Marker not tested                         | Falls by index year   | Kept; "not tested" is never "negative"                                                                         |
| Q4  | Initial diagnosis dated to the month only | 15% of patients       | CDM: set to the 15th (`osk_date_imputed = D15`), or to the index date when the 15th would be after it (`DIDX`) |
| Q5  | Two source formats                        | Every record          | CDM: value maps and date parsing per system (§6, §7)                                                           |
| Q6  | Visit exported twice                      | 1% of visits          | CDM: exact duplicates removed                                                                                  |
| Q7  | Death never recorded                      | 10% of deaths         | Cannot be repaired; rwOS is biased upwards                                                                     |
| Q8  | Long gap without records                  | About 10% of patients | Kept; a gap over 150 days inside a line splits it (R2)                                                         |
| Q9  | Kidney prognostic group not recorded      | 20%                   | Kept as missing                                                                                                |

## 6. Source exports (SRC)

Both systems were pre-coded to the demo vocabulary for diagnoses, histology and drug components;
everything else differs.

|             | Hospital system A                                                      | Hospital system B                                               |
| ----------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| Tables      | `patient`, `encounter`, `diagnosis`, `biomarker`, `med_admin`, `death` | `pat`, `visit`, `problem`, `lab_test`, `drug_given`, `deceased` |
| Dates       | `YYYY-MM-DD` (`YYYY-MM` when only the month is known)                  | `DD/MM/YYYY` (`MM/YYYY`)                                        |
| Birth       | Year only                                                              | Full date                                                       |
| Sex         | `M` / `F`                                                              | `Male` / `Female`                                               |
| Stage       | `IIIB`                                                                 | `Stage 3B`, `Unknown`                                           |
| Visit type  | `OUTPATIENT`, `TREATMENT`, `INPATIENT`                                 | `Clinic`, `Day unit`, `Ward`                                    |
| ECOG        | `0`…`4`, empty                                                         | `ECOG 0`…`ECOG 4`, `Not recorded`                               |
| Test result | `POSITIVE`, `<1%`, `HR+/HER2-`, …                                      | `Detected`, `TPS <1%`, `HR+ HER2-`, …                           |
| Route       | `IV`, `PO`, `SC`                                                       | not exported                                                    |

The columns of every table are in `spec/rwd.json` (`src`). A test that was not done has no row in
either system.

## 7. CDM

**Structure.** The table and column names are those of the OMOP Common Data Model v5.4
(`person`, `observation_period`, `visit_occurrence`, `condition_occurrence`, `drug_exposure`,
`measurement`, `observation`, `death`, `episode`). **Only the columns this cohort fills are
written**; OMOP columns that would always be empty are left out, and a test requires every written
column to hold a value somewhere. A few columns are this project's own and start with `osk_`
(stage group and its source text, histology, the date imputation flag, the source system).
`episode` holds the derived treatment lines; OMOP's `episode_event` link table is not written,
because the link is given by the dates (every drug exposure lies in exactly one line, §10 RW-C007).
Dates are ISO 8601 text.

**Vocabulary.** Every `*_concept_id` is a concept of this project's demo vocabulary `OSK-DEMO`
(`spec/rwd.json` `vocabulary`), with an explicit id above 2,000,000,000, the range OMOP leaves for
local concepts. They are not standard concepts and none comes from an OMOP vocabulary.

**Mapping rules** (`spec/rwd.json` `mapping.rules`; the value maps are `mapping.values`, and a
source value missing from its map is an error):

| Rule | CDM                                                      | From                                      | Rule                                                                                                                                                                                                                                                     |
| ---- | -------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M01  | `person`                                                 | A `patient`, B `pat`                      | One person per source patient; `person_id` numbers system A first, then B, in source order                                                                                                                                                               |
| M02  | `person.year_of_birth`, `month_of_birth`, `day_of_birth` | A `birth_year`, B `BirthDate`             | System A fills the year only                                                                                                                                                                                                                             |
| M03  | `person.gender_concept_id`                               | `sex`, `Gender`                           | Value map `sex`                                                                                                                                                                                                                                          |
| M04  | `visit_occurrence`                                       | `encounter`, `visit`                      | Value map `visit`; exact duplicates (person, date, visit concept) keep the first                                                                                                                                                                         |
| M05  | `condition_occurrence`                                   | `diagnosis`, `problem`                    | Status (initial, advanced, metastasis) and stage group by value map; a month-only initial diagnosis becomes the 15th (`osk_date_imputed = D15`), or the index date when the 15th would be after it (`DIDX`), so it is never after the advanced diagnosis |
| M06  | `measurement`                                            | `biomarker`, `lab_test`, ECOG fields      | Molecular tests with a value concept; ECOG as `value_as_number`, dated on the index date                                                                                                                                                                 |
| M07  | `observation`                                            | smoking, prognostic group, hormone status | Not recorded = no row                                                                                                                                                                                                                                    |
| M08  | `drug_exposure`                                          | `med_admin`, `drug_given`                 | One row per administered component; `quantity` = dose in % of the full dose; linked to that day's treatment visit                                                                                                                                        |
| M09  | `death`                                                  | `death`, `deceased`                       | Recorded deaths only                                                                                                                                                                                                                                     |
| M10  | `observation_period`                                     | all                                       | From the earliest to the latest dated record of any kind                                                                                                                                                                                                 |
| M11  | `episode`                                                | `drug_exposure`                           | Treatment lines by the rules of §8; `episode_object_concept_id` is the regimen class whose component set equals the line's, otherwise `OSK-REG-UNCLASSIFIED`                                                                                             |

## 8. Treatment lines

The sources only say which component was given on which day. Lines are derived from those
administrations alone (`src/pipeline/rwd/lines.ts`), in date order:

| Rule     | When                                                               | Result                                                                                                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 start | The first administration                                           | Line 1 starts                                                                                                                                                                                                                                                                                  |
| R2 gap   | More than **150 days** since the previous administration           | A new line starts, whatever the components                                                                                                                                                                                                                                                     |
| R3 add   | A component the line has not had                                   | Joins the line's regimen if it comes within **21 days** of the line's start; otherwise a new line starts                                                                                                                                                                                       |
| R4 drop  | Some of the line's components stop for good while the others go on | The remaining components form a new line from the first administration without the dropped ones, **if** that reduced regimen lasts: at least **2 administration dates spanning at least 28 days**, with none of the dropped components coming back before the line would end anyway (R2 or R3) |

Precedence: R2, then R3, then R4; R4 is checked only after the 21-day window of R3. A drop starts
a line only at the administration that follows one which still had the dropped components, so a
reduction that already began inside the 21-day window never starts a new line. A dose
reduction is never a new line (quantities are not read). A single held component that comes back
is not a drop.

R4 exists because a later regimen can use only components of the one before (endocrine therapy
alone after a CDK4/6 inhibitor with endocrine therapy; a receptor pathway inhibitor alone after it
was given with androgen deprivation): without R4, rules R2 and R3 would merge the two lines,
because nothing is added and the pause is shorter than 150 days. The reduced regimens the
generator can produce are: NSCLC chemotherapy with immunotherapy → platinum doublet; breast CDK4/6
inhibitor with endocrine therapy → endocrine therapy alone, anti-HER2 therapy with chemotherapy →
chemotherapy, chemotherapy with immunotherapy → chemotherapy; prostate androgen deprivation with a
receptor pathway inhibitor → receptor pathway inhibitor, androgen deprivation with taxane
chemotherapy → taxane chemotherapy. Every reachable line-to-line transition is a unit test.

**Known limit.** R4 counts any lasting de-escalation as a new line. The generator does not model
maintenance therapy (continuing part of a regimen after induction), which many real-world
algorithms keep in the same line; with this rule it would become a new line.

**Where a patient goes after a line** (the treatment-line flow of the cohort's search page). After
line _n_ a patient goes on to line _n_ + 1, or else to one end, decided in this order, so the ends
exclude each other: a recorded death; records that stopped (the last record more than 180 days
before the data cut-off, with no recorded death: a transfer, a loss to follow-up and a death that
never reached a record look the same, so none of these is named); still followed without a next
line. After line 3 a fourth line is an end of its own. The 180 days: visits off treatment come
every 60 to 120 days (§5), and on the published seed the alive patients' last records fall either
within about 150 days of the cut-off or well beyond 180 days (7 patients between 150 and 180 days,
471 beyond 180). Every patient with a line reaches exactly one end, so the flow is conserved.

**Derived versus generated lines.** On the published seed, about 96% of patients get exactly
the lines the generator planned. The rest fall into three named cases, all consequences of what the
records show: a planned line with no recorded administration (it fell in a long gap or after the
end of records); a line split in two by a gap of more than 150 days without records (R2); a reduced
regimen that ended before it met the R4 threshold, so it stays part of the line before (one patient
has both a split and a merge). They are counted administration by administration in the unit tests.

## 9. Analysis datasets (ANL)

Numeric dates are whole days since 1970-01-01, and `AVAL` is in days, as in the trial's ADaM. The
variables, labels and types are in `spec/rwd.json` (`anl`).

- **ADSL** — one row per patient: source system and identifier, sex, age at index (from the full
  birth date in system B; from 1 July of the birth year in system A, `AGEIMPFL = Y`), cancer,
  histology, initial diagnosis date (`INITDTF = D` when imputed) and stage group, index date and
  year, number of metastasis sites, ECOG, smoking, the cancer's markers (`NOT TESTED` when no test
  was done; empty for markers of other cancers), prognostic group, number of lines and first-line
  class, recorded death, last record date (end of the observation period), cut-off.
- **ADTTE** — time to event:
  - **RWOS** real-world overall survival: index date → recorded death; otherwise censored at the
    last record of any kind.
  - **RWTTNT** real-world time to next treatment (patients with a line): start of line 1 → start
    of line 2, or a recorded death before it; otherwise censored at the last record.
  - **RWTTD*n*** real-world time to treatment discontinuation of line _n_: start of the line →
    the earliest of: one cycle after its last administration (28 days when the components match no
    class), the start of the next line, a recorded death. Censored at the last record when that
    point lies after it.
- **ADLOT** — one row per derived line: components, regimen class (`UNCLASSIFIED` when none
  matches), start, last administration, number of administration dates, duration, whether another
  line follows.

Progression is not modelled, so there is no real-world progression-free survival. Comparing
survival by the number of lines a patient received is deliberately not offered: patients must live
long enough to receive later lines (immortal-time bias).

## 10. Conformance rules

`src/pipeline/rwd/conformance.ts`; ids `RW-<layer><nnn>`. The rules read the dates from the text
themselves and never call the mapping or derivation code. On the published seed: 0 ERROR, 0
WARNING; INFO only for the deliberate source features.

| Id      | Layer   | Severity | Rule                                                                                                                                |
| ------- | ------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| RW-S001 | SRC     | ERROR    | Every source date is valid in its system's format                                                                                   |
| RW-S002 | SRC     | ERROR    | Patient ids are unique; every record names a patient of its system                                                                  |
| RW-S003 | SRC     | ERROR    | Coded values are demo codes; categorical values have a value-map entry                                                              |
| RW-S004 | SRC     | ERROR    | No source date after the cut-off                                                                                                    |
| RW-S005 | SRC     | INFO     | Visits exported twice (Q6)                                                                                                          |
| RW-S006 | SRC     | INFO     | Diagnosis dates known to the month only (Q4)                                                                                        |
| RW-C001 | CDM     | ERROR    | Unique keys; every row names a person; one observation period per person                                                            |
| RW-C002 | CDM     | ERROR    | Every concept id is a demo concept above 2,000,000,000                                                                              |
| RW-C003 | CDM     | ERROR    | Every dated record lies in the person's observation period                                                                          |
| RW-C004 | CDM     | ERROR    | No date after the cut-off or before the birth year; no visit or drug after a recorded death                                         |
| RW-C005 | CDM     | ERROR    | No duplicate visit (person, date, visit concept)                                                                                    |
| RW-C006 | CDM     | ERROR    | Entry rule: one advanced diagnosis, and a visit in the 75 days up to it                                                             |
| RW-C007 | CDM     | ERROR    | Lines numbered 1, 2, … with increasing starts; each starts and ends on a drug exposure; each drug exposure lies in exactly one line |
| RW-C008 | CDM     | ERROR    | An imputed date is an initial diagnosis, on the 15th (D15) or on the index date (DIDX)                                              |
| RW-C009 | CDM     | ERROR    | Exactly the declared columns, each filled somewhere                                                                                 |
| RW-C010 | CDM     | ERROR    | The initial diagnosis is not after the advanced diagnosis                                                                           |
| RW-A001 | ANL     | ERROR    | One ADSL row per patient; exactly the declared variables                                                                            |
| RW-A002 | ANL     | ERROR    | CNSR 0/1, AVAL = ADT − STARTDT ≥ 0, event text matches CNSR, one RWOS each, RWTTNT only for treated patients                        |
| RW-A003 | ANL     | ERROR    | rwTTNT and rwTTD end no later than rwOS                                                                                             |
| RW-A004 | ANL     | ERROR    | ADLOT lines consecutive with increasing starts; NLOT and NEXTLOT agree                                                              |
| RW-A005 | ANL     | ERROR    | DTHFL ⇔ DTHDT ⇔ rwOS event on DTHDT                                                                                                 |
| RW-A006 | ANL     | ERROR    | Markers belong to their cancer; results or NOT TESTED                                                                               |
| RW-X001 | SRC→CDM | ERROR    | Persons, drug exposures, visits (less exact duplicates) and deaths match the sources                                                |
| RW-X002 | CDM→ANL | ERROR    | ADSL identifier, index, death and last-record dates match the CDM                                                                   |
| RW-X003 | CDM→ANL | ERROR    | ADLOT has the CDM's lines                                                                                                           |

## 11. Reproducibility

- **Seed and streams.** Seeded mulberry32 only (the trial's `Rng`); no clock and no
  `Math.random`. A `cohort` stream draws each patient's cancer (an exact 910/650/520/520 split,
  shuffled), system and index date; each patient _i_ has the stream `pt/i` with the children
  `demo`, `dx`, `bio`, `out`, `lot`, `enc`, `dq`. Dates are whole days computed without `Date`.
- **Published seed.** The first seed of a sequential scan from 1 that meets every target of
  [`spec/rwd-targets.json`](../spec/rwd-targets.json) (the design values of §1–§5 widened into
  intervals) with no conformance ERROR; the scan record is
  [`spec/rwd-seed-scan.json`](../spec/rwd-seed-scan.json) and a test repeats it byte for byte.
- **Fingerprints.** One SHA-256 per layer, with the same stable serialization as the trial, in
  `spec/golden/rwd-src.json`, `rwd-cdm.json` and `rwd-anl.json`. `pnpm verify` checks them in three
  time zones and locales; an end-to-end test checks that the browser worker
  (`src/ui/data/rwd.worker.ts`) computes the same three values. The worker sends the analysis
  datasets first, with each patient's visit days alongside, and computes the fingerprints and the
  conformance results afterwards, on the same data: the cohort's pages show the data while the
  footer still says the fingerprints are being checked. Update them only for an intended change:
  `pnpm golden:rwd`.

## 12. Coding systems and licences

Only the demo vocabulary is used: no code from ICD-10, ICD-10-CM, ICD-O, SNOMED CT, ATC or the
OMOP standard vocabularies appears in the data or the specification.

| System                     | Used?                  | Why                                                                                                                                             |
| -------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| OMOP CDM table structure   | Table and column names | The model is published under the Apache License 2.0 ([OHDSI/CommonDataModel](https://github.com/OHDSI/CommonDataModel))                         |
| OMOP standard vocabularies | No                     | The vocabulary content mixes sources with their own licences; the Unlicense of the OHDSI vocabulary repository covers the code, not the content |
| ICD-10 / ICD-10-CM / ICD-O | No                     | No open licence found for redistribution                                                                                                        |
| ICD-11                     | No                     | Its licence forbids adaptation; whether a translated subset counts as one is unclear                                                            |
| SNOMED CT                  | No                     | Requires a licence                                                                                                                              |
| ATC                        | No                     | Copying for commercial purposes and changes are not allowed                                                                                     |
| HGNC gene symbols          | Plain text             | CC0                                                                                                                                             |
| NCI Thesaurus              | Not used               | Would be allowed (CC BY 4.0); a cross-reference column may be added later                                                                       |

These positions were checked in December 2026: on the publishers' own licence pages where they say something (OMOP CDM, ICD-11, SNOMED CT, ATC, HGNC, NCI Thesaurus), otherwise from secondary sources such as community forums and mailing lists (ICD-10, ICD-O, the OMOP vocabulary content). Where no open licence could be confirmed, the system is not used.

## 13. Known simplifications

- Two hospital systems with fixed, clean formats; no free text, no units, no laboratory values.
- Markers are tested once, near the index date. NSCLC without an EGFR / ALK test is treated and
  modelled as having no driver; a breast receptor subtype guides treatment even when the test is
  not in the records; a kidney prognostic group that is not recorded counts as intermediate.
- No progression, no imaging, no hospital admissions other than the day of death; no maintenance
  therapy; at most four planned lines.
- A patient who transfers out leaves both systems for good; a death is either recorded on the true
  date or not at all.
- Treatment does not change survival in the model, and a line is not cut by progression: lines end
  by their drawn duration, death, transfer or the cut-off.
- Some combinations a clinician would not choose can occur (for example a later line that drops
  androgen deprivation); they are kept because they exercise the line rules.
