'use client';

/**
 * A term with its one-line explanation (the dictionaries' `term.<key>`: `def`, and `match`, the
 * words that name it in that language, technical and plain, separated by `|`).
 *
 * The term is a button with a dotted underline; `aria-describedby` points to the explanation,
 * which is always in the page (a hidden element at the end of the body, so it is not part of the
 * heading's or caption's own text) for assistive technology. It opens on hover
 * (mouse), on keyboard focus and on a tap or click; Esc closes it and the focus stays on the term.
 * One explanation is open at a time. Below 600 px hovering does not open it (only a tap, a click
 * or the keyboard): the inline explanation would move the term away from the pointer.
 *
 * From 600 px it floats in a layer on the page (a portal: no tile's overflow clips it), below the
 * term or, when that does not fit the window, above it, so it never covers the term, and moved
 * sideways to stay inside the window (8 px). Below 600 px it does not float: it opens inline,
 * as a block in the page's flow right after the term.
 *
 * `Termed` wraps, in a text, the first occurrence of each term not yet shown in the same tile.
 */
import { requireNamespaces } from '../../i18n/scopes';
import { useMessages } from 'next-intl';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { useNarrow } from '../charts/useNarrow';

/** The one open explanation (its term's id). */
const useOpenTerm = create<{ open: string | null; set: (id: string | null) => void }>()((set) => ({
  open: null,
  set: (open) => set({ open }),
}));

const noSubscribe = () => () => {};

/** Space between the term and its floating explanation, and to the window's edges (px). */
const GAP = 6;
const EDGE = 8;

export interface TermEntry {
  key: string;
  def: string;
  words: string[];
}

/** The terms of the dictionary in the current language; `own`: a page's own terms instead (the
 * cohort's, whose words mean other things than the trial's), the dictionary not read. */
export function useTermEntries(own?: TermEntry[]): TermEntry[] {
  const messages = useMessages() as Record<string, unknown>;
  return useMemo(() => {
    if (own) return own;
    requireNamespaces(messages, ['term']);
    return termEntries(messages);
  }, [messages, own]);
}

/** Where `word` first occurs in `text` (case-insensitive; a Latin word only as a whole word). */
function find(text: string, word: string): number {
  const lower = text.toLowerCase();
  const w = word.toLowerCase();
  let at = lower.indexOf(w);
  while (at >= 0) {
    const before = at > 0 ? text[at - 1]! : ' ';
    const after = at + w.length < text.length ? text[at + w.length]! : ' ';
    const latin = /[a-z0-9]/i;
    if (!(latin.test(w[0]!) && latin.test(before)) && !(latin.test(w.at(-1)!) && latin.test(after)))
      return at;
    at = lower.indexOf(w, at + 1);
  }
  return -1;
}

/** Where the terms not in `seen` first occur in `text` (one place per term, no overlaps, in
 * text order); adds them to `seen`. */
export function termHits(text: string, entries: TermEntry[], seen: Set<string>) {
  const hits: { at: number; len: number; e: TermEntry }[] = [];
  for (const e of entries) {
    if (seen.has(e.key)) continue;
    let best = -1;
    let len = 0;
    for (const w of e.words) {
      const at = find(text, w);
      if (at >= 0 && (best < 0 || at < best)) {
        best = at;
        len = w.length;
      }
    }
    if (best < 0) continue;
    // terms do not overlap: the one found first (dictionary order) keeps the place
    if (hits.some((h) => best < h.at + h.len && h.at < best + len)) continue;
    hits.push({ at: best, len, e });
    seen.add(e.key);
  }
  return hits.sort((x, y) => x.at - y.at);
}

/** `text` with the first occurrence of each term not in `seen` as a Term (adds it to `seen`). */
export function Termed({
  text,
  entries,
  seen,
}: {
  text: string;
  entries: TermEntry[];
  seen: Set<string>;
}) {
  const hits = termHits(text, entries, seen);
  if (!hits.length) return <>{text}</>;
  const out: ReactNode[] = [];
  let i = 0;
  for (const h of hits) {
    out.push(<Fragment key={`t${h.at}`}>{text.slice(i, h.at)}</Fragment>);
    out.push(
      <Term key={h.e.key} termKey={h.e.key} def={h.e.def}>
        {text.slice(h.at, h.at + h.len)}
      </Term>,
    );
    i = h.at + h.len;
  }
  out.push(<Fragment key="end">{text.slice(i)}</Fragment>);
  return <>{out}</>;
}

/** The dictionary's terms of one language (for tests and `useTermEntries`). */
export function termEntries(messages: Record<string, unknown>): TermEntry[] {
  const terms = (messages['term'] ?? {}) as Record<string, { match?: string; def?: string }>;
  return Object.entries(terms)
    .filter(([, v]) => typeof v?.def === 'string' && typeof v?.match === 'string')
    .map(([key, v]) => ({
      key,
      def: v.def!,
      words: v
        .match!.split('|')
        .map((w) => w.trim())
        .filter(Boolean)
        .sort((x, y) => y.length - x.length),
    }));
}

export function Term({
  termKey,
  def,
  children,
}: {
  termKey: string;
  def: string;
  children: ReactNode;
}) {
  const id = useId();
  const narrow = useNarrow();
  const openId = useOpenTerm((s) => s.open);
  const setOpen = useOpenTerm((s) => s.set);
  const open = openId === id;
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const via = useRef<'hover' | 'focus' | 'click' | null>(null);

  const show = useCallback(
    (how: 'hover' | 'focus' | 'click') => {
      via.current = how;
      setOpen(id);
    },
    [id, setOpen],
  );
  const hide = useCallback(() => {
    via.current = null;
    if (useOpenTerm.getState().open === id) setOpen(null);
  }, [id, setOpen]);

  // place the floating explanation: below, else above; inside the window sideways
  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    const p = pop.current?.getBoundingClientRect();
    if (!b || !p) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const below = b.bottom + GAP + p.height <= vh - EDGE;
    const above = b.top - GAP - p.height >= EDGE;
    // below if it fits, else above if it fits, else the side with more room
    const side = below ? 'below' : above ? 'above' : vh - b.bottom >= b.top ? 'below' : 'above';
    const top = side === 'below' ? b.bottom + GAP : b.top - GAP - p.height;
    const left = Math.min(Math.max(b.left, EDGE), Math.max(EDGE, vw - EDGE - p.width));
    // written to the element itself: a position is not state of the page
    const el = pop.current!;
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.style.visibility = 'visible';
    el.dataset['side'] = side;
  }, []);
  useLayoutEffect(() => {
    if (!open || narrow) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, narrow, place]);

  // Esc anywhere closes it; a click elsewhere closes one opened by a click
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    const down = (e: PointerEvent) => {
      if (btn.current && !btn.current.contains(e.target as Node)) hide();
    };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', down);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', down);
    };
  }, [open, hide]);

  const descId = `${id}-def`;
  const client = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="cl-term"
        aria-describedby={descId}
        aria-expanded={open}
        data-term={termKey}
        data-testid="term"
        onPointerEnter={(e) => {
          // below 600 px no hover: the inline explanation moves the text under the pointer,
          // which would close and open it again and again
          if (e.pointerType === 'mouse' && !open && !narrow) show('hover');
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && via.current === 'hover') hide();
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible') && !open) show('focus');
        }}
        onBlur={() => {
          if (via.current === 'focus') hide();
        }}
        onClick={() => {
          // a click on a term opened by hovering keeps it open; otherwise it toggles
          if (open && via.current === 'hover') via.current = 'click';
          else if (open) hide();
          else show('click');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            hide();
          }
        }}
      >
        {children}
      </button>
      {client
        ? createPortal(
            // outside the term's heading or paragraph (so it is not part of their text or name),
            // hidden: read only as the term's description
            <span id={descId} hidden>
              {def}
            </span>,
            document.body,
          )
        : null}
      {open && narrow ? (
        <span className="cl-term__inline" aria-hidden="true" data-testid="term-inline">
          {def}
        </span>
      ) : null}
      {open && !narrow
        ? createPortal(
            <span
              ref={pop}
              className="cl-term__pop"
              aria-hidden="true"
              data-testid="term-pop"
              style={{ top: 0, left: 0, visibility: 'hidden' }}
            >
              {def}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}
