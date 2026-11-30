'use client';

/**
 * Saved groups: save the draft under a name, and for each saved group its count, "In use" when
 * it is the current group, and Use / Update / Rename / Delete. Delete asks first (a modal dialog);
 * the focus then goes to the next saved group (or the previous one, or the name box when none is
 * left). Every failure is one sentence on the page; nothing throws.
 */
import { useTranslations } from 'next-intl';
import { AlertDialog } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { evaluate, type Prepared } from '../../engine/query/index.ts';
import { ErrorLine } from './Inputs';
import { keyOf, NAME_MAX, SAVED_MAX, type NameProblem, type Saved } from './saved.ts';
import {
  applySaved,
  readSaved,
  saveNew,
  saveRemove,
  saveRename,
  saveUpdate,
  useExplore,
  type Notice,
} from './store';
import { SAVED_KEY } from './saved.ts';

const NAME_PROBLEMS = new Set<string>(['nameEmpty', 'nameLong', 'nameTaken']);

export function SavedPanel({
  draftGroup,
  draftKey,
  currentKey,
  prepared,
}: {
  /** The draft as JSON (valid or not). */
  draftGroup: unknown;
  /** Canonical form of the draft, or null when it is not valid. */
  draftKey: string | null;
  currentKey: string | null;
  prepared: Prepared | null;
}) {
  const t = useTranslations('explore.saved');
  const saved = useExplore((s) => s.saved);
  const unavailable = useExplore((s) => s.unavailable);
  const notice = useExplore((s) => s.notice);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<NameProblem | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Saved | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<string, HTMLElement>());
  const focusAfter = useRef<string | null>(null);
  /** Where the focus goes when the delete dialog closes. */
  const afterDialog = useRef<string | null>(null);
  const focusTo = (id: string) => (id === '' ? nameRef.current : buttons.current.get(id))?.focus();
  const uid = useId();

  // read on mount; read again when another tab writes the list
  useEffect(() => {
    readSaved();
    const on = (e: StorageEvent) => {
      if (e.key === SAVED_KEY || e.key === null) readSaved();
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);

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
    const r = saveNew(name, draftGroup);
    if (r.ok) {
      setName('');
      setNameError(null);
    } else setNameError(NAME_PROBLEMS.has(r.error) ? (r.error as NameProblem) : null);
  };
  const nameErrId = `${uid}-name-err`;
  // the saved groups' sizes change only with the list or the data, not with every edit
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    if (prepared)
      for (const s of saved) {
        const r = evaluate(prepared, s.group);
        if (r.ok) m.set(s.id, r.count);
      }
    return m;
  }, [saved, prepared]);

  return (
    <section
      className="cl-panel cl-explore__saved"
      aria-labelledby={`${uid}-title`}
      data-testid="x-saved"
    >
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id={`${uid}-title`}>
          {t('title')}
        </h2>
        <span className="cl-xnote" data-testid="x-saved-count">
          {t('count', { n: saved.length })}
        </span>
      </header>
      <p className="cl-panel__cap">{t('caption')}</p>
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
      <NoticeLine notice={notice} unavailable={unavailable} />
      {saved.length === 0 ? (
        <p className="cl-xnote" data-testid="x-saved-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="cl-xsaved" aria-label={t('list')}>
          {saved.map((s) => {
            const k = keyOf(s.group);
            return (
              <SavedItem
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
                  saveUpdate(s, draftGroup);
                }}
                onUse={() => {
                  focusAfter.current = `name:${s.id}`;
                  applySaved(s);
                }}
                onDelete={() => setConfirm(s)}
                buttons={buttons}
              />
            );
          })}
        </ul>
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
                  if (saveRemove(confirm)) {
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

function NoticeLine({ notice, unavailable }: { notice: Notice | null; unavailable: boolean }) {
  const t = useTranslations('explore.saved');
  let text = '';
  let bad = false;
  if (unavailable) {
    text = t('problem.unavailable');
    bad = true;
  } else if (notice?.kind === 'done') text = t(`done.${notice.what}`, { name: notice.name });
  else if (notice?.kind === 'read') {
    bad = true;
    text =
      notice.problem.kind === 'discarded'
        ? t('problem.discarded')
        : t('problem.dropped', { count: notice.problem.count });
  } else if (notice?.kind === 'failed' && !NAME_PROBLEMS.has(notice.error)) {
    bad = true;
    text = t(`problem.${notice.error}`, { name: notice.name ?? '' });
  }
  return (
    <p
      className={bad ? 'cl-xnotice cl-xnotice--bad' : 'cl-xnotice'}
      role="status"
      data-testid="x-notice"
      data-bad={bad || undefined}
    >
      {bad && text ? <span aria-hidden="true">⚠ </span> : null}
      {text}
    </p>
  );
}

function SavedItem({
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
  item: Saved;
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
                  const r = saveRename(item, draftName);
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
          {count !== undefined ? t('patients', { n: count }) : null}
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
