/**
 * "Market replay" on a pressing's page (Part 22): drag through the last 30 days and watch
 * the book rebuild from the event log, or press Play. It loads only when asked; after that
 * every moment is worked out in the browser (shared/replay.js), so dragging is instant.
 * Spec: docs/parts/part-22-market-replay.md.
 */
import { formatCents, gradeByRank, Timeline } from '../../../shared/index.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import { errorsFromUnknown } from '../lib/forms.js';

const WHEN = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const DAY_MS = 86_400_000;
/** How much market time one second of playing covers. */
const SPEEDS = [
  { label: '1 day a second', perSecond: DAY_MS },
  { label: '1 week a second', perSecond: 7 * DAY_MS },
  { label: '1 hour a second', perSecond: DAY_MS / 24 },
];
const ROWS = 6;

const money = (cents) => `$${formatCents(cents)}`;
const code = (grade) => gradeByRank(grade)?.code ?? '';

/**
 * One event in words.
 * @param {import('../../../shared/replay.js').ReplayEvent} event
 * @param {Timeline} timeline to name the ad a closing took down
 */
export function eventText(event, timeline) {
  const [, kind] = event;
  if (kind === 'o') {
    const [, , , side, price, grade] = event;
    return side === 'b'
      ? `New wanted ad: up to ${money(price)} for ${code(grade)} or better`
      : `New ${code(grade)} copy for sale at ${money(price)}`;
  }
  if (kind === 't') return `A ${code(event[4])} copy sold for ${money(event[3])}`;
  const ad = timeline.ads.get(event[2]);
  if (!ad) return 'An ad came down';
  return ad.side === 'bid'
    ? `The ${money(ad.priceCents)} wanted ad came down`
    : `The ${money(ad.priceCents)} ${code(ad.grade)} copy came off sale`;
}

/** "Best wanted $17.00 · cheapest for sale $20.00 · gap $3.00" */
export function topOfBook({ bids, asks }) {
  const best = bids[0];
  const cheapest = asks[0];
  const parts = [
    best ? `Best wanted ${money(best.priceCents)}` : 'Nobody wanted it',
    cheapest ? `cheapest for sale ${money(cheapest.priceCents)}` : 'nothing for sale',
  ];
  if (best && cheapest) parts.push(`gap ${money(cheapest.priceCents - best.priceCents)}`);
  return parts.join(' · ');
}

function side(title, ads, describe) {
  return h(
    'div',
    { class: 'replay-side' },
    h('h3', { class: 'label' }, title),
    ads.length
      ? h(
          'ol',
          {},
          ads.slice(0, ROWS).map((ad) => h('li', {}, describe(ad))),
        )
      : h('p', { class: 'room-none' }, 'None'),
    ads.length > ROWS ? h('p', { class: 'replay-more' }, `and ${ads.length - ROWS} more`) : null,
  );
}

/**
 * @param {{ releaseId: number, signal: AbortSignal,
 *   frame?: (callback: (time: number) => void) => number,
 *   cancelFrame?: (id: number) => void }} options the animation frame calls are swapped in tests
 */
export function marketReplaySection({
  releaseId,
  signal,
  frame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (id) => cancelAnimationFrame(id),
}) {
  const body = h('div', { class: 'replay-body' });
  const open = h('button', { class: 'button', type: 'button' }, 'Open the replay');

  async function load() {
    open.disabled = true;
    replaceChildren(body, h('p', { class: 'room-none', role: 'status' }, 'Winding back the tape…'));
    try {
      const { replay } = await api.replay(releaseId, signal);
      if (signal.aborted) return;
      showPlayer(new Timeline(replay), replay);
    } catch (error) {
      if (isAbortError(error) || signal.aborted) return;
      open.disabled = false;
      replaceChildren(
        body,
        h(
          'p',
          { class: 'field-error', role: 'alert' },
          errorsFromUnknown(error).message ?? 'We couldn’t load the replay.',
        ),
        open,
      );
    }
  }

  function showPlayer(timeline, replay) {
    if (replay.events.length === 0) {
      replaceChildren(
        body,
        h('p', { class: 'room-none' }, 'Nothing happened on this pressing in the last 30 days.'),
      );
      return;
    }
    const slider = h('input', {
      type: 'range',
      class: 'replay-slider',
      min: String(replay.from),
      max: String(replay.to),
      step: String(60_000),
      value: String(replay.to),
      'aria-label': 'Moment to show',
    });
    const play = h('button', { class: 'button', type: 'button' }, 'Play');
    const speed = h(
      'select',
      { class: 'input replay-speed', 'aria-label': 'Speed' },
      SPEEDS.map((option, index) => h('option', { value: String(index) }, option.label)),
    );
    const when = h('p', { class: 'replay-when' });
    const top = h('p', { class: 'replay-top' });
    const book = h('div', { class: 'replay-book' });
    const ticker = h('ul', { class: 'replay-ticker', 'aria-label': 'What happened just before' });

    function show(t) {
      const state = timeline.at(t);
      const label = WHEN.format(new Date(t));
      when.textContent = `${label} · ${state.eventsSoFar} of ${replay.events.length} events · ${state.sales} ${state.sales === 1 ? 'sale' : 'sales'}`;
      slider.setAttribute('aria-valuetext', label);
      top.textContent = topOfBook(state);
      replaceChildren(
        book,
        side('Wanted', state.bids, (ad) => `${money(ad.priceCents)} · ${code(ad.grade)} or better`),
        side('For sale', state.asks, (ad) => `${money(ad.priceCents)} · ${code(ad.grade)}`),
      );
      replaceChildren(
        ticker,
        ...timeline
          .between(replay.from - 1, t)
          .map((event) =>
            h(
              'li',
              {},
              h('time', {}, WHEN.format(new Date(event[0]))),
              ` ${eventText(event, timeline)}`,
            ),
          ),
      );
    }

    let playing = null;
    function stop() {
      if (playing !== null) cancelFrame(playing);
      playing = null;
      play.textContent = 'Play';
    }
    function start() {
      // From the start if it's at the end, otherwise from where it is.
      if (Number(slider.value) >= replay.to) slider.value = String(replay.from);
      play.textContent = 'Pause';
      let last = null;
      const step = (time) => {
        if (last !== null) {
          const ahead = ((time - last) / 1000) * SPEEDS[Number(speed.value)].perSecond;
          const next = Math.min(replay.to, Number(slider.value) + ahead);
          slider.value = String(next);
          show(next);
          if (next >= replay.to) return stop();
        }
        last = time;
        playing = frame(step);
      };
      playing = frame(step);
    }

    slider.addEventListener('input', () => show(Number(slider.value)));
    play.addEventListener('click', () => (playing === null ? start() : stop()));
    signal.addEventListener('abort', stop, { once: true });

    replaceChildren(
      body,
      h('div', { class: 'replay-controls' }, play, speed, slider),
      when,
      top,
      book,
      h('h3', { class: 'label' }, 'Just before'),
      ticker,
      replay.truncated
        ? h('p', { class: 'replay-more' }, 'A busy month: this starts at the oldest event we kept.')
        : null,
    );
    show(replay.to);
  }

  open.addEventListener('click', () => void load());
  replaceChildren(
    body,
    h(
      'p',
      { class: 'replay-intro' },
      'Every ad that went up or came down and every sale is in the market’s log. Wind it back to see the book at any moment of the last 30 days.',
    ),
    open,
  );

  return {
    element: h(
      'section',
      { class: 'appraisal market-replay', 'aria-labelledby': 'replay-title' },
      h(
        'div',
        { class: 'section-head section-head--small' },
        h('h2', { id: 'replay-title' }, 'Market replay'),
        h('p', {}, 'The last 30 days, ad by ad'),
      ),
      body,
    ),
  };
}
