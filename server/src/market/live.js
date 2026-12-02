/**
 * How the rest of the server tells browsers that something changed. Part 3 (orders)
 * calls these after a transaction commits; Part 4 sends the messages over WebSocket.
 *
 * This base class does nothing, so code can call it before Part 4 is merged, and tests
 * can use RecordingLiveUpdates (server/test/helpers.js) to check what was announced.
 */
export class LiveUpdates {
  /** @type {Set<(releaseId: number) => void>} */
  #marketListeners = new Set();

  /**
   * Run `listener(releaseId)` after every market change, on the server (Part 20's price
   * alerts check the pressing's alerts). Returns a function that stops it.
   * @param {(releaseId: number) => void} listener
   */
  onMarketChanged(listener) {
    this.#marketListeners.add(listener);
    return () => this.#marketListeners.delete(listener);
  }

  /**
   * The ads, wanted ads or sales for a pressing changed. Call once per committed change;
   * several calls close together are sent as one update. Subclasses call super first.
   * @param {number} releaseId
   */
  marketChanged(releaseId) {
    for (const listener of this.#marketListeners) listener(releaseId);
  }

  /**
   * Something private to one user changed. Only that user's open tabs get it.
   * @param {number} _userId
   * @param {{ type: 'order' | 'trade' | 'wallet', releaseId?: number, [key: string]: unknown }} _message
   */
  notifyUser(_userId, _message) {}

  /**
   * A session logged out: stop sending its private messages anywhere.
   * @param {string} _sessionId sessionIdFor(token) from server/src/auth/sessions.js
   */
  sessionEnded(_sessionId) {}
}
