/**
 * Login sessions. The browser keeps a random token in an httpOnly cookie; the
 * database keeps only its SHA-256 hash and an expiry date.
 */
import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'revinyl_session';
export const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

/**
 * A name for a session that is safe to keep in memory and pass around (the live hub uses
 * it to find a session's connections): the same hash the database stores, never the token.
 */
export const sessionIdFor = (token) => hashToken(token);

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {number} userId
 * @param {{ userAgent?: string, now?: Date }} [options] the browser it's for (Part 9 lists
 *   sessions by device)
 * @returns {Promise<{ token: string, expiresAt: Date }>}
 */
export async function createSession(db, userId, { userAgent = '', now = new Date() } = {}) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, created_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $5)`,
    [hashToken(token), userId, expiresAt, userAgent.slice(0, 300), now],
  );
  // Tidy up: expired sessions are useless, so drop this user's old ones.
  await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= $2', [userId, now]);
  return { token, expiresAt };
}

/**
 * The session for a cookie token: its user and when it was last used, or null if the token
 * is unknown or expired.
 * @returns {Promise<{ user: import('../../../shared/auth.js').User, lastSeenAt: Date } | null>}
 */
export async function findSession(db, token, now = new Date()) {
  if (!token || token.length > 100) return null;
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.display_name, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [hashToken(token), now],
  );
  if (!rows[0]) return null;
  return {
    user: { id: Number(rows[0].id), email: rows[0].email, displayName: rows[0].display_name },
    lastSeenAt: rows[0].last_seen_at,
  };
}

/** The logged-in user for a cookie token, or null if it's unknown or expired. */
export async function findSessionUser(db, token, now = new Date()) {
  return (await findSession(db, token, now))?.user ?? null;
}

/**
 * Who a raw Cookie header belongs to, for connections that don't go through Express
 * (the live WebSocket). Returns the user and a session id that logout can match.
 * @param {import('pg').Pool} db
 */
export function sessionFromCookie(db) {
  return async (cookieHeader) => {
    const token = readCookie(cookieHeader, SESSION_COOKIE);
    const user = await findSessionUser(db, token);
    return user ? { userId: user.id, sessionId: sessionIdFor(token) } : null;
  };
}

export async function deleteSession(db, token) {
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

/** Read one cookie from a Cookie header, without pulling in a cookie library. */
export function readCookie(header, name) {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Cookie settings: not readable by page scripts, sent only to our own site, HTTPS-only in production. */
export function sessionCookieOptions(secure, expires) {
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', expires };
}
