import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYER, nextAddress, readLayer, writeLayer } from './address';

const read = (s: string) => readLayer(new URLSearchParams(s));

describe('pipeline address', () => {
  it('reads the three layers; no parameter is CDASH', () => {
    expect(read('')).toBe('cdash');
    expect(read('layer=cdash')).toBe('cdash');
    expect(read('layer=sdtm')).toBe('sdtm');
    expect(read('layer=adam')).toBe('adam');
    expect(DEFAULT_LAYER).toBe('cdash');
  });
  it('anything else falls back to the default', () => {
    for (const bad of [
      'layer=SDTM',
      'layer=ADaM',
      'layer=',
      'layer',
      'layer=%',
      'layer=sdtm%20',
      'layer=raw',
      'layer=__proto__',
      'layer=AE',
      'layer=ADSL',
      `layer=${'x'.repeat(5000)}`,
      'layer=bad&layer=sdtm',
    ])
      expect(read(bad), bad).toBe('cdash');
    // a repeated key reads its first value
    expect(read('layer=adam&layer=bad')).toBe('adam');
  });
  it('writes only a layer other than the default', () => {
    expect(writeLayer('cdash')).toBe('');
    expect(writeLayer('sdtm')).toBe('layer=sdtm');
    expect(writeLayer('adam')).toBe('layer=adam');
  });
  it('the next address keeps other parameters; the layer shown gives no new address', () => {
    expect(nextAddress('/en/pipeline/', '', 'sdtm')).toBe('/en/pipeline/?layer=sdtm');
    expect(nextAddress('/en/pipeline/', '?layer=sdtm', 'cdash')).toBe('/en/pipeline/');
    expect(nextAddress('/en/pipeline/', '?x=1&layer=sdtm', 'adam')).toBe(
      '/en/pipeline/?x=1&layer=adam',
    );
    expect(nextAddress('/en/pipeline/', '?layer=sdtm', 'sdtm')).toBeNull();
    expect(nextAddress('/en/pipeline/', '', 'cdash')).toBeNull();
    // a bad value shows CDASH: a click on CDASH changes nothing, another layer replaces it
    expect(nextAddress('/en/pipeline/', '?layer=SDTM', 'cdash')).toBeNull();
    expect(nextAddress('/en/pipeline/', '?layer=SDTM', 'adam')).toBe('/en/pipeline/?layer=adam');
    expect(nextAddress('/en/pipeline/', '?layer=x&layer=y', 'sdtm')).toBe(
      '/en/pipeline/?layer=sdtm',
    );
  });
});
