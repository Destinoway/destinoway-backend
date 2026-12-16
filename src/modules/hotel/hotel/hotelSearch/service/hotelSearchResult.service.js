
import { getHotelSearchUserMessage } from "../../utils/hotelUserMessage.js";
import {
  getHotelSearchMeta,
  getHotelSearchResults as getAllHotelSearchResults,
} from "./hotelSearch.redis.service.js";

import {
  mapHotelSearchResponse,
} from "../adapters/akbar/hotelSearch/mappers/hotelSearch.response.mapper.js";
import {
  loadHotelPricingConfig,
  priceHotelForSearch,
} from "../../../../priceMarkup/pricing/hotelPricing.service.js";
import { normalizeHotelDate } from "../../utils/hotelDate.js";

const nightlyBands = [
  { value: "0-3000", min: 0, max: 3000 },
  { value: "3000-6000", min: 3000, max: 6000 },
  { value: "6000-10000", min: 6000, max: 10000 },
  { value: "10000+", min: 10000, max: null },
];

const matchesBand = (price, { min, max }) =>
  price !== null && price >= min && (max === null || price < max);

// =========================================================
// HELPERS
// =========================================================

const parseNumber = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
};

const parseBoolean = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;

  return null;
};

const parseList = (value) => {
  if (!value) return [];

  const values = Array.isArray(value)
    ? value
    : String(value).split(",");

  return values
    .map((item) => String(item).trim())
    .filter(Boolean);
};

const normalizeText = (value) =>
  String(value ?? "").trim().toLowerCase();

const getHotelPrice = (hotel) =>
  Number(
    hotel.customerPrice?.totalPrice ??
    hotel.price?.totalPrice ??
    hotel.rate?.total ??
    0
  );

const getHotelAmenities = (hotel) => {
  const facilities = Array.isArray(hotel.facilities)
    ? hotel.facilities
    : [];

  const names = facilities.map((facility) =>
    typeof facility === "string"
      ? facility
      : facility?.name
  );

  // Free Breakfast is a rate benefit, not necessarily
  // a physical hotel facility.
  if (hotel.freeBreakfast === true) {
    names.push("Free Breakfast");
  }

  return names.map(normalizeText).filter(Boolean);
};

const getReviewRating = (hotel) => {
  const review = hotel.userReview;
  const value =
    review && typeof review === "object"
      ? review.rating ??
        review.ratingValue ??
        review.reviewRating ??
        review.overallRating ??
        review.score
      : review;
  const rating = parseNumber(value);

  return rating;
};

const getStayNights = ({ checkIn, checkOut }) => {
  try {
    return (Date.parse(normalizeHotelDate(checkOut)) - Date.parse(normalizeHotelDate(checkIn))) / 86_400_000;
  } catch {
    return null;
  }
};

const getChainName = (hotel) => String(hotel.chainName ?? "").trim() || "No chain";
const hasWifi = (hotel) => getHotelAmenities(hotel).some((amenity) => /\bwi[\s-]*fi\b/i.test(amenity));
const isAvailable = (hotel) => hotel.isSoldOut !== true;
const popularFilters = {
  isRecommended: (hotel) => Boolean(hotel.isRecommended),
  freeCancellation: (hotel) => Boolean(hotel.freeCancellation),
  freeBreakfast: (hotel) => Boolean(hotel.freeBreakfast),
  wifi: hasWifi,
};

const countOptions = (hotels, getValues) => {
  const options = new Map();
  for (const hotel of hotels) {
    const values = new Map(getValues(hotel).filter(Boolean).map((label) => [normalizeText(label), label]));
    for (const [value, label] of values) {
      const option = options.get(value);
      if (option) option.count++;
      else options.set(value, { value, label, count: 1 });
    }
  }
  return [...options.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const buildFilterOptions = (hotels) => {
  const pricedHotels = hotels.filter((hotel) => hotel.pricePerNight !== null);
  const currencies = [...new Set(pricedHotels.map((hotel) => hotel.customerPrice?.currency ?? hotel.currency ?? "INR"))];
  const nightlyPrices = pricedHotels.reduce((range, hotel) => ({
    min: Math.min(range.min, hotel.pricePerNight),
    max: Math.max(range.max, hotel.pricePerNight),
  }), { min: Infinity, max: -Infinity });
  return {
    popular: Object.entries(popularFilters).map(([value, matches]) => ({
      value,
      count: hotels.filter(matches).length,
    })),
    pricePerNight: {
      currency: currencies.length === 1 ? currencies[0] : null,
      min: pricedHotels.length ? nightlyPrices.min : null,
      max: pricedHotels.length ? nightlyPrices.max : null,
      bands: nightlyBands.map((band) => ({
        ...band,
        count: pricedHotels.filter((hotel) => matchesBand(hotel.pricePerNight, band)).length,
      })),
    },
    customerRatings: [4.5, 4, 3.5].map((value) => ({
      value,
      count: hotels.filter((hotel) => getReviewRating(hotel) >= value).length,
    })),
    starRatings: [5, 4, 3, 2, 1, 0].map((value) => ({
      value,
      count: hotels.filter((hotel) => Number(hotel.starRating ?? 0) === value).length,
    })),
    amenities: countOptions(hotels, (hotel) => Array.isArray(hotel.facilities)
      ? hotel.facilities.map((item) => typeof item === "string" ? item.trim() : item?.name?.trim())
      : []),
    chainProperties: countOptions(hotels, (hotel) => [getChainName(hotel)]),
    propertyTypes: countOptions(hotels, (hotel) => [String(hotel.propertyType ?? "").trim()]),
    availability: { availableOnly: hotels.filter(isAvailable).length },
  };
};

// =========================================================
// SEARCH, FILTER, SORT AND PAGINATION
// =========================================================

export const getHotelSearchResults = async ({
  searchId,
  page = 1,
  limit = 20,

  // Search
  hotelId,
  hotelName,

  // Price
  minPrice,
  maxPrice,
  priceBasis,
  priceBands,

  // Rating
  starRatings,

  // Amenities: comma-separated or array
  amenities,

  // Additional filters
  minReviewRating,
  propertyType,
  chainName,
  availableOnly,
  isRecommended,
  freeCancellation,
  freeBreakfast,
  wifi,

  // Sorting
  sortBy = "price",
  sortOrder = "asc",
}) => {
  // 1. Check search metadata
  const meta = await getHotelSearchMeta(searchId);

  if (!meta) {
    const error = new Error(
      "Hotel search not found or expired"
    );

    error.statusCode = 404;
    throw error;
  }

  // 2. Read all currently available results from Redis.
  // Redis data is not modified.
  const rawHotels = await getAllHotelSearchResults(searchId);
  const pricingConfig = await loadHotelPricingConfig(
    meta.destinationCountryCode || "IN"
  );
  const nights = getStayNights(meta);
  const allHotels = rawHotels.map((hotel) => {
    const priced = priceHotelForSearch(hotel, meta, pricingConfig);
    const totalPrice = getHotelPrice(priced);
    return {
      ...priced,
      pricePerNight: nights > 0 && Number.isFinite(totalPrice) && totalPrice > 0 && isAvailable(priced)
        ? Math.round(totalPrice / nights * 100) / 100
        : null,
    };
  });

  // 3. Normalize query values
  const safePage = Math.max(
    Math.floor(parseNumber(page) ?? 1),
    1
  );

  const safeLimit = Math.min(
    Math.max(Math.floor(parseNumber(limit) ?? 20), 1),
    100
  );

  const parsedMinPrice = parseNumber(minPrice);
  const parsedMaxPrice = parseNumber(maxPrice);
  const parsedMinReviewRating = parseNumber(minReviewRating);
  const parsedAvailableOnly = parseBoolean(availableOnly);
  const parsedIsRecommended = parseBoolean(isRecommended);
  const parsedFreeCancellation = parseBoolean(freeCancellation);
  const parsedFreeBreakfast = parseBoolean(freeBreakfast);
  const parsedWifi = parseBoolean(wifi);
  const requestedBands = parseList(priceBands);
  const selectedBands = nightlyBands.filter(({ value }) => requestedBands.includes(value));

  const ratings = parseList(starRatings)
    .map(Number)
    .filter(Number.isFinite);

  const selectedAmenities = parseList(amenities)
    .map(normalizeText);

  const selectedPropertyTypes = parseList(propertyType)
    .map(normalizeText);
  const selectedChains = parseList(chainName).map(normalizeText);

  const normalizedHotelName = normalizeText(hotelName);
  const requestedHotelId = String(hotelId ?? "").trim();

  // 4. Filter hotels
  const filteredHotels = allHotels.filter((hotel) => {
    const price = priceBasis === "night" ? hotel.pricePerNight : getHotelPrice(hotel);
    const rating = Number(hotel.starRating ?? 0);
    const hotelSupplierId =
      hotel.supplierHotelId ??
      hotel.supplierHotelID ??
      hotel.hotelId ??
      hotel.HotelId ??
      hotel.id;

    if (
      requestedHotelId &&
      String(hotelSupplierId ?? "").trim() !== requestedHotelId
    ) {
      return false;
    }

    // Hotel name search
    if (
      normalizedHotelName &&
      !normalizeText(hotel.name).includes(normalizedHotelName)
    ) {
      return false;
    }

    // Minimum price
    if (
      parsedMinPrice !== null &&
      (price === null || price < parsedMinPrice)
    ) {
      return false;
    }

    // Maximum price
    if (
      parsedMaxPrice !== null &&
      (price === null || price > parsedMaxPrice)
    ) {
      return false;
    }

    if (selectedBands.length && !selectedBands.some((band) => matchesBand(hotel.pricePerNight, band))) {
      return false;
    }

    if (selectedChains.length && !selectedChains.includes(normalizeText(getChainName(hotel)))) {
      return false;
    }

    if (parsedWifi !== null && hasWifi(hotel) !== parsedWifi) {
      return false;
    }

    // Multiple star ratings: any selected rating can match
    if (
      ratings.length > 0 &&
      !ratings.includes(rating)
    ) {
      return false;
    }

    // Minimum user review rating
    if (parsedMinReviewRating !== null) {
      const reviewRating = getReviewRating(hotel);

      if (
        reviewRating === null ||
        reviewRating < parsedMinReviewRating
      ) {
        return false;
      }
    }

    // Property types: any selected type can match
    if (
      selectedPropertyTypes.length > 0 &&
      !selectedPropertyTypes.includes(normalizeText(hotel.propertyType))
    ) {
      return false;
    }

    // Availability
    if (
      parsedAvailableOnly === true &&
      hotel.isSoldOut === true
    ) {
      return false;
    }

    // Booking benefits
    if (
      parsedIsRecommended !== null &&
      Boolean(hotel.isRecommended) !== parsedIsRecommended
    ) {
      return false;
    }

    if (
      parsedFreeCancellation !== null &&
      Boolean(hotel.freeCancellation) !== parsedFreeCancellation
    ) {
      return false;
    }

    if (
      parsedFreeBreakfast !== null &&
      Boolean(hotel.freeBreakfast) !== parsedFreeBreakfast
    ) {
      return false;
    }

    // Multiple amenities: OR logic
    if (selectedAmenities.length > 0) {
      const hotelAmenities = getHotelAmenities(hotel);

      const hasSelectedAmenity = selectedAmenities.some(
        (amenity) => hotelAmenities.includes(amenity)
      );

      if (!hasSelectedAmenity) {
        return false;
      }
    }

    return true;
  });

  // 5. Sort filtered hotels
  const allowedSortFields = [
    "price",
    "rating",
    "distance",
    "name",
  ];

  const selectedSortField = allowedSortFields.includes(sortBy)
    ? sortBy
    : "price";

  const direction = sortOrder === "desc" ? -1 : 1;

  filteredHotels.sort((a, b) => {
    let valueA;
    let valueB;

    switch (selectedSortField) {
      case "rating":
        valueA = Number(a.starRating ?? 0);
        valueB = Number(b.starRating ?? 0);
        break;

      case "distance":
        valueA = Number(a.distance ?? Infinity);
        valueB = Number(b.distance ?? Infinity);
        break;

      case "name":
        valueA = normalizeText(a.name);
        valueB = normalizeText(b.name);
        break;

      case "price":
      default:
        valueA = getHotelPrice(a);
        valueB = getHotelPrice(b);
        break;
    }

    if (valueA < valueB) return -1 * direction;
    if (valueA > valueB) return 1 * direction;

    return 0;
  });

  // 6. Paginate after filtering and sorting
  const total = filteredHotels.length;
  const startIndex = (safePage - 1) * safeLimit;

  const items = filteredHotels.slice(
    startIndex,
    startIndex + safeLimit
  );

  // 7. Build response
  const response = {
    searchId,
    supplier: "1",
    status: meta.status,
    contentStatus: meta.contentStatus,
    rateStatus: meta.rateStatus,
    totalContent: meta.totalContent,
    availableHotels: meta.availableHotels,
    error: meta.error,

    items,
    filterOptions: buildFilterOptions(allHotels),

    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: startIndex + safeLimit < total,
    },
  };

  // 8. Return frontend-safe response
  return {
    ...mapHotelSearchResponse(response),
    userMessage: getHotelSearchUserMessage({
      status: meta.status,
      availableHotels: rawHotels.length,
    }),
  };
};
