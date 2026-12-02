/**
 * Your notices (Part 20): what your price alerts found, newest first. Opening the page marks
 * them read; new ones arriving while it's open are added at the top.
 */
import { noticeText } from '../../../shared/index.js';
import { errorState, loadingState } from '../components/states.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import { noticeCount } from '../lib/notices.js';
import { releasePath } from '../lib/records.js';
import { session } from '../session.js';

const WHEN = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** One notice: what happened, when, and a link to the ad's pressing. */
export function noticeItem(notice) {
  return h(
    'li',
    { class: notice.read ? 'notice' : 'notice is-unread' },
    h('p', { class: 'notice-text' }, noticeText(notice)),
    h(
      'p',
      { class: 'notice-foot' },
      h('time', { datetime: notice.at }, WHEN.format(new Date(notice.at))),
      ' · ',
      h('a', { href: releasePath(notice.release.id) }, 'See the ad'),
    ),
  );
}

/** @type {import('./page.js').Page} */
export const noticesPage = (ctx) => {
  document.title = 'Your notices | reVINYL';
  const root = h('main', { class: 'page notices-page' });
  const head = h(
    'header',
    { class: 'page-head' },
    h('p', { class: 'kicker' }, 'Notices'),
    h('h1', { class: 'headline' }, 'What your alerts found'),
    h(
      'p',
      { class: 'deck' },
      'Set a price alert on any pressing’s page; when an ad matches, it lands here. ',
      h('a', { href: '/room' }, 'Your alerts are in the Listening Room.'),
    ),
  );

  if (!session.user) {
    replaceChildren(
      root,
      head,
      h(
        'p',
        { class: 'state-hint' },
        h('a', { href: '/login?next=%2Fnotices' }, 'Log in'),
        ' to see your notices.',
      ),
    );
    return root;
  }

  const list = h('ol', { class: 'notice-list' });
  async function load() {
    replaceChildren(root, head, loadingState('Sorting the post…'));
    try {
      const { notices } = await api.notices(ctx.signal);
      if (ctx.signal.aborted) return;
      replaceChildren(list, ...notices.map(noticeItem));
      replaceChildren(
        root,
        head,
        notices.length
          ? list
          : h('p', { class: 'room-none' }, 'Nothing yet. Your alerts will tell you here.'),
      );
      if (notices.some((notice) => !notice.read)) {
        noticeCount.set(await api.readNotices(notices[0].id).then((body) => body.unread));
      }
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) return;
      replaceChildren(
        root,
        head,
        errorState(
          error instanceof Error ? error.message : 'Could not load your notices.',
          () => void load(),
        ),
      );
    }
  }

  const stop = noticeCount.onArrival((notice) => {
    list.prepend(noticeItem(notice));
    if (!list.isConnected) replaceChildren(root, head, list);
    // You're looking at it, so it's read.
    api
      .readNotices(notice.id)
      .then((body) => noticeCount.set(body.unread))
      .catch(() => {});
  });
  ctx.signal.addEventListener('abort', stop, { once: true });
  void load();
  return root;
};
