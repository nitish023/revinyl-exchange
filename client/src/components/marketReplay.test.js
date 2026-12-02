// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Timeline } from '../../../shared/index.js';
import { api } from '../lib/api.js';
import { eventText, marketReplaySection, topOfBook } from './marketReplay.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, api: { replay: vi.fn() } };
});

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const HOUR = 3_600_000;
const FROM = Date.UTC(2026, 10, 1, 12);
const replay = {
  releaseId: 249504,
  from: FROM,
  to: FROM + 10 * HOUR,
  truncated: false,
  start: [{ orderId: 1, side: 'ask', priceCents: 2400, grade: 7 }],
  events: [
    [FROM + 1 * HOUR, 'o', 2, 'b', 1700, 6],
    [FROM + 2 * HOUR, 'o', 3, 'a', 2000, 6],
    [FROM + 3 * HOUR, 'c', 3],
    [FROM + 3 * HOUR, 'c', 2],
    [FROM + 3 * HOUR, 't', 9, 2000, 6],
  ],
};

/** A fake requestAnimationFrame the test steps by hand. */
function frames() {
  const queue = [];
  return {
    frame: (callback) => queue.push(callback),
    cancelFrame: () => queue.splice(0),
    run(time) {
      const due = queue.splice(0);
      for (const callback of due) callback(time);
    },
  };
}

function render(clock = frames()) {
  const section = marketReplaySection({
    releaseId: 249504,
    signal: new AbortController().signal,
    ...clock,
  });
  document.body.replaceChildren(section.element);
  return clock;
}
const button = (text) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === text);
const slider = () => document.querySelector('input[type=range]');
const sides = () =>
  [...document.querySelectorAll('.replay-side')].map((side) =>
    [...side.querySelectorAll('li')].map((li) => li.textContent),
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.replay.mockResolvedValue({ replay });
});

describe('market replay', () => {
  it('waits to be opened, then shows the book as it is now', async () => {
    render();
    expect(api.replay).not.toHaveBeenCalled();
    button('Open the replay').click();
    await settle();
    expect(api.replay).toHaveBeenCalledWith(249504, expect.any(AbortSignal));
    expect(sides()).toEqual([[], ['$24.00 · NM']]);
    expect(document.querySelector('.replay-when').textContent).toMatch(/5 of 5 events · 1 sale$/);
  });

  it('dragging the slider rebuilds the book at that moment', async () => {
    render();
    button('Open the replay').click();
    await settle();
    slider().value = String(FROM + 2.5 * HOUR);
    slider().dispatchEvent(new Event('input'));
    expect(sides()).toEqual([['$17.00 · VG+ or better'], ['$20.00 · VG+', '$24.00 · NM']]);
    expect(document.querySelector('.replay-top').textContent).toBe(
      'Best wanted $17.00 · cheapest for sale $20.00 · gap $3.00',
    );
    expect(slider().getAttribute('aria-valuetext')).toMatch(/Nov 1/);
    expect(
      [...document.querySelectorAll('.replay-ticker li')].map((li) =>
        li.textContent.replace(/^.*?(AM|PM) /, ''),
      ),
    ).toEqual(['New VG+ copy for sale at $20.00', 'New wanted ad: up to $17.00 for VG+ or better']);
  });

  it('plays from the start at the chosen speed, and stops at the end', async () => {
    const clock = render();
    button('Open the replay').click();
    await settle();
    document.querySelector('select').value = '2'; // an hour a second
    button('Play').click();
    expect(button('Pause')).toBeTruthy();
    clock.run(0);
    clock.run(1500); // 1.5 seconds: an hour and a half in
    expect(Number(slider().value)).toBe(FROM + 1.5 * HOUR);
    expect(sides()[0]).toEqual(['$17.00 · VG+ or better']);
    clock.run(20_000);
    expect(Number(slider().value)).toBe(replay.to);
    expect(button('Play')).toBeTruthy();
  });

  it('says so when nothing happened', async () => {
    api.replay.mockResolvedValue({ replay: { ...replay, events: [] } });
    render();
    button('Open the replay').click();
    await settle();
    expect(document.body.textContent).toContain('Nothing happened on this pressing');
  });
});

describe('words', () => {
  const timeline = new Timeline(replay);
  it('describes each kind of event, naming the ad that came down', () => {
    expect(replay.events.map((event) => eventText(event, timeline))).toEqual([
      'New wanted ad: up to $17.00 for VG+ or better',
      'New VG+ copy for sale at $20.00',
      'The $20.00 VG+ copy came off sale',
      'The $17.00 wanted ad came down',
      'A VG+ copy sold for $20.00',
    ]);
  });

  it('sums up the top of the book, with or without both sides', () => {
    expect(topOfBook({ bids: [], asks: [] })).toBe('Nobody wanted it · nothing for sale');
    expect(topOfBook({ bids: [{ priceCents: 1700 }], asks: [] })).toBe(
      'Best wanted $17.00 · nothing for sale',
    );
  });
});
