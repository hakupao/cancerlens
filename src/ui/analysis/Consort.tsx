'use client';

/**
 * The CONSORT diagram, in HTML: boxes are buttons (keyboard and screen readers reach them in
 * reading order, and the end-to-end tests can measure every box). A box opens a small popover with
 * its condition in words, its count and "Set as current group"; after that, a status line says so
 * with Undo for 10 s (the focus on Undo; Undo puts the previous group back and the focus on the
 * box; when the 10 s run out with the focus on Undo, the status line takes it).
 *
 * Every number is an engine result: the tile's flow request (the trunk) and the further aggregate
 * requests (`consort.ts`), all with the whole study as their group.
 */
import { useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  run,
  type AggregateResult,
  type FlowResult,
  type Key,
} from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { Ctx } from '../charts/build/types';
import { msgKey } from '../charts/labels';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { compose } from '../views/registry';
import {
  AUX_KEYS,
  CONSORT_AUX,
  consortModel,
  STUDY,
  type AuxKey,
  type ConsortBox,
  type Reason,
} from './consortModel';
import { useGroupWords } from './words';

export const UNDO_MS = 10_000;
const ARM = 'ADSL.TRT01P';

/** The aux results with the whole study as group, or null while the data loads. */
function useAux(): Record<AuxKey, AggregateResult> | null {
  const prepared = useData((s) => s.prepared);
  return useMemo(() => {
    if (!prepared) return null;
    const out = {} as Record<AuxKey, AggregateResult>;
    for (const k of AUX_KEYS) {
      const r = run(prepared, compose(CONSORT_AUX[k], STUDY));
      if (!r.ok || r.type !== 'aggregate') return null;
      out[k] = r;
    }
    return out;
  }, [prepared]);
}

export function Consort({ result, ctx }: { result: FlowResult; ctx: Ctx }) {
  const t = useTranslations('analysis.consort');
  const aux = useAux();
  const model = useMemo(() => (aux ? consortModel(result, aux) : null), [result, aux]);
  const setGroup = useGroup((s) => s.setGroup);
  const [done, setDone] = useState<{ previous: Group; box: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusTo = useRef<string | null>(null);

  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => {
      if (document.activeElement === undoRef.current) statusRef.current?.focus();
      setDone(null);
    }, UNDO_MS);
    return () => window.clearTimeout(id);
  }, [done]);
  useEffect(() => {
    const id = focusTo.current;
    if (id === null) return;
    focusTo.current = null;
    if (id === 'undo') undoRef.current?.focus();
    else rootRef.current?.querySelector<HTMLElement>(`[data-box="${CSS.escape(id)}"]`)?.focus();
  });

  if (!model) return null;
  const L = ctx.labels;
  const arm = (k: Key) => L.value(ARM, k);
  const label = (b: ConsortBox): string => {
    switch (b.kind) {
      case 'allocated':
        return t('allocated', { arm: arm(b.arm ?? null) });
      case 'received': {
        if (b.value === null) return t('receivedNone');
        return b.value === b.arm
          ? t('receivedSame', { arm: arm(b.value ?? null) })
          : t('receivedOther', { arm: arm(b.value ?? null) });
      }
      case 'treatment':
        return t('treatment', { status: L.value('ADSL.EOTSTT', b.value ?? null) });
      case 'study':
        return t('study', { status: L.value('ADSL.EOSSTT', b.value ?? null) });
      default:
        return t(b.kind);
    }
  };
  const set = (b: ConsortBox) => {
    const previous = useGroup.getState().group;
    if (setGroup(b.group)) {
      setDone({ previous, box: b.id });
      setStatus(t('setDone', { label: label(b), n: L.fmt.int(b.n) }));
      focusTo.current = 'undo';
    } else setStatus(t('notSet'));
  };
  const undo = () => {
    if (!done) return;
    setGroup(done.previous);
    setStatus(t('restored'));
    focusTo.current = done.box;
    setDone(null);
  };
  const B = (b: ConsortBox) => (
    <BoxView
      key={b.id}
      box={b}
      label={label(b)}
      ctx={ctx}
      onSet={set}
      focusUndo={() => (focusTo.current = 'undo')}
    />
  );
  /** A screening failure is stored as the criterion's text (data-spec SCRFREAS): here it is
   * written as what happened (an inclusion criterion not met, an exclusion criterion met). */
  const screenReason = (k: Key) => {
    const key = `screenReason.${msgKey(String(k))}`;
    return k !== null && t.has(key) ? t(key) : L.value('ADSL.SCRFREAS', k);
  };
  const reasons = (title: string, list: Reason[], name: (k: Key) => string) =>
    list.length ? (
      <div className="cl-consort__reasons" data-testid="consort-reasons">
        <div className="cl-consort__reasons-title">{title}</div>
        <ul>
          {list.map((r) => (
            <li key={String(r.key)}>
              <span>{name(r.key)}</span> <span className="cl-consort__rn">{L.fmt.int(r.n)}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <div className="cl-consort" ref={rootRef} data-testid="consort">
      <div
        className="cl-dash__status cl-consort__status"
        role="status"
        data-testid="consort-status"
        ref={statusRef}
        tabIndex={-1}
      >
        {status ? <span>{status}</span> : null}
        {done ? (
          <button
            type="button"
            ref={undoRef}
            className="cl-textbtn"
            onClick={undo}
            data-testid="consort-undo"
          >
            {t('undo')}
          </button>
        ) : null}
      </div>
      <div className="cl-consort__trunk">
        <div className="cl-consort__row">
          {B(model.screened)}
          {model.excluded ? (
            <div className="cl-consort__side">
              {B(model.excluded)}
              {reasons(t('reasonsScreen'), model.excludedReasons, screenReason)}
            </div>
          ) : null}
        </div>
        {B(model.randomized)}
      </div>
      <div className="cl-consort__arms" style={{ ['--arms' as string]: model.arms.length }}>
        {model.arms.map((a) => (
          <section
            key={String(a.key)}
            className="cl-consort__arm"
            aria-label={arm(a.key)}
            data-testid="consort-arm"
          >
            {B(a.allocated)}
            <ConsortGroup title={t('stageReceived')}>{a.received.map((b) => B(b))}</ConsortGroup>
            <ConsortGroup title={t('stageTreatment')}>
              {a.treatment.map(B)}
              {reasons(t('reasonsTreatment'), a.treatmentReasons, (k) =>
                L.value('ADSL.DCTREAS', k),
              )}
            </ConsortGroup>
            <ConsortGroup title={t('stageStudy')}>
              {a.study.map(B)}
              {reasons(t('reasonsStudy'), a.studyReasons, (k) => L.value('ADSL.DCSREAS', k))}
            </ConsortGroup>
            <ConsortGroup title={t('stageAnalysed')}>{a.analysed.map((b) => B(b))}</ConsortGroup>
          </section>
        ))}
      </div>
    </div>
  );
}

function ConsortGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="cl-consort__stage">
      <div className="cl-consort__stage-title">{title}</div>
      <div className="cl-consort__stage-boxes">{children}</div>
    </div>
  );
}

function BoxView({
  box,
  label,
  ctx,
  onSet,
  focusUndo,
}: {
  box: ConsortBox;
  label: string;
  ctx: Ctx;
  onSet: (b: ConsortBox) => void;
  focusUndo: () => void;
}) {
  const t = useTranslations('analysis.consort');
  const words = useGroupWords();
  const [open, setOpen] = useState(false);
  const toUndo = useRef(false);
  const w = words(box.group);
  const n = ctx.labels.fmt.int(box.n);
  const about = useId();
  return (
    <div
      className={`cl-consort__box cl-consort__box--${box.kind}`}
      data-testid="consort-box"
      data-id={box.id}
    >
      {/* "591 patients": the description of a name that is the box's own text */}
      <span id={about} className="cl-sr-only">
        {t('patients', { n })}
      </span>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="cl-consort__btn"
            data-box={box.id}
            data-n={box.n}
            aria-describedby={about}
          >
            {/* the name is what the box shows (WCAG 2.5.3): "Screened n = 591" */}
            <span className="cl-consort__label">{label}</span>{' '}
            <span className="cl-consort__n">{t('n', { n })}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="cl-method cl-consort__pop"
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            onCloseAutoFocus={(e) => {
              // after "Set as current group" the focus goes to Undo, not back to the box
              if (toUndo.current) e.preventDefault();
              toUndo.current = false;
            }}
            data-testid="consort-pop"
          >
            <h4 className="cl-method__title">{label}</h4>
            <p data-testid="consort-pop-n">{t('patients', { n })}</p>
            <p data-testid="consort-pop-condition">
              {w.condition
                ? t('condition', { population: w.population, condition: w.condition })
                : w.population}
            </p>
            <button
              type="button"
              className="cl-button"
              onClick={() => {
                toUndo.current = true;
                focusUndo();
                setOpen(false);
                onSet(box);
              }}
              data-testid="consort-set"
            >
              {t('setGroup')}
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
