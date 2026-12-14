const fs = require("node:fs");

const [logFile, cancellationId, outputFile, runStart] = process.argv.slice(2);
if (!logFile || !/^\d+$/.test(cancellationId ?? "") || !outputFile ||
    (runStart && Number.isNaN(Date.parse(runStart)))) {
  console.error("Usage: node export-akbar-bus-case.cjs <log.jsonl> <cancellation-id> <output.json> [verified-run-start-UTC]");
  process.exit(1);
}

const events = fs.readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse);
const requests = new Map(events.filter((event) => event.event === "request")
  .map((event) => [event.exchangeId, event]));
const pairs = events.filter((event) => event.event === "response" && requests.has(event.exchangeId))
  .map((response) => ({ request: requests.get(response.exchangeId), response }))
  .sort((left, right) => Date.parse(left.response.timestamp) - Date.parse(right.response.timestamp));

const operation = ({ response }) => response.operation.toLowerCase().replace(/^\/api\/bus\//, "");
const timestamp = ({ request }) => Date.parse(request.timestamp);
const requestBody = ({ request }) => request.request?.body ?? {};
const body = ({ response }) => response.response ?? {};
const matches = (actual, expected) => actual != null && expected != null && String(actual) === String(expected);
const successful = (pair, code) =>
  pair.response.status >= 200 && pair.response.status < 300 && matches(body(pair).code ?? body(pair).Code, code);
const cancel = pairs.findLast((pair) => operation(pair) === "getcancelbooking" &&
  successful(pair, 0) && matches(body(pair).cancellationID, cancellationId));
if (!cancel) throw new Error("No matching accepted cancellation request/response pair found");

const transactionId = requestBody(cancel).TransactionID;
if (transactionId == null) throw new Error("Cancellation request has no supplier transaction ID");

const beforeCancel = pairs.filter((pair) => timestamp(pair) < timestamp(cancel));
const itinerary = beforeCancel.findLast((pair) => operation(pair) === "gettravelitinerary" &&
  successful(pair, 200) && matches(body(pair).transactionID, transactionId));
if (!itinerary) throw new Error("No successful travel itinerary pair found for that transaction");

const itineraryRequest = requestBody(itinerary);
const tui = itineraryRequest.TUI;
const serviceId = itineraryRequest.travelItinerary?.bUSTrvItiOnwardReq?.[0]?.busTrvItiBusDetails?.ServiceID;
const beforeItinerary = beforeCancel.filter((pair) => timestamp(pair) < timestamp(itinerary));
const matchingSearch = beforeItinerary.findLast((pair) => operation(pair) === "expresssearch" &&
  successful(pair, 0) && matches(body(pair).tui, tui));
const searchStart = matchingSearch ? timestamp(matchingSearch) : null;
const searchPairs = beforeItinerary.filter((pair) => searchStart === null || timestamp(pair) >= searchStart);
const result = searchPairs.findLast((pair) => operation(pair) === "getexpresssearch" &&
  successful(pair, 0) && matches(requestBody(pair).TUI, tui) &&
  body(pair).trips?.some((trip) => trip.journey?.some((bus) => matches(bus.busServiceId, serviceId))));
const servicePair = (name) => searchPairs.findLast((pair) => operation(pair) === name &&
  successful(pair, 0) && matches(requestBody(pair).TUI, tui) &&
  matches(requestBody(pair).BusServiceId, serviceId));
const transactionPair = (name, code) => beforeCancel.findLast((pair) => operation(pair) === name &&
  timestamp(pair) >= timestamp(itinerary) && successful(pair, code) &&
  matches(requestBody(pair).TransactionID, transactionId));

const initialPairs = runStart && searchStart !== null
  ? pairs.filter((pair) => timestamp(pair) >= Date.parse(runStart) && timestamp(pair) < searchStart)
  : [];
const signature = initialPairs.findLast((pair) => operation(pair) === "bus_signature" && successful(pair, 200));
const stations = initialPairs.findLast((pair) => operation(pair) === "getbusstations" &&
  successful(pair, 0));
const steps = [
  ["Signature", signature],
  ["Getbusstations", stations],
  ["Expresssearch", matchingSearch],
  ["Getexpresssearch", result],
  ["GetCancellationPolicy", servicePair("getcancellationpolicy")],
  ["Amenities", servicePair("getbusamenities")],
  ["Getseatlayout", servicePair("getseatlayout")],
  ["GetTravelItinerary", itinerary],
  ["StartPay", transactionPair("startpay", 200)],
  ["Getbusitinerary", transactionPair("getbusitinerary", 0)],
  ["GetCancelBooking", cancel],
];

const exchanges = steps.filter(([, pair]) => pair).map(([endpoint, pair]) => ({ endpoint, ...pair }));
const missingEndpoints = steps.filter(([, pair]) => !pair).map(([endpoint]) => endpoint);
const exportData = {
  cancellationId,
  supplierTransactionId: String(transactionId),
  busServiceId: serviceId ?? null,
  passengerCount: itineraryRequest.NumberOfPassengers ?? null,
  missingEndpoints,
  exchanges,
};
fs.writeFileSync(outputFile, JSON.stringify(exportData, null, 2) + "\n", { mode: 0o600, flag: "wx" });
console.log(JSON.stringify({ outputFile, passengerCount: exportData.passengerCount,
  matchedEndpoints: exchanges.map(({ endpoint }) => endpoint), missingEndpoints }, null, 2));
