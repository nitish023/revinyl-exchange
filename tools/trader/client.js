/**
 * A small client for reVINYL's trading API (Part 21), for your own programs. It signs every
 * request with your key, the way docs/parts/part-21-trading-api.md describes.
 *
 *   import { readFileSync } from 'node:fs';
 *   import { createTrader } from './tools/trader/client.js';
 *   const trader = createTrader({
 *     baseUrl: 'https://revinyl.onrender.com',
 *     keyId: 'rvk_...',
 *     privateKey: readFileSync('revinyl-rvk_....pem', 'utf8'),
 *   });
 *   const { wallet } = await trader.get('/api/wallet');
 *   await trader.post('/api/orders', { side: 'bid', releaseId: 249504, price: '20.00', minGrade: 6 });
 *
 * Node only (it uses node:crypto); a browser uses the website's own login instead.
 */
import { createHash, createPrivateKey, randomBytes, sign } from 'node:crypto';
import { API_HEADERS, signingText } from '../../shared/apiKeys.js';

/** The four headers that sign one request. Exported for tests and for other HTTP clients. */
export function signedHeaders({ keyId, privateKey, method, path, body = '', now = Date.now() }) {
  const timestamp = String(now);
  const nonce = randomBytes(18).toString('base64url');
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const text = signingText({ timestamp, nonce, method, path, bodyHash });
  const signature = sign(null, Buffer.from(text), privateKey).toString('base64url');
  return {
    [API_HEADERS.key]: keyId,
    [API_HEADERS.timestamp]: timestamp,
    [API_HEADERS.nonce]: nonce,
    [API_HEADERS.signature]: signature,
  };
}

/** Thrown for any answer that isn't 2xx, with the API's error code and message. */
export class TraderError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'TraderError';
    this.status = status;
    this.code = code;
  }
}

/**
 * @param {{ baseUrl: string, keyId: string, privateKey: string, fetch?: typeof fetch }} options
 *   privateKey: the PEM text the website gave you (or your own)
 */
export function createTrader({ baseUrl, keyId, privateKey, fetch: send = fetch }) {
  const key = createPrivateKey(privateKey);
  async function request(method, path, payload) {
    const body = payload === undefined ? '' : JSON.stringify(payload);
    const headers = signedHeaders({ keyId, privateKey: key, method, path, body });
    if (body) headers['content-type'] = 'application/json';
    const response = await send(new URL(path, baseUrl), {
      method,
      headers,
      body: body || undefined,
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      throw new TraderError(
        response.status,
        data?.error?.code ?? 'UNKNOWN',
        data?.error?.message ?? `The API answered ${response.status}`,
      );
    }
    return data;
  }
  return {
    get: (path) => request('GET', path),
    post: (path, payload = {}) => request('POST', path, payload),
    delete: (path) => request('DELETE', path),
  };
}
