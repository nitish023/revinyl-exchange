/**
 * Words for the front page (Part 8). The server sends facts (shared/front.js); these write
 * them up the way a paper would. Every sentence comes from our own trades and ads, never
 * made up. Pure functions, tested in front.test.js; pages/home.js lays them out.
 */
import { gradeByRank } from '../../../shared/index.js';
import { buyerLine, shortMoney } from './market.js';
import { numberWord } from './room.js';

const code = (grade) => gradeByRank(grade).code;

/** 1 -> "Once", 2 -> "Twice", 3 -> "Three Times" (headline case). */
export function timesWord(count) {
  if (count === 1) return 'Once';
  if (count === 2) return 'Twice';
  return `${numberWord(count)} Times`;
}

const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

/** The small line over the banner. */
export function leadKicker(lead) {
  return lead.reason === 'sales' ? 'The most traded record this week' : 'This week on the shelf';
}

/** The banner headline over the lead record. */
export function leadBanner(lead) {
  const { title } = lead.release;
  if (lead.reason === 'sales') {
    return lead.weekSales === 1
      ? `${title} Changes Hands`
      : `${title} Sells ${timesWord(lead.weekSales)} This Week`;
  }
  const { forSale, wanted } = lead;
  if (forSale.count && wanted.count) return `Buyers and Sellers Gather for ${title}`;
  if (forSale.count === 1) return `A Copy of ${title} Goes Up for Sale`;
  if (forSale.count) return `${numberWord(forSale.count)} Copies of ${title} Up for Sale`;
  return `Buyers Wait for ${title}`;
}

/** The italic line under the banner: what's for sale and who's waiting. */
export function leadDeck(lead) {
  const { forSale, wanted } = lead;
  const copies = forSale.cheapest
    ? `${forSale.count === 1 ? 'One copy is' : `${numberWord(forSale.count)} copies are`} for sale from ${shortMoney(forSale.cheapest.price)}`
    : 'No copies are for sale right now';
  const buyers = wanted.count
    ? `${wanted.count === 1 ? 'one buyer is' : `${numberWord(wanted.count).toLowerCase()} buyers are`} waiting with money set aside`
    : 'nobody is running a wanted ad yet';
  return `${copies}, and ${buyers}.`;
}

/** Bold caps under the photo: how long the record has been around. */
export function leadCaptionLead(lead, now = new Date()) {
  const { year } = lead.release;
  const age = year ? now.getFullYear() - year : 0;
  return age >= 2 ? `AFTER ${age} YEARS, STILL SPINNING.` : 'STILL SPINNING.';
}

/** The rest of the caption: which pressing, and whose photo. */
export function leadCaption(lead) {
  const { title, artist, year, label } = lead.release;
  const pressing = [year, label].filter(Boolean).join(' ');
  const which = pressing
    ? `The ${pressing} pressing of “${title}” by ${artist}.`
    : `“${title}” by ${artist}.`;
  return lead.photo
    ? `${which} Seller photo by ${lead.photo.seller}.`
    : `${which} Cover from Discogs.`;
}

/** The caps line under the story's headline: the last sale and how it moved. */
export function leadSubhead(lead) {
  const sale = lead.lastSale;
  if (!sale) return 'No sales yet on reVINYL';
  const base = `Last sold for ${shortMoney(sale.price)} in ${code(sale.grade)}`;
  if (sale.change === null || Number(sale.change) === 0) return base;
  const amount = shortMoney(sale.change.replace('-', ''));
  return sale.change.startsWith('-')
    ? `${base}, down ${amount} on the ${code(sale.grade)} sale before`
    : `${base}, up ${amount} on the ${code(sale.grade)} sale before`;
}

/** The story itself, two short paragraphs written from the facts. */
export function leadParagraphs(lead) {
  const { title } = lead.release;
  const first =
    lead.reason === 'sales'
      ? `${title} sold ${plural(lead.weekSales, 'time')} on reVINYL in the last seven days, more than any other record.`
      : `Nothing has sold on reVINYL this week, but ${title} has more ads running than any other record.`;
  const parts = [];
  if (lead.forSale.cheapest) {
    const { price, grade } = lead.forSale.cheapest;
    parts.push(
      `The cheapest copy for sale is ${shortMoney(price)}, graded ${code(grade)} by its seller.`,
    );
  }
  if (lead.wanted.best) {
    const { price, minGrade } = lead.wanted.best;
    parts.push(
      `The best wanted ad offers ${shortMoney(price)} for ${minGrade === 8 ? 'a Mint copy' : `${code(minGrade)} or better`}.`,
    );
  }
  if (!parts.length) parts.push('Nobody has a copy up for sale or a wanted ad running right now.');
  return [first, parts.join(' ')];
}

/** "Pressed 1971" over a First Shelf pick. */
export const pressedKicker = (year) => (year ? `Pressed ${year}` : 'On the shelf');

/** The line that slides up on a First Shelf pick: the cheapest copy, or what to do. */
export function pickPriceLine(pick) {
  return pick.cheapest
    ? `From ${shortMoney(pick.cheapest.price)} · ${code(pick.cheapest.grade)}`
    : 'No copies yet · run a wanted ad';
}

/** A WANTED ad as a classified: bold lead, the terms, and who (never a name). */
export function frontWantedParts(ad) {
  const { title, year } = ad.release;
  const lead = `${title.toUpperCase()}${year ? `, ${year}` : ''}.`;
  const note = ad.note.trim();
  const grade = ad.minGrade === 8 ? 'Mint only.' : `${code(ad.minGrade)} or better.`;
  const terms = `${grade} Up to ${shortMoney(ad.price)}.`;
  const text = note ? `${terms} ${/[.!?]$/.test(note) ? note : `${note}.`}` : terms;
  return { lead, text, who: buyerLine(ad.buyer) };
}
