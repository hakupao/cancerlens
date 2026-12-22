'use client';

/**
 * Saved groups: save the draft under a name, and for each saved group its count, "In use" when
 * it is the current group, and Use / Update / Rename / Delete. Delete asks first (a modal dialog);
 * the focus then goes to the next saved group (or the previous one, or the name box when none is
 * left). Every failure is one sentence on the page; nothing throws.
 *
 * One panel for the trial's explore page and the cohort's search page: what is theirs (the list
 * and its actions, how a group is counted, the words of a count) comes in as a `SavedHost`, as
 * the builder's `BuilderHost`. The cohort's is folded (`fold`): one row of a fixed height from the
 * first paint, so the charts below start at the same place whatever is saved; a click opens it.
 */
import { useTranslations } from 'next-intl';
import { AlertDialog } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Prepared } from '../../engine/query/index.ts';
import { ErrorLine } from './Inputs';
import { NAME_MAX, SAVED_MAX, type NameProblem, type SavedGroup } from './savedList.ts';
import type { Notice, SavedUi } from './savedUi.ts';

/** What a page gives its panel of saved groups. Kept the same object between renders: the counts
 * are worked out again when `count` changes. */
export interface SavedHost<G> {
  /** The list, the last notice and the actions (the page's own store). */
  ui: SavedUi<G>;
  /** The patients of a saved group; null when the engine refuses it. */
  count: (prepared: Prepared, group: G) => number | null;
  /** A number of patients in words. */
  patients: (n: number) => string;
  /** Folded to one row until the reader opens it (never stored: each visit starts folded);
   * `savedAs`: the row's words for the saved group the draft is. */
  fold?: { savedAs: (name: string) => string };
}

const NAME_PROBLEMS = new Set<string>(['nameEmpty', 'nameLong', 'nameTaken']);

export function SavedPanel<G>({
  host,
  draftGroup,
  draftKey,
  currentKey,
  prepared,
}: {
  host: SavedHost<G>;
  /** The draft as JSON (valid or not). */
  draftGroup: unknown;
  /** Canonical form of the draft, or null when it is not valid. */
  draftKey: string | null;
  currentKey: string | null;
  prepared: Prepared | null;
}) {
  const t = useTranslations('explore.saved');
  const { ui, count, fold } = host;
  const saved = ui.use((s) => s.saved);
  const loaded = ui.use((s) => s.loaded);
  const unavailable = ui.use((s) => s.unavailable);
  const notice = ui.use((s) => s.notice);
  const [open, setOpen] = useState(!fold);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<NameProblem | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<SavedGroup<G> | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<string, HTMLElement>());
  const focusAfter = useRef<string | null>(null);
  /** Where the focus goes when the delete dialog closes. */
  const afterDialog = useRef<string | null>(null);
  const focusTo = (id: string) => (id === '' ? nameRef.current : buttons.current.get(id))?.focus();
  const uid = useId();

  // read on mount; read again when another tab writes the list
  useEffect(() => {
    ui.read();
    const on = (e: StorageEvent) => {
      if (e.key === ui.key || e.key === null) ui.read();
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [ui]);

  useEffect(() => {
    const id = focusAfter.current;
    if (id === null) return;
    focusAfter.current = null;
    focusTo(id);
  });

  const full = saved.length >= SAVED_MAX;
  // nothing is saved before the data is there to count it
  const ready = prepared !== null;
  const canSave = ready && draftKey !== null && !full && !unavailable;
  const save = () => {
    const r = ui.create(name, draftGroup);
    if (r.ok) {
      setName('');
      setNameError(null);
    } else setNameError(NAME_PROBLEMS.has(r.error) ? (r.error as NameProblem) : null);
  };
  const nameErrId = `${uid}-name-err`;
  // the saved groups' forms and sizes change only with the list or the data, not with every edit
  const keys = useMemo(() => new Map(saved.map((s) => [s.id, ui.keyOf(s.group)])), [saved, ui]);
  const draftName = draftKey ? saved.find((s) => keys.get(s.id) === draftKey)?.name : undefined;
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    if (prepared && open)
      for (const s of saved) {
        const n = count(prepared, s.group);
        if (n !== null) m.set(s.id, n);
      }
    return m;
  }, [saved, prepared, open, count]);

  const body = (
    <>
      {open ? <p className="cl-panel__cap">{t('caption')}</p> : null}
      {open ? (
        <form
          className="cl-xsave"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) save();
          }}
        >
          <label htmlFor={`${uid}-name`} className="cl-xsave__label">
            {t('name')}
          </label>
          <div className="cl-xsave__row">
            <input
              ref={nameRef}
              id={`${uid}-name`}
              type="text"
              className="cl-xin"
              value={name}
              maxLength={NAME_MAX * 2}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrId : undefined}
              disabled={unavailable}
              data-testid="x-save-name"
            />
            <button type="submit" className="cl-button" disabled={!canSave} data-testid="x-save">
              {t('saveNew')}
            </button>
          </div>
          {nameError ? (
            <ErrorLine id={nameErrId} text={t(`problem.${nameError}`)} slot="name" />
          ) : null}
          {full ? (
            <p className="cl-xnote" data-testid="x-saved-full">
              {t('full')}
            </p>
          ) : null}
        </form>
      ) : null}
      {/* always there, folded too (then for screen readers only, with what the row shows) */}
      <NoticeLine notice={notice} unavailable={unavailable} folded={!open} />
      {!open ? null : saved.length === 0 ? (
        <p className="cl-xnote" data-testid="x-saved-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="cl-xsaved" aria-label={t('list')}>
          {saved.map((s) => {
            const k = keys.get(s.id);
            return (
              <SavedItem
                host={host}
                key={s.id}
                item={s}
                count={counts.get(s.id)}
                inUse={k === currentKey}
                isDraft={k === draftKey}
                canUpdate={ready && draftKey !== null && draftKey !== k}
                editing={editing === s.id}
                onEdit={(on) => {
                  setEditing(on ? s.id : null);
                  if (!on) focusAfter.current = `rename:${s.id}`;
                }}
                ready={ready}
                // the group's name takes the focus: Update turns itself off, and the reader
                // hears which group changed
                onUpdate={() => {
                  focusAfter.current = `name:${s.id}`;
                  ui.update(s, draftGroup);
                }}
                onUse={() => {
                  focusAfter.current = `name:${s.id}`;
                  ui.apply(s);
                }}
                onDelete={() => setConfirm(s)}
                buttons={buttons}
              />
            );
          })}
        </ul>
      )}
    </>
  );
  return (
    <section
      className={`cl-panel cl-explore__saved${fold ? ' cl-xfold' : ''}`}
      aria-labelledby={`${uid}-title`}
      data-testid="x-saved"
    >
      {fold ? (
        <>
          <FoldRow
            open={open}
            onToggle={() => {
              setOpen(!open);
              setEditing(null);
            }}
            uid={uid}
            n={loaded && !unavailable ? saved.length : null}
            as={draftName === undefined ? '' : fold.savedAs(draftName)}
            problem={readProblem(t, notice, unavailable)}
          />
          <div className={open ? 'cl-xfold__body is-open' : 'cl-xfold__body'} id={`${uid}-body`}>
            {body}
          </div>
        </>
      ) : (
        <>
          <header className="cl-panel__head">
            <h2 className="cl-panel__title" id={`${uid}-title`}>
              {t('title')}
            </h2>
            <span className="cl-xnote" data-testid="x-saved-count">
              {t('count', { n: saved.length })}
            </span>
          </header>
          {body}
        </>
      )}
      <AlertDialog.Root
        open={confirm !== null}
        onOpenChange={(o) => {
          if (o) return;
          if (afterDialog.current === null && confirm) afterDialog.current = `delete:${confirm.id}`;
          setConfirm(null);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="cl-scrim" />
          <AlertDialog.Content
            className="cl-dialog"
            data-testid="x-confirm"
            onCloseAutoFocus={(e) => {
              // deleted: the next saved group (or the previous, or the name box); cancelled: the
              // Delete button it was opened from
              e.preventDefault();
              const id = afterDialog.current;
              afterDialog.current = null;
              if (id !== null) requestAnimationFrame(() => focusTo(id));
            }}
          >
            <AlertDialog.Title className="cl-dialog__title">
              {confirm ? t('confirmTitle', { name: confirm.name }) : null}
            </AlertDialog.Title>
            <AlertDialog.Description className="cl-dialog__body">
              {t('confirmBody')}
            </AlertDialog.Description>
            <div className="cl-dialog__actions">
              <AlertDialog.Cancel className="cl-tbtn" data-testid="x-confirm-cancel">
                {t('cancel')}
              </AlertDialog.Cancel>
              <AlertDialog.Action
                className="cl-button"
                onClick={() => {
                  if (!confirm) return;
                  const at = saved.findIndex((x) => x.id === confirm.id);
                  if (ui.remove(confirm).ok) {
                    const rest = saved.filter((x) => x.id !== confirm.id);
                    const next = rest[Math.min(at, rest.length - 1)];
                    afterDialog.current = next ? `use:${next.id}` : '';
                  } else afterDialog.current = `delete:${confirm.id}`;
                }}
                data-testid="x-confirm-delete"
              >
                {t('delete')}
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </section>
  );
}

type T = ReturnType<typeof useTranslations<'explore.saved'>>;

/** What was wrong when the list was read, in one sentence ('' when nothing was). The only problem
 * a folded panel shows: a refused change is told where it was made. */
function readProblem(t: T, notice: Notice | null, unavailable: boolean): string {
  if (unavailable) return t('problem.unavailable');
  if (notice?.kind === 'read')
    return notice.problem.kind === 'discarded'
      ? t('problem.discarded')
      : t('problem.dropped', { count: notice.problem.count });
  return '';
}

/** The same, or why a change was refused (a problem of the name is shown at its input). */
function problemText(t: T, notice: Notice | null, unavailable: boolean): string {
  const read = readProblem(t, notice, unavailable);
  if (read) return read;
  if (notice?.kind === 'failed' && !NAME_PROBLEMS.has(notice.error))
    return t(`problem.${notice.error}`, { name: notice.name ?? '' });
  return '';
}

function NoticeLine({
  notice,
  unavailable,
  folded,
}: {
  notice: Notice | null;
  unavailable: boolean;
  folded: boolean;
}) {
  const t = useTranslations('explore.saved');
  const problem = (folded ? readProblem : problemText)(t, notice, unavailable);
  const done =
    !folded && notice?.kind === 'done' ? t(`done.${notice.what}`, { name: notice.name }) : '';
  const text = problem || done;
  return (
    <p
      className={folded ? 'cl-sr-only' : problem ? 'cl-xnotice cl-xnotice--bad' : 'cl-xnotice'}
      role="status"
      data-testid="x-notice"
      data-bad={problem ? true : undefined}
    >
      {problem ? <span aria-hidden="true">⚠ </span> : null}
      {text}
    </p>
  );
}

/** The row of a folded panel: its title, the saved group the draft is, a problem, how many are
 * saved; one line of a fixed height whatever it says (the middle is cut with an ellipsis). */
function FoldRow({
  open,
  onToggle,
  uid,
  n,
  as,
  problem,
}: {
  open: boolean;
  onToggle: () => void;
  uid: string;
  /** null: not read yet, or it cannot be read. */
  n: number | null;
  /** The saved group the draft is, in words ('' when it is none). */
  as: string;
  problem: string;
}) {
  const t = useTranslations('explore.saved');
  // open, the sentence is in the panel
  const bad = open ? '' : problem;
  return (
    <h2 className="cl-xfold__head">
      <button
        type="button"
        className="cl-xfold__btn"
        aria-expanded={open}
        aria-controls={`${uid}-body`}
        onClick={onToggle}
        data-testid="x-saved-toggle"
      >
        <span className="cl-panel__title" id={`${uid}-title`}>
          {t('title')}
        </span>
        <span className="cl-xfold__mid">
          {bad ? (
            <span className="cl-xfold__bad" title={bad} data-testid="x-saved-problem">
              <span aria-hidden="true">⚠ </span>
              <span className={as ? 'cl-sr-only' : undefined}>{bad}</span>
            </span>
          ) : null}
          {as ? (
            <span className="cl-xfold__as" title={as} data-testid="x-saved-as">
              {as}
            </span>
          ) : null}
        </span>
        <span className="cl-xfold__n" data-testid="x-saved-count">
          {t('count', { n: n ?? '–' })}
        </span>
      </button>
    </h2>
  );
}

function SavedItem<G>({
  host,
  item,
  count,
  inUse,
  isDraft,
  canUpdate,
  ready,
  editing,
  onEdit,
  onUpdate,
  onUse,
  onDelete,
  buttons,
}: {
  host: SavedHost<G>;
  item: SavedGroup<G>;
  count: number | undefined;
  inUse: boolean;
  isDraft: boolean;
  canUpdate: boolean;
  /** The data is there (a group can be used). */
  ready: boolean;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onUpdate: () => void;
  onUse: () => void;
  onDelete: () => void;
  buttons: React.RefObject<Map<string, HTMLElement>>;
}) {
  const t = useTranslations('explore.saved');
  const [draftName, setDraftName] = useState(item.name);
  const [err, setErr] = useState<NameProblem | null>(null);
  const uid = useId();
  const reg = (k: string) => (el: HTMLElement | null) => {
    if (el) buttons.current.set(`${k}:${item.id}`, el);
    else buttons.current.delete(`${k}:${item.id}`);
  };
  return (
    <li
      className={inUse ? 'cl-xsaved__item is-inuse' : 'cl-xsaved__item'}
      data-testid="x-saved-item"
      data-id={item.id}
      data-inuse={inUse || undefined}
    >
      <div className="cl-xsaved__top">
        {editing ? (
          <div className="cl-xsaved__rename">
            <input
              type="text"
              className="cl-xin"
              value={draftName}
              aria-label={t('newName')}
              aria-invalid={err ? true : undefined}
              aria-describedby={err ? `${uid}-err` : `${uid}-hint`}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setDraftName(e.target.value);
                setErr(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const r = host.ui.rename(item, draftName);
                  if (r.ok) onEdit(false);
                  else if (NAME_PROBLEMS.has(r.error)) setErr(r.error as NameProblem);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraftName(item.name);
                  setErr(null);
                  onEdit(false);
                }
              }}
              data-testid="x-rename-input"
            />
            <p className="cl-xnote" id={`${uid}-hint`}>
              {t('renameHint')}
            </p>
            {err ? <ErrorLine id={`${uid}-err`} text={t(`problem.${err}`)} slot="name" /> : null}
          </div>
        ) : (
          <span
            ref={reg('name')}
            tabIndex={-1}
            className="cl-xsaved__name"
            data-testid="x-saved-name"
          >
            {item.name}
          </span>
        )}
        <span className="cl-xsaved__n" data-testid="x-saved-n" data-count={count ?? ''}>
          {count !== undefined ? host.patients(count) : null}
        </span>
      </div>
      <div className="cl-xsaved__marks">
        {inUse ? (
          <span className="cl-xmark" data-testid="x-saved-inuse">
            {t('inUse')}
          </span>
        ) : null}
        {isDraft && !inUse ? (
          <span className="cl-xmark cl-xmark--quiet" data-testid="x-saved-editing">
            {t('editing')}
          </span>
        ) : null}
      </div>
      <div className="cl-xsaved__actions">
        <button
          ref={reg('use')}
          type="button"
          className="cl-tbtn"
          disabled={!ready}
          aria-label={t('useLabel', { name: item.name })}
          onClick={onUse}
          data-testid="x-saved-use"
        >
          {t('use')}
        </button>
        <button
          type="button"
          className="cl-tbtn"
          disabled={!canUpdate}
          aria-label={t('updateLabel', { name: item.name })}
          title={t('updateLabel', { name: item.name })}
          onClick={onUpdate}
          data-testid="x-saved-update"
        >
          {t('update')}
        </button>
        <button
          ref={reg('rename')}
          type="button"
          className="cl-tbtn"
          aria-label={t('renameLabel', { name: item.name })}
          aria-expanded={editing}
          onClick={() => {
            setDraftName(item.name);
            setErr(null);
            onEdit(!editing);
          }}
          data-testid="x-saved-rename"
        >
          {t('rename')}
        </button>
        <button
          ref={reg('delete')}
          type="button"
          className="cl-tbtn"
          aria-label={t('deleteLabel', { name: item.name })}
          onClick={onDelete}
          data-testid="x-saved-delete"
        >
          {t('delete')}
        </button>
      </div>
    </li>
  );
}
