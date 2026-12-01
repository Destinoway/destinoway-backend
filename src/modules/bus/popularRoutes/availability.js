import { setTimeout as delay } from "node:timers/promises";
import { startBusSearchService, getBusSearchService } from "../search/search.service.js";

const cache = new Map();
const pending = new Map();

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
  const key = JSON.stringify([from, to, onward]);
  const cached = cache.get(key);
  if (cached?.expiresAt > Date.now()) return cached.count;
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 16) return null;

  const lookup = searchCount({ from, to, onward }).catch(() => null).then((count) => {
    cache.delete(key);
    cache.set(key, { count, expiresAt: Date.now() + (count === null ? 15_000 : 120_000) });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return count;
  }).finally(() => pending.delete(key));
  pending.set(key, lookup);
  return lookup;
}
