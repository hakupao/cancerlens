/** The contract of one request type: what the registry in run.ts stores per `type`. */
import type { Prepared } from '../query/prepare.ts';
import type { Population } from '../query/types.ts';
import type { Ctx, Obj } from './ctx.ts';
import type { AggregateResult, FlowResult, RequestError } from './types.ts';

/** The group of a request, evaluated: population ∩ condition as a mask over subjects. */
export interface Selection {
  population: Population;
  mask: Uint8Array;
  base: number;
  count: number;
}

export interface RequestType<C> {
  /** Top-level keys besides v, type and group. */
  keys: ReadonlySet<string>;
  /** Validate and compile the rest of the request; report problems on ctx. */
  compile(ctx: Ctx, x: Obj): C | null;
  /** Run a compiled request. Data-dependent limits are reported as errors, never thrown. */
  execute(
    prepared: Prepared,
    c: C,
    sel: Selection,
  ): AggregateResult | FlowResult | { ok: false; errors: RequestError[] };
  /** The canonical form of the compiled rest, keys in alphabetical order. */
  form(c: C): Record<string, unknown>;
}
