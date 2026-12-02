/**
 * Market replay (Part 22): a window of a pressing's event log for the browser to scrub
 * through (shared/replay.js). Spec: docs/parts/part-22-market-replay.md.
 *
 * It sends the book as it stood when the window opens (rebuilt from the log: ads opened
 * before then and not closed before then) and every event since, compactly, so the browser
 * can show any moment without asking again.
 */

export const DEFAULT_REPLAY_DAYS = 30;
export const MAX_REPLAY_DAYS = 90;
/** A window this busy is cut short (newest events kept), so one request stays small. */
const MAX_EVENTS = 20_000;
const DAY_MS = 86_400_000;

/**
 * @param {import('pg').Pool} pool
 * @param {number} releaseId
 * @param {{ days?: number, now?: number }} [options]
 */
export async function loadReplay(
  pool,
  releaseId,
  { days = DEFAULT_REPLAY_DAYS, now = Date.now() } = {},
) {
  let from = new Date(now - days * DAY_MS);
  const { rows: recent } = await pool.query(
    `SELECT at, kind, order_id, trade_id, side, price_cents, grade
       FROM market_events
      WHERE release_id = $1 AND at >= $2
      ORDER BY at DESC, seq DESC
      LIMIT $3`,
    [releaseId, from, MAX_EVENTS + 1],
  );
  // Too many: start the window at the oldest event kept instead.
  const truncated = recent.length > MAX_EVENTS;
  if (truncated) {
    recent.length = MAX_EVENTS;
    from = recent.at(-1).at;
  }
  const events = recent.reverse();
  const { rows: start } = await pool.query(
    `SELECT e.order_id, e.side, e.price_cents, e.grade
       FROM market_events e
      WHERE e.release_id = $1 AND e.kind = 'opened' AND e.at < $2
        AND NOT EXISTS (SELECT 1 FROM market_events c
                         WHERE c.order_id = e.order_id AND c.kind = 'closed' AND c.at < $2)
      ORDER BY e.order_id`,
    [releaseId, from],
  );
  return {
    releaseId,
    from: from.getTime(),
    to: now,
    truncated,
    start: start.map((row) => ({
      orderId: Number(row.order_id),
      side: row.side,
      priceCents: row.price_cents,
      grade: row.grade,
    })),
    events: events.map(toEvent),
  };
}

/** One row as the compact array shared/replay.js reads. */
function toEvent(row) {
  const at = row.at.getTime();
  if (row.kind === 'opened') {
    return [
      at,
      'o',
      Number(row.order_id),
      row.side === 'bid' ? 'b' : 'a',
      row.price_cents,
      row.grade,
    ];
  }
  if (row.kind === 'closed') return [at, 'c', Number(row.order_id)];
  return [at, 't', Number(row.trade_id), row.price_cents, row.grade];
}
