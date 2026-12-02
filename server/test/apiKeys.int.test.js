/**
 * Part 21: the trading API, against the real database. Requests are signed by the same code
 * traders use (tools/trader/client.js).
 */
import { generateKeyPairSync } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_API_KEYS } from '../../shared/index.js';
import { createTrader, signedHeaders } from '../../tools/trader/client.js';
import { quoteOnce } from '../../tools/trader/marketMaker.js';
import { createApp } from '../src/app.js';
import { seedDemo } from '../src/db/seed.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';
import { RELEASE, traders, VG_PLUS } from './traders.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });
const { signUp, addCopy, listCopy, query } = traders(ctx, app);

beforeEach(() => resetDatabase(ctx.pool));
afterAll(async () => {
  await ctx.alerts.idle();
  await ctx.pool.end();
});

/** Make a key from the website (with the owner's cookie) and return what a program needs. */
async function makeKey(user, scopes = ['trade']) {
  const { body } = await user.post('/api/api-keys', { name: 'my bot', scopes }).expect(201);
  return { keyId: body.key.keyId, privateKey: body.privateKey, key: body.key };
}

/** A signed request with supertest. `tweak` can change the headers or body after signing. */
function signed(key, method, path, payload, { tweak = (parts) => parts, now } = {}) {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const headers = signedHeaders({ ...key, method, path, body, now });
  const parts = tweak({ headers, body, path });
  let call = request(app)[method.toLowerCase()](parts.path).set(parts.headers);
  if (parts.body) call = call.set('content-type', 'application/json').send(parts.body);
  return call;
}

describe('keys', () => {
  it('makes a key: the private half is shown once, and only the public half is stored', async () => {
    const owner = await signUp('owner');
    const { body } = await owner
      .post('/api/api-keys', { name: 'pricing bot', scopes: ['trade'] })
      .expect(201);
    expect(body.key).toMatchObject({
      name: 'pricing bot',
      scopes: ['read', 'trade'],
      revokedAt: null,
    });
    expect(body.key.keyId).toMatch(/^rvk_[a-z0-9]{20}$/);
    expect(body.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----/);

    const [stored] = await query('SELECT * FROM api_keys');
    expect(stored.public_key).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    expect(JSON.stringify(stored)).not.toContain(body.privateKey.split('\n')[1]);
    const listed = (await owner.get('/api/api-keys').expect(200)).body.keys;
    expect(JSON.stringify(listed)).not.toContain('PRIVATE');
  });

  it('takes your own public key, so we never see the private one', async () => {
    const owner = await signUp('owner');
    const pair = generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const { body } = await owner
      .post('/api/api-keys', { name: 'mine', scopes: ['read'], publicKey: pair.publicKey })
      .expect(201);
    expect(body.privateKey).toBeUndefined();
    const key = { keyId: body.key.keyId, privateKey: pair.privateKey };
    await signed(key, 'GET', '/api/wallet').expect(200);

    const rsa = generateKeyPairSync('rsa', {
      modulusLength: 1024,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const refused = await owner
      .post('/api/api-keys', { name: 'rsa', scopes: ['read'], publicKey: rsa.publicKey })
      .expect(400);
    expect(refused.body.error.fields).toEqual({ publicKey: 'That isn’t an Ed25519 public key' });
  });

  it(`allows ${MAX_API_KEYS} active keys, and revoking one stops it at once`, async () => {
    const owner = await signUp('owner');
    const keys = [];
    for (let i = 0; i < MAX_API_KEYS; i += 1) keys.push(await makeKey(owner, ['read']));
    expect(
      (await owner.post('/api/api-keys', { name: 'one more', scopes: ['read'] }).expect(409)).body
        .error.code,
    ).toBe('KEY_LIMIT');
    await signed(keys[0], 'GET', '/api/wallet').expect(200);
    await owner.del(`/api/api-keys/${keys[0].key.id}`).expect(204);
    const after = await signed(keys[0], 'GET', '/api/wallet').expect(401);
    expect(after.body.error.code).toBe('UNKNOWN_KEY');
    await owner.post('/api/api-keys', { name: 'replacement', scopes: ['read'] }).expect(201);
    const events = (await owner.get('/api/account/security')).body.security.events.map(
      (e) => e.kind,
    );
    expect(events.filter((kind) => kind === 'api_key_created')).toHaveLength(MAX_API_KEYS + 1);
    expect(events).toContain('api_key_revoked');
  });

  it('is yours alone: nobody else can list or revoke it', async () => {
    const [owner, other] = [await signUp('owner'), await signUp('other')];
    const { key } = await makeKey(owner);
    expect((await other.get('/api/api-keys').expect(200)).body.keys).toEqual([]);
    await other.del(`/api/api-keys/${key.id}`).expect(404);
  });
});

describe('signed requests', () => {
  it('trade as the key’s owner: read the wallet, place and cancel an order', async () => {
    const owner = await signUp('owner');
    const key = await makeKey(owner);
    const { body: wallet } = await signed(key, 'GET', '/api/wallet').expect(200);
    expect(wallet.wallet.cash).toBe('2000.00');
    const { body: placed } = await signed(key, 'POST', '/api/orders', {
      side: 'bid',
      releaseId: RELEASE,
      price: '20.00',
      minGrade: VG_PLUS,
    }).expect(201);
    const [row] = await query('SELECT user_id FROM orders WHERE id = $1', [placed.order.id]);
    expect(Number(row.user_id)).toBe(owner.id);
    const { body: cancelled } = await signed(
      key,
      'DELETE',
      `/api/orders/${placed.order.id}`,
    ).expect(200);
    expect(cancelled.order.status).toBe('cancelled');
    await expectExchangeConsistent(ctx);
  });

  it('buys from an ad, the full path signed with its query string', async () => {
    const [seller, buyer] = [await signUp('seller'), await signUp('buyer')];
    const { order } = await listCopy(seller, '30.00');
    const key = await makeKey(buyer);
    const { body } = await signed(
      key,
      'GET',
      `/api/orders?status=open&releaseId=${RELEASE}`,
    ).expect(200);
    expect(body.orders).toEqual([]);
    await signed(key, 'POST', `/api/orders/${order.id}/buy`, {}).expect(201);
    await expectExchangeConsistent(ctx);
  });

  it.each([
    [
      'a changed body',
      ({ headers, path }) => ({
        headers,
        path,
        body: JSON.stringify({ side: 'bid', price: '9999.00' }),
      }),
    ],
    ['a different path', ({ headers, body }) => ({ headers, body, path: '/api/trades' })],
    [
      'someone else’s signature',
      ({ headers, body, path }) => ({
        headers: { ...headers, 'x-revinyl-signature': 'A'.repeat(86) },
        body,
        path,
      }),
    ],
  ])('refuses %s', async (_what, tweak) => {
    const owner = await signUp('owner');
    const key = await makeKey(owner);
    const response = await signed(
      key,
      'POST',
      '/api/orders',
      { side: 'bid', releaseId: RELEASE, price: '20.00', minGrade: 6 },
      { tweak },
    ).expect(401);
    expect(response.body.error.code).toBe('BAD_SIGNATURE');
    expect(await query('SELECT * FROM orders')).toEqual([]);
  });

  it('refuses the same request sent twice (a replay), and one signed too long ago', async () => {
    const owner = await signUp('owner');
    const key = await makeKey(owner);
    const headers = signedHeaders({ ...key, method: 'GET', path: '/api/wallet' });
    await request(app).get('/api/wallet').set(headers).expect(200);
    const replay = await request(app).get('/api/wallet').set(headers).expect(401);
    expect(replay.body.error.code).toBe('REPLAYED');

    const stale = await signed(key, 'GET', '/api/wallet', undefined, {
      now: Date.now() - 31_000,
    }).expect(401);
    expect(stale.body.error.code).toBe('STALE_REQUEST');
    await signed(key, 'GET', '/api/wallet', undefined, { now: Date.now() + 20_000 }).expect(200);
  });

  it('refuses a request with some of the headers missing or malformed', async () => {
    const owner = await signUp('owner');
    const key = await makeKey(owner);
    const headers = signedHeaders({ ...key, method: 'GET', path: '/api/wallet' });
    const missing = await request(app)
      .get('/api/wallet')
      .set({ ...headers, 'x-revinyl-nonce': 'short' })
      .expect(401);
    expect(missing.body.error.code).toBe('BAD_SIGNATURE');
    const unknown = await signed(
      { ...key, keyId: 'rvk_aaaaaaaaaaaaaaaaaaaa' },
      'GET',
      '/api/wallet',
    ).expect(401);
    expect(unknown.body.error.code).toBe('UNKNOWN_KEY');
  });

  it('a read key can look but not trade', async () => {
    const owner = await signUp('owner');
    const key = await makeKey(owner, ['read']);
    await signed(key, 'GET', '/api/wallet').expect(200);
    const refused = await signed(key, 'POST', '/api/orders', {
      side: 'bid',
      releaseId: RELEASE,
      price: '20.00',
      minGrade: 6,
    }).expect(403);
    expect(refused.body.error.code).toBe('KEY_SCOPE');
  });

  it('a stolen key can’t touch the account: no new keys, no password, no sessions', async () => {
    const owner = await signUp('owner');
    const key = await makeKey(owner);
    for (const [method, path, body] of [
      ['POST', '/api/api-keys', { name: 'sneaky', scopes: ['trade'] }],
      ['GET', '/api/api-keys'],
      ['POST', '/api/account/password', { currentPassword: 'x', newPassword: 'giant steps 1960' }],
      ['POST', '/api/account/sessions/sign-out-others', {}],
      ['POST', '/api/auth/logout', {}],
    ]) {
      const response = await signed(key, method, path, body).expect(403);
      expect(response.body.error.code, path).toBe('BROWSER_ONLY');
    }
  });

  it('ignores cookies on a signed request, so a key can’t borrow a session', async () => {
    const [owner, other] = [await signUp('owner'), await signUp('other')];
    const key = await makeKey(owner);
    const otherCookie = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'other@example.com', password: 'crate digging 77' })
    ).headers['set-cookie'][0].split(';')[0];
    const headers = signedHeaders({ ...key, method: 'GET', path: '/api/auth/me' });
    // /auth is browser-only for keys anyway; check who /api/wallet thinks it is.
    const walletHeaders = signedHeaders({ ...key, method: 'GET', path: '/api/orders' });
    await request(app).get('/api/auth/me').set(headers).set('Cookie', otherCookie).expect(403);
    await other
      .post('/api/orders', { side: 'bid', releaseId: RELEASE, price: '5.00', minGrade: 6 })
      .expect(201);
    const { body } = await request(app)
      .get('/api/orders')
      .set(walletHeaders)
      .set('Cookie', otherCookie)
      .expect(200);
    expect(body.orders).toEqual([]);
  });
});

describe('an outside market maker (tools/trader/marketMaker.js)', () => {
  it('quotes a bid under fair value and an ask over it, through the API only, and leaves them be', async () => {
    await seedDemo(ctx.pool);
    const maker = await signUp('outsidefirm');
    await addCopy(maker, { grade: VG_PLUS });
    const key = await makeKey(maker);
    const server = app.listen(0);
    try {
      const trader = createTrader({
        baseUrl: `http://localhost:${server.address().port}`,
        ...key,
      });
      const first = await quoteOnce(trader, { releaseId: RELEASE, grade: VG_PLUS });
      expect(first).toHaveLength(2);
      const [bid, ask] = first.map((line) => Number(line.match(/\$([\d.]+)/)[1]));
      const fair = Number(
        (
          await request(app).get(`/api/releases/${RELEASE}/pricing`)
        ).body.pricing.fairValue.grades.find((row) => row.grade === VG_PLUS).fair,
      );
      expect(bid).toBeLessThan(fair);
      expect(ask).toBeGreaterThan(fair);
      expect(await quoteOnce(trader, { releaseId: RELEASE, grade: VG_PLUS })).toEqual([
        `${RELEASE}: quotes unchanged`,
      ]);
      const open = await query(
        "SELECT side FROM orders WHERE user_id = $1 AND status = 'open' ORDER BY side",
        [maker.id],
      );
      expect(open.map((row) => row.side)).toEqual(['ask', 'bid']);
    } finally {
      server.close();
    }
    await expectExchangeConsistent(ctx);
  });
});
