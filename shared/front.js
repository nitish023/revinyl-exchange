/**
 * The front page (Part 8): the numbers it's built from and the shape the server sends, so
 * the browser and the server agree. The reVINYL 30 index on the front page is Part 18's
 * (GET /api/index); this is everything else on it.
 */

/** The lead record is the pressing that sold most in this many days. */
export const LEAD_WINDOW_DAYS = 7;
/** How many of the newest WANTED ads the front page shows. */
export const FRONT_WANTED_SIZE = 3;

/**
 * @typedef {object} Lead the record at the top of the front page
 * @property {'sales' | 'ads'} reason the most sales in the last LEAD_WINDOW_DAYS days, or
 *   (in a week with no sales) the most open ads
 * @property {{ id: number, title: string, artist: string, year: number | null,
 *   label: string | null, coverUrl: string | null, thumbUrl: string | null }} release
 * @property {number} weekSales
 * @property {{ price: string, grade: number, change: string | null } | null} lastSale
 *   change: the last sale minus the sale of the same grade before it ("3.00", "-2.00")
 * @property {{ count: number, cheapest: { price: string, grade: number } | null }} forSale
 * @property {{ count: number, best: { price: string, minGrade: number } | null }} wanted
 * @property {{ url: string, seller: string } | null} photo a seller's photo of a copy that's
 *   for sale (sellers sign their ads), or null to use the Discogs cover
 */

/**
 * @typedef {object} ShelfPick one record on the First Shelf
 * @property {{ id: number, title: string, artist: string, year: number | null,
 *   coverUrl: string | null, thumbUrl: string | null }} release
 * @property {string} head our own one-line pitch for it
 * @property {{ price: string, grade: number } | null} cheapest the cheapest copy for sale
 */

/**
 * @typedef {object} FrontWanted one of the newest WANTED ads, from anyone
 * @property {number} orderId
 * @property {{ id: number, title: string, artist: string, year: number | null }} release
 * @property {string} price
 * @property {number} minGrade
 * @property {string} note
 * @property {{ trades: number, bot: boolean }} buyer never a name: "Buyer, 9 trades", or a
 *   trading bot (Part 19)
 */

/**
 * @typedef {object} FrontPage what GET /api/front sends, as { front }
 * @property {string} asOf
 * @property {Lead | null} lead null on an exchange with no sales and no ads
 * @property {ShelfPick[]} firstShelf
 * @property {FrontWanted[]} wanted
 */
