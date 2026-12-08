import type { SearchFilters, SearchResult } from "../types/search.js";

export interface FilterOptions {
  /**
   * Drop results whose media type is unknown when a media type was requested.
   *
   * A browse page for "Movies" that lists anime episodes is simply wrong, and
   * an untyped result cannot be shown to be a film. Searches keep the lenient
   * behaviour: a title the detector could not classify is still worth seeing
   * when the user typed a query.
   */
  strictMediaType?: boolean;
}

export function applyFilters(
  results: SearchResult[],
  filters: SearchFilters,
  options: FilterOptions = {},
): SearchResult[] {
  return results.filter((result) => {
    if (
      filters.quality &&
      result.quality?.toLowerCase() !== filters.quality.toLowerCase()
    ) {
      return false;
    }
    if (
      filters.source?.length &&
      !filters.source.some((source) => source.toLowerCase() === result.source.toLowerCase())
    ) {
      return false;
    }
    if (filters.minSizeBytes !== undefined && (result.sizeBytes ?? 0) < filters.minSizeBytes) {
      return false;
    }
    if (filters.maxSizeBytes !== undefined && (result.sizeBytes ?? Infinity) > filters.maxSizeBytes) {
      return false;
    }
    // A source that cannot report swarm health (a DHT index) must not be
    // judged as if it reported zero peers.
    if (
      filters.minSeeders !== undefined &&
      !result.seedersUnknown &&
      result.seeders < filters.minSeeders
    ) {
      return false;
    }
    if (
      filters.codec &&
      result.codec?.toLowerCase() !== filters.codec.toLowerCase()
    ) {
      return false;
    }
    if (filters.mediaType && result.mediaType && result.mediaType !== filters.mediaType) {
      return false;
    }
    if (options.strictMediaType && filters.mediaType && result.mediaType !== filters.mediaType) {
      return false;
    }
    // Language is a soft filter: only drop results whose language is known
    // and does not match, so results without language metadata survive.
    if (
      filters.language &&
      result.language &&
      !result.language.toLowerCase().includes(filters.language.toLowerCase())
    ) {
      return false;
    }
    return true;
  });
}
