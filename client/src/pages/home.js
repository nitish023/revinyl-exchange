/**
 * The front page (Part 8): this week's lead record, A First Shelf for new collectors, the
 * reVINYL 30 index (Part 18, components/marketIndex.js) beside the newest WANTED ads, then
 * how reVINYL works. Every story is written from our own trades and ads (lib/front.js).
 * Design: the FrontPageAiry board.
 *
 * Before anything has been listed or sold, the lead is the welcome banner and search box.
 */
import { cover } from '../components/cover.js';
import { gradeScale } from '../components/gradeScale.js';
import { marketIndexSection } from '../components/marketIndex.js';
import { searchBox } from '../components/searchBox.js';
import { errorState, loadingState } from '../components/states.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import {
  frontWantedParts,
  leadBanner,
  leadCaption,
  leadCaptionLead,
  leadDeck,
  leadKicker,
  leadParagraphs,
  leadSubhead,
  pickPriceLine,
  pressedKicker,
} from '../lib/front.js';
import { isSearchable, labelColor, releasePath, searchPath } from '../lib/records.js';
import { numberWord } from '../lib/room.js';

const COLUMNS = [
  [
    'Find the exact pressing',
    'Every pressing gets its own page. The 1977 original and the 2020 reissue are different records, with different ads and different prices.',
  ],
  [
    'Read the classifieds',
    'Each copy for sale is its own ad, with the seller’s photos, their note on how it plays, and its grade. The cheapest copy in each grade comes first.',
  ],
  [
    'Run a wanted ad',
    'Can’t find the right copy? Say what you’ll pay and the lowest grade you’ll take. When a copy that good turns up at your price, it’s yours.',
  ],
];

const GLOSSARY = [
  ['NM · Near Mint', 'Looks and plays like new. Maybe played a handful of times.'],
  ['VG+ · Very Good Plus', 'Light marks you can see but not hear. What most collectors buy.'],
  ['VG · Very Good', 'Some surface noise in quiet parts, but it plays all the way through.'],
  ['G · Good', 'Noisy, but it plays. Fine for a record you just want to hear.'],
];

/** The headline type changes from pick to pick, like a real front page's. */
const PICK_STYLES = ['gothic', 'bold', 'franklin', 'italic'];

function welcomeBanner(ctx) {
  return h(
    'section',
    { class: 'front-banner' },
    h('p', { class: 'label' }, 'Welcome to reVINYL'),
    h('h1', { class: 'banner' }, 'Pick up a record. Listen all the way through.'),
    h(
      'p',
      { class: 'deck' },
      'Search any vinyl pressing on Discogs, read the ads for real copies, and buy or sell them with play money.',
    ),
    h(
      'div',
      { class: 'front-search' },
      searchBox({
        value: '',
        onSubmit: (query) => {
          if (isSearchable(query)) ctx.navigate(searchPath(query));
        },
      }),
    ),
  );
}

function leadBannerSection(lead) {
  return h(
    'section',
    { class: 'front-banner', 'aria-labelledby': 'lead-banner' },
    h('p', { class: 'label' }, leadKicker(lead)),
    h('h1', { id: 'lead-banner', class: 'banner' }, leadBanner(lead)),
    h('p', { class: 'deck' }, leadDeck(lead)),
  );
}

function leadStory(lead) {
  const { release } = lead;
  const path = releasePath(release.id);
  const [first, second] = leadParagraphs(lead);
  const alt = lead.photo
    ? `A seller’s photo of ${release.title} by ${release.artist}`
    : `Cover of ${release.title} by ${release.artist}`;
  return h(
    'div',
    { class: 'front-lead' },
    h(
      'figure',
      { class: 'front-lead-figure' },
      h(
        'a',
        { class: 'record-card', href: path, 'aria-label': `${release.title}: copies and prices` },
        cover(lead.photo?.url ?? release.coverUrl, alt, {
          size: 'large',
          labelColor: labelColor(release.id),
        }),
      ),
      h(
        'figcaption',
        { class: 'front-caption' },
        h('b', { class: 'label' }, leadCaptionLead(lead)),
        ' ',
        leadCaption(lead),
      ),
    ),
    h(
      'article',
      { class: 'front-lead-story', 'aria-labelledby': 'lead-head' },
      h('h2', { id: 'lead-head', class: 'front-lead-head' }, `${release.title}, ${release.artist}`),
      h('div', { class: 'front-lead-rule', 'aria-hidden': 'true' }),
      h('p', { class: 'front-lead-sub' }, leadSubhead(lead)),
      h('p', { class: 'byline' }, 'By the reVINYL staff'),
      h('p', { class: 'front-lead-body drop-cap' }, first),
      h('p', { class: 'front-lead-body' }, second),
      h('a', { class: 'link-arrow', href: path }, 'See copies and prices →'),
    ),
  );
}

function firstShelf(picks) {
  if (!picks.length) return null;
  return h(
    'section',
    { class: 'first-shelf', 'aria-labelledby': 'first-shelf-title' },
    h(
      'div',
      { class: 'first-shelf-head' },
      h('p', { class: 'front-tag' }, 'For new collectors'),
      h('h2', { id: 'first-shelf-title', class: 'first-shelf-title' }, 'A First Shelf'),
      h(
        'p',
        { class: 'deck' },
        `${numberWord(picks.length)} ${picks.length === 1 ? 'record' : 'records'} worth a full listen, picked by hand.`,
      ),
    ),
    h('div', { class: 'rule-double', role: 'presentation' }),
    h(
      'ol',
      { class: 'first-shelf-list' },
      picks.map((pick, index) =>
        h(
          'li',
          {},
          h(
            'a',
            { class: 'record-card pick', href: releasePath(pick.release.id) },
            cover(
              pick.release.coverUrl ?? pick.release.thumbUrl,
              `Cover of ${pick.release.title}`,
              {
                size: 'thumb',
                labelColor: labelColor(pick.release.id),
              },
            ),
            h('span', { class: 'record-meta' }, pressedKicker(pick.release.year)),
            h(
              'h3',
              { class: `pick-head pick-head--${PICK_STYLES[index % PICK_STYLES.length]}` },
              pick.head,
            ),
            h(
              'span',
              { class: 'pick-record' },
              h('i', {}, pick.release.title),
              `, ${pick.release.artist}`,
            ),
            // The price slides up over "Copies and prices" on hover or focus; both are read out.
            h(
              'span',
              { class: 'pick-swap' },
              h('span', {}, 'Copies and prices →'),
              ' ',
              h('span', {}, pickPriceLine(pick)),
            ),
          ),
        ),
      ),
    ),
  );
}

function wantedColumn(wanted) {
  return h(
    'section',
    { class: 'front-wanted', 'aria-labelledby': 'wanted-title' },
    h(
      'div',
      { class: 'section-head' },
      h('h2', { id: 'wanted-title' }, 'Wanted'),
      h('p', {}, 'Buyers waiting, money set aside'),
    ),
    wanted.length
      ? wanted.map((ad) => {
          const { lead, text, who } = frontWantedParts(ad);
          return h(
            'p',
            { class: 'front-wanted-ad' },
            h('a', { class: 'ad-lead', href: releasePath(ad.release.id) }, lead),
            ` ${text} `,
            h('i', {}, who),
          );
        })
      : h('p', { class: 'front-none' }, 'No wanted ads are running yet. Yours could be the first.'),
  );
}

function howItWorks() {
  return [
    h(
      'section',
      { class: 'front-how', 'aria-labelledby': 'how-title' },
      h(
        'div',
        { class: 'section-head' },
        h('h2', { id: 'how-title' }, 'How it works'),
        h('p', {}, 'Two minutes to read'),
      ),
      h(
        'div',
        { class: 'columns-3' },
        COLUMNS.map(([title, body]) =>
          h(
            'article',
            {},
            h('h3', { class: 'column-head' }, title),
            h('p', { class: 'column-body' }, body),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'front-grades', 'aria-labelledby': 'grades-title' },
      h(
        'div',
        { class: 'section-head' },
        h('h2', { id: 'grades-title' }, 'How condition works'),
        h('p', {}, 'The grade is for the record, not the sleeve'),
      ),
      gradeScale(),
      h(
        'dl',
        { class: 'grade-glossary' },
        GLOSSARY.map(([term, meaning]) => h('div', {}, h('dt', {}, term), h('dd', {}, meaning))),
      ),
    ),
  ];
}

/**
 * The page for what GET /api/front sent.
 * @param {import('../../../shared/front.js').FrontPage} front
 */
export function frontSections(front, ctx) {
  return [
    front.lead ? leadBannerSection(front.lead) : welcomeBanner(ctx),
    front.lead ? leadStory(front.lead) : null,
    firstShelf(front.firstShelf),
    h(
      'div',
      { class: 'front-columns' },
      marketIndexSection({ signal: ctx.signal }),
      wantedColumn(front.wanted),
    ),
    ...howItWorks(),
  ];
}

export const homePage = (ctx) => {
  document.title = 'reVINYL: records you choose';
  const page = h('main', { class: 'page home' });

  async function load() {
    replaceChildren(page, loadingState('Setting the front page…'));
    try {
      const { front } = await api.front(ctx.signal);
      replaceChildren(page, frontSections(front, ctx));
    } catch (error) {
      if (isAbortError(error)) return;
      // The front page still works as a way in: the search box and how it works.
      replaceChildren(
        page,
        welcomeBanner(ctx),
        errorState(error.message, load),
        marketIndexSection({ signal: ctx.signal }),
        ...howItWorks(),
      );
    }
  }
  load();
  return page;
};
