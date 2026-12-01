/**
 * The group of a subgroup chosen on the forest plot: the current group AND the subgroup's level,
 * the level written by the engine's own cell condition (`bucketCondition`, docs/request-protocol.md
 * §2.6: a value `in [v]`, a flag `is`, the missing level `isMissing`). The KM curves and the
 * comparison of that subgroup run with this group, so their counts are the forest row's. A group
 * already at the limits of §1.8 cannot take one more condition: the error code is returned.
 */
import { bucketCondition } from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { Subgroup } from './address.ts';

export type SubgroupGroup = { ok: true; group: Group } | { ok: false; code: string };

export function subgroupGroup(group: Group, sub: Subgroup): SubgroupGroup {
  const r = bucketCondition(
    {
      v: 1,
      type: 'aggregate',
      group,
      source: 'ADSL',
      by: [{ field: sub.field }],
      metric: { count: 'subjects' },
    },
    [sub.key],
  );
  if (!r.ok) return { ok: false, code: r.errors[0]?.code ?? 'UNREADABLE' };
  return { ok: true, group: r.group as Group };
}
