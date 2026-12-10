import {
  DCUTDT,
  FIRST_RANDOMIZATION,
  GENERATOR_VERSION,
  PLANNED_N,
  SITES,
  STUDYID,
} from './constants.ts';
import { drawBiomarker } from './biomarker.ts';
import { drawCourse } from './course.ts';
import { isoDate } from './dates.ts';
import { applyDoseDelays } from './dosing.ts';
import { applyFixedPoint } from './fixed.ts';
import {
  emptyForms,
  FORM_NAMES,
  renderBiomarker,
  renderPanel,
  renderRandomized,
  renderScreening,
  type Forms,
} from './forms.ts';
import { drawPanel } from './genomics.ts';
import { screenAndRandomize } from './population.ts';
import { Rng } from './rng.ts';
import { drawAdverseEvents } from './safety.ts';
import { drawTumour } from './tumor.ts';

export interface GenerateOptions {
  /** Randomization cap (default 460, study-design §4.2). Smaller values are for fast tests. */
  plannedN?: number;
}

export interface CdashData {
  meta: {
    STUDYID: string;
    seed: number;
    generatorVersion: number;
    plannedN: number;
    DCUTDT: string;
    firstRandomization: string;
    dateFormat: string;
    forms: typeof FORM_NAMES;
    sites: { SITEID: string; COUNTRY: string; REGION: string }[];
  };
  forms: Forms;
}

/**
 * The CDASH layer of ORVANTA-301: every form F01-F21 of data-spec §3, generated in the
 * dependency order of study-design §5 from one integer seed. Pure and synchronous, no clock,
 * no Date objects, no Node APIs: the same seed gives the same JSON in Node and in a browser.
 * Records are grouped by form, in screening order of the subjects.
 */
export function generate(seed: number, options: GenerateOptions = {}): CdashData {
  const plannedN = options.plannedN ?? PLANNED_N;
  const root = new Rng(seed);
  const forms = emptyForms();
  const { screened, randomized } = screenAndRandomize(root, plannedN);
  const bySubject = new Map(randomized.map((s) => [s.index, s]));
  for (const c of screened) {
    renderScreening(forms, c);
    const s = bySubject.get(c.index);
    if (!s) continue;
    const course = drawCourse(root, s);
    const scans = drawTumour(root, s, course);
    const aes = drawAdverseEvents(root, s, course);
    applyDoseDelays(root, s, course, aes);
    renderRandomized(forms, s, course, scans, aes);
    renderPanel(forms, s, drawPanel(root, s));
    renderBiomarker(forms, s, drawBiomarker(root, s, course));
  }
  applyFixedPoint(forms);
  return {
    meta: {
      STUDYID,
      seed,
      generatorVersion: GENERATOR_VERSION,
      plannedN,
      DCUTDT: isoDate(DCUTDT),
      firstRandomization: isoDate(FIRST_RANDOMIZATION),
      dateFormat: 'DD-MON-YYYY (CRF); UN for an unknown day',
      forms: { ...FORM_NAMES },
      sites: SITES.map((s) => ({ ...s })),
    },
    forms,
  };
}
