import { setTimeout as delay } from "node:timers/promises";
import redisClient from "../../../config/redis.js";
import { startBusSearchService, getBusSearchService } from "../search/search.service.js";

const pending = new Map();
const COUNT_TTL_SECONDS = 120;
const UNAVAILABLE_TTL_SECONDS = 15;

async function searchCount(trip) {
  const options = { timeout: 2500 };
  let result = await startBusSearchService(trip, options);
  for (let attempt = 0; attempt < 2 && !result.completed; attempt += 1) {
    await delay(500);
    result = await getBusSearchService(result.tui, options);
  }
  return result.completed ? result.buses.length : null;
}

export async function getAvailability({ from, to }, onward) {
  const key = `AKBAR:bus:popular-routes:count:${JSON.stringify([from, to, onward])}`;
  try {
    const cached = redisClient.isReady ? await redisClient.get(key) : null;
    if (cached === "null") return null;
    if (cached !== null && /^\d+$/.test(cached)) return Number(cached);
  } catch (error) {
    console.warn("POPULAR BUS ROUTES: cache read failed", error.message);
  }

  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 16) return null;

  const lookup = searchCount({ from, to, onward }).catch(() => null).then(async (count) => {
    try {
      if (redisClient.isReady) {
        await redisClient.set(key, String(count), {
          EX: count === null ? UNAVAILABLE_TTL_SECONDS : COUNT_TTL_SECONDS,
        });
      }
    } catch (error) {
      console.warn("POPULAR BUS ROUTES: cache write failed", error.message);
    }
    return count;
  }).finally(() => pending.delete(key));
  pending.set(key, lookup);
  return lookup;
}
