import type { TableModel } from './build/types';

/** The table view of a chart: the same model as the chart, as rows and columns. Numbers carry
 * the engine value in `data-value`. Long tables scroll inside their own box. */
export function DataTable({
  table,
  caption,
  testId,
}: {
  table: TableModel;
  caption: string;
  testId?: string;
}) {
  const rows = table.rows.slice(0, 2000);
  return (
    <div className="cl-table-wrap cl-tile__table" tabIndex={0} role="region" aria-label={caption}>
      <table className="cl-table" data-testid={testId}>
        <caption className="cl-sr-only">{caption}</caption>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} scope="col" className={c.numeric ? 'cl-num-cell' : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row">{r.head}</th>
              {r.cells.map((c, j) => (
                <td
                  key={j}
                  className={table.columns[j + 1]?.numeric ? 'cl-num-cell' : undefined}
                  data-value={c.value === null ? undefined : String(c.value)}
                  data-lo={c.range ? String(c.range[0]) : undefined}
                  data-hi={c.range ? String(c.range[1]) : undefined}
                  data-share={c.share === undefined ? undefined : String(c.share)}
                >
                  {c.text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > rows.length ? (
        <p className="cl-panel__cap">{`${rows.length} / ${table.rows.length}`}</p>
      ) : null}
    </div>
  );
}
