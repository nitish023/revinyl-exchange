/**
 * Account security (Part 9): slowing down password guessing per account, the account's
 * security log, and the sessions its owner can see and sign out. Spec:
 * docs/parts/part-9-security.md.
 */
import { AppError } from '../errors.js';
import { sessionIdFor } from './sessions.js';

/** Wrong passwords allowed for an email before each new try has to wait. */
export const FREE_FAILURES = 5;
/** The first wait, doubling with each further failure... */
const FIRST_LOCK_MS = 30_000;
/** ...up to this. */
export const MAX_LOCK_MS = 15 * 60_000;
/** Failures older than this are forgotten. */
const FAILURE_MEMORY_MS = 24 * 60 * 60_000;
/** Security events are kept this long. */
const EVENT_DAYS = 90;
/** How stale a session's "last used" may get before a request refreshes it. */
const SEEN_REFRESH_MS = 5 * 60_000;
const MAX_USER_AGENT = 300;

/**
 * How long the next try must wait after `failures` wrong passwords in a row:
 * nothing for the first five, then 30 s, 1 min, 2 min... up to 15 min.
 * @param {number} failures
 */
export function lockMsAfter(failures) {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(MAX_LOCK_MS, FIRST_LOCK_MS * 2 ** (failures - FREE_FAILURES));
}

/** "2 minutes", "30 seconds": how long to wait, rounded up. */
export function waitText(ms) {
  if (ms < 60_000) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  const minutes = Math.ceil(ms / 60_000);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** A user agent cut to what we store. */
export const clipUserAgent = (userAgent) => (userAgent ?? '').slice(0, MAX_USER_AGENT);

/**
 * Runs one login attempt for `email` with the per-account throttle around it. Attempts for
 * the same email take turns (an advisory lock), so a burst of parallel guesses can't all
 * slip in before the first failure is counted. `attempt` checks the password and returns
 * true if it was right.
 *
 * Throws 429 ACCOUNT_THROTTLED while the email is waiting out a lock. The throttle is
 * keyed by email whether or not it has an account, so it doesn't reveal which do.
 * @param {import('pg').Pool} pool
 * @param {string} email already lower-cased
 * @param {() => Promise<boolean>} attempt
 * @returns {Promise<boolean>} whether the password was right
 */
export async function throttledLogin(pool, email, attempt, now = new Date()) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Namespace 9 keeps these locks apart from the pressing locks, which are single bigints.
    await client.query("SELECT pg_advisory_xact_lock(9, hashtext('login:' || $1))", [email]);
    const { rows } = await client.query(
      'SELECT failures, last_failure_at, locked_until FROM login_failures WHERE email = $1',
      [email],
    );
    const record = rows[0];
    if (record?.locked_until && record.locked_until > now) {
      const wait = record.locked_until.getTime() - now.getTime();
      throw new AppError(
        429,
        'ACCOUNT_THROTTLED',
        `Too many wrong passwords for this email. Try again in ${waitText(wait)}.`,
      );
    }
    const ok = await attempt();
    if (ok) {
      await client.query('DELETE FROM login_failures WHERE email = $1', [email]);
    } else {
      const forgotten =
        !record || now.getTime() - record.last_failure_at.getTime() > FAILURE_MEMORY_MS;
      const failures = forgotten ? 1 : record.failures + 1;
      const lockMs = lockMsAfter(failures);
      await client.query(
        `INSERT INTO login_failures (email, failures, last_failure_at, locked_until)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
           SET failures = $2, last_failure_at = $3, locked_until = $4`,
        [email, failures, now, lockMs ? new Date(now.getTime() + lockMs) : null],
      );
    }
    await client.query('COMMIT');
    return ok;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {number} userId
 * @param {'signed_in' | 'wrong_password' | 'password_changed' | 'signed_out_elsewhere'
 *   | 'api_key_created' | 'api_key_revoked'} kind
 * @param {string} [userAgent]
 */
export async function recordSecurityEvent(db, userId, kind, userAgent = '') {
  await db.query('INSERT INTO security_events (user_id, kind, user_agent) VALUES ($1, $2, $3)', [
    userId,
    kind,
    clipUserAgent(userAgent),
  ]);
  await db.query(
    `DELETE FROM security_events
      WHERE user_id = $1 AND created_at < now() - make_interval(days => $2)`,
    [userId, EVENT_DAYS],
  );
}

/**
 * The account's sessions (newest use first, the current one marked) and its last 20
 * security events, for the Listening Room.
 * @param {import('pg').Pool} db
 * @param {number} userId
 * @param {string} currentToken the cookie token of the request asking
 */
export async function loadAccountSecurity(db, userId, currentToken) {
  const currentHash = sessionIdFor(currentToken);
  const [sessions, events] = await Promise.all([
    db.query(
      `SELECT id, token_hash, user_agent, created_at, last_seen_at
         FROM sessions WHERE user_id = $1 AND expires_at > now()
        ORDER BY (token_hash = $2) DESC, last_seen_at DESC`,
      [userId, currentHash],
    ),
    db.query(
      `SELECT kind, user_agent, created_at FROM security_events
        WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20`,
      [userId],
    ),
  ]);
  return {
    sessions: sessions.rows.map((row) => ({
      id: Number(row.id),
      current: row.token_hash === currentHash,
      device: describeDevice(row.user_agent),
      signedInAt: row.created_at.toISOString(),
      lastSeenAt: row.last_seen_at.toISOString(),
    })),
    events: events.rows.map((row) => ({
      kind: row.kind,
      device: describeDevice(row.user_agent),
      at: row.created_at.toISOString(),
    })),
  };
}

/**
 * Signs out one of the user's sessions by its public id. Returns the ended session's
 * internal id (for closing its live connections), or throws 404 if it isn't theirs.
 */
export async function endSession(db, userId, sessionId) {
  const { rows } = await db.query(
    'DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING token_hash',
    [sessionId, userId],
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'That session has already ended');
  return rows[0].token_hash;
}

/**
 * Signs out every session of the user except the one with `keepToken`. Returns the ended
 * sessions' internal ids.
 */
export async function endOtherSessions(db, userId, keepToken) {
  const { rows } = await db.query(
    'DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING token_hash',
    [userId, sessionIdFor(keepToken)],
  );
  return rows.map((row) => row.token_hash);
}

/**
 * Marks a session as used now, at most once every five minutes (so reading a page isn't a
 * database write every time).
 * @param {Date} lastSeenAt what the session row said
 */
export async function touchSession(db, token, lastSeenAt, now = new Date()) {
  if (now.getTime() - lastSeenAt.getTime() < SEEN_REFRESH_MS) return;
  await db.query('UPDATE sessions SET last_seen_at = $2 WHERE token_hash = $1', [
    sessionIdFor(token),
    now,
  ]);
}

const BROWSERS = [
  ['Edge', /Edg(e|A|iOS)?\//],
  ['Opera', /OPR\//],
  ['Firefox', /Firefox\/|FxiOS\//],
  ['Chrome', /Chrome\/|CriOS\//],
  ['Safari', /Version\/[\d.]+.*Safari\//],
];
const SYSTEMS = [
  ['iPhone', /iPhone/],
  ['iPad', /iPad/],
  ['Android', /Android/],
  ['Windows', /Windows NT/],
  ['macOS', /Mac OS X|Macintosh/],
  ['ChromeOS', /CrOS/],
  ['Linux', /Linux/],
];

/**
 * "Chrome on macOS" from a user agent, good enough for someone to recognise their own
 * devices. Never shown to anyone else.
 * @param {string} userAgent
 */
export function describeDevice(userAgent) {
  if (!userAgent) return 'Unknown device';
  const browser = BROWSERS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const system = SYSTEMS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  if (browser && system) return `${browser} on ${system}`;
  if (browser || system) return browser ?? system;
  return /curl|wget|python|node|undici|supertest/i.test(userAgent) ? 'A script' : 'Unknown device';
}
