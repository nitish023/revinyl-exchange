import { describe, expect, it } from 'vitest';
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
  timesWord,
} from './front.js';

const lead = (overrides = {}) => ({
  reason: 'sales',
  release: {
    id: 1,
    title: 'Night Ferry',
    artist: 'The Lanterns',
    year: 1979,
    label: 'Orbit',
    coverUrl: null,
    thumbUrl: null,
  },
  weekSales: 6,
  lastSale: { price: '42.00', grade: 6, change: '3.00' },
  forSale: { count: 3, cheapest: { price: '31.50', grade: 5 } },
  wanted: { count: 2, best: { price: '48.00', minGrade: 7 } },
  photo: null,
  ...overrides,
});

describe('the lead story', () => {
  it('leads a busy week with how many times it sold', () => {
    expect(leadKicker(lead())).toBe('The most traded record this week');
    expect(leadBanner(lead())).toBe('Night Ferry Sells Six Times This Week');
    expect(leadBanner(lead({ weekSales: 2 }))).toBe('Night Ferry Sells Twice This Week');
    expect(leadBanner(lead({ weekSales: 1 }))).toBe('Night Ferry Changes Hands');
    expect(leadBanner(lead({ weekSales: 40 }))).toBe('Night Ferry Sells 40 Times This Week');
  });

  it('leads a quiet week with the ads', () => {
    const quiet = (forSale, wanted) =>
      leadBanner(
        lead({
          reason: 'ads',
          weekSales: 0,
          forSale: { count: forSale, cheapest: null },
          wanted: { count: wanted, best: null },
        }),
      );
    expect(leadKicker(lead({ reason: 'ads' }))).toBe('This week on the shelf');
    expect(quiet(2, 1)).toBe('Buyers and Sellers Gather for Night Ferry');
    expect(quiet(1, 0)).toBe('A Copy of Night Ferry Goes Up for Sale');
    expect(quiet(4, 0)).toBe('Four Copies of Night Ferry Up for Sale');
    expect(quiet(0, 3)).toBe('Buyers Wait for Night Ferry');
  });

  it('says what’s for sale and who’s waiting', () => {
    expect(leadDeck(lead())).toBe(
      'Three copies are for sale from $31.50, and two buyers are waiting with money set aside.',
    );
    expect(
      leadDeck(
        lead({
          forSale: { count: 1, cheapest: { price: '20.00', grade: 6 } },
          wanted: { count: 1, best: { price: '9.00', minGrade: 5 } },
        }),
      ),
    ).toBe('One copy is for sale from $20, and one buyer is waiting with money set aside.');
    expect(
      leadDeck(lead({ forSale: { count: 0, cheapest: null }, wanted: { count: 0, best: null } })),
    ).toBe('No copies are for sale right now, and nobody is running a wanted ad yet.');
  });

  it('captions the photo with the pressing, and credits the seller', () => {
    const now = new Date(2026, 10, 21);
    expect(leadCaptionLead(lead(), now)).toBe('AFTER 47 YEARS, STILL SPINNING.');
    expect(leadCaptionLead(lead({ release: { ...lead().release, year: null } }), now)).toBe(
      'STILL SPINNING.',
    );
    expect(leadCaption(lead())).toBe(
      'The 1979 Orbit pressing of “Night Ferry” by The Lanterns. Cover from Discogs.',
    );
    expect(
      leadCaption(lead({ photo: { url: '/api/copies/1/photos/1', seller: 'groovegarden' } })),
    ).toBe(
      'The 1979 Orbit pressing of “Night Ferry” by The Lanterns. Seller photo by groovegarden.',
    );
    expect(leadCaption(lead({ release: { ...lead().release, year: null, label: null } }))).toBe(
      '“Night Ferry” by The Lanterns. Cover from Discogs.',
    );
  });

  it('gives the last sale and how it moved against the same grade', () => {
    expect(leadSubhead(lead())).toBe('Last sold for $42 in VG+, up $3 on the VG+ sale before');
    expect(leadSubhead(lead({ lastSale: { price: '40.00', grade: 7, change: '-2.50' } }))).toBe(
      'Last sold for $40 in NM, down $2.50 on the NM sale before',
    );
    expect(leadSubhead(lead({ lastSale: { price: '40.00', grade: 7, change: null } }))).toBe(
      'Last sold for $40 in NM',
    );
    expect(leadSubhead(lead({ lastSale: { price: '40.00', grade: 7, change: '0.00' } }))).toBe(
      'Last sold for $40 in NM',
    );
    expect(leadSubhead(lead({ lastSale: null }))).toBe('No sales yet on reVINYL');
  });

  it('writes the story from the facts', () => {
    expect(leadParagraphs(lead())).toEqual([
      'Night Ferry sold 6 times on reVINYL in the last seven days, more than any other record.',
      'The cheapest copy for sale is $31.50, graded VG by its seller. The best wanted ad offers $48 for NM or better.',
    ]);
    expect(
      leadParagraphs(
        lead({
          reason: 'ads',
          weekSales: 0,
          forSale: { count: 0, cheapest: null },
          wanted: { count: 1, best: { price: '60.00', minGrade: 8 } },
        }),
      ),
    ).toEqual([
      'Nothing has sold on reVINYL this week, but Night Ferry has more ads running than any other record.',
      'The best wanted ad offers $60 for a Mint copy.',
    ]);
    expect(
      leadParagraphs(
        lead({ forSale: { count: 0, cheapest: null }, wanted: { count: 0, best: null } }),
      )[1],
    ).toBe('Nobody has a copy up for sale or a wanted ad running right now.');
  });
});

describe('the First Shelf', () => {
  it('says when a pick was pressed and what the cheapest copy costs', () => {
    expect(pressedKicker(1971)).toBe('Pressed 1971');
    expect(pressedKicker(null)).toBe('On the shelf');
    expect(pickPriceLine({ cheapest: { price: '64.00', grade: 7 } })).toBe('From $64 · NM');
    expect(pickPriceLine({ cheapest: null })).toBe('No copies yet · run a wanted ad');
  });
});

describe('counting', () => {
  it('spells out times like a headline', () => {
    expect(timesWord(1)).toBe('Once');
    expect(timesWord(3)).toBe('Three Times');
  });
});

describe('wanted ads on the front page', () => {
  it('read like classifieds, without the buyer’s name', () => {
    const ad = {
      orderId: 9,
      release: { id: 1, title: 'Harbor Songs', artist: 'X', year: 1967 },
      price: '55.00',
      minGrade: 5,
      note: 'Jacket wear fine',
      buyer: { trades: 9 },
    };
    expect(frontWantedParts(ad)).toEqual({
      lead: 'HARBOR SONGS, 1967.',
      text: 'VG or better. Up to $55. Jacket wear fine.',
      who: 'Buyer, 9 trades.',
    });
    expect(
      frontWantedParts({
        ...ad,
        minGrade: 8,
        note: '',
        release: { ...ad.release, year: null },
        buyer: { trades: 0 },
      }),
    ).toEqual({ lead: 'HARBOR SONGS.', text: 'Mint only. Up to $55.', who: 'New buyer.' });
    expect(frontWantedParts({ ...ad, buyer: { trades: 40, bot: true } }).who).toBe(
      'A reVINYL trading bot.',
    );
  });
});
