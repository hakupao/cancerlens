'use client';

/**
 * The lookup tables and reference data of a specification part, as a section that opens and
 * closes (`refdata.ts` builds the tables from the objects the engines run), and the links a rule
 * cell makes to them. Following a link opens the section, brings the table (or the row of an
 * operation or a codelist) into view and gives it the focus; the table then offers the way back
 * to the cell the reader came from.
 */
import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollBox } from '../components/ScrollBox';
import {
  cellRefs,
  refRowId,
  refTables,
  refTarget,
  type CellRef,
  type RefPart,
  type RefTable,
} from './refdata';

interface Jump {
  /** The table, and the row inside it (null: the table's heading). */
  table: string;
  row: string | null;
  /** The link the reader followed, and the variable of its row. */
  from: string;
  variable: string;
}

interface RefNav {
  part: RefPart;
  open: boolean;
  setOpen: (open: boolean) => void;
  jump: Jump | null;
  go: (j: Jump) => void;
  back: () => void;
}

const Ctx = createContext<RefNav | null>(null);

/** Bring an element into view under the sticky shell and focus it. */
function show(id: string) {
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
  return true;
}

/** The state shared by a part's rule cells and its reference section. */
export function RefProvider({ part, children }: { part: RefPart; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [jump, setJump] = useState<Jump | null>(null);
  // the element to show once the section is drawn (a ref: showing it is not a state change)
  const pending = useRef<string | null>(null);
  // another part (the reader chose another layer): closed, nowhere to go back to
  const [forPart, setForPart] = useState(part);
  if (forPart !== part) {
    setForPart(part);
    setOpen(false);
    setJump(null);
  }
  // once the section is drawn, the target gets the view and the focus
  useEffect(() => {
    if (!jump) pending.current = null;
    else if (pending.current && show(pending.current)) pending.current = null;
  });
  const value: RefNav = {
    part,
    open,
    setOpen: (o) => {
      setOpen(o);
      if (!o) setJump(null);
    },
    jump,
    go: (j) => {
      setOpen(true);
      setJump(j);
      pending.current = j.row ?? `${j.table}-title`;
    },
    back: () => {
      const from = jump?.from;
      setJump(null);
      if (from && !show(from)) document.getElementById(`${part}-ref-toggle`)?.focus();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const ROW_TARGET = new Set<CellRef['kind']>(['ct', 'ops']);

/** A rule cell's text with its references as links (plain text when it has none). */
export function RefCell({
  column,
  text,
  variable,
  idBase,
}: {
  column: string;
  text: string;
  variable: string;
  idBase: string;
}) {
  const nav = useContext(Ctx);
  const t = useTranslations('pipeline.ref');
  const refs = nav ? cellRefs(column, text) : [];
  if (!nav || refs.length === 0) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  refs.forEach((ref, k) => {
    const table = refTarget(nav.part, ref);
    // an unresolved reference stays text; the unit tests require there are none
    if (!table) return;
    parts.push(text.slice(at, ref.at[0]));
    const id = `${idBase}-${k}`;
    parts.push(
      <button
        key={id}
        id={id}
        type="button"
        className="cl-linkbtn cl-pipe__ref"
        title={t('follow', { name: ref.name })}
        data-ref-kind={ref.kind}
        data-ref-target={table}
        onClick={() =>
          nav.go({
            table,
            row: ROW_TARGET.has(ref.kind) ? refRowId(table, ref.name) : null,
            from: id,
            variable,
          })
        }
      >
        {text.slice(ref.at[0], ref.at[1])}
      </button>,
    );
    at = ref.at[1];
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

/** The section of a part's reference tables. */
export function RefSection() {
  const nav = useContext(Ctx)!;
  const t = useTranslations('pipeline.ref');
  const tables = refTables(nav.part);
  const bodyId = `${nav.part}-ref-body`;
  return (
    <section
      className="cl-pipe__refs"
      aria-labelledby={`${nav.part}-ref-toggle`}
      data-testid="refs"
    >
      <h4 className="cl-pipe__gtitle">
        <button
          type="button"
          id={`${nav.part}-ref-toggle`}
          className="cl-linkbtn cl-pipe__reftoggle"
          aria-expanded={nav.open}
          aria-controls={bodyId}
          onClick={() => nav.setOpen(!nav.open)}
          data-testid="refs-toggle"
        >
          {t('title')}
        </button>{' '}
        <span>{t('count', { count: tables.length })}</span>
      </h4>
      {nav.open ? (
        <div id={bodyId} className="cl-pipe__refbody">
          <p className="cl-panel__cap">{t('caption')}</p>
          {tables.map((tb) => (
            <RefTableView key={tb.id} table={tb} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function RefTableView({ table }: { table: RefTable }) {
  const nav = useContext(Ctx)!;
  const t = useTranslations('pipeline.ref');
  const here = nav.jump?.table === table.id ? nav.jump : null;
  return (
    <div className="cl-pipe__reftable" data-testid="ref-table" data-ref={table.id}>
      <div className="cl-pipe__bar">
        <h5 className="cl-pipe__stitle" id={`${table.id}-title`} tabIndex={-1}>
          {t(`kind.${table.kind}`, { name: table.name ?? '' })}
        </h5>
        {here ? (
          <button type="button" className="cl-linkbtn" onClick={nav.back} data-testid="ref-back">
            {t('back', { variable: here.variable })}
          </button>
        ) : null}
      </div>
      {table.description ? (
        <p className="cl-panel__cap" lang="en">
          {table.description}
        </p>
      ) : null}
      <ScrollBox className="cl-pipe__scroll" labelledBy={`${table.id}-title`}>
        <table className="cl-table cl-pipe__table" id={table.id}>
          <thead>
            <tr>
              {table.header.map((h) => (
                <th key={h} scope="col">
                  {t(`col.${h}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody lang="en">
            {table.rows.map((r, i) => (
              <tr key={i} id={refRowId(table.id, r[0]!)} tabIndex={-1}>
                <th scope="row">
                  <code>{r[0]}</code>
                </th>
                {r.slice(1).map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
    </div>
  );
}
