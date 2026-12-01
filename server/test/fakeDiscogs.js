/**
 * A stand-in for Discogs that serves saved responses (server/src/catalog/fixtures/), so tests
 * and the browser tests' server (e2e/server.js) never call the real API. No test framework
 * imports here: the browser tests' server runs it as plain Node.
 */
import { DiscogsUnavailableError } from '../src/catalog/discogsClient.js';
import {
  conditionFieldIds,
  mapCollectionPage,
  mapRelease,
  mapSearchResponse,
} from '../src/catalog/discogsMapping.js';
import collectionFixture from '../src/catalog/fixtures/collection-page.json' with { type: 'json' };
import fieldsFixture from '../src/catalog/fixtures/collection-fields.json' with { type: 'json' };
import releaseFixture from '../src/catalog/fixtures/release-249504.json' with { type: 'json' };
import searchFixture from '../src/catalog/fixtures/search-astley.json' with { type: 'json' };

/** Stands in for Discogs. Release 249504 is a real 7" single (see fixtures/). */
export class FakeCatalogSource {
  releaseCalls = 0;
  searchCalls = 0;
  /** @type {Error | null} */
  failWith = null;
  lastSearchFilters = null;

  async searchVinyl(query, page, filters = {}) {
    this.searchCalls += 1;
    this.lastSearchFilters = filters;
    if (this.failWith) throw this.failWith;
    return mapSearchResponse(searchFixture, query, page, filters);
  }

  async getRelease(id) {
    this.releaseCalls += 1;
    if (this.failWith) throw this.failWith;
    return id === releaseFixture.id ? mapRelease(releaseFixture) : null;
  }

  /**
   * Discogs users for collection tests: "digger" has the fixture collection, "shy" keeps
   * theirs private, and anyone else doesn't exist. `collectionPages` makes digger's
   * collection that many pages long, and `collectionRepeat` repeats the fixture's five items
   * (four vinyl, one CD) that many times on each page, always with new instance ids.
   */
  collectionCalls = 0;
  collectionPages = 1;
  collectionRepeat = 1;

  async getConditionFields(username) {
    this.collectionCalls += 1;
    if (this.failWith) throw this.failWith;
    if (username === 'shy') throw new DiscogsUnavailableError('private', 'Discogs answered 403');
    return username === 'digger' ? conditionFieldIds(fieldsFixture) : null;
  }

  async getCollectionPage(username, page, fieldIds) {
    this.collectionCalls += 1;
    if (this.failWith) throw this.failWith;
    if (username !== 'digger') return null;
    const result = mapCollectionPage(collectionFixture, fieldIds);
    const items = [];
    for (let copy = 0; copy < this.collectionRepeat; copy += 1) {
      const shift = (page - 1) * 10_000 + copy * 10;
      items.push(...result.items.map((item) => ({ ...item, instanceId: item.instanceId + shift })));
    }
    return { ...result, page, pages: this.collectionPages, items };
  }
}
