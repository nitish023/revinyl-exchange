import { describe, expect, it } from 'vitest';
import { median, normal, seededRandom } from './stats.js';

describe('median', () => {
  it('is the middle value of an odd count, in any order', () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([7])).toBe(7);
  });

  it('is the mean of the two middle values of an even count, in any order', () => {
    expect(median([10, 2, 8, 4])).toBe(6);
    expect(median([3, 1])).toBe(2);
  });

  it('sorts numbers as numbers, not as text', () => {
    expect(median([100, 9, 20])).toBe(20);
  });

  it('is NaN with nothing to take the middle of, and leaves the input alone', () => {
    expect(median([])).toBeNaN();
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('seededRandom', () => {
  it('gives the same sequence for the same seed, and a different one for another', () => {
    const take = (random) => Array.from({ length: 5 }, random);
    expect(take(seededRandom(42))).toEqual(take(seededRandom(42)));
    expect(take(seededRandom(42))).not.toEqual(take(seededRandom(43)));
  });

  it('matches mulberry32’s published first outputs, so a simulation rerun is the same run', () => {
    const random = seededRandom(1);
    expect(random()).toBeCloseTo(0.6270739405881613, 15);
    expect(random()).toBeCloseTo(0.002735721180215478, 15);
    expect(random()).toBeCloseTo(0.5274470399599522, 15);
  });

  it('is spread evenly over [0, 1)', () => {
    const random = seededRandom(7);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 20_000; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      buckets[Math.floor(value * 10)] += 1;
    }
    for (const count of buckets) expect(Math.abs(count - 2_000)).toBeLessThan(150);
  });
});

describe('normal', () => {
  it('draws with mean 0 and standard deviation 1', () => {
    const random = seededRandom(11);
    const draws = Array.from({ length: 20_000 }, () => normal(random));
    const mean = draws.reduce((sum, x) => sum + x, 0) / draws.length;
    const variance = draws.reduce((sum, x) => sum + (x - mean) ** 2, 0) / draws.length;
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(Math.sqrt(variance) - 1)).toBeLessThan(0.03);
    // About 68% within one standard deviation, as a bell curve should be.
    const within = draws.filter((x) => Math.abs(x) < 1).length / draws.length;
    expect(Math.abs(within - 0.6827)).toBeLessThan(0.015);
  });

  it('never takes the log of zero', () => {
    expect(Number.isFinite(normal(() => 0))).toBe(true);
  });
});
