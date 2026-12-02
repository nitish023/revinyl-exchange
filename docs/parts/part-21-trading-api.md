# Part 21 (Sauransh): the trading API

**Goal:** let traders' own programs trade on reVINYL, the way trading firms connect to real exchanges (Coinbase,
Binance, Kraken all have signed APIs), without any of the ways that goes wrong: stolen secrets, replayed requests,
requests changed in flight, or a stolen key taking over the account.

## Why Ed25519 signatures, not HMAC

Most exchange APIs use HMAC: the exchange and the trader share a secret, and each request carries
`HMAC(secret, request)`. That means **the exchange must be able to read every secret**, so one database leak exposes
every trader's key.

reVINYL uses **Ed25519 public-key signatures** instead (RFC 8032, what SSH keys use). The trader's program signs with
the private half; reVINYL stores only the public half, which can check a signature but can't make one. A copy of
reVINYL's whole database can't sign a single request. A trader who wants to can paste their own public key, so
reVINYL never sees the private half even once; otherwise reVINYL makes the pair, shows the private half once, and
forgets it.

## A signed request

| Header                | What it is                                                  |
| --------------------- | ----------------------------------------------------------- |
| `X-Revinyl-Key`       | the key id, `rvk_` and 20 letters and digits (not a secret) |
| `X-Revinyl-Timestamp` | milliseconds since 1970                                     |
| `X-Revinyl-Nonce`     | 16 to 64 random characters, never reused                    |
| `X-Revinyl-Signature` | base64url Ed25519 signature of the text below               |

The signed text is five lines (`shared/apiKeys.js`, `signingText`):

```
<timestamp>
<nonce>
<METHOD>
<path with query, e.g. /api/orders?status=open>
<hex SHA-256 of the exact body bytes, or of "" when there's none>
```

The server checks, in this order, so nothing is written for a request that isn't genuine
(`server/src/apiKeys/apiKeyAuth.js`):

1. the four headers are there and well formed;
2. the key exists and isn't revoked;
3. the timestamp is within **30 seconds** of the server's clock: a captured request is useless half a minute later;
4. the signature matches, over the method, path, query and body: a captured request can't be pointed elsewhere or
   changed;
5. the nonce hasn't been seen: a captured request can't be sent again inside those 30 seconds either. Nonces are kept
   for two minutes, longer than any timestamp that still passes.

Then the request acts as the key's owner. **Its cookies are ignored**, so a key can't borrow a browser session.

## What a key may do

- **Scopes:** `read` (GET only) or `trade` (also place, cancel, buy, sell, ship, bid, set alerts). A trade key can
  always read.
- **Never, whatever the scope:** anything under `/api/auth`, `/api/account` or `/api/api-keys`, Discogs imports, and
  photo uploads. A stolen key can trade, but it can't change the password, sign out the owner, make more keys or
  revoke itself. Revoking it on the website stops it at once.
- **Limits:** 5 active keys per trader; each key has its own rate allowance, apart from its owner's browser.
- **The security log** (Part 9) records each key made and revoked.

## Using it

The Listening Room has **Trading API keys**: name a key, choose whether it may trade, and either paste your own public
key or download the one made for you (`revinyl-rvk_….pem`).

`tools/trader/client.js` signs requests for you:

```js
import { readFileSync } from 'node:fs';
import { createTrader } from './tools/trader/client.js';

const trader = createTrader({
  baseUrl: 'https://revinyl.onrender.com',
  keyId: 'rvk_…',
  privateKey: readFileSync('revinyl-rvk_….pem', 'utf8'),
});
const { wallet } = await trader.get('/api/wallet');
await trader.post('/api/orders', { side: 'bid', releaseId: 249504, price: '20.00', minGrade: 6 });
```

`tools/trader/marketMaker.js` is a whole program on top of it: Part 19's market maker run from outside, quoting a bid
under and an ask over fair value, shaded by the copies it holds, and only replacing its ads when the prices move:

```bash
REVINYL_KEY_ID=rvk_… REVINYL_KEY_FILE=revinyl-rvk_….pem npm run trader -- 249504 --grade 6
```

## API

| Method | Path                | What it does                                                          |
| ------ | ------------------- | --------------------------------------------------------------------- |
| GET    | `/api/api-keys`     | your keys (never a private key: reVINYL doesn't have them)            |
| POST   | `/api/api-keys`     | `{ name, scopes, publicKey? }` → `{ key, privateKey? }`, private once |
| DELETE | `/api/api-keys/:id` | revoke                                                                |

## Tests

- `signing.test.js`: key ids are unbiased (rejection sampling); signatures check out only for the right key and text;
  only Ed25519 _public_ keys are accepted. The test found that Node will derive a public key from a pasted _private_
  key, so pasted private keys are now refused outright.
- `apiKeys.int.test.js`: the private half is never stored; bring your own key (RSA refused); 5-key limit; revoked keys
  stop at once; trading as the owner; a changed body, path or signature, a replay and a stale timestamp are each
  refused with nothing written; read keys can't trade; a stolen key can't reach the account; cookies are ignored;
  and the outside market maker quoting through a real HTTP port.
- `e2e/tradingApi.spec.js`: a key made in Chrome trades from a program, and the ad appears on the open page live.
