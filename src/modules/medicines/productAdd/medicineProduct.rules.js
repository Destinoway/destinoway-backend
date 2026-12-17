const packSizePattern =
  /^(?:[1-9]\d* *[x×] *)?(\d+(?:\.\d+)?) *(ml|l|g|gm|kg|mg|mcg|tablets?|tabs?|capsules?|caps?|strips?|bottles?|sachets?|vials?|ampoules?|tubes?|packs?|pieces?|pcs?|units?|doses?|drops?|patches?|syringes?|puffs?|inhalers?|kits?|pouches?|rolls?|softgels?|lozenges?|['’]s)$/i;

export function isValidPackSize(value) {
  const match = packSizePattern.exec(value.trim());
  if (!match || Number(match[1]) <= 0) return false;
  return !match[1].includes(".") || /^(ml|l|g|gm|kg|mg|mcg)$/i.test(match[2]);
}

export const stockOptions = ["in_stock", "out_of_stock"];

export function calculateFinalPrice(mrp, discountPercent = 0) {
  if (mrp == null) return null;

  // Round once to the nearest paisa after applying the discount in basis points.
  const paise = Math.round(mrp * 100);
  const basisPoints = Math.round(discountPercent * 100);
  return Math.round((paise * (10000 - basisPoints)) / 10000) / 100;
}
