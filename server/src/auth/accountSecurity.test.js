import { describe, expect, it } from 'vitest';
import {
  describeDevice,
  FREE_FAILURES,
  lockMsAfter,
  MAX_LOCK_MS,
  waitText,
} from './accountSecurity.js';

describe('lockMsAfter', () => {
  it('lets the first few wrong passwords through, then doubles the wait up to 15 minutes', () => {
    expect([1, 2, 3, 4].map(lockMsAfter)).toEqual([0, 0, 0, 0]);
    expect(lockMsAfter(FREE_FAILURES)).toBe(30_000);
    expect(lockMsAfter(FREE_FAILURES + 1)).toBe(60_000);
    expect(lockMsAfter(FREE_FAILURES + 2)).toBe(120_000);
    expect(lockMsAfter(FREE_FAILURES + 20)).toBe(MAX_LOCK_MS);
  });

  it('never waits less after more failures', () => {
    for (let failures = 1; failures < 40; failures += 1) {
      expect(lockMsAfter(failures + 1)).toBeGreaterThanOrEqual(lockMsAfter(failures));
    }
  });
});

describe('waitText', () => {
  it('rounds up to whole seconds or minutes', () => {
    expect(waitText(1)).toBe('1 second');
    expect(waitText(29_100)).toBe('30 seconds');
    expect(waitText(60_000)).toBe('1 minute');
    expect(waitText(61_000)).toBe('2 minutes');
  });
});

describe('describeDevice', () => {
  it.each([
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome on macOS',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari on iPhone',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge on Windows',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Linux'],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Chrome on Android',
    ],
    ['curl/8.7.1', 'A script'],
    ['', 'Unknown device'],
  ])('%s -> %s', (userAgent, expected) => {
    expect(describeDevice(userAgent)).toBe(expected);
  });
});
