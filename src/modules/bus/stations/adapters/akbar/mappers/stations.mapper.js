// AKBAR station -> our format
//
// AKBAR "type" values seen: "From", "To", "popular" (default list), "all" (term search)
//
// Term searches send alternatecity as a list of areas. Clients expect a string
// or null, and AKBAR also returns matching areas as their own stations.
export const mapAkbarStation = (station) => ({
  name: station?.name || null,
  type: String(station?.type || "").toLowerCase() || null, // from | to | popular | all
  alternateCity:
    typeof station?.alternatecity === "string" && station.alternatecity
      ? station.alternatecity
      : null,
});

export const mapAkbarStationsResponse = (response) => {
  const stations = Array.isArray(response?.station) ? response.station : [];

  return stations.map(mapAkbarStation).filter((station) => station.name);
};
