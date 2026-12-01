/**
 * The front page (Part 8), read from our own trades and ads. Spec:
 * docs/parts/part-8-front-page.md. Tests: server/test/front.int.test.js.
 *
 *   lead        the pressing that sold most in the last 7 days (or, in a week with no
 *               sales, the one with the most open ads), with the facts the front page
 *               writes its story from
 *   firstShelf  our hand-picked records (firstShelf.js), with the cheapest copy for sale
 *   wanted      the newest WANTED ads from anyone
 *
 * "This week" is measured on the database's clock, the same one that stamps every trade,
 * because this server's clock can be a moment behind it (Render next to Neon, or Docker's VM
 * locally) and a sale made just now would otherwise not count yet.
 *
 * Only reVINYL trades and ads count; Discogs is only the catalog. Buyers are never named:
 * a WANTED ad shows how many trades its buyer has finished, or that it's a trading bot
 * (Part 19). Sellers sign their ads, so the lead's photo credits the seller. The reVINYL 30
 * index next to all this is Part 18's (server/src/analytics/marketIndex.js).
 */
import { FRONT_WANTED_SIZE, formatCents, LEAD_WINDOW_DAYS } from '../../../shared/index.js';
import { FIRST_SHELF } from './firstShelf.js';

/** A trader's finished trades, as buyer or seller (the same count the market page shows). */
const TRADE_COUNT = (userColumn) => `(SELECT count(*)::int FROM trades t
   WHERE t.status = 'completed' AND (t.buyer_id = ${userColumn} OR t.seller_id = ${userColumn}))`;

/**
 * The First Shelf is for new collectors, so its "From $…" is the cheapest copy that plays
 * well (VG or better), and only falls back to a rougher copy when there's nothing better.
 */
const GOOD_ENOUGH_GRADE = 5;

/** Sales are trades that weren't refunded (a refund undoes the sale). */
const SOLD = `status <> 'refunded'`;

const priceOrNull = (cents) => (cents === null || cents === undefined ? null : formatCents(cents));

/**
 * The pressing to lead with: the most sales (not refunded) in the last LEAD_WINDOW_DAYS
 * days, the one that sold most recently breaking ties; or in a week with no sales the one
 * with the most open ads (FOR SALE and WANTED), newest ad breaking ties. Null when the
 * exchange has neither.
 * @returns {Promise<{ releaseId: number, reason: 'sales' | 'ads' } | null>}
 */
async function pickLead(db) {
  const { rows: sold } = await db.query(
    `SELECT release_id FROM trades
      WHERE ${SOLD} AND created_at > now() - make_interval(days => $1)
      GROUP BY release_id
      ORDER BY count(*) DESC, max(created_at) DESC, release_id
      LIMIT 1`,
    [LEAD_WINDOW_DAYS],
  );
  if (sold[0]) return { releaseId: sold[0].release_id, reason: 'sales' };
  const { rows } = await db.query(
    `SELECT release_id FROM orders WHERE status = 'open'
      GROUP BY release_id
      ORDER BY count(*) DESC, max(created_at) DESC, release_id
      LIMIT 1`,
  );
  return rows[0] ? { releaseId: rows[0].release_id, reason: 'ads' } : null;
}

/**
 * The facts the lead story is written from (the browser writes the words, lib/front.js).
 * @returns {Promise<import('../../../shared/front.js').Lead>}
 */
async function loadLead(db, { releaseId, reason }) {
  const [release, week, lastSale, forSale, wanted, photo] = await Promise.all([
    db.query(
      'SELECT id, title, artist, year, label, cover_url, thumb_url FROM releases WHERE id = $1',
      [releaseId],
    ),
    db.query(
      `SELECT count(*)::int AS sales FROM trades
        WHERE release_id = $1 AND ${SOLD}
          AND created_at > now() - make_interval(days => $2)`,
      [releaseId, LEAD_WINDOW_DAYS],
    ),
    // The last sale, and the sale of the same grade before it (for "up $3").
    db.query(
      `SELECT last.price_cents, last.grade,
              (SELECT p.price_cents FROM trades p
                WHERE p.release_id = $1 AND p.${SOLD} AND p.grade = last.grade
                  AND (p.created_at, p.id) < (last.created_at, last.id)
                ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS before_cents
         FROM (SELECT id, price_cents, grade, created_at FROM trades
                WHERE release_id = $1 AND ${SOLD}
                ORDER BY created_at DESC, id DESC LIMIT 1) last`,
      [releaseId],
    ),
    db.query(
      `SELECT o.price_cents, c.grade, count(*) OVER ()::int AS count
         FROM orders o JOIN copies c ON c.id = o.copy_id
        WHERE o.release_id = $1 AND o.side = 'ask' AND o.status = 'open'
        ORDER BY o.price_cents, c.grade DESC, o.id
        LIMIT 1`,
      [releaseId],
    ),
    db.query(
      `SELECT price_cents, min_grade, count(*) OVER ()::int AS count
         FROM orders
        WHERE release_id = $1 AND side = 'bid' AND status = 'open'
        ORDER BY price_cents DESC, created_at, id
        LIMIT 1`,
      [releaseId],
    ),
    // A seller's photo of a copy that's for sale (anyone may see those), cheapest first.
    db.query(
      `SELECT p.copy_id, p.position, u.display_name
         FROM orders o
         JOIN copy_photos p ON p.copy_id = o.copy_id
         JOIN users u ON u.id = o.user_id
        WHERE o.release_id = $1 AND o.side = 'ask' AND o.status = 'open'
        ORDER BY o.price_cents, o.id, p.position
        LIMIT 1`,
      [releaseId],
    ),
  ]);

  const r = release.rows[0];
  const sale = lastSale.rows[0];
  const ask = forSale.rows[0];
  const bid = wanted.rows[0];
  const picture = photo.rows[0];
  return {
    reason,
    release: {
      id: r.id,
      title: r.title,
      artist: r.artist,
      year: r.year,
      label: r.label,
      coverUrl: r.cover_url,
      thumbUrl: r.thumb_url,
    },
    weekSales: week.rows[0].sales,
    lastSale: sale
      ? {
          price: formatCents(sale.price_cents),
          grade: sale.grade,
          change:
            sale.before_cents === null ? null : formatCents(sale.price_cents - sale.before_cents),
        }
      : null,
    forSale: {
      count: ask?.count ?? 0,
      cheapest: ask ? { price: formatCents(ask.price_cents), grade: ask.grade } : null,
    },
    wanted: {
      count: bid?.count ?? 0,
      best: bid ? { price: formatCents(bid.price_cents), minGrade: bid.min_grade } : null,
    },
    photo: picture
      ? {
          url: `/api/copies/${picture.copy_id}/photos/${picture.position}`,
          seller: picture.display_name,
        }
      : null,
  };
}

/**
 * The First Shelf, in our order, with each record's cheapest copy for sale (VG or better
 * when there is one). A pick that isn't cached yet is left out rather than fetched from
 * Discogs mid-request.
 * @param {readonly { releaseId: number, head: string }[]} picks
 * @returns {Promise<import('../../../shared/front.js').ShelfPick[]>}
 */
export async function loadFirstShelf(db, picks = FIRST_SHELF) {
  const { rows } = await db.query(
    `SELECT r.id, r.title, r.artist, r.year, r.cover_url, r.thumb_url,
            cheap.price_cents, cheap.grade
       FROM releases r
       LEFT JOIN LATERAL (
            SELECT o.price_cents, c.grade FROM orders o JOIN copies c ON c.id = o.copy_id
             WHERE o.release_id = r.id AND o.side = 'ask' AND o.status = 'open'
             ORDER BY (c.grade >= ${GOOD_ENOUGH_GRADE}) DESC, o.price_cents, c.grade DESC, o.id
             LIMIT 1) cheap ON true
      WHERE r.id = ANY($1::bigint[])`,
    [picks.map((pick) => pick.releaseId)],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return picks
    .filter((pick) => byId.has(pick.releaseId))
    .map((pick) => {
      const row = byId.get(pick.releaseId);
      return {
        release: {
          id: row.id,
          title: row.title,
          artist: row.artist,
          year: row.year,
          coverUrl: row.cover_url,
          thumbUrl: row.thumb_url,
        },
        head: pick.head,
        cheapest:
          row.price_cents === null
            ? null
            : { price: priceOrNull(row.price_cents), grade: row.grade },
      };
    });
}

/**
 * The newest WANTED ads on the whole exchange: people's first, then the trading bots' (Part
 * 19) to fill in, so a visitor sees real buyers when there are any.
 * @returns {Promise<import('../../../shared/front.js').FrontWanted[]>}
 */
export async function loadRecentWanted(db, limit = FRONT_WANTED_SIZE) {
  const { rows } = await db.query(
    `SELECT o.id, o.price_cents, o.min_grade, o.note, r.id AS release_id, r.title, r.artist,
            r.year, ${TRADE_COUNT('o.user_id')} AS buyer_trades, u.is_bot
       FROM orders o
       JOIN releases r ON r.id = o.release_id
       JOIN users u ON u.id = o.user_id
      WHERE o.side = 'bid' AND o.status = 'open'
      ORDER BY u.is_bot, o.created_at DESC, o.id DESC
      LIMIT $1`,
    [limit],
  );
  return rows.map((row) => ({
    orderId: row.id,
    release: { id: row.release_id, title: row.title, artist: row.artist, year: row.year },
    price: formatCents(row.price_cents),
    minGrade: row.min_grade,
    note: row.note,
    buyer: { trades: row.buyer_trades, bot: row.is_bot },
  }));
}

/**
 * Everything on the front page except the index.
 * @param {import('pg').Pool} db
 * @param {{ picks?: readonly { releaseId: number, head: string }[] }} [options]
 * @returns {Promise<import('../../../shared/front.js').FrontPage>}
 */
export async function loadFront(db, { picks = FIRST_SHELF } = {}) {
  const [choice, firstShelf, wanted] = await Promise.all([
    pickLead(db),
    loadFirstShelf(db, picks),
    loadRecentWanted(db),
  ]);
  return {
    asOf: new Date().toISOString(),
    lead: choice ? await loadLead(db, choice) : null,
    firstShelf,
    wanted,
  };
}
