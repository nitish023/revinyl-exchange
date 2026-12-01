/**
 * Small wrapper around fetch. Every failure becomes an ApiError with a
 * message that is safe to show the user — network errors included.
 */

export class ApiError extends Error {
  status;
  code;
  fields;

  constructor(status, code, message, fields = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function isApiErrorBody(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error?.message === 'string'
  );
}

export function isAbortError(error) {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** The headers and body for a request: JSON for `body`, or a file sent as itself for `file`. */
function payload(options) {
  if (options.file !== undefined) {
    return { headers: { 'Content-Type': options.file.type }, body: options.file };
  }
  if (options.body !== undefined) {
    return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) };
  }
  return { headers: undefined, body: undefined };
}

async function request(method, path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      ...payload(options),
      signal: options.signal ?? null,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (isApiErrorBody(data)) {
      throw new ApiError(response.status, data.error.code, data.error.message, data.error.fields);
    }
    throw new ApiError(response.status, 'UNKNOWN', 'Something went wrong. Please try again.');
  }
  return data;
}

export const api = {
  me: () => request('GET', '/auth/me'),
  login: (input) => request('POST', '/auth/login', { body: input }),
  register: (input) => request('POST', '/auth/register', { body: input }),
  logout: () => request('POST', '/auth/logout', { body: {} }),
  searchCatalog: (q, page, filters, signal) => {
    const params = new URLSearchParams({ q, page: String(page) });
    if (filters.format) params.set('format', filters.format);
    if (filters.year !== undefined) params.set('year', String(filters.year));
    return request('GET', `/catalog/search?${params}`, signal ? { signal } : {});
  },
  release: (id, signal) => request('GET', `/releases/${id}`, signal ? { signal } : {}),
  market: (id, signal) => request('GET', `/releases/${id}/market`, signal ? { signal } : {}),
  /** Fair value per grade and the time-to-sale model (Part 13). */
  pricing: (id, signal) => request('GET', `/releases/${id}/pricing`, signal ? { signal } : {}),
  /** The reVINYL 30 (Part 18). */
  marketIndex: (signal) => request('GET', '/index', signal ? { signal } : {}),
  front: (signal) => request('GET', '/front', signal ? { signal } : {}),
  /** Your holdings at fair value, cost basis and gains (Part 18). */
  portfolio: (signal) => request('GET', '/portfolio', signal ? { signal } : {}),
  /** Sales left out of a pressing's numbers: possible wash trades and outliers (Part 17). */
  integrity: (id, signal) => request('GET', `/releases/${id}/integrity`, signal ? { signal } : {}),
  /** A pressing's open sealed-bid auctions and recent results (Part 16). */
  auctions: (releaseId, signal) =>
    request('GET', `/releases/${releaseId}/auctions`, signal ? { signal } : {}),
  /** Put a copy from your crate up for auction: { copyId, reserve, days }. */
  startAuction: (input) => request('POST', '/auctions', { body: input }),
  /** A sealed bid, or a higher one to replace yours. */
  auctionBid: (auctionId, amount) =>
    request('POST', `/auctions/${auctionId}/bids`, { body: { amount } }),
  cancelAuction: (auctionId) => request('DELETE', `/auctions/${auctionId}`),
  /** The book when the window opens and every event since (Part 22). */
  replay: (id, signal) => request('GET', `/releases/${id}/replay`, signal ? { signal } : {}),
  /** Daily candles in VG+ terms, their stats, and the book as depth (Part 14). */
  history: (id, signal) => request('GET', `/releases/${id}/history`, signal ? { signal } : {}),

  wallet: (signal) => request('GET', '/wallet', signal ? { signal } : {}),
  crate: (releaseId, signal) =>
    request(
      'GET',
      releaseId ? `/crate?releaseId=${releaseId}` : '/crate',
      signal ? { signal } : {},
    ),
  addCopy: (input) => request('POST', '/crate', { body: input }),
  removeCopy: (copyId) => request('DELETE', `/crate/${copyId}`),
  uploadPhoto: (copyId, file) => request('POST', `/crate/${copyId}/photos`, { file }),
  /** @param {{ status?: string, releaseId?: number }} filters */
  orders: (filters = {}, signal) => {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.releaseId) params.set('releaseId', String(filters.releaseId));
    return request('GET', `/orders?${params}`, signal ? { signal } : {});
  },
  placeOrder: (input) => request('POST', '/orders', { body: input }),
  cancelOrder: (orderId) => request('DELETE', `/orders/${orderId}`),
  /** "Buy this copy": the server takes the price and grade from the ad. */
  buy: (askId) => request('POST', `/orders/${askId}/buy`, { body: {} }),
  /** "Sell to them": one of your copies answers the WANTED ad at its price. */
  sellTo: (bidId, copyId) => request('POST', `/orders/${bidId}/sell`, { body: { copyId } }),

  /** @param {{ status?: string }} filters */
  trades: (filters = {}, signal) => {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    return request('GET', `/trades?${params}`, signal ? { signal } : {});
  },
  /** @param {'ship' | 'cancel' | 'received' | 'refund'} step */
  tradeStep: (tradeId, step) => request('POST', `/trades/${tradeId}/${step}`, { body: {} }),

  /** Your sessions and recent security events (Part 9). */
  accountSecurity: (signal) => request('GET', '/account/security', signal ? { signal } : {}),
  endSession: (sessionId) => request('DELETE', `/account/sessions/${sessionId}`),
  signOutOthers: () => request('POST', '/account/sessions/sign-out-others', { body: {} }),
  /** { currentPassword, newPassword }: every other session is signed out. */
  changePassword: (input) => request('POST', '/account/password', { body: input }),

  /** Your price alerts (Part 20), or one pressing's. */
  alerts: (releaseId, signal) =>
    request(
      'GET',
      releaseId ? `/alerts?releaseId=${releaseId}` : '/alerts',
      signal ? { signal } : {},
    ),
  /** { releaseId, kind, price, grade }: comes back "triggered" if a matching ad is already up. */
  createAlert: (input) => request('POST', '/alerts', { body: input }),
  cancelAlert: (alertId) => request('DELETE', `/alerts/${alertId}`),
  notices: (signal) => request('GET', '/notices', signal ? { signal } : {}),
  readNotices: (upTo) => request('POST', '/notices/read', { body: { upTo } }),

  /** Your trading API keys (Part 21). */
  apiKeys: (signal) => request('GET', '/api-keys', signal ? { signal } : {}),
  /** { name, scopes, publicKey? } -> { key, privateKey? } (the private key only this once) */
  createApiKey: (input) => request('POST', '/api-keys', { body: input }),
  revokeApiKey: (id) => request('DELETE', `/api-keys/${id}`),

  room: (signal) => request('GET', '/room', signal ? { signal } : {}),
  /** One page of your cash statement, newest first; `before` pages back from a journal id. */
  statement: (before, signal) =>
    request(
      'GET',
      before ? `/wallet/statement?before=${before}` : '/wallet/statement',
      signal ? { signal } : {},
    ),
  /** Your standing as a seller: level, fee, reliability and what the next level needs. */
  seller: (signal) => request('GET', '/seller', signal ? { signal } : {}),
  /** reVINYL's books: issued, in wallets, in escrow and fees (anyone can read them). */
  books: (signal) => request('GET', '/books', signal ? { signal } : {}),
  collectionPreview: (username, signal) =>
    request(
      'GET',
      `/collection/discogs?${new URLSearchParams({ username })}`,
      signal ? { signal } : {},
    ),
  importCollection: (input) => request('POST', '/collection/discogs', { body: input }),
};
