/**
 * The trial's saved groups, kept in localStorage under `cl-saved-groups`, for the explore page
 * only: the rules of `savedList.ts` with the trial's engine check and canonical form. The cohort's
 * search page keeps its own list under another key (`rwd/exploreStore.ts`): this one would drop
 * the cohort's groups as not valid.
 */
import { canonicalize, validate, type Group } from '../../engine/query/index.ts';
import { savedGroups, type OpResult as Result, type SavedGroup, type Store } from './savedList.ts';

export {
  cleanName,
  NAME_MAX,
  nameProblem,
  SAVED_MAX,
  SAVED_VERSION,
  type Failure,
  type NameProblem,
  type OpError,
  type Problem,
  type Store,
} from './savedList.ts';

export const SAVED_KEY = 'cl-saved-groups';

export type Saved = SavedGroup<Group>;
export type OpResult = Result<Group>;

/** The canonical form of a group ('' when it is not valid). */
export function keyOf(group: unknown): string {
  const r = canonicalize(group);
  return r.ok ? r.key : '';
}

export const TRIAL_SAVED = savedGroups<Group>({
  key: SAVED_KEY,
  valid: (g): g is Group => validate(g).length === 0,
  keyOf,
});

export const LOCAL_STORE: Store = TRIAL_SAVED.local;
export const parseSaved = TRIAL_SAVED.parse;
export const serialize = TRIAL_SAVED.serialize;
export const loadSaved = TRIAL_SAVED.load;
export const sameAs = TRIAL_SAVED.sameAs;
export const createSaved = TRIAL_SAVED.create;
export const updateSaved = TRIAL_SAVED.update;
export const renameSaved = TRIAL_SAVED.rename;
export const removeSaved = TRIAL_SAVED.remove;
