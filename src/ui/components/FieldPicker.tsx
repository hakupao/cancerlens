'use client';

/**
 * The field picker of the explore page's conditions and of the chart builder: a button with the
 * field's data-page name, opening a searchable list of the fields offered, grouped in sections
 * (label or variable, any case; arrows, Home / End with Ctrl, Enter). With `nameOf` (the analysis
 * page) the button and the list show the field's name in the reader's language (D35: no code on
 * the button); the list keeps the data-page label and the variable as a second line, and the
 * search matches all three.
 */
import { useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { searchFields, type FieldSection, type PickField } from '../explore/fieldset.ts';

const invalid = (errId?: string) =>
  errId ? { 'aria-invalid': true as const, 'aria-describedby': errId } : {};

export function FieldPicker({
  field,
  sections: all,
  onPick,
  buttonRef,
  errId,
  label,
  nameOf,
  sectionName,
}: {
  field: PickField | null;
  /** The fields offered, in sections (`fieldSections`). */
  sections: FieldSection[];
  onPick: (id: string) => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
  label: string;
  /** The field's name as the page writes it. */
  nameOf?: (id: string) => string;
  /** A section's heading, when the page names its sections itself (the cohort's builder);
   * otherwise `explore.builder.sections.<id>`. */
  sectionName?: (id: string) => string;
} & { errId?: string }) {
  const t = useTranslations('explore.builder');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const sections = useMemo(() => {
    if (!nameOf) return searchFields(all, query);
    const q = query.trim().toLowerCase();
    if (!q) return all;
    // the name, the data-page label or the variable
    const found = new Set(searchFields(all, query).flatMap((x) => x.fields.map((f) => f.id)));
    return all
      .map((x) => ({
        ...x,
        fields: x.fields.filter((f) => found.has(f.id) || nameOf(f.id).toLowerCase().includes(q)),
      }))
      .filter((x) => x.fields.length > 0);
  }, [all, query, nameOf]);
  const flat = useMemo(
    () => sections.flatMap((s) => s.fields.map((f) => ({ s: s.id, f }))),
    [sections],
  );
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const triggerId = useId();
  const pick = (id: string) => {
    // the focus goes back to the button now, before anything the pick sets off (the popover
    // would only give it back after its content is gone, leaving a moment on <body>)
    document.getElementById(triggerId)?.focus();
    onPick(id);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!flat.length) return;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + d + flat.length) % flat.length);
    } else if (e.key === 'Home' || e.key === 'End') {
      if (!flat.length || !e.ctrlKey) return;
      e.preventDefault();
      setActive(e.key === 'Home' ? 0 : flat.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = flat[active];
      if (hit) pick(hit.f.id);
    }
  };
  let index = -1;
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setQuery('');
          setActive(Math.max(0, field ? flat.findIndex((x) => x.f.id === field.id) : 0));
        }
      }}
    >
      <Popover.Trigger asChild>
        <button
          ref={buttonRef}
          id={triggerId}
          type="button"
          className="cl-xin cl-xfield"
          aria-label={
            field
              ? `${label}: ${nameOf ? nameOf(field.id) : `${field.label} (${field.variable})`}`
              : label
          }
          data-testid="x-field"
          data-field={field?.id ?? ''}
          {...invalid(errId)}
        >
          {field && nameOf ? (
            <span className="cl-xfield__name">{nameOf(field.id)}</span>
          ) : field ? (
            <span className="cl-xfield__name">
              {field.label} <span className="cl-mono">({field.variable})</span>
            </span>
          ) : (
            <span className="cl-xfield__none">{t('chooseField')}</span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="cl-xpick"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          data-testid="x-picker"
        >
          <input
            type="text"
            className="cl-xin"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flat[active] ? `${listId}-${active}` : undefined}
            aria-label={t('searchFields')}
            placeholder={t('searchFields')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            autoFocus
            data-testid="x-field-search"
          />
          <div
            className="cl-xpick__list"
            id={listId}
            role="listbox"
            aria-label={label}
            ref={listRef}
          >
            {sections.length === 0 ? <p className="cl-xpick__none">{t('noField')}</p> : null}
            {sections.map((s) => (
              <div role="group" key={s.id} aria-labelledby={`${listId}-h-${s.id}`}>
                <div className="cl-xpick__head" id={`${listId}-h-${s.id}`} role="presentation">
                  {sectionName ? sectionName(s.id) : t(`sections.${s.id}`)}
                </div>
                {s.fields.map((f) => {
                  index++;
                  const i = index;
                  return (
                    <div
                      key={`${s.id}-${f.id}`}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      data-index={i}
                      data-field={f.id}
                      className={i === active ? 'cl-xpick__opt is-active' : 'cl-xpick__opt'}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => setActive(i)}
                      onClick={() => pick(f.id)}
                      data-testid="x-field-option"
                    >
                      {nameOf ? (
                        <>
                          <span>{nameOf(f.id)}</span>{' '}
                          <span className="cl-xpick__sub">
                            {/* the label only where it says more than the name (en: often the
                                same words) */}
                            {nameOf(f.id).toLowerCase() === f.label.toLowerCase()
                              ? null
                              : `${f.label} `}
                            <span className="cl-mono">{f.variable}</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span>{f.label}</span> <span className="cl-mono">{f.variable}</span>
                        </>
                      )}
                      {field?.id === f.id ? <span className="cl-sr-only"> ✓</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
