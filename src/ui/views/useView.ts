'use client';

/**
 * A tile's link to the registry and the engine: it registers the view, runs its current request
 * with the site's current group (validation and computation timed apart), and publishes the run
 * for the Inspector. The result is derived from (data, group, request), so a change of the
 * current group re-runs every view, edited or not.
 */
import { useEffect, useMemo } from 'react';
import { run, validateRequest, type RunResult } from '../../engine/aggregate/index.ts';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import type { ViewKind } from '../charts/build/index.ts';
import type { PageKey } from '../shell/pages';
import { compose, useViews, type Body, type ViewDef, type ViewRun } from './registry';

export interface ViewState {
  body: Body;
  edited: boolean;
  /** null while the data is loading (or failed). */
  run: ViewRun | null;
}

/** Run a request on the prepared data, timing validation and computation separately. */
export function timedRun(
  prepared: Parameters<typeof run>[0],
  request: Record<string, unknown>,
): ViewRun {
  const t0 = performance.now();
  const errors = validateRequest(request);
  const t1 = performance.now();
  const result: RunResult = errors.length ? { ok: false, errors } : run(prepared, request);
  const t2 = performance.now();
  return {
    request,
    result,
    timing: { validate: t1 - t0, compute: t2 - t1, convert: null, draw: null },
  };
}

export function useView(
  id: string,
  page: PageKey,
  kind: ViewKind,
  title: string,
  original: Body,
  scope: ViewDef['scope'] = null,
  related?: Body[],
): ViewState {
  const register = useViews((s) => s.register);
  const unregister = useViews((s) => s.unregister);
  const setRun = useViews((s) => s.setRun);
  const def = useViews((s) => s.defs[id]);
  const edit = useViews((s) => s.edits[id]);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);

  // Register once per mount; the original request then belongs to the registry (setOriginal).
  useEffect(() => {
    const s = useViews.getState();
    register({ id, page, kind, title, original: s.defs[id]?.original ?? original, scope, related });
    return () => unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // Keep the name in the current language, and the view's own group and related requests.
  useEffect(() => {
    const d = useViews.getState().defs[id];
    if (d && (d.title !== title || d.scope !== scope || d.related !== related))
      register({ ...d, title, scope, related });
  }, [id, title, scope, related, register]);

  const body = edit ?? def?.original ?? original;
  const runGroup = scope?.group ?? group;
  const result = useMemo(
    () => (prepared ? timedRun(prepared, compose(body, runGroup)) : null),
    [prepared, runGroup, body],
  );
  useEffect(() => {
    if (result) setRun(id, result);
  }, [id, result, setRun]);
  return { body, edited: edit !== undefined, run: result };
}
