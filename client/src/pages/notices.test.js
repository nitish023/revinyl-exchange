// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api.js';
import { noticeCount } from '../lib/notices.js';
import { session } from '../session.js';
import { noticesPage } from './notices.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, api: { notices: vi.fn(), readNotices: vi.fn() } };
});

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const notice = (id, read = false) => ({
  id,
  alertId: id,
  alertKind: 'for_sale',
  release: { id: 249504, title: 'Never Gonna Give You Up', artist: 'Rick Astley' },
  orderId: 10 + id,
  price: '39.00',
  grade: 7,
  at: '2026-12-01T17:51:00.000Z',
  read,
});

function render() {
  const element = noticesPage({
    params: {},
    query: new URLSearchParams(),
    signal: new AbortController().signal,
    navigate: () => {},
  });
  document.body.replaceChildren(element);
  return element;
}
const texts = () => [...document.querySelectorAll('.notice-text')].map((p) => p.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  session.set({ id: 1, displayName: 'groovegarden' });
  noticeCount.set(0);
});

describe('the Notices page', () => {
  it('lists notices newest first and marks them read', async () => {
    noticeCount.set(2);
    api.notices.mockResolvedValue({ notices: [notice(2), notice(1)], unread: 2 });
    api.readNotices.mockResolvedValue({ unread: 0 });
    render();
    await settle();
    expect(texts()).toEqual([
      'Price alert: a NM copy of Rick Astley, Never Gonna Give You Up is for sale at $39.00.',
      'Price alert: a NM copy of Rick Astley, Never Gonna Give You Up is for sale at $39.00.',
    ]);
    expect(document.querySelectorAll('.notice.is-unread')).toHaveLength(2);
    expect(api.readNotices).toHaveBeenCalledWith(2);
    expect(noticeCount.unread).toBe(0);
  });

  it('doesn’t ask to mark anything when it’s all read, and says when there’s nothing', async () => {
    api.notices.mockResolvedValue({ notices: [], unread: 0 });
    render();
    await settle();
    expect(document.body.textContent).toContain('Nothing yet.');
    expect(api.readNotices).not.toHaveBeenCalled();
  });

  it('adds a notice that arrives while it’s open, at the top', async () => {
    api.notices.mockResolvedValue({ notices: [], unread: 0 });
    api.readNotices.mockResolvedValue({ unread: 0 });
    render();
    await settle();
    noticeCount.arrived(notice(5));
    await settle();
    expect(texts()).toHaveLength(1);
    expect(api.readNotices).toHaveBeenCalledWith(5);
    expect(noticeCount.unread).toBe(0);
  });

  it('asks you to log in when you aren’t', () => {
    session.set(null);
    render();
    expect(document.body.textContent).toContain('Log in to see your notices.');
    expect(api.notices).not.toHaveBeenCalled();
  });
});
