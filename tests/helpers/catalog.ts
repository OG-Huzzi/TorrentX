import type { TitleCatalog } from "../../src/core/catalog-service.js";
import type { CatalogTitle } from "../../src/sources/cinemeta.js";

/**
 * A catalogue that resolves from a fixed list and touches no network.
 *
 * Every engine test uses this: the real catalogue is an HTTP service, and a
 * unit test that quietly depends on it is both slow and flaky.
 */
export function offlineCatalog(
  titles: CatalogTitle[] = [],
): TitleCatalog & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async search(query) {
      calls.push(`search:${query}`);
      return titles;
    },
    async best(query) {
      calls.push(`best:${query}`);
      return titles[0];
    },
  };
}
