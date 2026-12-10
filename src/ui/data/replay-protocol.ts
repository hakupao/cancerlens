import {
  generate,
  PUBLISHED_SEED,
  REPLAY_CUTOFFS,
  replayFrame,
  type CdashData,
  type ReplayFrame,
} from '../../pipeline/index.ts';

/** Ask the replay worker (replay.worker.ts) for the frame at one of REPLAY_CUTOFFS. */
export interface ReplayRequest {
  cutoff: string;
}

/** What the replay worker posts back for each request: the frame, or why it failed. */
export type ReplayMessage =
  | { type: 'frame'; frame: ReplayFrame; ms: number }
  | { type: 'error'; cutoff: string; message: string };

/**
 * The worker's state: the published CDASH data, generated on the first request, and every frame
 * computed so far (a frame is computed once, when first asked for). `clock` only times the work.
 */
export function replayHandler(clock: () => number): (r: ReplayRequest) => ReplayMessage {
  let cdash: CdashData | null = null;
  const frames = new Map<string, ReplayFrame>();
  return ({ cutoff }) => {
    const t0 = clock();
    try {
      if (!REPLAY_CUTOFFS.includes(cutoff))
        throw new Error(`${cutoff} is not one of the replay cut-offs`);
      let frame = frames.get(cutoff);
      if (!frame) {
        cdash ??= generate(PUBLISHED_SEED);
        frame = replayFrame(cdash, cutoff);
        frames.set(cutoff, frame);
      }
      return { type: 'frame', frame, ms: clock() - t0 };
    } catch (e) {
      return { type: 'error', cutoff, message: e instanceof Error ? e.message : String(e) };
    }
  };
}
