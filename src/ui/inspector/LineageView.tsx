'use client';

/**
 * The Lineage tab: each field of the request traced through the specifications (./lineage.ts).
 * The specifications are loaded on demand. Variables link to the Data and Pipeline pages.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link } from '../../i18n/navigation';
import type { UsedField } from '../views/fields';
import { lineage, type LineageNode, type LineageSpecs } from './lineage';

let specs: Promise<LineageSpecs> | null = null;
const loadSpecs = () =>
  (specs ??= Promise.all([
    import('../../pipeline/adam/index.ts'),
    import('../../pipeline/sdtm/index.ts'),
    import('../../engine/fields.ts'),
    import('../../pipeline/meta.ts'),
  ]).then(
    ([a, s, f, m]) =>
      ({
        adam: a.ADAM_SPEC as unknown as LineageSpecs['adam'],
        sdtm: s.SDTM_SPEC as unknown as LineageSpecs['sdtm'],
        registry: f.FIELDS as unknown as LineageSpecs['registry'],
        cdash: m.CDASH_META,
      }) satisfies LineageSpecs,
  ));

/** One node of a lineage and its sources, as nested list items. */
export function LineageTree({ node }: { node: LineageNode }) {
  const t = useTranslations('inspector.lineage');
  const head =
    node.level === 'note' ? (
      <span className="cl-lin__note" data-note={node.id}>
        {t(`note.${node.id}`)}
        {node.detail ? (
          <>
            {' '}
            <code>{node.detail}</code>
          </>
        ) : null}
      </span>
    ) : (
      <>
        <span className="cl-lin__level">{t(`level.${node.level}`)}</span>{' '}
        <code className="cl-lin__id">{node.id}</code>
        {node.label ? <span className="cl-lin__label"> {node.label}</span> : null}
        {node.level === 'adam' || node.level === 'sdtm' || node.level === 'cdash' ? (
          <span className="cl-lin__links">
            {' '}
            <Link href={{ pathname: '/data', query: { var: node.id } }}>{t('toData')}</Link>
            {' · '}
            <Link href={{ pathname: '/pipeline', query: { var: node.id } }}>{t('toPipeline')}</Link>
          </span>
        ) : null}
        {node.reference ? (
          <div className="cl-lin__detail">
            <span>{t(`reference.${node.reference}`)}</span>
          </div>
        ) : null}
        {node.detail || node.op ? (
          <div className="cl-lin__detail">
            {node.op ? <code>{node.op}</code> : null}
            {node.rule ? <code>{node.rule}</code> : null}
            {node.detail ? <span>{node.detail}</span> : null}
          </div>
        ) : null}
      </>
    );
  return (
    <li className={`cl-lin__node cl-lin__node--${node.level}`}>
      {head}
      {node.children.length ? (
        <ul>
          {node.children.map((c, i) => (
            <LineageTree key={i} node={c} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function LineageView({ fields, param }: { fields: UsedField[]; param?: string }) {
  const t = useTranslations('inspector.lineage');
  const [s, setS] = useState<LineageSpecs | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSpecs().then((x) => alive && setS(x));
    return () => {
      alive = false;
    };
  }, []);
  if (!s) return <p aria-busy="true">{t('loading')}</p>;
  return (
    <div className="cl-lin" data-testid="lineage">
      <p className="cl-lin__intro">{t('intro')}</p>
      {fields.map((f) => (
        <section key={`${f.role}:${f.field}`} className="cl-lin__field">
          <h3>
            <span className="cl-lin__role">{t(`role.${f.role}`)}</span> <code>{f.field}</code>
          </h3>
          <ul>
            <LineageTree node={lineage(f.field, s, f.role === 'param' ? param : undefined)} />
          </ul>
        </section>
      ))}
    </div>
  );
}
