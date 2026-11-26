import { cos, ln, pow } from './math.ts';

/** murmur3 finalizer: a 32-bit avalanche mix. */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Seed of a child stream: a hash of the parent's *initial* seed and the label (FNV-1a + fmix). */
function childSeed(parent: number, label: string): number {
  let h = fmix32(parent ^ 0x9e3779b9);
  for (let i = 0; i < label.length; i += 1) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return fmix32(h ^ label.length);
}

/**
 * Seeded PRNG (mulberry32) with the distributions the generator needs.
 *
 * `fork(label)` returns an independent stream whose seed depends only on this stream's initial
 * seed and the label, never on how many numbers were drawn so far. So an extra draw in one
 * module, or for one subject, cannot shift the numbers of any other module or subject.
 */
export class Rng {
  readonly seed: number;
  private state: number;

  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new Error(`Rng: seed must be an integer in 0..2^32-1, got ${seed}`);
    }
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  fork(label: string | number): Rng {
    return new Rng(childSeed(this.seed, String(label)));
  }

  /** Uniform in [0, 1), 32-bit resolution. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [lo, hi], both inclusive. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  uniform(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: empty list');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  /** One item, with probability proportional to its weight. */
  weighted<T>(items: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, w] of items) total += w;
    let u = this.next() * total;
    for (const [item, w] of items) {
      u -= w;
      if (u < 0) return item;
    }
    const last = items[items.length - 1];
    if (!last) throw new Error('Rng.weighted: empty list');
    return last[0];
  }

  /** Normal via Box-Muller (one value per call; the pair's second value is discarded). */
  normal(mean: number, sd: number): number {
    const u1 = 1 - this.next(); // (0, 1]
    const u2 = this.next();
    return mean + sd * Math.sqrt(-2 * ln(u1)) * cos(2 * Math.PI * u2);
  }

  /** Exponential with the given rate (mean 1 / rate). */
  exponential(rate: number): number {
    return -ln(1 - this.next()) / rate;
  }

  /** Weibull by inverse CDF: scale * (-ln(1 - U))^(1 / shape). */
  weibull(shape: number, scale: number): number {
    return scale * pow(-ln(1 - this.next()), 1 / shape);
  }

  /** Fisher-Yates shuffle of a copy. */
  shuffle<T>(items: readonly T[]): T[] {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.next() * (i + 1));
      const t = a[i] as T;
      a[i] = a[j] as T;
      a[j] = t;
    }
    return a;
  }

  /**
   * Permuted-block randomization: an endless sequence of shuffled blocks, each holding every
   * treatment `perBlock` times. Returns a function that hands out the next assignment.
   */
  blocks<T>(treatments: readonly T[], perBlock: number): () => T {
    let block: T[] = [];
    return () => {
      if (block.length === 0) {
        const unit: T[] = [];
        for (const t of treatments) for (let i = 0; i < perBlock; i += 1) unit.push(t);
        block = this.shuffle(unit);
      }
      return block.shift() as T;
    };
  }
}

/** Median-parameterised helpers used by the time-to-event model. */
export const weibullScaleForMedian = (median: number, shape: number): number =>
  median / pow(ln(2), 1 / shape);
