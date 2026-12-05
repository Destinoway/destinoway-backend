import { getAkbarSeatLayout } from "./adapters/akbar/api/seatLayout.api.js";
import { mapAkbarSeatLayout } from "./adapters/akbar/mappers/seatLayout.mapper.js";
import { getBusPricingRates } from "../busPricing.js";

export const getBusSeatLayoutService = async (params) => {
  const [layout, rates] = await Promise.all([getAkbarSeatLayout(params), getBusPricingRates()]);
  return mapAkbarSeatLayout(layout, rates);
};
