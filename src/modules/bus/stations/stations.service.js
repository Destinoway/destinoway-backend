import redisClient from "../../../config/redis.js";
import { getBusStationsAPI } from "./adapters/akbar/api/stations.api.js";
import { mapAkbarStationsResponse } from "./adapters/akbar/mappers/stations.mapper.js";

// Search results change rarely, so cache them for a day.
const SEARCH_TTL_SECONDS = 24 * 60 * 60;

// An empty Term only returns AKBAR's short default list (not every station),
// and that list changes, so keep it for an hour.
const DEFAULT_LIST_TTL_SECONDS = 60 * 60;
 
// Each term has its own entry. Bump the version when station-fetch behavior
// changes so older entries cannot keep serving autocomplete results.
const cacheKey = (term) =>
  `AKBAR:bus:stations:v4:${process.env.AKBAR_BUS_REGION_ID || "1"}:${term || "_default"}`;

const readCache = async (key) => {
  try {
    const cached = await redisClient.get(key);
    return cached ? JSON.parse(cached) : null;
  } catch (error) {
    console.error("BUS STATIONS: Redis read failed:", error.message);
    return null;
  }
};

const writeCache = async (key, value, ttlSeconds) => {
  try {
    await redisClient.set(key, JSON.stringify(value), {
      EX: ttlSeconds,
    });
  } catch (error) {
    console.error("BUS STATIONS: Redis write failed:", error.message);
  }
};

/**
 * @param {{ term?: string, type?: "from" | "to" | "popular" }} params
 * @returns {{ stations: Array, source: "cache" | "supplier" }}
 */
export const getBusStationsService = async ({ term = "", type, refresh = false } = {}) => {
  const normalizedTerm = term.trim().toLowerCase();

  const key = cacheKey(normalizedTerm);

  let stations = refresh ? null : await readCache(key);
  let source = "cache";

  if (!stations) {
    const response = await getBusStationsAPI({ term: normalizedTerm });
    stations = mapAkbarStationsResponse(response);
    source = "supplier";

    // Drop unrelated rows in case AKBAR falls back to its default list.
    if (normalizedTerm) {
      stations = stations.filter((station) =>
        station.name.toLowerCase().includes(normalizedTerm) ||
        (station.alternateCity || "").toLowerCase().includes(normalizedTerm),
      );
    }

    // Don't cache empty results, the supplier may have had a hiccup.
    if (stations.length) {
      await writeCache(
        key,
        stations,
        normalizedTerm ? SEARCH_TTL_SECONDS : DEFAULT_LIST_TTL_SECONDS,
      );
    }
  }

  if (type) {
    // Term searches return type "all": the city works as both origin and
    // destination. Report it as the requested type so the response is unchanged.
    stations = stations
      .filter((station) =>
        station.type === type || (station.type === "all" && type !== "popular"))
      .map((station) => ({ ...station, type }));
  }

  return { stations, source };
};
