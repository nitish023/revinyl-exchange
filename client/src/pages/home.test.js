import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../lib/api.js';
import { homePage } from './home.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, api: { front: vi.fn(), marketIndex: vi.fn() } };
});

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
const ctx = () => ({
  params: {},
  query: new URLSearchParams(),
  signal: undefined,
  navigate: vi.fn(),
});

const release = (id, title, artist = 'The Lanterns', year = 1979) => ({
  id,
  title,
  artist,
  year,
  label: 'Orbit',
  coverUrl: null,
  thumbUrl: null,
});

const front = {
  asOf: '2026-11-21T12:00:00Z',
  lead: {
    reason: 'sales',
    release: release(1, 'Night Ferry'),
    weekSales: 6,
    lastSale: { price: '42.00', grade: 6, change: '3.00' },
    forSale: { count: 3, cheapest: { price: '31.00', grade: 5 } },
    wanted: { count: 2, best: { price: '48.00', minGrade: 7 } },
    photo: { url: '/api/copies/7/photos/1', seller: 'groovegarden' },
  },
  firstShelf: [
    {
      release: release(2252871, 'Kind Of Blue', 'Miles Davis', 1959),
      head: 'The Jazz Record Everyone Starts With',
      cheapest: { price: '64.00', grade: 7 },
    },
    {
      release: release(1356775, 'Pink Moon', 'Nick Drake', 1972),
      head: 'One Voice, One Guitar, Twenty-Eight Minutes',
      cheapest: null,
    },
  ],
  wanted: [
    {
      orderId: 5,
      release: release(3, 'Harbor Songs', 'X', 1967),
      price: '55.00',
      minGrade: 5,
      note: 'Jacket wear fine',
      buyer: { trades: 9 },
    },
  ],
};

afterEach(() => vi.clearAllMocks());
// The index section (Part 18) loads itself; here it has no sales to show yet.
beforeEach(() => {
  api.marketIndex.mockReturnValue(new Promise(() => {}));
});

describe('the front page', () => {
  it('leads with this week’s record and writes its story', async () => {
    api.front.mockResolvedValue({ front });
    const page = homePage(ctx());
    await settle();
    expect(text(page.querySelector('h1'))).toBe('Night Ferry Sells Six Times This Week');
    const story = page.querySelector('.front-lead-story');
    expect(text(story)).toContain('Last sold for $42 in VG+, up $3 on the VG+ sale before');
    expect(story.querySelector('a').getAttribute('href')).toBe('/release/1');
    // A seller's photo, credited.
    expect(page.querySelector('.front-lead-figure img').getAttribute('src')).toBe(
      '/api/copies/7/photos/1',
    );
    expect(text(page.querySelector('figcaption'))).toContain('Seller photo by groovegarden.');
  });

  it('shows the First Shelf, the index and the wanted ads', async () => {
    api.front.mockResolvedValue({ front });
    const page = homePage(ctx());
    await settle();
    const picks = [...page.querySelectorAll('.first-shelf-list li')];
    expect(picks.map((pick) => text(pick.querySelector('.pick-head')))).toEqual([
      'The Jazz Record Everyone Starts With',
      'One Voice, One Guitar, Twenty-Eight Minutes',
    ]);
    expect(picks.map((pick) => text(pick.querySelector('.record-meta')))).toEqual([
      'Pressed 1959',
      'Pressed 1972',
    ]);
    expect(picks.map((pick) => text(pick.querySelector('.pick-swap')))).toEqual([
      'Copies and prices → From $64 · NM',
      'Copies and prices → No copies yet · run a wanted ad',
    ]);
    expect(picks[0].querySelector('a').getAttribute('href')).toBe('/release/2252871');
    expect(text(page.querySelector('.first-shelf-head .deck'))).toBe(
      'Two records worth a full listen, picked by hand.',
    );
    // Sauransh's reVINYL 30 index sits beside the wanted ads.
    expect(page.querySelector('.front-columns .front-index')).not.toBeNull();
    expect(api.marketIndex).toHaveBeenCalled();
    expect(text(page.querySelector('.front-wanted-ad'))).toBe(
      'HARBOR SONGS, 1967. VG or better. Up to $55. Jacket wear fine. Buyer, 9 trades.',
    );
  });

  it('welcomes people to an empty exchange with the search box', async () => {
    api.front.mockResolvedValue({
      front: { asOf: front.asOf, lead: null, firstShelf: [], wanted: [] },
    });
    const page = homePage(ctx());
    await settle();
    expect(text(page.querySelector('h1'))).toBe('Pick up a record. Listen all the way through.');
    expect(page.querySelector('input[type="search"], .search-input')).not.toBeNull();
    expect(page.querySelector('.first-shelf')).toBeNull();
    expect(text(page.querySelector('.front-wanted'))).toContain('No wanted ads are running yet.');
    expect(text(page)).not.toContain('[object');
    expect(page.querySelector('.front-how')).not.toBeNull();
  });

  it('still offers search when the front page can’t load', async () => {
    api.front.mockRejectedValue(new ApiError(503, 'X', 'The presses are down.'));
    const page = homePage(ctx());
    await settle();
    expect(text(page.querySelector('[role="alert"]'))).toContain('The presses are down.');
    expect(page.querySelector('.search-input')).not.toBeNull();
  });
});
