'use client';

/**
 * The condition builder: the draft as nested blocks. A block (`and` / `or`) has a switch "all /
 * any", its conditions one per row and four ways to add (a condition, a group of conditions, an
 * exclusion, records of a dataset); an exclusion (`not`) and a record condition (`exists`) are
 * blocks around one node. Every node shows its own count (that node alone ∩ the population,
 * docs/request-protocol.md §1.7). Errors are shown at their inputs (`errors.ts`).
 */
import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import type { NodeCount, Op, Population } from '../../engine/query/index.ts';
import type { Value } from '../../engine/fields.ts';
import { CloseIcon } from '../components/icons';
import { Tooltip } from '../components/Tooltip';
import { unitName, type FieldNames } from '../components/fieldNames';
import {
  addNode,
  canAdd,
  canUnwrapExists,
  canWrap,
  indexDraft,
  isBlock,
  leafField,
  newNode,
  opsFor,
  removeNode,
  setAtLeast,
  setConnective,
  setDataset,
  setField,
  setOp,
  setPopulation,
  setValue,
  unwrapNode,
  wrapNot,
  type AddKind,
  type DNode,
  type Draft,
  type PathIndex,
} from './draft.ts';
import type { DraftUi, Removed } from './draftUi.ts';
import type { InputError, Placed, Slot } from './errors.ts';
import type { FieldSet } from './fieldset.ts';
import {
  Checklist,
  ErrorLine,
  FlagValue,
  OpenList,
  OrdinalEnd,
  Pair,
  readNumber,
  TextValue,
} from './Inputs';
import { FieldPicker } from '../components/FieldPicker';

/**
 * What a page gives its builder: the trial's explore page and the cohort's search page each
 * their own fields, names, store and example, so the builder holds nothing of either.
 */
export interface BuilderHost {
  /** The fields offered (the page's registry). */
  fields: FieldSet;
  /** Field and value names in the reader's language (U1). */
  names: FieldNames;
  /** The editing state and actions (the page's own store). */
  ui: DraftUi;
  /** The populations to choose from, with their names; null: the group has one population,
   * not shown (the cohort's). */
  populations: { list: readonly string[]; name: (p: string) => string } | null;
  /** The empty start's example: its hint and the action that puts it in the draft. */
  example: { hint: string; start: () => void };
  /** A field list section's heading (the cohort's own); null: `explore.builder.sections`. */
  sectionName?: (id: string) => string;
  /** The words of an empty "all of these" block (the cohort's, which has no population); null:
   * `explore.builder.emptyAll`. */
  emptyAll?: string;
}

interface Ctx {
  draft: Draft;
  ix: PathIndex;
  placed: Placed;
  /** Counts by node key (a valid draft with the data loaded), else null. */
  counts: Map<string, NodeCount> | null;
  /** Values of an open category field in the data, for suggestions. */
  suggest: (field: string) => readonly string[];
  /** Unique id prefix. */
  uid: string;
  /** The draft is valid but the data is not there yet: counts read "Loading". */
  pending: boolean;
  /** Field and value names in the reader's language (U1). */
  names: FieldNames;
  host: BuilderHost;
}
const BuilderCtx = createContext<Ctx | null>(null);
const useB = () => useContext(BuilderCtx)!;

const readDate = (s: string) => (s.trim() === '' ? undefined : s.trim());

/** Edit and, after the render, focus a node (or the add button of a block: `add:<key>`). */
function useEdit() {
  const { ui } = useB().host;
  return (next: Draft, focus: string | null = null) => ui.edit(next, focus);
}

/** Take the focus when the store asks for this key. */
function useFocusOn(key: string, ref: React.RefObject<HTMLElement | null>) {
  const { ui } = useB().host;
  const focusKey = ui.use((s) => s.focusKey);
  useEffect(() => {
    if (focusKey !== key || !ref.current) return;
    ref.current.focus();
    ui.focused();
  }, [focusKey, key, ref, ui]);
}

export function Builder({
  draft,
  placed,
  counts,
  suggest,
  pending,
  host,
}: {
  draft: Draft;
  placed: Placed;
  counts: NodeCount[] | null;
  suggest: (field: string) => readonly string[];
  pending: boolean;
  host: BuilderHost;
}) {
  const t = useTranslations('explore');
  const ix = indexDraft(draft);
  const uid = useId();
  const byKey = counts
    ? new Map(
        counts.flatMap((c) => {
          const k = ix.keyOf.get(c.path);
          return k ? [[k, c] as const] : [];
        }),
      )
    : null;
  const names = host.names;
  const pops = host.populations;
  const ctx: Ctx = { draft, ix, placed, counts: byKey, suggest, uid, pending, names, host };
  const popId = `${uid}-pop`;
  return (
    <BuilderCtx.Provider value={ctx}>
      {placed.top.length ? (
        <div className="cl-xtop" role="alert" data-testid="x-top-errors">
          <p>
            <span aria-hidden="true">⚠</span> {t('error.top')}
          </p>
          <ul>
            {placed.top.map((e, i) => (
              <li key={i} data-code={e.code}>
                {t(`code.${e.code}`)} <code>{e.path || e.code}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {pops ? (
        <div className="cl-xpop">
          <label htmlFor={popId}>{t('builder.population')}</label>
          <select
            id={popId}
            className="cl-xin"
            value={typeof draft.population === 'string' ? draft.population : ''}
            onChange={(e) => host.ui.edit(setPopulation(draft, e.target.value as Population), null)}
            data-testid="x-population"
          >
            {pops.list.includes(draft.population as string) ? null : <option value="" />}
            {pops.list.map((p) => (
              <option key={p} value={p}>
                {pops.name(p)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="cl-xb" data-testid="x-builder">
        <NodeView node={draft.where} root />
      </div>
      <RemovedSaid />
    </BuilderCtx.Provider>
  );
}

/** The count beside a node: subjects (and records inside / of an `exists`). */
function Count({ node }: { node: DNode }) {
  const t = useTranslations('explore.builder');
  const { counts, pending } = useB();
  const c = counts?.get(node.key);
  if (!c)
    return (
      <span
        className="cl-xn"
        data-testid="x-count"
        data-subjects=""
        data-pending={pending || undefined}
      >
        {pending ? (
          <>
            <span aria-hidden="true">…</span>
            <span className="cl-sr-only">{t('loading')}</span>
          </>
        ) : null}
      </span>
    );
  return (
    <span
      className="cl-xn"
      data-testid="x-count"
      data-subjects={c.subjects}
      data-records={c.records ?? ''}
      title={t('nodeCountHelp')}
    >
      <span aria-hidden="true">
        {t('subjects', { n: c.subjects })}
        {c.records !== undefined ? (
          <span className="cl-xn__rec"> · {t('records', { n: c.records })}</span>
        ) : null}
      </span>
      <span className="cl-sr-only">
        {t('subjectsLabel', { n: c.subjects })}
        {c.records !== undefined ? `, ${t('records', { n: c.records })}` : ''}
      </span>
    </span>
  );
}

/** The block whose "Add condition" takes the focus after `key` is removed: the nearest block
 * above it that stays (a `not` or `exists` around it goes with it), and its child that goes. */
function survivor(ix: PathIndex, key: string): { block: DNode; child: string } | null {
  let up = ix.parent.get(key);
  let below = key;
  while (up && !isBlock(up)) {
    below = up.key;
    up = ix.parent.get(below);
  }
  return up ? { block: up, child: below } : null;
}

/** The tallest line a removed group of conditions leaves (px; its × is in its first line). A
 * removed condition leaves its whole height. */
const REMOVED_MAX_PX = 160;

function RemoveButton({ node, label }: { node: DNode; label: string }) {
  const { draft, ix, host } = useB();
  return (
    <button
      type="button"
      className="cl-icon-btn"
      aria-label={label}
      title={label}
      onClick={(e) => {
        const up = survivor(ix, node.key);
        const next = removeNode(draft, node.key);
        // the removed row leaves a line of its height in its place: the row below stays where
        // it was, so a second click here does not remove it (B2). The keyboard goes on to
        // "Add condition", as before; a click leaves the focus on the line's Undo, under the
        // pointer, so the page does not scroll to "Add condition" either.
        const at =
          up && isBlock(up.block) ? up.block.kids.findIndex((k) => k.key === up.child) : -1;
        const row = e.currentTarget.closest('li');
        const h = row ? row.getBoundingClientRect().height : 0;
        const place: Removed | null =
          up && at >= 0
            ? {
                block: up.block.key,
                at,
                height: node.t === 'leaf' || node.t === 'raw' ? h : Math.min(h, REMOVED_MAX_PX),
                key: node.key,
                before: draft,
              }
            : null;
        const pointer = e.detail > 0 && place !== null;
        host.ui.remove(next, pointer ? 'removed' : `add:${up?.block.key ?? next.where.key}`, place);
      }}
      data-testid="x-remove"
    >
      <CloseIcon />
    </button>
  );
}

/** A removal said once to screen readers (the line itself is not a live region: it stays). */
function RemovedSaid() {
  const t = useTranslations('explore.builder');
  // keyed by the condition removed: a second removal in a row is said again
  const { ui } = useB().host;
  const removed = ui.use((s) => s.removed?.key ?? null);
  return (
    <p className="cl-sr-only" role="status" data-testid="x-removed-live">
      {removed !== null ? <span key={removed}>{t('removedLine')}</span> : null}
    </p>
  );
}

/** The line left where a condition was removed, until the next edit: what happened, and Undo. */
function RemovedLine({ removed }: { removed: Removed }) {
  const t = useTranslations('explore.builder');
  const undo = useRef<HTMLButtonElement>(null);
  const { ui } = useB().host;
  useFocusOn('removed', undo);
  return (
    <li className="cl-xremoved" style={{ minHeight: removed.height }} data-testid="x-removed">
      <p className="cl-xnote">
        {t('removedLine')}{' '}
        <button
          ref={undo}
          type="button"
          className="cl-linkbtn"
          aria-label={t('undoRemoveLabel')}
          onClick={ui.undo}
          data-testid="x-removed-undo"
        >
          {t('undoRemove')}
        </button>
      </p>
    </li>
  );
}

function WrapNotButton({ node }: { node: DNode }) {
  const t = useTranslations('explore.builder');
  const { draft, ix } = useB();
  const edit = useEdit();
  if (canWrap(ix, node.key) !== null) return null;
  return (
    <Tooltip label={t(ix.scope.get(node.key) ? 'notTipRecords' : 'notTip')}>
      <button
        type="button"
        className="cl-xact"
        onClick={() => {
          const next = wrapNot(draft, node.key);
          edit(next, node.key);
        }}
        data-testid="x-wrap-not"
      >
        {t('wrapNot')}
      </button>
    </Tooltip>
  );
}

function NodeView({ node, root = false }: { node: DNode; root?: boolean }) {
  switch (node.t) {
    case 'and':
    case 'or':
      return <BlockView node={node} root={root} />;
    case 'not':
      return <NotView node={node} root={root} />;
    case 'exists':
      return <ExistsView node={node} root={root} />;
    case 'leaf':
      return root ? <RootWrap node={node} /> : <LeafView node={node} />;
    case 'raw':
      return root ? <RootWrap node={node} /> : <RawView node={node} />;
  }
}

/** A root that is a single condition: the condition, then the add buttons (which put it and the
 * new node in an `and`). */
function RootWrap({ node }: { node: Extract<DNode, { t: 'leaf' | 'raw' }> }) {
  return (
    <div className="cl-xblock cl-xblock--root">
      <div className="cl-xblock__body">
        {node.t === 'leaf' ? <LeafView node={node} /> : <RawView node={node} />}
      </div>
      <AddBar parent={node} />
    </div>
  );
}

function NodeFrame({
  node,
  kind,
  head,
  children,
  foot,
}: {
  node: DNode;
  kind: string;
  head: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const { ix, uid } = useB();
  const headId = `${uid}-${node.key}-h`;
  return (
    <div
      className={`cl-xblock cl-xblock--${kind}`}
      role="group"
      aria-labelledby={headId}
      data-testid="x-node"
      data-kind={kind}
      data-path={ix.pathOf.get(node.key)}
    >
      <div className="cl-xblock__head" id={headId}>
        {head}
      </div>
      <div className="cl-xblock__body">{children}</div>
      {foot}
    </div>
  );
}

function BlockView({ node, root }: { node: Extract<DNode, { t: 'and' | 'or' }>; root: boolean }) {
  const t = useTranslations('explore.builder');
  const tc = useTranslations('explore.count');
  const { draft, ix, host } = useB();
  const edit = useEdit();
  const first = useRef<HTMLButtonElement>(null);
  useFocusOn(node.key, first);
  const up = ix.parent.get(node.key);
  const wrapped = !!up && !isBlock(up);
  const removed = host.ui.use((s) => (s.removed?.block === node.key ? s.removed : null));
  const items = node.kids.map((k) => (
    <li key={k.key}>
      <NodeView node={k} />
    </li>
  ));
  if (removed)
    items.splice(
      Math.min(removed.at, items.length),
      0,
      <RemovedLine key="removed" removed={removed} />,
    );
  return (
    <NodeFrame
      node={node}
      kind={node.t}
      head={
        <>
          <div className="cl-seg" role="group" aria-label={t('connective')}>
            {(['and', 'or'] as const).map((c, i) => (
              <button
                key={c}
                ref={i === 0 ? first : undefined}
                type="button"
                aria-pressed={node.t === c}
                onClick={() => edit(setConnective(draft, node.key, c))}
                data-testid={`x-conn-${c}`}
              >
                {c === 'and' ? t('all') : t('any')}
              </button>
            ))}
          </div>
          <Count node={node} />
          <span className="cl-xblock__tools">
            {/* the condition of a not or an exists: its wrapper has the buttons */}
            {root || wrapped ? null : <WrapNotButton node={node} />}
            {root || wrapped ? null : <RemoveButton node={node} label={t('removeBlock')} />}
          </span>
        </>
      }
      foot={<AddBar parent={node} />}
    >
      {items.length ? <ul className="cl-xlist">{items}</ul> : null}
      {node.kids.length === 0 && up?.t !== 'exists' ? (
        <p className="cl-xnote" data-testid="x-empty">
          {node.t === 'and' ? (host.emptyAll ?? t('emptyAll')) : t('emptyAny')}
        </p>
      ) : null}
      {root && node.t === 'and' && node.kids.length === 0 ? (
        // the empty start: an example of a condition, with the example's own button (D71 C-3)
        <div className="cl-xhint" data-testid="x-empty-hint">
          <p>{host.example.hint}</p>
          <button
            type="button"
            className="cl-textbtn"
            onClick={host.example.start}
            data-testid="x-empty-example"
          >
            {tc('example')}
          </button>
        </div>
      ) : null}
    </NodeFrame>
  );
}

function NotView({ node, root }: { node: Extract<DNode, { t: 'not' }>; root: boolean }) {
  const t = useTranslations('explore.builder');
  const { draft, ix } = useB();
  const edit = useEdit();
  const inExists = ix.scope.get(node.key) !== null;
  // a not that gets the focus (its outer not was taken away): its own "Stop excluding"
  const unwrap = useRef<HTMLButtonElement>(null);
  useFocusOn(node.key, unwrap);
  return (
    <NodeFrame
      node={node}
      kind="not"
      head={
        <>
          <span className="cl-xblock__title">{inExists ? t('notHeadRecords') : t('notHead')}</span>
          <Count node={node} />
          <span className="cl-xblock__tools">
            <button
              ref={unwrap}
              type="button"
              className="cl-xact"
              onClick={() => edit(unwrapNode(draft, node.key), node.kid.key)}
              data-testid="x-unwrap"
            >
              {t('unwrapNot')}
            </button>
            {root ? null : <RemoveButton node={node} label={t('removeBlock')} />}
          </span>
        </>
      }
      foot={
        <>
          <p className="cl-xnote" data-testid="x-not-note">
            {inExists ? t('notNoteRecords') : t('notNote')}
          </p>
          {root ? <AddBar parent={node} /> : null}
        </>
      }
    >
      <NodeView node={node.kid} />
    </NodeFrame>
  );
}

function ExistsView({ node, root }: { node: Extract<DNode, { t: 'exists' }>; root: boolean }) {
  const t = useTranslations('explore.builder');
  const te = useTranslations('explore.error');
  const { draft, ix, placed, uid, host } = useB();
  const edit = useEdit();
  const { pick, recordDatasets } = host.fields;
  const ds = useRef<HTMLSelectElement>(null);
  useFocusOn(node.key, ds);
  const err = placed.at.get(node.key)?.get('atLeast');
  const errId = err ? `${uid}-${node.key}-atLeast` : undefined;
  const n = typeof node.atLeast === 'number' ? node.atLeast : 1;
  return (
    <NodeFrame
      node={node}
      kind="exists"
      head={
        <>
          <span className="cl-xexists">
            {/* one sentence around the two inputs, in each language's order: at least N
                records of the dataset that meet the condition below */}
            {t.rich('exists', {
              n,
              count: () => (
                <TextValue
                  value={node.atLeast}
                  onChange={(v) => edit(setAtLeast(draft, node.key, v))}
                  read={readNumber}
                  label={t('atLeast')}
                  placeholder="1"
                  inputMode="numeric"
                  testId="x-atleast"
                  errId={errId}
                />
              ),
              dataset: () => (
                <select
                  ref={ds}
                  className="cl-xin cl-xin--short"
                  value={node.dataset}
                  aria-label={t('dataset')}
                  onChange={(e) => edit(setDataset(draft, node.key, e.target.value, pick))}
                  data-testid="x-dataset"
                >
                  {/* a dataset that is not offered (only from storage or the console) shows as
                      empty, not as the first option */}
                  {recordDatasets.includes(node.dataset) ? null : <option value={node.dataset} />}
                  {recordDatasets.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              ),
            })}
          </span>
          <Count node={node} />
          <span className="cl-xblock__tools">
            {/* "Exclude": not(exists ...); not on the root or inside a not (double negation) */}
            {root || ix.parent.get(node.key)?.t === 'not' ? null : <WrapNotButton node={node} />}
            {canUnwrapExists(node, pick) ? (
              <button
                type="button"
                className="cl-xact"
                onClick={() => edit(unwrapNode(draft, node.key), node.where.key)}
                data-testid="x-unwrap"
              >
                {t('unwrapExists')}
              </button>
            ) : null}
            {root ? null : <RemoveButton node={node} label={t('removeBlock')} />}
          </span>
          {err && errId ? <ErrorLine id={errId} text={te(err.text)} slot="atLeast" /> : null}
        </>
      }
      foot={root ? <AddBar parent={node} /> : undefined}
    >
      {isBlock(node.where) && node.where.kids.length === 0 ? (
        <p className="cl-xnote">{t('existsAny')}</p>
      ) : null}
      <NodeView node={node.where} />
    </NodeFrame>
  );
}

/** The four "add" buttons of a block, each disabled with its reason at a limit. */
function AddBar({ parent }: { parent: DNode }) {
  const t = useTranslations('explore.builder');
  const { draft, ix, uid, host } = useB();
  const firstRef = useRef<HTMLButtonElement>(null);
  useFocusOn(`add:${parent.key}`, firstRef);
  const scope = ix.scope.get(parent.key) ?? null;
  const datasets = host.fields.recordDatasets;
  // records of a dataset: only where the registry has record datasets (the cohort has none)
  const kinds: AddKind[] =
    scope === null && datasets.length
      ? ['leaf', 'block', 'not', 'exists']
      : ['leaf', 'block', 'not'];
  const blocked = kinds.map((k) => canAdd(draft, ix, parent.key, k));
  const reason = blocked.find((b) => b !== null) ?? null;
  const noteId = `${uid}-${parent.key}-limit`;
  const label: Record<AddKind, string> = {
    leaf: t('addLeaf'),
    block: t('addBlock'),
    not: t('addNot'),
    exists: t('addExists'),
  };
  const add = (kind: AddKind) => {
    const n = newNode(kind, datasets.includes('ADAE') ? 'ADAE' : datasets[0]);
    // focus: the new condition's field; a block's switch; an exclusion's condition; a record
    // condition's dataset
    const focus = n.t === 'not' ? n.kid.key : n.key;
    // a new condition says it is not finished only once the reader has filled it in or left it
    const fresh = n.t === 'leaf' ? [n.key] : n.t === 'not' ? [n.kid.key] : [];
    host.ui.add(addNode(draft, parent.key, n), focus, fresh);
  };
  return (
    <div className="cl-xadd" data-testid="x-addbar">
      {kinds.map((k, i) => {
        const button = (
          <button
            key={k}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            className="cl-tbtn"
            disabled={blocked[i] !== null}
            // only when blocked: an explicit undefined would take the hint's description away
            {...(blocked[i] !== null ? { 'aria-describedby': noteId } : {})}
            onClick={() => add(k)}
            data-testid={`x-add-${k}`}
          >
            + {label[k]}
          </button>
        );
        // what an exclusion and a record condition do, in plain words, on hover and focus (U9)
        const tip =
          k === 'not' ? (scope ? 'notTipRecords' : 'notTip') : k === 'exists' ? 'existsTip' : null;
        return tip ? (
          <Tooltip key={k} label={t(tip)}>
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
      {reason ? (
        <p className="cl-xnote" id={noteId} data-testid="x-limit">
          {reason === 'depth' ? t('limitDepth') : t('limitNodes')}
        </p>
      ) : null}
    </div>
  );
}

function errOf(m: Map<Slot, InputError> | undefined, slot: Slot) {
  return m?.get(slot) ?? null;
}

/** Whether a mouse button or a finger is down: the press may be what takes the focus. A release
 * the window never sees (a native list's popup) ends at the next key. */
let pressed = false;
const RELEASE = ['pointerup', 'pointercancel', 'keydown'] as const;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => void (pressed = true), true);
  for (const e of RELEASE) window.addEventListener(e, () => void (pressed = false), true);
}
/** Run `f` once the current press ends (after its pointerup; the click comes in the same task). */
function afterRelease(f: () => void) {
  const once = () => {
    for (const e of RELEASE) window.removeEventListener(e, once, true);
    f();
  };
  for (const e of RELEASE) window.addEventListener(e, once, true);
}

function LeafView({ node }: { node: Extract<DNode, { t: 'leaf' }> }) {
  const t = useTranslations('explore');
  const tb = useTranslations('explore.builder');
  const tu = useTranslations('builder');
  const { draft, ix, placed, suggest, uid, names, host } = useB();
  const edit = useEdit();
  const { ui, fields } = host;
  const fieldRef = useRef<HTMLButtonElement>(null);
  useFocusOn(node.key, fieldRef);
  const f = leafField(node, fields.pick);
  const scope = ix.scope.get(node.key) ?? null;
  // a condition just added keeps its errors (it is not finished yet) until the reader fills in a
  // value or leaves the row (B3); the count card says the group is not complete meanwhile
  const fresh = ui.use((s) => s.fresh.has(node.key));
  const errs = fresh ? undefined : placed.at.get(node.key);
  const id = (slot: Slot) => `${uid}-${node.key}-${slot}`;
  const e = (slot: Slot) => (errOf(errs, slot) ? id(slot) : undefined);
  const lines: [Slot, InputError][] = errs ? [...errs.entries()] : [];
  const op = (node.op ?? '') as Op;
  const set = (v: unknown) => {
    ui.touch(node.key);
    edit(setValue(draft, node.key, v));
  };
  // the focus left the row (React's focus events come through the field list's portal too, so
  // opening the list is not leaving): after the blur, no focus came back inside
  const inside = useRef(false);
  const onFocus = () => {
    inside.current = true;
  };
  const onBlur = () => {
    inside.current = false;
    if (!fresh) return;
    const later = () =>
      window.setTimeout(() => {
        if (!inside.current) ui.touch(node.key);
      }, 0);
    // a press elsewhere took the focus: the error line moves everything below it down, so it
    // waits for the release, else the button pressed (e.g. "Add condition") slides away from
    // under the pointer and its click is lost
    if (pressed) afterRelease(later);
    else later();
  };
  const range = (typeof node.value === 'object' && node.value !== null ? node.value : {}) as Record<
    string,
    unknown
  >;
  const setEnd = (end: 'min' | 'max', v: unknown) => {
    const next: Record<string, unknown> = { ...range };
    if (v === undefined) delete next[end];
    else next[end] = v;
    set(next);
  };
  // the field and its values by their names in the reader's language (U1); the variable stays
  // in the list's second line and in the inputs' names, the stored values in `data-value`
  const nameOf = (id: string) => names.field(id) ?? fields.pick(id)?.label ?? id;
  const valueName = (v: Value) => (f ? (names.value(f.id, v) ?? String(v)) : String(v));
  const fieldName = f ? `${nameOf(f.id)} (${f.variable})` : '';
  let value: ReactNode = null;
  if (f) {
    const valuesLabel = tb('valuesOf', { field: fieldName });
    if (op === 'in' || op === 'notIn')
      value = f.open ? (
        <OpenList
          value={node.value}
          onChange={set}
          suggestions={suggest(f.id)}
          label={valuesLabel}
          errId={e('value')}
        />
      ) : (
        <Checklist
          field={f}
          value={node.value}
          onChange={set}
          label={valuesLabel}
          errId={e('value')}
          nameOf={valueName}
        />
      );
    else if (op === 'between') {
      const end = (k: 'min' | 'max') =>
        f.kind === 'ordinal' ? (
          <OrdinalEnd
            field={f}
            value={range[k]}
            onChange={(v) => setEnd(k, v)}
            label={`${fieldName} ${tb(k)}`}
            testId={`x-${k}`}
            errId={e(k) ?? e('value')}
            nameOf={valueName}
          />
        ) : (
          <TextValue
            value={range[k]}
            onChange={(v) => setEnd(k, v)}
            read={f.kind === 'date' ? readDate : readNumber}
            label={`${fieldName} ${tb(k)}`}
            placeholder={f.kind === 'date' ? tb('datePlaceholder') : undefined}
            inputMode={f.kind === 'date' ? 'text' : 'decimal'}
            testId={`x-${k}`}
            errId={e(k) ?? e('value')}
          />
        );
      value = (
        <Pair>
          <label className="cl-xpair__end">
            <span>{tb('min')}</span>
            {end('min')}
          </label>
          <label className="cl-xpair__end">
            <span>{tb('max')}</span>
            {end('max')}
          </label>
          {f.unit ? (
            <span className="cl-xnote">{tb('unit', { unit: unitName(f.unit, tu) })}</span>
          ) : null}
        </Pair>
      );
    } else if (op === 'lt' || op === 'gt')
      value = (
        <span className="cl-xpair">
          <TextValue
            value={node.value}
            onChange={set}
            read={readNumber}
            label={`${fieldName} ${tb(`ops.${op}`)}`}
            inputMode="decimal"
            testId="x-num"
            errId={e('value')}
          />
          {f.unit ? (
            <span className="cl-xnote">{tb('unit', { unit: unitName(f.unit, tu) })}</span>
          ) : null}
        </span>
      );
    else if (op === 'is')
      value = <FlagValue value={node.value} onChange={set} label={valuesLabel} />;
  }
  return (
    <div
      className="cl-xleaf"
      data-testid="x-node"
      data-kind="leaf"
      data-path={ix.pathOf.get(node.key)}
      data-field={node.field ?? ''}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div className="cl-xleaf__main">
        <FieldPicker
          field={f}
          sections={fields.sections(scope)}
          onPick={(id) => edit(setField(draft, node.key, id, fields.pick))}
          sectionName={host.sectionName}
          buttonRef={fieldRef}
          label={tb('field')}
          errId={e('field')}
          nameOf={nameOf}
        />
        {f ? (
          <select
            className="cl-xin cl-xop"
            value={op}
            aria-label={`${fieldName} ${tb('op')}`}
            onChange={(ev) => edit(setOp(draft, node.key, ev.target.value as Op))}
            data-testid="x-op"
          >
            {/* an operator that is not offered (only from storage or the console): empty */}
            {opsFor(f).includes(op) ? null : <option value={op} />}
            {opsFor(f).map((o) => (
              <option key={o} value={o}>
                {tb(`ops.${o}`)}
              </option>
            ))}
          </select>
        ) : null}
        {value ? <div className="cl-xleaf__value">{value}</div> : null}
        <span className="cl-xleaf__tools">
          <Count node={node} />
          {ix.parent.get(node.key)?.t === 'not' ? null : <WrapNotButton node={node} />}
          <RemoveButton node={node} label={tb('remove')} />
        </span>
      </div>
      {op === 'notIn' ? <p className="cl-xnote">{tb('notInNote')}</p> : null}
      {lines.map(([slot, err]) => (
        <ErrorLine key={slot} id={id(slot)} text={t(`error.${err.text}`)} slot={slot} />
      ))}
    </div>
  );
}

function RawView({ node }: { node: Extract<DNode, { t: 'raw' }> }) {
  const tb = useTranslations('explore.builder');
  const { ix } = useB();
  let text: string;
  try {
    text = JSON.stringify(node.raw) ?? String(node.raw);
  } catch {
    text = String(node.raw);
  }
  return (
    <div
      className="cl-xleaf cl-xleaf--raw"
      data-testid="x-node"
      data-kind="raw"
      data-path={ix.pathOf.get(node.key)}
    >
      <div className="cl-xleaf__main">
        <code className="cl-xraw">{text}</code>
        <span className="cl-xleaf__tools">
          <RemoveButton node={node} label={tb('remove')} />
        </span>
      </div>
    </div>
  );
}
