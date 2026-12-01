/**
 * How many notices you haven't read (Part 20), for the masthead. It loads when you log in,
 * goes up when a notice arrives over the live connection, and the Notices page sets it to
 * nothing once you've seen them.
 */
import { api } from './api.js';

export class NoticeCount {
  unread = 0;
  /** @type {Set<(unread: number) => void>} */
  listeners = new Set();
  /** @type {Set<(notice: object) => void>} */
  arrivals = new Set();

  /** Called with the unread count now and on every change. */
  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.unread);
    return () => this.listeners.delete(listener);
  }

  /** Called with each notice that arrives while the page is open. */
  onArrival(listener) {
    this.arrivals.add(listener);
    return () => this.arrivals.delete(listener);
  }

  set(unread) {
    this.unread = Math.max(0, unread);
    for (const listener of this.listeners) listener(this.unread);
  }

  /** Ask the server (after logging in). A failure leaves the count as it was. */
  async load() {
    try {
      this.set((await api.notices()).unread);
    } catch {
      // The count is a convenience; the Notices page shows the real list.
    }
  }

  /** A notice came over the live connection. */
  arrived(notice) {
    this.set(this.unread + 1);
    for (const listener of this.arrivals) listener(notice);
  }
}

export const noticeCount = new NoticeCount();
