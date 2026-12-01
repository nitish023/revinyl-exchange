/**
 * "A First Shelf": five records worth a full listen, picked by hand for new collectors
 * (Part 8). Each is one specific pressing on Discogs (an original where we could), and
 * the line under it is ours.
 *
 * The front page only shows the picks that are already cached in `releases`; it never
 * calls Discogs while someone waits. The server caches them in the background when it
 * starts (server/src/index.js), and `npm run db:seed` gives them demo ads and sales.
 * To change a pick, change its id and line here; nothing else refers to them.
 */

/** @type {readonly { releaseId: number, head: string }[]} */
export const FIRST_SHELF = Object.freeze([
  // Miles Davis, Kind Of Blue. Columbia CL 1355, US, 1959 (mono).
  { releaseId: 2252871, head: 'The Jazz Record Everyone Starts With' },
  // Marvin Gaye, What's Going On. Tamla TS 310, US, 1971.
  { releaseId: 1559040, head: 'A Soul Record That Plays Like One Long Song' },
  // Joni Mitchell, Blue. Reprise MS 2038, 1971.
  { releaseId: 7676955, head: 'Ten Songs, Nothing Held Back' },
  // Fleetwood Mac, Rumours. Warner Bros. BSK 3010, US, 1977.
  { releaseId: 10755626, head: 'Breakups You Can Sing Along To' },
  // Nick Drake, Pink Moon. Island ILPS 9184, UK, 1972.
  { releaseId: 1356775, head: 'One Voice, One Guitar, Twenty-Eight Minutes' },
]);

export const FIRST_SHELF_IDS = Object.freeze(FIRST_SHELF.map((pick) => pick.releaseId));

/**
 * Cache every pick from Discogs, one at a time (they share the Discogs rate window). A
 * pick Discogs can't send right now is skipped and tried again on the next start.
 * @param {Pick<import('../catalog/catalogService.js').CatalogService, 'ensureRelease'>} catalog
 * @param {Pick<Console, 'warn'>} [log]
 * @returns {Promise<number[]>} the picks that are cached
 */
export async function cacheFirstShelf(catalog, log = console) {
  const cached = [];
  for (const id of FIRST_SHELF_IDS) {
    try {
      await catalog.ensureRelease(id);
      cached.push(id);
    } catch (error) {
      log.warn(`[front] couldn't cache First Shelf pick ${id}: ${error.message}`);
    }
  }
  return cached;
}
