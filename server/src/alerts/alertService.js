/**
 * Price alerts and notices (Part 20). Spec: docs/parts/part-20-price-alerts.md.
 *
 * After every market change (LiveUpdates.onMarketChanged) the pressing's active alerts are
 * checked against its open ads in one statement: each alert with a matching ad is marked
 * triggered and gets one notice, which goes to its owner's open tabs at once. A new alert is
 * checked the moment it's set, so an ad that's already up counts.
 *
 * One statement, so it's safe however many checks run at once: an alert can only go from
 * active to triggered once (the UPDATE re-reads its status after waiting for another
 * check's lock), and a unique index allows one notice per alert besides.
 */
import { formatCents, MAX_ACTIVE_ALERTS } from '../../../shared/index.js';
import { withTransaction } from '../db/pool.js';
import { AppError, notFound } from '../errors.js';

/**
 * Match every active alert on the pressing to its best open ad from someone else (the
 * cheapest copy good enough, or the highest offer the copy is good enough for), trigger
 * those alerts and write their notices.
 */
const TRIGGER_SQL = `
  WITH matches AS (
    SELECT DISTINCT ON (a.id)
           a.id AS alert_id, o.id AS order_id, o.price_cents,
           CASE WHEN a.kind = 'for_sale' THEN c.grade ELSE o.min_grade END AS grade
      FROM price_alerts a
      JOIN orders o ON o.release_id = a.release_id AND o.status = 'open'
                   AND o.user_id <> a.user_id
      LEFT JOIN copies c ON c.id = o.copy_id
     WHERE a.release_id = $1 AND a.status = 'active'
       AND ((a.kind = 'for_sale' AND o.side = 'ask'
              AND c.grade >= a.min_grade AND o.price_cents <= a.price_cents)
         OR (a.kind = 'wanted' AND o.side = 'bid'
              AND o.min_grade <= a.min_grade AND o.price_cents >= a.price_cents))
     ORDER BY a.id,
              CASE WHEN a.kind = 'for_sale' THEN o.price_cents ELSE -o.price_cents END,
              o.created_at, o.id
  ),
  hits AS (
    UPDATE price_alerts a
       SET status = 'triggered', closed_at = now(), triggered_order_id = m.order_id
      FROM matches m
     WHERE a.id = m.alert_id AND a.status = 'active'
    RETURNING a.id, a.user_id, a.release_id, m.order_id, m.price_cents, m.grade
  )
  INSERT INTO notices (user_id, kind, alert_id, release_id, order_id, price_cents, grade)
  SELECT user_id, 'price_alert', id, release_id, order_id, price_cents, grade FROM hits
  ON CONFLICT (alert_id) DO NOTHING
  RETURNING id, user_id`;

const ALERT_SELECT = `
  SELECT a.id, a.release_id, a.kind, a.price_cents, a.min_grade, a.status, a.created_at,
         a.closed_at, a.triggered_order_id, r.title, r.artist
    FROM price_alerts a JOIN releases r ON r.id = a.release_id`;

const NOTICE_SELECT = `
  SELECT n.id, n.user_id, n.alert_id, n.release_id, n.order_id, n.price_cents, n.grade,
         n.created_at, n.read_at, a.kind AS alert_kind, r.title, r.artist
    FROM notices n
    JOIN price_alerts a ON a.id = n.alert_id
    JOIN releases r ON r.id = n.release_id`;

function toAlert(row) {
  return {
    id: Number(row.id),
    release: { id: Number(row.release_id), title: row.title, artist: row.artist },
    kind: row.kind,
    price: formatCents(row.price_cents),
    grade: row.min_grade,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    closedAt: row.closed_at?.toISOString() ?? null,
    orderId: row.triggered_order_id === null ? null : Number(row.triggered_order_id),
  };
}

function toNotice(row) {
  return {
    id: Number(row.id),
    alertId: Number(row.alert_id),
    alertKind: row.alert_kind,
    release: { id: Number(row.release_id), title: row.title, artist: row.artist },
    orderId: Number(row.order_id),
    price: formatCents(row.price_cents),
    grade: row.grade,
    at: row.created_at.toISOString(),
    read: row.read_at !== null,
  };
}

export class AlertService {
  /** @type {Map<number, Promise<void>>} the check running for each pressing */
  #running = new Map();
  /** @type {Set<number>} pressings that changed again while their check ran */
  #again = new Set();

  /**
   * @param {{ pool: import('pg').Pool, live: import('../market/live.js').LiveUpdates,
   *   catalog: { ensureRelease: (id: number) => Promise<unknown> },
   *   log?: (message: string, error: unknown) => void }} deps
   */
  constructor({ pool, live, catalog, log = (message, error) => console.error(message, error) }) {
    this.pool = pool;
    this.live = live;
    this.catalog = catalog;
    this.log = log;
    live.onMarketChanged((releaseId) => this.#schedule(releaseId));
  }

  /**
   * Check a pressing's alerts after a change. One check per pressing at a time; a change
   * during a check runs one more afterwards, however many changes came in.
   */
  #schedule(releaseId) {
    if (this.#running.has(releaseId)) {
      this.#again.add(releaseId);
      return;
    }
    const run = (async () => {
      do {
        this.#again.delete(releaseId);
        await this.check(releaseId).catch((error) =>
          this.log(`[alerts] checking pressing ${releaseId} failed:`, error),
        );
      } while (this.#again.has(releaseId));
    })().finally(() => this.#running.delete(releaseId));
    this.#running.set(releaseId, run);
  }

  /** Resolves when no check is running (tests wait on this after a market change). */
  async idle() {
    while (this.#running.size > 0) await Promise.all(this.#running.values());
  }

  /**
   * Trigger the pressing's alerts that an open ad now matches, and tell their owners.
   * @returns {Promise<number>} how many alerts were triggered
   */
  async check(releaseId) {
    const { rows } = await this.pool.query(TRIGGER_SQL, [releaseId]);
    if (rows.length === 0) return 0;
    const { rows: notices } = await this.pool.query(`${NOTICE_SELECT} WHERE n.id = ANY($1)`, [
      rows.map((row) => row.id),
    ]);
    for (const row of notices) {
      this.live.notifyUser(Number(row.user_id), { type: 'notice', notice: toNotice(row) });
    }
    return rows.length;
  }

  /**
   * Set an alert. It's checked at once, so it may come back already triggered.
   * @param {number} userId
   * @param {{ releaseId: number, kind: 'for_sale' | 'wanted', price: number, grade: number }} input
   *   from createAlertSchema (price in cents)
   */
  async create(userId, input) {
    await this.catalog.ensureRelease(input.releaseId);
    const id = await withTransaction(this.pool, async (client) => {
      // One at a time per trader, so two quick requests can't both squeeze under the limit.
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
      const { rows: counted } = await client.query(
        "SELECT count(*)::int AS active FROM price_alerts WHERE user_id = $1 AND status = 'active'",
        [userId],
      );
      if (counted[0].active >= MAX_ACTIVE_ALERTS) {
        throw new AppError(
          409,
          'ALERT_LIMIT',
          `You can watch up to ${MAX_ACTIVE_ALERTS} prices at once. Remove one first.`,
        );
      }
      const { rows } = await client.query(
        `INSERT INTO price_alerts (user_id, release_id, kind, price_cents, min_grade)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, input.releaseId, input.kind, input.price, input.grade],
      );
      return rows[0].id;
    });
    await this.check(input.releaseId);
    return this.#find(userId, id);
  }

  async #find(userId, alertId) {
    const { rows } = await this.pool.query(`${ALERT_SELECT} WHERE a.id = $1 AND a.user_id = $2`, [
      alertId,
      userId,
    ]);
    if (!rows[0]) throw notFound('Price alert');
    return toAlert(rows[0]);
  }

  /** Stop watching. Only an active alert can be removed. */
  async cancel(userId, alertId) {
    const { rowCount } = await this.pool.query(
      `UPDATE price_alerts SET status = 'cancelled', closed_at = now()
        WHERE id = $1 AND user_id = $2 AND status = 'active'`,
      [alertId, userId],
    );
    if (rowCount === 1) return;
    const alert = await this.#find(userId, alertId);
    throw new AppError(
      409,
      'ALERT_CLOSED',
      alert.status === 'triggered' ? 'That alert has already gone off' : 'That alert was removed',
    );
  }

  /**
   * Your alerts, active ones first (newest first), then the last 20 that went off or were
   * removed. With `releaseId`, only that pressing's.
   */
  async list(userId, releaseId) {
    const { rows } = await this.pool.query(
      `(${ALERT_SELECT}
         WHERE a.user_id = $1 AND a.status = 'active' AND ($2::bigint IS NULL OR a.release_id = $2)
         ORDER BY a.created_at DESC, a.id DESC)
       UNION ALL
       (${ALERT_SELECT}
         WHERE a.user_id = $1 AND a.status <> 'active' AND ($2::bigint IS NULL OR a.release_id = $2)
         ORDER BY a.closed_at DESC, a.id DESC LIMIT 20)`,
      [userId, releaseId ?? null],
    );
    return rows.map(toAlert);
  }

  /** Your last 50 notices, newest first, and how many you haven't read. */
  async notices(userId) {
    const [list, unread] = await Promise.all([
      this.pool.query(`${NOTICE_SELECT} WHERE n.user_id = $1 ORDER BY n.id DESC LIMIT 50`, [
        userId,
      ]),
      this.#unread(userId),
    ]);
    return { notices: list.rows.map(toNotice), unread };
  }

  /** Mark every notice up to and including `upTo` as read. Returns how many are left unread. */
  async markRead(userId, upTo) {
    await this.pool.query(
      'UPDATE notices SET read_at = now() WHERE user_id = $1 AND id <= $2 AND read_at IS NULL',
      [userId, upTo],
    );
    return this.#unread(userId);
  }

  async #unread(userId) {
    const { rows } = await this.pool.query(
      'SELECT count(*)::int AS unread FROM notices WHERE user_id = $1 AND read_at IS NULL',
      [userId],
    );
    return rows[0].unread;
  }
}
