// The four newspaper typefaces, bundled with the site (no calls to Google Fonts).
import '@fontsource/league-gothic/400.css';
import '@fontsource/libre-franklin/400.css';
import '@fontsource/libre-franklin/600.css';
import '@fontsource/libre-franklin/700.css';
import '@fontsource/libre-franklin/800.css';
import '@fontsource/merriweather/400.css';
import '@fontsource/merriweather/400-italic.css';
import '@fontsource/merriweather/700.css';
import '@fontsource/old-standard-tt/400.css';
import '@fontsource/old-standard-tt/400-italic.css';
import '@fontsource/old-standard-tt/700.css';
import './styles.css';
import { masthead, siteFooter } from './components/masthead.js';
import { h, replaceChildren } from './dom.js';
import { noticeText } from '../../shared/index.js';
import { live } from './lib/live.js';
import { noticeCount } from './lib/notices.js';
import { loginPage, registerPage } from './pages/auth.js';
import { homePage } from './pages/home.js';
import { notFoundPage } from './pages/notFound.js';
import { noticesPage } from './pages/notices.js';
import { releasePage } from './pages/release.js';
import { roomPage } from './pages/room.js';
import { roomImportPage } from './pages/roomImport.js';
import { searchPage } from './pages/search.js';
import { matchRoute, router } from './router.js';
import { session } from './session.js';

const PAGES = {
  home: homePage,
  search: searchPage,
  release: releasePage,
  login: loginPage,
  register: registerPage,
  room: roomPage,
  roomImport: roomImportPage,
  notices: noticesPage,
  // Old links to Your Crate open the Listening Room, which replaced it.
  crate: (ctx) => {
    queueMicrotask(() => ctx.navigate('/room', { replace: true }));
    return h('main', { class: 'page' });
  },
  notFound: notFoundPage,
};

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element in index.html');

const header = masthead();
// Part 9: keyboard users can skip the masthead, and a page change moves focus to the new
// page and says its title, as a full page load would in a screen reader.
const skipLink = h('a', { class: 'skip-link', href: '#content' }, 'Skip to the page');
const outlet = h('div', { class: 'outlet', id: 'content', tabindex: '-1' });
const pageAnnouncer = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
replaceChildren(app, skipLink, header.element, outlet, siteFooter(), pageAnnouncer);

let current = null;
let lastPath = '';

router.onChange((url) => {
  current?.abort();
  current = new AbortController();
  const route = matchRoute(url.pathname);
  header.showRoute(route.name);
  replaceChildren(
    outlet,
    PAGES[route.name]({
      params: route.params,
      query: url.searchParams,
      signal: current.signal,
      navigate: (to, options) => router.navigate(to, options),
    }),
  );
  // Only jump to the top on a real page change, not when the search query updates.
  if (url.pathname !== lastPath) {
    window.scrollTo(0, 0);
    // Not on the first page load: the browser has already put focus at the top.
    if (lastPath) {
      outlet.focus({ preventScroll: true });
      pageAnnouncer.textContent = document.title;
    }
  }
  lastPath = url.pathname;
});

/**
 * Part 20: while you're logged in, count your unread notices and hear new ones live (and
 * say them out loud for screen readers). Logged out, there's nothing to listen for.
 */
let stopNotices = null;
function followNotices(user) {
  stopNotices?.();
  stopNotices = null;
  if (!user) {
    noticeCount.set(0);
    return;
  }
  void noticeCount.load();
  stopNotices = live.onPrivate((message) => {
    if (message.type !== 'notice') return;
    noticeCount.arrived(message.notice);
    pageAnnouncer.textContent = noticeText(message.notice);
  });
}

await session.load();
// The live connection knows who you are from the cookie it opened with.
let lastUserId = session.user?.id ?? null;
followNotices(session.user);
session.subscribe((user) => {
  if ((user?.id ?? null) === lastUserId) return;
  lastUserId = user?.id ?? null;
  live.reconnect();
  followNotices(user);
});
router.start();
