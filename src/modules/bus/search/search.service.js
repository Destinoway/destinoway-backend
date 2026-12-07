import { startAkbarBusSearch, getAkbarBusSearch } from "./adapters/akbar/api/search.api.js";
import { mapAkbarBusSearch } from "./adapters/akbar/mappers/search.mapper.js";
import { cacheCompletedBusSearch } from "./searchCache.js";
import { getBusPricingRates } from "../busPricing.js";

export const startBusSearchService = async (trip, options) => {
  const response = await startAkbarBusSearch(trip, options);
  const rates = response.trips?.length ? await getBusPricingRates() : null;
  return mapAkbarBusSearch(response, rates);
};

export const getBusSearchService = async (tui, options) => {
  const response = await getAkbarBusSearch(tui, options);
  await cacheCompletedBusSearch(response);
  const rates = response.trips?.length ? await getBusPricingRates() : null;
  return mapAkbarBusSearch(response, rates);
};
