import { startAkbarBusSearch, getAkbarBusSearch } from "./adapters/akbar/api/search.api.js";
import { mapAkbarBusSearch } from "./adapters/akbar/mappers/search.mapper.js";
import { cacheCompletedBusSearch } from "./searchCache.js";

export const startBusSearchService = async (trip, options) => {
  const response = await startAkbarBusSearch(trip, options);
  return mapAkbarBusSearch(response);
};

export const getBusSearchService = async (tui, options) => {
  const response = await getAkbarBusSearch(tui, options);
  await cacheCompletedBusSearch(response);
  return mapAkbarBusSearch(response);
};
