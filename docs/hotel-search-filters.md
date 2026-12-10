# Hotel search filters for mobile

Use `GET /api/v1/hotelSearch/search/{searchId}` with the ID returned by
`POST /api/v1/hotelSearch/search`. Send filters as query parameters.
Omit the filters and request page 1 to load or reset the filter panel.

```http
GET /api/v1/hotelSearch/search/{searchId}?page=1&priceBasis=night&minPrice=3000&maxPrice=6000&starRatings=4,5&availableOnly=true
```

| Filter | Query parameters |
| --- | --- |
| Hotel name | `hotelName=Palace` |
| Popular | `isRecommended=true`, `freeCancellation=true`, `freeBreakfast=true`, `wifi=true` |
| Price presets | `priceBands=0-3000,6000-10000`. Options are `0-3000`, `3000-6000`, `6000-10000`, and `10000+`. Band starts are inclusive and ends are exclusive. |
| Custom price per night | `priceBasis=night&minPrice=3000&maxPrice=6000`. Both bounds are inclusive. Without `priceBasis=night`, custom bounds apply to the stay total. |
| Customer ratings | `minReviewRating=4.5` |
| Star rating | `starRatings=4,5`. Use `0` for General. |
| Amenities | `amenities=Parking,Room%20Service` |
| Chain properties | `chainName=Marriott,No%20chain` |
| Property type | `propertyType=Hotel,Resort` |
| Availability | `availableOnly=true` |

Use each option's `value` in the relevant filter parameter. Multiple values
within one list parameter match any selected value. Different filter groups
must all match. Clear `priceBands` when switching to a custom range.
URL-encode query values. For example, send `priceBands=10000%2B` for the
`10000+` band.

The response includes `data.items`, `data.pagination`, and
`data.filterOptions`. Filter counts cover all hotels currently loaded for
the search before filters and pagination, so the options stay visible while
filtering. Counts may update as supplier results arrive.

| `data.filterOptions` field | Shape |
| --- | --- |
| `popular` | `[{ "value": "wifi", "count": 12 }]` |
| `pricePerNight` | `{ "currency": "INR", "min": 1250, "max": 12000, "bands": [...] }` with `value`, `min`, `max`, and `count` per band |
| `customerRatings`, `starRatings` | `[{ "value": 4, "count": 12 }]` |
| `amenities`, `chainProperties`, `propertyTypes` | `[{ "value": "parking", "label": "Parking", "count": 12 }]` |
| `availability` | `{ "availableOnly": 12 }` |

`data.items[].pricePerNight` is the customer stay total divided by the number
of nights, across all requested rooms. It is null for sold-out hotels or when
there is no usable price or stay duration. Each item also includes `chainName`
when supplied by the provider.
