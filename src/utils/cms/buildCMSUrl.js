import { generateSlug } from "../slug/slugify.js";

export const getCMSListingCitySlug = (data) =>
  typeof data?.citySlug === "string" ? generateSlug(data.citySlug) : "";

export const buildCMSUrl = (page) => {
  switch (page.entityType) {
    case "hotel":
      return `/hotel-details/${page.slug}`;

    case "hotelCity":
      return `/hotels/${page.slug}`;

    case "hotelListing":
      return `/hotels/${getCMSListingCitySlug(page.data)}/${page.slug}`;

    case "static":
    case "marketing":
    default:
      return `/${page.slug}`;
  }
};
