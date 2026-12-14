export const departureSlots = ["before_6am", "6am_to_noon", "noon_to_6pm", "after_6pm"];

const getDepartureSlot = (time) => {
  const hour = Number(/(?:^|T| )(\d{2}):[0-5]\d/.exec(time)?.[1]);
  return hour >= 0 && hour < 24 ? departureSlots[Math.floor(hour / 6)] : null;
};

const getBusTypes = (description) => {
  const types = [];
  if (/\bnon[\s/-]*a\/?c\b/i.test(description)) types.push("non_ac");
  else if (/\ba\/?c\b/i.test(description)) types.push("ac");
  if (/\bsleeper\b/i.test(description)) types.push("sleeper");
  if (/\bseater\b/i.test(description)) types.push("seater");
  return types;
};

const normalizeAddress = (address) => address.trim().replace(/\s+/g, " ").toLowerCase();

const getPoints = (stops) => {
  const points = new Map();
  for (const stop of Array.isArray(stops) ? stops : []) {
    if (typeof stop?.address !== "string" || !stop.address.trim()) continue;
    const address = stop.address.trim();
    points.set(normalizeAddress(address), address);
  }
  return points;
};

const matchesPoints = (selected, points) => (
  !selected.length || selected.some((address) => points.has(address))
);

const countOption = (options, key, label) => {
  const option = options.get(key);
  if (option) option.count++;
  else options.set(key, { label, count: 1 });
};

const rankedOptions = (options) => [...options.values()].sort(
  (a, b) => b.count - a.count || a.label.localeCompare(b.label),
);

export const filterBusResults = (search, {
  freeCancellation = false,
  departureSlots: selectedSlots = [],
  busTypes = [],
  minPrice,
  maxPrice,
  boardingPoints = [],
  droppingPoints = [],
  operators = [],
}) => {
  const selectedBoarding = boardingPoints.map(normalizeAddress);
  const selectedDropping = droppingPoints.map(normalizeAddress);
  const selectedOperators = operators.map(normalizeAddress);
  const selectedCooling = busTypes.filter((type) => type === "ac" || type === "non_ac");
  const selectedSeating = busTypes.filter((type) => type === "sleeper" || type === "seater");
  const departureCounts = Object.fromEntries(departureSlots.map((slot) => [slot, 0]));
  const boardingOptions = new Map();
  const droppingOptions = new Map();
  const operatorOptions = new Map();
  const buses = [];
  let lowestFare = Infinity;
  let highestFare = -Infinity;

  for (const bus of search.buses) {
    const slot = getDepartureSlot(bus.departureTime);
    const fare = bus.customerFare;
    const types = getBusTypes(bus.busType);
    const pickups = getPoints(bus.pickups);
    const dropoffs = getPoints(bus.dropoffs);
    const operator = typeof bus.operatorName === "string" ? bus.operatorName.trim() : "";
    const operatorKey = normalizeAddress(operator);
    if (slot) departureCounts[slot]++;
    for (const [key, address] of pickups) countOption(boardingOptions, key, address);
    for (const [key, address] of dropoffs) countOption(droppingOptions, key, address);
    if (operatorKey) countOption(operatorOptions, operatorKey, operator);
    if (Number.isFinite(fare)) {
      lowestFare = Math.min(lowestFare, fare);
      highestFare = Math.max(highestFare, fare);
    }

    if (freeCancellation && String(bus.zeroCancellation).toLowerCase() !== "true") continue;
    if (selectedSlots.length && !selectedSlots.includes(slot)) continue;
    if (selectedCooling.length && !selectedCooling.some((type) => types.includes(type))) continue;
    if (selectedSeating.length && !selectedSeating.some((type) => types.includes(type))) continue;
    if (minPrice !== undefined && (!Number.isFinite(fare) || fare < minPrice)) continue;
    if (maxPrice !== undefined && (!Number.isFinite(fare) || fare > maxPrice)) continue;
    if (!matchesPoints(selectedBoarding, pickups) || !matchesPoints(selectedDropping, dropoffs)) continue;
    if (selectedOperators.length && !selectedOperators.includes(operatorKey)) continue;
    buses.push(bus);
  }

  const boardingPointCounts = rankedOptions(boardingOptions);
  const droppingPointCounts = rankedOptions(droppingOptions);
  return {
    ...search,
    buses,
    totalBuses: search.buses.length,
    filteredBuses: buses.length,
    filterOptions: {
      departureCounts,
      priceRange: Number.isFinite(lowestFare) ? { min: lowestFare, max: highestFare } : null,
      boardingPoints: boardingPointCounts.map(({ label }) => label),
      droppingPoints: droppingPointCounts.map(({ label }) => label),
      boardingPointCounts,
      droppingPointCounts,
      operators: rankedOptions(operatorOptions),
    },
  };
};
