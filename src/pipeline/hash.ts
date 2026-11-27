/**
 * The dataset fingerprint: SHA-256 (FIPS 180-4) of a stable serialization. The golden records in
 * spec/golden/, the seed scan and the site all hash through this one module, so a value shown in
 * the browser is computed by exactly the code that produced the committed value.
 *
 * Pure and synchronous, with no Node built-in and no Web API: the same file runs in Node, in the
 * browser's main thread and in a Web Worker. It is not part of the generation path; it only reads
 * the finished data.
 */

/**
 * Serialize plain JSON data with sorted keys. Anything JSON cannot express faithfully throws
 * instead of being written as `{}` or a sentinel: Map, Set, Date, class instances, functions,
 * undefined, symbol, bigint, NaN, Infinity, -0, and circular references.
 */
export function stableSerialize(value: unknown): string {
  const stack: object[] = [];
  const walk = (v: unknown, path: string): string => {
    const fail = (what: string): never => {
      throw new Error(`stableSerialize: ${what} at ${path || '<root>'}`);
    };
    if (v === null) return 'null';
    switch (typeof v) {
      case 'boolean':
        return v ? 'true' : 'false';
      case 'string':
        return JSON.stringify(v);
      case 'number':
        if (!Number.isFinite(v)) return fail(`non-finite number (${String(v)})`);
        if (Object.is(v, -0)) return fail('negative zero');
        return JSON.stringify(v);
      case 'undefined':
        return fail('undefined');
      case 'bigint':
        return fail('bigint');
      case 'symbol':
        return fail('symbol');
      case 'function':
        return fail('function');
    }
    const obj = v as object;
    if (stack.includes(obj)) return fail('circular reference');
    stack.push(obj);
    try {
      if (Array.isArray(obj)) {
        const items: string[] = [];
        for (let i = 0; i < obj.length; i += 1) items.push(walk(obj[i], `${path}[${i}]`));
        return `[${items.join(',')}]`;
      }
      const proto = Object.getPrototypeOf(obj);
      if (proto !== Object.prototype && proto !== null) {
        return fail(`non-plain object (${Object.prototype.toString.call(obj)})`);
      }
      if (Object.getOwnPropertySymbols(obj).length > 0) return fail('symbol key');
      const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const entries = keys.map(
        (k) => `${JSON.stringify(k)}:${walk((obj as Record<string, unknown>)[k], `${path}.${k}`)}`,
      );
      return `{${entries.join(',')}}`;
    } finally {
      stack.pop();
    }
  };
  return walk(value, '');
}

/** UTF-8 bytes of a string. A lone surrogate becomes U+FFFD (EF BF BD), as in the WHATWG
 * encoder and Node's Buffer, so every runtime hashes the same bytes. */
export function utf8(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 3);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c < 0x80) {
      out[n++] = c;
      continue;
    }
    if (c < 0x800) {
      out[n++] = 0xc0 | (c >> 6);
      out[n++] = 0x80 | (c & 0x3f);
      continue;
    }
    if (c >= 0xd800 && c <= 0xdfff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        const cp = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
        i++;
        out[n++] = 0xf0 | (cp >> 18);
        out[n++] = 0x80 | ((cp >> 12) & 0x3f);
        out[n++] = 0x80 | ((cp >> 6) & 0x3f);
        out[n++] = 0x80 | (cp & 0x3f);
        continue;
      }
      c = 0xfffd;
    }
    out[n++] = 0xe0 | (c >> 12);
    out[n++] = 0x80 | ((c >> 6) & 0x3f);
    out[n++] = 0x80 | (c & 0x3f);
  }
  return out.subarray(0, n);
}

/** Round constants: the first 32 bits of the fractional parts of the cube roots of the first 64
 * primes (FIPS 180-4 §4.2.2). */
const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Initial hash value (FIPS 180-4 §5.3.3). */
const H0 = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

/** SHA-256 of bytes, as 64 lowercase hex digits. */
export function sha256(bytes: Uint8Array): string {
  const len = bytes.length;
  // Message + 0x80 + zero padding + 64-bit big-endian bit length, in whole 64-byte blocks.
  const total = Math.ceil((len + 9) / 64) * 64;
  const msg = new Uint8Array(total);
  msg.set(bytes);
  msg[len] = 0x80;
  const bitsHigh = Math.floor(len / 0x20000000);
  const bitsLow = (len << 3) >>> 0;
  msg[total - 8] = bitsHigh >>> 24;
  msg[total - 7] = bitsHigh >>> 16;
  msg[total - 6] = bitsHigh >>> 8;
  msg[total - 5] = bitsHigh;
  msg[total - 4] = bitsLow >>> 24;
  msg[total - 3] = bitsLow >>> 16;
  msg[total - 2] = bitsLow >>> 8;
  msg[total - 1] = bitsLow;

  const h = Int32Array.from(H0);
  const w = new Int32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let t = 0; t < 16; t++) {
      const j = off + t * 4;
      w[t] = (msg[j]! << 24) | (msg[j + 1]! << 16) | (msg[j + 2]! << 8) | msg[j + 3]!;
    }
    for (let t = 16; t < 64; t++) {
      const x = w[t - 15]!;
      const y = w[t - 2]!;
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) | 0;
    }
    let a = h[0]!;
    let b = h[1]!;
    let c = h[2]!;
    let d = h[3]!;
    let e = h[4]!;
    let f = h[5]!;
    let g = h[6]!;
    let k = h[7]!;
    for (let t = 0; t < 64; t++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (k + S1 + ch + K[t]! + w[t]!) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      k = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0]! + a) | 0;
    h[1] = (h[1]! + b) | 0;
    h[2] = (h[2]! + c) | 0;
    h[3] = (h[3]! + d) | 0;
    h[4] = (h[4]! + e) | 0;
    h[5] = (h[5]! + f) | 0;
    h[6] = (h[6]! + g) | 0;
    h[7] = (h[7]! + k) | 0;
  }
  let hex = '';
  for (let i = 0; i < 8; i++) hex += (h[i]! >>> 0).toString(16).padStart(8, '0');
  return hex;
}

/** SHA-256 of the UTF-8 bytes of a string. */
export const sha256Text = (text: string): string => sha256(utf8(text));

/** The fingerprint of a dataset: SHA-256 of its stable serialization. */
export const hashOf = (value: unknown): string => sha256Text(stableSerialize(value));
