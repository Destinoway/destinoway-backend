# Bus search filters for mobile

Start a search with `POST /api/v1/bus/search` and a JSON body such as
`{"from":"Chennai","to":"Bangalore","onward":"2026-12-11"}`. Use the
`data.tui` from that response in `POST /api/v1/bus/search/results`.
Send `Content-Type: application/json` for both calls.

Send `{"tui":"<search TUI>","filters":{}}` to load all results and get the
filter options. Use the same TUI when updating or resetting filters. If
`data.completed` is false, poll the results endpoint with the same request.
Results and filter options may change until the search completes.

## Example results request

```json
{
  "tui": "<search TUI>",
  "filters": {
    "departureSlots": ["before_6am", "6am_to_noon"],
    "busTypes": ["ac", "sleeper"],
    "freeCancellation": true,
    "maxPrice": 1050,
    "boardingPoints": ["Koyambedu xyz"],
    "operators": ["TESTING ACCOUNT"]
  }
}
```

All filter fields are optional. Empty arrays and `freeCancellation: false`
leave their filter inactive. Active filter groups must all match. Multiple
selections within one group match any selected value.

| Field | Accepted values and behavior |
| --- | --- |
| `departureSlots` | `before_6am` (00:00–05:59), `6am_to_noon` (06:00–11:59), `noon_to_6pm` (12:00–17:59), `after_6pm` (18:00–23:59). Uses the departure time supplied for the trip. |
| `busTypes` | `ac`, `non_ac`, `sleeper`, `seater`. Cooling and seating are separate groups, so `["ac","sleeper"]` requires both. |
| `freeCancellation` | Boolean. `true` requires the supplier's `zeroCancellation` flag. |
| `minPrice`, `maxPrice` | Inclusive, nonnegative INR amounts based on `customerFare`. Each bound is optional. The maximum must be at least the minimum when both are supplied. |
| `boardingPoints`, `droppingPoints` | Arrays of address strings from `data.filterOptions`. Address matching ignores case and normalizes whitespace. |
| `operators` | Array of operator names from `data.filterOptions.operators[].label`. Matching ignores case and normalizes whitespace. |

## Example response when no bus matches

```json
{
  "success": true,
  "message": "Bus search completed",
  "data": {
    "tui": "<search TUI>",
    "completed": true,
    "buses": [],
    "notices": [],
    "totalBuses": 11,
    "filteredBuses": 0,
    "filterOptions": {
      "departureCounts": {
        "before_6am": 4,
        "6am_to_noon": 1,
        "noon_to_6pm": 2,
        "after_6pm": 4
      },
      "priceRange": { "min": 5.78, "max": 1050 },
      "boardingPoints": ["Koyambedu xyz"],
      "droppingPoints": ["Domlur"],
      "boardingPointCounts": [{ "label": "Koyambedu xyz", "count": 1 }],
      "droppingPointCounts": [{ "label": "Domlur", "count": 3 }],
      "operators": [{ "label": "TESTING ACCOUNT", "count": 6 }]
    }
  },
  "meta": null
}
```

Filter options and `totalBuses` describe the full result set for the TUI.
Counts are per bus, so a repeated stop on the same bus counts once. Option
lists are ordered by highest count, then by label. The mobile app can search
these lists by label and reveal more entries locally. Send the selected
labels when applying the filters.
`filteredBuses` is the number of returned buses. `priceRange` is null
when the results contain no priced buses. Invalid filter inputs return HTTP
400 with `success: false` and a validation message. Clients that omit
`filters` receive the original results response.
